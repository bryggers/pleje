/**
 * Der Verbund (docs/api.md, „Verbund“): Einmal verbinden, beide kennen
 * sich. Trägt jemand hier Styr oder Vink ein, stellt Pleje gleich einen
 * Schlüssel dafür aus und meldet sich dort an. Umgekehrt nimmt
 * `annehmen()` entgegen, was Styr, Vink oder Home Assistant über
 * `POST /api/v1/verbund` schicken.
 */
import { EIGENE_ADRESSE } from '$app/env/private';
import { gut_gemerkt } from './abruf';
import { aeltere_loeschen, schluessel_anlegen, schluessel_da, schluessel_fuer_loeschen, schluessel_verwerfen, verbund_schluessel_aufraeumen, verbund_sperren, type Treffer, type Tx } from './api_schluessel';
import { db } from './db';
import { einstellung_setzen } from './einstellung';
import { alle_stroeme_schliessen } from './ereignisse';
import { EingabeFehler } from './fehler';
import { ha } from './ha';
import { haushalt_lesen, instanz_info } from './haushalt';
import { direkte_origin_lesen } from './ingress';
import { grund as grund_von } from './log';
import { styr } from './styr';
import { alarme_melden, vink, vink_getrennt } from './vink';
import type { Einlass, Welche } from './klopfen';
import { kurz_lesen, kurzer_satz } from './kurz';
import { andere_instanz, kopf, type Herkunft, type Werte, type Zugang } from './zugang';
import { adresse_glatt } from '#lib/zugang';

/** Apps, die Pleje ihrerseits kennen wollen. */
export type Partner = 'styr' | 'vink';
export type VerbundApp = 'home_assistant' | Partner;
const DIENSTE = { home_assistant: ha, styr, vink } as const;
export const ist_app = (w: unknown): w is VerbundApp => typeof w === 'string' && Object.hasOwn(DIENSTE, w);
const ist_partner = (a: VerbundApp): a is Partner => a !== 'home_assistant';

/** Unter welchen Adressen ein anderer Server Pleje erreichen könnte, die wahrscheinlichste zuerst. */
export function eigene_adressen(vorschlag?: string | null): string[] {
	const alle = [EIGENE_ADRESSE, vorschlag, direkte_origin_lesen()].map((a) => (a ? adresse_glatt(a) : null));
	return [...new Set(alle.filter((a): a is string => a !== null))];
}

export type Meldung = { gegenseitig: true } | { gegenseitig: false; grund: string };
const WIDERRUFEN = 'Der Schlüssel dafür wurde widerrufen. Bitte neu verbinden.';

/** Ändert eine Verbindung und die Schlüssel dazu: ganz oder gar nicht, und nie zwei zugleich (api_schluessel.ts › verbund_sperren). */
async function in_einem_zug<T>(app: VerbundApp, f: (tx: Tx) => Promise<T>): Promise<T> {
	const r = await db.transaction(async (tx) => {
		await verbund_sperren(tx);
		return f(tx);
	});
	DIENSTE[app].geschrieben();
	return r;
}

/**
 * Je App nur eins zur Zeit. Welcher Schlüssel danach endet, regelt
 * api_schluessel.ts: keiner, den die andere App noch halten könnte.
 * `annehmen()` wartet hier nie: Ruft Styr gerade zurück, während Pleje bei
 * Styr anklopft, warteten sonst beide aufeinander.
 */
const reihe = new Map<Partner, Promise<unknown>>();
function der_reihe_nach<T>(app: Partner, f: () => Promise<T>): Promise<T> {
	const dran = (reihe.get(app) ?? Promise.resolve()).then(f, f);
	reihe.set(app, dran.catch(() => undefined));
	return dran;
}
/** Was gerade trennt. Trennen wartet auf nichts in der Reihe, aber die Reihe auf das Trennen. */
const trennt = new Map<Partner, Promise<unknown>>();

/**
 * Meldet Pleje bei Styr oder Vink an und gibt der App einen eigenen
 * Schlüssel. Klappt es nicht, bleibt die Verbindung in der einen Richtung
 * bestehen: Vorrat lesen und Alarme melden gehen auch so.
 */
