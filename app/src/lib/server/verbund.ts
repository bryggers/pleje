/**
 * Der Verbund (docs/api.md, „Verbund“): Einmal verbinden, beide kennen
 * sich. Trägt jemand hier Styr oder Vink ein, stellt Pleje gleich einen
 * Schlüssel dafür aus und meldet sich dort an. Umgekehrt nimmt
 * `annehmen()` entgegen, was Styr, Vink oder Home Assistant über
 * `POST /api/v1/verbund` schicken.
 */
import { EIGENE_ADRESSE } from '$app/env/private';
import { aeltere_loeschen, schluessel_anlegen, schluessel_da, schluessel_fuer_loeschen, schluessel_verwerfen, verbund_schluessel_aufraeumen, verbund_sperren, type Treffer, type Tx } from './api_schluessel';
import { db } from './db';
import { einstellung_setzen } from './einstellung';
import { alle_stroeme_schliessen } from './ereignisse';
import { EingabeFehler } from './fehler';
import { ha } from './ha';
import { instanz_info } from './haushalt';
import { direkte_origin_lesen } from './ingress';
import { grund as grund_von } from './log';
import { styr } from './styr';
import { alarme_melden, alarme_zuruecknehmen, vink, vink_meldet } from './vink';
import type { Einlass, Welche } from './klopfen';
import { kurz_lesen, kurzer_satz } from './kurz';
import { kopf, type Herkunft, type Werte, type Zugang } from './zugang';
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
 * sie endet auch hier.
 */