export const anmelden_bei = (app: Partner, o: { vorschlag?: string | null } = {}): Promise<Meldung> => der_reihe_nach(app, () => anmelden(app, eigene_adressen(o.vorschlag)));

/**
 * Hier hat jemand „Erlauben“ getippt (klopfen.ts). Der Schlüssel vom Klopfen taugt nur zum Verbinden, also ist es wie mit einem
 * geliehenen: Pleje meldet sich damit an und bekommt dafür einen eigenen. Geht das nicht, steht danach wieder da, was vorher dastand.
 *
 * Kam die andere App inzwischen auf einem anderen Weg herein, geht es mit dem weiter: Beide tippten zugleich, oder Home Assistant hat
 * vermittelt. Fertig ist es damit nicht immer, vielleicht hält sie gerade den Schlüssel, der hier eben endete.
 */
export const einlassen = (app: Partner, { eigene, davor, ...z }: Einlass, von: Herkunft): Promise<Meldung> =>
	der_reihe_nach(app, async () => {
		const dienst = DIENSTE[app];
		const { zeile, frei } = await in_einem_zug(app, async (tx) => {
			const [zeile, da] = [await dienst.zeile(tx), await dienst.lesen(tx)];
			const frei = !da || da.schluessel === davor;
			if (frei) await dienst.sichern({ ...z, gegenseitig: false, geliehen: true }, von, tx);
			return { zeile, frei };
		});
		if (!frei && zeile?.gegenseitig && zeile.url === z.url) return { gegenseitig: true };
		const m: Meldung = frei ? await anmelden(app, [eigene], true) : { gegenseitig: false, grund: `${dienst.name} wurde inzwischen anders verbunden.` };
		if (m.gegenseitig) return m;
		if (frei) await in_einem_zug(app, (tx) => dienst.zurueckstellen(z, zeile, tx));
		const da = await dienst.lesen();
		if (da?.url !== z.url || da.schluessel === davor) return m;
		const n = await anmelden(app, [eigene]);
		if (!n.gegenseitig) await trennen(app, null, da);
		return n;
	});

/** Verbindung und Schlüssel weg, wenn sie das bei gehaltener Sperre noch dürfen. Gibt zurück, was dastand. */
async function wegnehmen(app: VerbundApp, darf: (tx: Tx) => Promise<boolean>): Promise<Zugang | null> {
	const r = await in_einem_zug(app, async (tx) => {
		if (!(await darf(tx))) return null;
		return { alt: await DIENSTE[app].trennen(tx), schluessel: ist_partner(app) ? await schluessel_fuer_loeschen(app, tx) : 0 };
	});
	if (r?.schluessel) alle_stroeme_schliessen();
	return r?.alt ?? null;
}

/**
 * Sagt der anderen App, dass hier getrennt ist. Dass sie nicht antwortet, hält
 * nichts auf. Hatte sie sich im selben Moment neu angemeldet, nimmt das Trennen
 * dort auch diese Verbindung mit. Dann gilt ihr Schlüssel hier nicht mehr, und
 * sie endet auch hier. `x-instanz`: Ist sie mit einem anderen Pleje verbunden,
 * bleibt das, wie es ist. Gibt zurück, ob sie es erfahren hat. Später noch einmal
 * abzusagen, träfe eine Verbindung, die es bis dahin neu gibt.
 */
async function absagen(app: Partner, z: Zugang): Promise<boolean> {
	const dienst = DIENSTE[app];
	const headers = { ...kopf(z), 'x-instanz': (await haushalt_lesen()).instanz_id };
	const r = await fetch(`${z.url}/api/v1/verbund/pleje`, { method: 'DELETE', headers, redirect: 'manual', signal: AbortSignal.timeout(5000) }).catch((e) =>
		console.warn(`Pleje: ${dienst.name} weiß nichts vom Trennen:`, grund_von(e))
	);
	const d = r && (await kurz_lesen(r).catch(() => null));
	// Auch ein Proxy oder eine Anmeldeseite davor antwortet. Ein Nein mit einem Satz sagt die App selbst: Dort ist schon getrennt, oder der Schlüssel durfte nur lesen oder melden. Dann kennt sie Pleje nur, wenn es dort jemand von Hand eingetragen hat.
	const nein = typeof d?.fehler === 'string' && r?.status;
	const weiss_es = Boolean(r?.ok && d?.getrennt === true) || nein === 401 || (nein === 403 && ['aus', null].includes(await sicht_von(app, z)));
	const da = await dienst.lesen();
	if (da?.url !== z.url || (await dienst.pruefen(da)).stand === 'verbunden') return weiss_es;
	await wegnehmen(app, async (tx) => (await dienst.lesen(tx))?.schluessel === da.schluessel);
	return weiss_es;
}

/**
 * `adressen`: unter welchen die andere App Pleje erreichen könnte. Die erste, mit der es geht, gilt. `klopft`: Der Schlüssel dorthin endet
 * gleich (klopfen.ts). Ohne einen eigenen aus der Antwort ist es nichts geworden.
 */
async function anmelden(app: Partner, adressen: string[], klopft = false): Promise<Meldung> {
	const dienst = DIENSTE[app];
	// In einem Zug: Widerruft gerade jemand, worüber die Verbindung kam, entsteht kein Schlüssel mehr, oder er endet mit.
	const { z, vorher, mitgabe } = await in_einem_zug(app, async (tx) => {
		const [z, vorher] = [await dienst.lesen(tx), await dienst.zeile(tx)];
		const darf = z && adressen.length && vorher?.nachholen !== false;
		return { z, vorher, mitgabe: darf ? await schluessel_anlegen({ name: dienst.name, fuer: app, von: vorher?.angelegtVon, ueber: vorher?.ueberId }, tx) : null };
	});
	if (!z) return { gegenseitig: false, grund: `${dienst.name} ist nicht verbunden.` };
	if (!adressen.length) return { gegenseitig: false, grund: 'Pleje kennt seine eigene Adresse nicht (ORIGIN oder EIGENE_ADRESSE).' };
	if (!mitgabe) return { gegenseitig: false, grund: WIDERRUFEN };
	const { id, klartext } = mitgabe;
	// Vermittelt hat Home Assistant, mit seinem Schlüssel: gegen einen eigenen tauschen.
	const geliehen = vorher?.geliehen ?? false;
	let grund = `${dienst.name} erreicht Pleje nicht.`;
	try {
		for (const url of adressen) {
			const r = await fetch(`${z.url}/api/v1/verbund`, {
				method: 'POST',
				headers: kopf(z),
				body: JSON.stringify({ app: 'pleje', url, schluessel: klartext, link: direkte_origin_lesen(), brauche_schluessel: geliehen }),
				redirect: 'manual',
				signal: AbortSignal.timeout(12_000)
			});
			const d = (await kurz_lesen(r).catch(() => null)) as { app?: unknown; gegenseitig?: unknown; fehler?: string; schluessel?: string; instanz_id?: string; link?: string | null } | null;
			if (r.ok) {
				// Auch eine vorgeschaltete Anmeldeseite kann mit 200 antworten.
				if (d?.app !== app || d.gegenseitig !== true || (vorher?.instanzId && d.instanz_id != null && d.instanz_id !== vorher.instanzId)) {
					grund = klopft ? `${dienst.name} antwortet nicht.` : `${dienst.name} hat die Verbindung zu Pleje nicht bestätigt.`;
					break;
				}
				// Weder der kurze Klopfschlüssel noch der geliehene HA-Schlüssel ist der eigene Zugang.
				const eigener = geliehen && typeof d.schluessel === 'string' && /^[\x21-\x7e]{1,1000}$/.test(d.schluessel) && d.schluessel !== z.schluessel ? d.schluessel : null;
				if (geliehen && !eigener) {
					grund = klopft ? `${dienst.name} antwortet nicht.` : `${dienst.name} hat Pleje keinen eigenen Schlüssel gegeben.`;
					break;
				}
				const neu = {
					url: z.url,
					schluessel: eigener ?? z.schluessel,
					link: d?.link ?? vorher?.link ?? null,
					instanzId: d?.instanz_id ?? vorher?.instanzId ?? null,
					gegenseitig: true,
					geliehen: false
				};
				const fertig = await abschliessen(app, id, z, neu);
				// Erst wenn die andere App vom Trennen weiß, steht fest, was davon übrig ist.
				if (!fertig) await trennt.get(app);
				const jetzt = await dienst.zeile();
				if (jetzt?.url !== z.url) {
					grund = jetzt?.url ? `${dienst.name} hat inzwischen eine andere Adresse.` : `${dienst.name} wurde inzwischen getrennt.`;
					// Dort steht Pleje jetzt drin, mit einem Schlüssel, der nicht gilt.
					await absagen(app, neu);
					break;
				}
				if (!fertig && !jetzt.nachholen) {
					grund = WIDERRUFEN;
					break;
				}
				// Steht ein anderer Schlüssel da, hat sich die andere App währenddessen selbst gemeldet. Meist gilt er; wenn nicht, der, mit dem es eben ging.
				const da = { url: z.url, schluessel: jetzt.schluessel ?? '' };
				const gilt = da.schluessel === neu.schluessel || (await dienst.pruefen(da)).stand === 'verbunden';
				if (!gilt || !fertig) await dienst.ersetzen(da, { ...(gilt ? jetzt : neu), gegenseitig: fertig });
				if (fertig) return { gegenseitig: true };
				// Getrennt und schon wieder verbunden: Die andere App hält einen Schlüssel, den es nicht mehr gibt. Also noch einmal.
				return anmelden(app, adressen, klopft);
			}
			if (r.status === 404 || r.status === 405) {
				grund = `Dieses ${dienst.name} ist dafür zu alt.`;
				break;
			}
			grund = kurzer_satz(d) ?? grund;
			// 422: Unter dieser Adresse kommt die App nicht heran, die nächste probieren.
			if (r.status !== 422) break;
		}
	} catch (e) {
		grund = `${dienst.name} antwortet nicht.`;
		console.warn(`Pleje: Anmelden bei ${dienst.name} gescheitert:`, grund_von(e));
	}
	await schluessel_verwerfen(id);
	return { gegenseitig: false, grund };
}