async function absagen(app: Partner, z: Zugang) {
	const dienst = DIENSTE[app];
	await fetch(`${z.url}/api/v1/verbund/pleje`, { method: 'DELETE', headers: kopf(z), redirect: 'manual', signal: AbortSignal.timeout(5000) }).catch((e) =>
		console.warn(`Pleje: ${dienst.name} weiß nichts vom Trennen:`, grund_von(e))
	);
	const da = await dienst.lesen();
	if (da?.url !== z.url || (await dienst.pruefen(da)).stand === 'verbunden') return;
	await wegnehmen(app, async (tx) => (await dienst.lesen(tx))?.schluessel === da.schluessel);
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
			const d = (await kurz_lesen(r).catch(() => null)) as { fehler?: string; schluessel?: string; instanz_id?: string; link?: string | null } | null;
			if (r.ok) {
				const eigener = geliehen && d?.schluessel ? d.schluessel : null;
				if (klopft && geliehen && !eigener) {
					grund = `${dienst.name} antwortet nicht.`;
					break;
				}
				const neu = {
					url: z.url,
					schluessel: eigener ?? z.schluessel,
					link: d?.link ?? vorher?.link ?? null,
					instanzId: d?.instanz_id ?? vorher?.instanzId ?? null,
					gegenseitig: true,
					geliehen: geliehen && !eigener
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

/** `POST /api/v1/verbund`: Styr oder Vink melden sich selbst, oder Home Assistant vermittelt. */
export async function annehmen(a: Angebot, von: Absender = {}) {
	nur_fuer_sich(a.app, von);
	const dienst = DIENSTE[a.app];
	const { zugang, info } = await dienst.pruefen_noetig({ url: a.url, schluessel: a.schluessel });

	const eigener = await in_einem_zug(a.app, async (tx) => {
		const alt = await dienst.lesen(tx);
		if (alt && alt.url !== zugang.url && !a.ersetzen) {
			const zeile = await dienst.zeile(tx);
			const dieselbe = info.instanz_id !== null && zeile?.instanzId === info.instanz_id;
			if (!dieselbe) throw new EingabeFehler(`Pleje ist schon mit einem anderen ${dienst.name} verbunden (${alt.url}).`, 409);
		}
		// Wurde währenddessen getrennt, gilt der Schlüssel des Absenders nicht mehr. Dann auch nicht wieder verbinden.
		if (von.schluessel && !(await schluessel_da(von.schluessel.id, tx))) throw new EingabeFehler('Die Verbindung wurde inzwischen getrennt.', 409);
		if (a.app === 'vink' && a.melden !== null) await einstellung_setzen('vink_melden', a.melden ? null : 'aus', tx);
		await dienst.sichern({ ...zugang, link: a.link ?? info.link, instanzId: info.instanz_id, gegenseitig: !a.leihweise, geliehen: a.leihweise }, herkunft(von), tx);
		// Der bisherige gilt weiter, bis die App den neuen benutzt: Vielleicht kommt diese Antwort nie an.
		if (!ist_partner(a.app) || a.leihweise || !a.brauche_schluessel) return null;
		return (await schluessel_anlegen({ name: dienst.name, fuer: a.app, ...herkunft(von) }, tx)).klartext;
	});
	const gegenseitig = ist_partner(a.app) && a.leihweise ? (await anmelden_bei(a.app, { vorschlag: a.deine_url })).gegenseitig : true;
	if (a.app === 'vink') void alarme_melden().catch(() => undefined);
	console.log(`Pleje: mit ${dienst.name} verbunden (${zugang.url})${gegenseitig ? '' : ', nur in einer Richtung'}.`);
	const { app, instanz_id, version, link, ha_pfad } = await instanz_info();
	return { app, instanz_id, version, link, ha_pfad, gegenseitig, ...(eigener ? { schluessel: eigener } : {}) };
}

/**
 * Trennen, auf beiden Seiten. `mit`: der Schlüssel, falls es über die
 * Schnittstelle kam. Hat ihn der Verbund der anderen App ausgestellt, hat sie
 * getrennt und weiß es schon. Sonst erfährt sie es immer: Ob sie Pleje kennt,
 * ist mitten in einer Anmeldung nicht sicher. Erst hier, dann Bescheid sagen:
 * Fragt sie daraufhin zurück, ist hier nichts mehr zu trennen, und es dreht
 * sich nicht im Kreis. `nur`: Es geht um die Verbindung zu dieser Adresse, mit
 * `schluessel` um genau diese. Steht inzwischen eine andere da, bleibt sie.
 */
export function trennen(app: VerbundApp, mit?: Treffer | null, nur?: Welche): Promise<void> {
	const lauf = loesen(app, mit, nur);
	// Wer sich danach neu anmeldet, wartet, bis die andere App davon weiß. Sonst träfe es dort die neue Verbindung.
	if (ist_partner(app)) for (const m of [reihe, trennt]) m.set(app, Promise.allSettled([m.get(app), lauf]));
	return lauf;
}

async function loesen(app: VerbundApp, mit?: Treffer | null, nur?: Welche) {
	const von_dort = mit?.fuer === app;
	// Ist der Schlüssel schon abgelöst, galt das Trennen der Verbindung davor.
	const alt = await wegnehmen(app, async (tx) => {
		if (von_dort && !(await schluessel_da(mit.id, tx))) return false;
		const da = nur && (await DIENSTE[app].lesen(tx));
		return !nur || (da?.url === nur.url && (!nur.schluessel || da.schluessel === nur.schluessel));
	});
	if (!alt) return;
	console.log(`Pleje: Verbindung zu ${DIENSTE[app].name} getrennt.`);
	// Hat Vink getrennt, gilt der Schlüssel dort schon nicht mehr.
	if (app === 'vink') await alarme_zuruecknehmen(!von_dort && (await vink_meldet()) ? alt : null);
	if (ist_partner(app) && !von_dort) await absagen(app, alt);
}

/**
 * Nach dem Start und einmal am Tag: Ist Styr oder Vink verbunden, kennt uns
 * aber noch nicht (ältere Fassung, war gerade aus), einmal nachholen. Dazu
 * liegen gebliebene Schlüssel aufräumen.
 */
export async function verbund_nachholen() {
	await verbund_schluessel_aufraeumen();
	for (const app of ['styr', 'vink'] as const) {
		const dienst = DIENSTE[app];
		const zeile = await dienst.zeile();
		if (!(await dienst.bereit()) || zeile?.gegenseitig || zeile?.nachholen === false) continue;
		const r = await anmelden_bei(app);
		console.log(r.gegenseitig ? `Pleje: ${dienst.name} kennt Pleje jetzt auch.` : `Pleje: ${dienst.name} kennt Pleje noch nicht (${r.grund})`);
	}
}