/** Die andere App hat zugesagt. Gibt es den mitgegebenen Schlüssel `id` nicht mehr, hat hier inzwischen jemand getrennt oder widerrufen. */
async function abschliessen(app: Partner, id: string, z: Zugang, neu: Werte): Promise<boolean> {
	const dienst = DIENSTE[app];
	const abgeloest = await in_einem_zug(app, async (tx) => {
		if (!(await schluessel_da(id, tx))) return null;
		if (!(await dienst.ersetzen(z, neu, undefined, tx)) && !(await dienst.kennt_uns(z.url, tx))) return null;
		return aeltere_loeschen(app, id, tx);
	});
	if (abgeloest) alle_stroeme_schliessen();
	return abgeloest !== null;
}

export type Angebot = {
	app: VerbundApp;
	url: string;
	schluessel: string;
	link: string | null;
	deine_url: string | null;
	/** `schluessel` gehört jemand anderem (Home Assistant vermittelt): bei der App gegen einen eigenen tauschen. */
	leihweise: boolean;
	/** Der Absender hat sich mit einem geliehenen Schlüssel angemeldet und bekommt in der Antwort einen eigenen. */
	brauche_schluessel: boolean;
	ersetzen: boolean;
	/** Nur Vink: ob Pleje dort seine Alarme meldet; `null` lässt es, wie es ist. */
	melden: boolean | null;
};

/** Wer da spricht: ein Schlüssel oder eine angemeldete Person. */
export type Absender = { schluessel?: Treffer | null; benutzer_id?: string | null };

/** Ein Schlüssel, den der Verbund für eine App ausgestellt hat, spricht im Verbund nur für sie. */
export function nur_fuer_sich(app: VerbundApp, von: Absender) {
	const fuer = von.schluessel?.fuer;
	if (fuer && fuer !== app) throw new EingabeFehler(`Dieser Schlüssel gehört zu ${DIENSTE[fuer as Partner].name} und ändert nur die eigene Verbindung.`, 403);
}

/**
 * Woran eine Verbindung und die Schlüssel darin hängen: Wer sie einrichtet,
 * bekommt den neuen Schlüssel in die Hand oder bestimmt, wohin er geht. Er
 * endet deshalb mit der Person oder dem Schlüssel, über die er entstanden
 * ist. Meldet sich eine App mit dem Schlüssel, den der Verbund ihr gab, erbt
 * der nächste dessen Herkunft.
 */
export function herkunft({ schluessel: s, benutzer_id }: Absender): Herkunft {
	if (!s) return { von: benutzer_id ?? null };
	return { von: s.von, ueber: s.fuer ? s.ueber : s.id };
}

/** Wer unter der bisherigen Adresse antwortet, wenn sie anders heißt als die neue. Kam sie aus der Umgebung, steht das nirgends. */
async function kennung_davor(dienst: (typeof DIENSTE)[VerbundApp], neu: string): Promise<{ url: string; instanz_id: string | null } | null> {
	const davor = await dienst.lesen();
	if (!davor || davor.url === neu || (await dienst.zeile())?.instanzId) return null;
	const r = await dienst.pruefen(davor);
	return { url: davor.url, instanz_id: r.stand === 'verbunden' ? r.instanz_id : null };
}

/**
 * Das Vermitteln ging nicht. Führte schon vorher ein eigener Schlüssel zu derselben App und gilt er noch, steht danach wieder da, was
 * davor dastand. Der geliehene gehört Home Assistant und endet, sobald ihn dort oder in der anderen App jemand entfernt.
 */
async function eigenen_behalten(app: VerbundApp, geliehen: Zugang, davor: { zugang: Zugang | null; zeile: Awaited<ReturnType<typeof ha.zeile>> }, instanz_id: string | null) {
	const dienst = DIENSTE[app];
	if (!davor.zugang || davor.zeile?.geliehen) return;
	const da = await dienst.pruefen(davor.zugang);
	if (da.stand !== 'verbunden') return;
	const dieselbe = da.instanz_id && instanz_id ? da.instanz_id === instanz_id : davor.zugang.url === geliehen.url;
	if (dieselbe) await in_einem_zug(app, (tx) => dienst.zurueckstellen(geliehen, davor.zeile, tx));
}

/** `POST /api/v1/verbund`: Styr oder Vink melden sich selbst, oder Home Assistant vermittelt. */
export async function annehmen(a: Angebot, von: Absender = {}) {
	nur_fuer_sich(a.app, von);
	const dienst = DIENSTE[a.app];
	const { zugang, info } = await dienst.pruefen_noetig({ url: a.url, schluessel: a.schluessel });
	// Home Assistant nennt keine Kennung. Dort nachzufragen brächte nichts und sähe mit einem alten Token wie ein Einbruchsversuch aus.
	const bisher = a.ersetzen || info.instanz_id === null ? null : await kennung_davor(dienst, zugang.url);

	const { eigener, davor, beendet } = await in_einem_zug(a.app, async (tx) => {
		const [alt, zeile] = [await dienst.lesen(tx), await dienst.zeile(tx)];
		if (alt && alt.url !== zugang.url && !a.ersetzen) {
			const kennung = zeile?.instanzId ?? (bisher?.url === alt.url ? bisher.instanz_id : null);
			const dieselbe = info.instanz_id !== null && kennung === info.instanz_id;
			if (!dieselbe) throw new EingabeFehler(`Pleje ist schon mit einem anderen ${dienst.name} verbunden (${alt.url}).`, 409);
		}
		// Wurde währenddessen getrennt, gilt der Schlüssel des Absenders nicht mehr. Dann auch nicht wieder verbinden.
		if (von.schluessel && !(await schluessel_da(von.schluessel.id, tx))) throw new EingabeFehler('Die Verbindung wurde inzwischen getrennt.', 409);
		if (a.app === 'vink' && a.melden !== null) await einstellung_setzen('vink_melden', a.melden ? null : 'aus', tx);
		await dienst.sichern({ ...zugang, link: a.link ?? info.link, instanzId: info.instanz_id, gegenseitig: !a.leihweise, geliehen: a.leihweise }, herkunft(von), tx);
		const beendet = ist_partner(a.app) && andere_instanz(zeile, { url: zugang.url, instanzId: info.instanz_id }) ? await schluessel_fuer_loeschen(a.app, tx, von.schluessel?.id) : 0;
		// Der bisherige gilt weiter, bis die App den neuen benutzt: Vielleicht kommt diese Antwort nie an.
		const tausch = ist_partner(a.app) && !a.leihweise && a.brauche_schluessel ? await schluessel_anlegen({ name: dienst.name, fuer: a.app, ...herkunft(von) }, tx) : null;
		return { eigener: tausch?.klartext, davor: { zugang: alt, zeile }, beendet };
	});
	if (beendet) alle_stroeme_schliessen();
	const m: Meldung = ist_partner(a.app) && a.leihweise ? await anmelden_bei(a.app, { vorschlag: a.deine_url }) : { gegenseitig: true };
	const { gegenseitig } = m;
	if (!gegenseitig) await eigenen_behalten(a.app, zugang, davor, info.instanz_id);
	if (a.app === 'vink') void alarme_melden().catch(() => undefined);
	console.log(`Pleje: mit ${dienst.name} verbunden (${zugang.url})${gegenseitig ? '' : ', nur in einer Richtung'}.`);
	const { app, instanz_id, version, link, ha_pfad } = await instanz_info();
	return { app, instanz_id, version, link, ha_pfad, ...m, ...(eigener ? { schluessel: eigener } : {}) };
}

/**
 * Trennen, auf beiden Seiten. `mit`: der Schlüssel, falls es über die
 * Schnittstelle kam. Hat ihn der Verbund der anderen App ausgestellt, hat sie
 * getrennt und weiß es schon. Sonst erfährt sie es immer: Ob sie Pleje kennt,
 * ist mitten in einer Anmeldung nicht sicher. Erst hier, dann Bescheid sagen:
 * Fragt sie daraufhin zurück, ist hier nichts mehr zu trennen, und es dreht
 * sich nicht im Kreis. `nur`: Es geht um die Verbindung zu dieser Adresse, mit
 * `schluessel` um genau diese. Steht inzwischen eine andere da, bleibt sie.
 * `instanz`: Diese Installation meldet sich ab. Ist Pleje mit einer anderen
 * verbunden, hat es sie nie angenommen, und es gibt nichts zu trennen.
 * Gibt `false` zurück, wenn die andere App es nicht erfahren hat.
 */
export function trennen(app: VerbundApp, mit?: Treffer | null, nur?: Welche, instanz?: string | null): Promise<boolean> {
	const lauf = loesen(app, mit, nur, instanz);
	// Wer sich danach neu anmeldet, wartet, bis die andere App davon weiß. Sonst träfe es dort die neue Verbindung.
	if (ist_partner(app)) for (const m of [reihe, trennt]) m.set(app, Promise.allSettled([m.get(app), lauf]));
	return lauf;
}

async function loesen(app: VerbundApp, mit?: Treffer | null, nur?: Welche, instanz?: string | null): Promise<boolean> {
	const von_dort = mit?.fuer === app;
	let vink_hat_getrennt = von_dort;
	// Ist der Schlüssel schon abgelöst, galt das Trennen der Verbindung davor.
	const alt = await wegnehmen(app, async (tx) => {
		if (von_dort && !(await schluessel_da(mit.id, tx))) return false;
		const verbunden_mit = instanz && (await DIENSTE[app].zeile(tx))?.instanzId;
		if (verbunden_mit && verbunden_mit !== instanz) {
			// Eine abgelöste gibt damit nur ihren eigenen Schlüssel zurück.
			if (von_dort) await schluessel_verwerfen(mit.id, tx);
			return false;
		}
		// Bei einer Kopplung von Hand meldet sich Vink mit einem allgemeinen Schlüssel und seiner gespeicherten Kennung ab.
		if (app === 'vink' && mit && instanz && verbunden_mit === instanz) vink_hat_getrennt = true;
		const da = nur && (await DIENSTE[app].lesen(tx));
		return !nur || (da?.url === nur.url && (!nur.schluessel || da.schluessel === nur.schluessel));
	});
	if (!alt) return true;
	console.log(`Pleje: Verbindung zu ${DIENSTE[app].name} getrennt.`);
	if (app === 'vink') await vink_getrennt(alt, vink_hat_getrennt);
	return ist_partner(app) && !von_dort ? absagen(app, alt) : true;
}

/**
 * Wie die andere App diese Verbindung sieht; `null`, wenn sie es nicht sagt. Pleje kennt nur, was zuletzt vereinbart war: Trennt sie,
 * während Pleje aus ist, widerruft dort jemand den Schlüssel, oder erreicht sie Pleje nach einem Umzug nicht mehr, steht es nur dort.
 */
async function sicht_von(app: Partner, ueber?: Zugang): Promise<string | null> {
	const z = ueber ?? (await DIENSTE[app].lesen());
	if (!z) return null;
	// Sie fragt dafür selbst bei Pleje nach, Styr bis zu sechs Sekunden, Vink bis zu sieben. Gerade nach einem Umzug dauert das, denn unter der alten Adresse antwortet niemand.
	const r = await fetch(`${z.url}/api/v1/verbund`, { headers: kopf(z), redirect: 'manual', signal: AbortSignal.timeout(8000) }).catch(() => null);
	const d = r?.ok ? ((await kurz_lesen(r).catch(() => null)) as { pleje?: { stand?: unknown; instanz_id?: unknown } } | null) : null;
	if (typeof d?.pleje?.stand !== 'string') return null;
	// Dort steht inzwischen ein anderes Pleje.
	if (typeof d.pleje.instanz_id === 'string' && d.pleje.instanz_id !== (await haushalt_lesen()).instanz_id) return 'aus';
	return d.pleje.stand;
}

/**
 * Für die Einstellungen: der Stand, und ob auch die andere App Pleje noch kennt und erreicht. Nie für `GET /api/v1/verbund`: Vink und Styr
 * fragen dort ihrerseits nach, und alle fragten sich im Kreis.
 */
export async function stand_beidseitig(app: Partner) {
	const s = await DIENSTE[app].stand();
	if (s.stand !== 'verbunden' || !s.gegenseitig) return s;
	const kennt_uns = (sicht: string | null) => sicht !== 'aus' && sicht !== 'fehler';
	return { ...s, gegenseitig: kennt_uns(await gut_gemerkt(`${app}:sicht`, () => sicht_von(app), kennt_uns)) };
}

/**
 * Nach dem Start und einmal am Tag: Ist Styr oder Vink verbunden, kennt uns
 * aber noch nicht (ältere Fassung, war gerade aus) oder erreicht uns nicht mehr
 * (Pleje hat eine neue Adresse), einmal nachholen. Hat sie getrennt, bleibt es
 * dabei. Dazu liegen gebliebene Schlüssel aufräumen.
 */
export async function verbund_nachholen() {
	await verbund_schluessel_aufraeumen();
	for (const app of ['styr', 'vink'] as const) {
		const dienst = DIENSTE[app];
		const zeile = await dienst.zeile();
		if (!(await dienst.bereit()) || zeile?.nachholen === false) continue;
		if (zeile?.gegenseitig && (await sicht_von(app)) !== 'fehler') continue;
		const r = await anmelden_bei(app);
		console.log(r.gegenseitig ? `Pleje: ${dienst.name} kennt Pleje jetzt auch.` : `Pleje: ${dienst.name} kennt Pleje noch nicht (${r.grund})`);
	}
}
