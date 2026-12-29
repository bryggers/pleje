/**
 * Woher Pleje Zählerstände, Läufe, Termine und Batterien bekommt. Die Seiten
 * kennen nur diese Funktionen; ohne Quelle liefern sie „unbekannt“
 * statt eines Fehlers, und die Aufgaben stehen dann mit „kein Wert“ da.
 *
 * Schreibweise im Feld `entity` einer Aufgabe:
 * - `sensor.x` – Zustand in HA (`on`/`off` als 1/0).
 * - `sensor.a, sensor.b` – mehrere; zählt der kleinste (Richtung `ab`)
 *   bzw. der größte (`auf`), etwa vier Druckerpatronen.
 * - `vm:<Abfrage>` – Wert aus VictoriaMetrics, etwa der USV-Tauschflag.
 *   Bei Läufen steht `$DAUER` für die Zeit seit dem letzten Erledigen
 *   (`sum_over_time(...[$DAUER:5m])`).
 *
 * Läufe aus einem HA-Zähler (`sensor.*_zyklusanzahl`): heutiger Stand
 * minus Stand beim letzten Erledigen. Den merkt sich Pleje selbst
 * (`erledigt.zaehler_stand`); fehlt er, etwa bei alten Einträgen, kommt er
 * aus VictoriaMetrics, wenn es angebunden ist (`VM_URL`).
 *
 * Schweigt ein Zähler (Home Assistant startet neu, die Waschmaschine ist
 * aus), gilt der letzte Wert weiter, den staende.ts gemerkt hat, höchstens
 * `WERT_GILT_TAGE`. Eine Entity, die es in HA gar nicht mehr gibt, ist
 * dagegen gleich „kein Wert“: Da muss jemand etwas ändern.
 *
 * Mit `PROBEDATEN=1` kommt alles aus lib/server/probedaten.ts.
 */
import { PROBEDATEN } from '$app/env/private';
import { PROBE_BATTERIEN, PROBE_LAEUFE, PROBE_ZAEHLER, probe_termine } from './probedaten';
import { ha, ha_batterien, type HaBatterie, ha_stand_am, ha_vorhersage, ha_wetter_entity, ha_zahlen } from './ha';
import { kalender_aus_ha, type Kalender } from './kalender_stand';
import { gemerkt } from './abruf';
import { BALD_AB, FEHLT_NOCH_MS, gemerkte_staende, staende_merken } from './batterie_stand';
import type { BatterieStand } from './db/schema';
import { stumme_geraete, vm_bereit, vm_wert, zaehler_am } from './vm';
import { einstellung_lesen, einstellung_setzen } from './einstellung';
import { ha_geraete } from './ha_register';
import { batterien_aus_geraeten, ohne_bekannte, type GeraetBatterie } from '#lib/ha_batterien';
import { heute, plus, tage_zwischen, type Wettertag } from '#lib/faellig';
import { geaendert } from './ereignisse';
import { grund } from './log';

export type Batterie = {
	/** device_id in HA. */
	id: string;
	name: string;
	bereich: string | null;
	/** Stand in Prozent, null = unbekannt. */
	stand: number | null;
	zelltyp: string | null;
	anzahl: number | null;
	/** Letzter Wechsel laut Battery Notes (JJJJ-MM-TT). */
	gewechselt_am: string | null;
	/** Ohne Lebenszeichen seit (ISO), null = meldet sich. */
	still_seit: string | null;
	/** Battery-Notes-Entity, für den Rückweg nach HA. */
	entity: string | null;
	/** Die Entity, aus der Battery Notes liest. */
	liest_aus?: string | null;
	/** Seit wann HA diesen Stand meldet (letzte Änderung). Älter als der Wechsel = alter Stand. */
	stand_seit: string | null;
	/** Meldet das Gerät gerade keinen Stand: der letzte, den Pleje kennt, und wann (ISO). */
	zuletzt?: { stand: number; am: string } | null;
	/** Wann der Stand zuletzt nicht knapp war (ISO), so weit Pleje das weiß. */
	hoch_am?: string | null;
	/** Kommt von einem Sensor in Home Assistant, Battery Notes führt sie nicht. */
	sensor?: boolean;
	/** Der nennt keinen Stand in Prozent, nur ob sie leer ist. `meldet` ist leer, solange er schweigt. */
	an_aus?: boolean;
	meldet?: 'leer' | 'gut' | null;
	/** Andere Kennungen derselben Batterie, etwa aus der Zeit vor Battery Notes. Daran hängt vielleicht der letzte Wechsel. */
	auch?: string[];
	/** Schweigt, seit Pleje sie kennt: Vielleicht liegt sie längst in der Kiste mit der Weihnachtsdeko. */
	nie_gesehen?: boolean;
};

/**
 * Fällt ein Zähler auf 0, war es ein Austausch oder nur ein Aussetzer, etwa
 * beim Neustart einer Integration. Das weiß erst der nächste Blick: Beim
 * ersten gilt noch der gemerkte Wert (staende.ts, material.ts).
 */
const auf_null = new Set<string>();
export const aus_heiterem_himmel = (vorher: number | null, wert: number | null): vorher is number => wert === 0 && vorher !== null && vorher > 5;
export function kurz_auf_null(wer: string, vorher: number | null, wert: number): boolean {
	const erstes_mal = aus_heiterem_himmel(vorher, wert) && !auf_null.has(wer);
	if (erstes_mal) auf_null.add(wer);
	else auf_null.delete(wer);
	return erstes_mal;
}

const teile = (e: string) => e.split(',').map((x) => x.trim()).filter(Boolean);

/** So lange gilt ein gemerkter Wert, wenn der Zähler schweigt. */
export const WERT_GILT_TAGE = 14;

/** Was Pleje vom Zähler einer Aufgabe zuletzt wusste (Spalten `letzter_wert`, `letzter_wert_am`). */
export type Gemerkt = { letzterWert: number | null; letzterWertAm: Date | null };

const noch_gueltig = (g: Gemerkt | undefined): number | null =>
	g && g.letzterWert !== null && g.letzterWertAm !== null && Date.now() - g.letzterWertAm.getTime() < WERT_GILT_TAGE * 86_400_000 ? g.letzterWert : null;

async function fehlerfrei<T>(was: string, f: () => Promise<T>, sonst: T): Promise<T> {
	try {
		return await f();
	} catch (e) {
		console.warn(`Pleje: ${was} nicht erreichbar:`, grund(e));
		return sonst;
	}
}

/**
 * Werte aus HA und ob der gemerkte einspringen darf: wenn HA verbunden ist,
 * aber nicht antwortet, oder die Entity da ist, aber gerade nichts meldet.
 */
async function aus_ha(entities: string[]): Promise<{ werte: Map<string, number | null>; schweigt: (entity: string) => boolean; fehlt: (entity: string) => boolean }> {
	if (!(await ha.bereit())) return { werte: new Map(), schweigt: () => false, fehlt: () => false };
	const werte = await fehlerfrei('HA', () => ha_zahlen(entities), null);
	return { werte: werte ?? new Map(), schweigt: (e) => werte === null || werte.get(e) === null, fehlt: (e) => werte !== null && !werte.has(e) };
}

/**
 * Zählerstände, in der Reihenfolge der Anfragen. Ohne `gemerkt` gibt es nur,
 * was HA gerade meldet. `vollstaendig` heißt: Von mehreren Entities schweigt
 * keine. Sonst wäre gerade die leere Patrone die, die im Ergebnis fehlt;
 * deshalb zählt der gemerkte Wert dann mit. `fehlt`: Es gibt sie nicht mehr.
 */
export async function zaehlerstaende(anfragen: { entity: string; richtung: string | null; einheit?: string | null; gemerkt?: Gemerkt }[]): Promise<{ wert: number | null; vollstaendig: boolean; fehlt?: true }[]> {
	const einer = (werte: (number | null | undefined)[], richtung: string | null) => {
		const da = werte.filter((w): w is number => typeof w === 'number');
		return da.length ? (richtung === 'auf' ? Math.max(...da) : Math.min(...da)) : null;
	};
	if (PROBEDATEN) return anfragen.map((a) => ({ wert: einer(teile(a.entity).map((e) => PROBE_ZAEHLER[e]), a.richtung), vollstaendig: true }));
	const { werte, schweigt, fehlt } = await aus_ha(anfragen.filter((a) => !a.entity.startsWith('vm:')).flatMap((a) => teile(a.entity)));
	return Promise.all(
		anfragen.map(async (a) => {
			if (a.entity.startsWith('vm:')) return { wert: await fehlerfrei('VictoriaMetrics', () => vm_wert(a.entity.slice(3)), null), vollstaendig: true };
			const alle = teile(a.entity);
			// Eine von mehreren gibt es nicht mehr: Der Wert der anderen verdeckte das.
			if (alle.some(fehlt)) return { wert: null, vollstaendig: false, fehlt: true as const };
			const vollstaendig = !alle.some(schweigt);
			const stand = noch_gueltig(a.gemerkt);
			// „Noch 4 Tage“ werden weniger, auch wenn das Gerät oder ganz Home Assistant schweigt.
			const gemerkt = stand !== null && a.einheit === 'Tage' && a.richtung !== 'auf' ? stand - tage_zwischen(heute(a.gemerkt!.letzterWertAm!), heute()) : stand;
			const wert = einer([...alle.map((e) => werte.get(e)), vollstaendig ? null : gemerkt], a.richtung);
			// Plötzlich 0: Bis staende.ts die 0 übernimmt, gilt noch der gemerkte Wert.
			return { wert: aus_heiterem_himmel(gemerkt, wert) ? gemerkt : wert, vollstaendig };
		})
	);
}

/**
 * Läufe (bzw. Stunden) seit einem Tag, in der Reihenfolge der Anfragen.
 * `seit` ist der Tag des letzten Erledigens, sonst der Bezugstag der
 * Aufgabe. `stand` ist der Zählerstand beim letzten Erledigen, `basis` der
 * beim Anlegen.
 */
export async function laeufe_seit(
	anfragen: { entity: string; seit: string; stand?: number | null; basis?: number | null; gemerkt?: Gemerkt }[]
): Promise<(number | null)[]> {
	if (PROBEDATEN) return anfragen.map((a) => PROBE_LAEUFE[a.entity] ?? null);
	const { werte, schweigt } = await aus_ha(anfragen.filter((a) => !a.entity.startsWith('vm:')).map((a) => a.entity));
	return Promise.all(
		anfragen.map(async (a) => {
			if (a.entity.startsWith('vm:')) {
				const sekunden = Math.max(3600, tage_zwischen(a.seit, heute()) * 86400);
				const abfrage = a.entity.slice(3).replaceAll('$DAUER', `${sekunden}s`);
				return fehlerfrei('VictoriaMetrics', () => vm_wert(abfrage), null);
			}
			const gerade = werte.get(a.entity) ?? (schweigt(a.entity) ? noch_gueltig(a.gemerkt) : null);
			const gemerkt = noch_gueltig(a.gemerkt);
			const nun = aus_heiterem_himmel(gemerkt, gerade) ? gemerkt : gerade;
			const damals = a.stand ?? (vm_bereit() ? await fehlerfrei('VictoriaMetrics', () => zaehler_am(a.entity, a.seit), null) : null) ?? a.basis ?? null;
			if (nun === null || damals === null) return null;
			// Zähler zurückgesetzt (neue Maschine, neue Integration): ab null zählen. Ein, zwei Läufe zurück sind nur der alte Stand nach einem Absturz von Home Assistant.
			return nun >= damals ? nun - damals : damals - nun <= 2 ? 0 : nun;
		})
	);
}

/** Zählerstand einer Entity am Ende eines Tages, für ein Erledigen an diesem Tag. */
export async function zaehlerstand_am(entity: string, tag: string): Promise<number | null> {
	if (PROBEDATEN || entity.startsWith('vm:') || !(await ha.bereit())) return null;
	const jetzt = () => fehlerfrei('HA', async () => (await ha_zahlen([entity])).get(entity) ?? null, null);
	if (tag >= heute()) return jetzt();
	const damals = vm_bereit() ? await fehlerfrei('VictoriaMetrics', () => zaehler_am(entity, tag), null) : null;
	// Weiter zurück als der Verlauf reicht: lieber ab heute zählen als gar nicht.
	return damals ?? (await fehlerfrei('HA', () => ha_stand_am(entity, tag), null)) ?? (await jetzt());
}

/** Der Sensor von Forecast.Solar, solange in den Einstellungen kein anderer steht. */
export const PV_STANDARD = 'sensor.energy_production_today';

/** Heutige PV-Prognose in kWh, null = unbekannt. */
export async function pv_heute(): Promise<number | null> {
	const e = (await einstellung_lesen('pv_entity')) || PV_STANDARD;
	if (PROBEDATEN) return PROBE_ZAEHLER[e] ?? null;
	if (!(await ha.bereit())) return null;
	return fehlerfrei('HA', async () => (await ha_zahlen([e])).get(e) ?? null, null);
}

/** Tagesvorhersage einer weather-Entity aus HA, leer = unbekannt. */
export async function wetter_tage(): Promise<Wettertag[]> {
	if (PROBEDATEN) {
		// Drei Tage nass und mild, dann eine Frostnacht.
		return [0, 1, 2, 3, 4, 5, 6].map((i) => ({ tag: plus(heute(), i, 'tage'), min: i === 3 ? -2 : 4, regen: i < 2 ? 3 : 0 }));
	}
	if (!(await ha.bereit())) return [];
	return fehlerfrei(
		'HA',
		() =>
			gemerkt(
				'ha:wetter',
				async () =>
					(await ha_vorhersage((await einstellung_lesen('wetter_entity')) || (await ha_wetter_entity())))
						.filter((t) => typeof t.templow === 'number')
						.map((t) => ({ tag: heute(new Date(t.datetime)), min: t.templow!, regen: t.precipitation ?? 0 })),
				30 * 60_000
			),
		[]
	);
}

/** Je Kalender die Termine, auch vergangene (kalender_stand.ts). Fehlt einer, weiß Pleje ihn gerade nicht. */
export const kalender_termine = async (entities: string[]): Promise<Map<string, Kalender>> =>
	PROBEDATEN ? new Map(entities.map((e) => [e, { ab: plus(heute(), -1, 'tage'), termine: probe_termine() }])) : kalender_aus_ha(entities);

/** Kalendertag in Berlin: Battery Notes speichert UTC, ein Wechsel um 0:30 gehört zum neuen Tag. */
const tag = (s: string | null) => {
	if (!s) return null;
	const d = new Date(s);
	return Number.isNaN(d.getTime()) ? null : heute(d);
};

/** Was jemand auf der Seite ausgeblendet hat, etwa einen Akku, den Pleje für eine Batterie hält. */
async function batterien_weg(): Promise<string[]> {
	try {
		const l: unknown = JSON.parse((await einstellung_lesen('batterien_weg')) ?? '[]');
		return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : [];
	} catch {
		return [];
	}
}

/** Lesen und Schreiben am Stück: Zwei schnelle Wischer überschrieben sich sonst. */
let weg_reihe: Promise<unknown> = Promise.resolve();

/** Aus der Liste nehmen oder zurückholen, ohne `id` alle auf einmal. */
export function batterie_ausblenden(id: string | null, weg: boolean): Promise<void> {
	const p = weg_reihe.then(async () => {
		const ohne = id === null ? [] : (await batterien_weg()).filter((x) => x !== id);
		const neu = weg && id !== null ? [...ohne, id] : ohne;
		await einstellung_setzen('batterien_weg', neu.length ? JSON.stringify(neu) : null);
		geaendert('batterien');
	});
	weg_reihe = p.catch(() => undefined);
	return p;
}

/** Unter welchen Kennungen eine Batterie stand oder steht. Ihr letzter Stand, ein Wechsel oder dass sie ausgeblendet ist, kann an jeder hängen. */
export const kennungen = (b: Pick<Batterie, 'id' | 'auch'>) => [b.id, ...(b.auch ?? [])];

type Roh = HaBatterie & Pick<Batterie, 'meldet' | 'an_aus' | 'sensor' | 'auch'> & { raum?: string | null };

const ohne_zusatz = (name: string) => name.replace(/ Batter(?:ie|y)\+$/, '');
const einzig = <T>(l: T[]) => (l.length === 1 ? l[0] : undefined);

/**
 * Schweigt ein Gerät, lässt Home Assistant bei Battery Notes alles bis auf den
 * Namen weg, auch die Kennung. Gerade dann kommt es auf sie an: An ihr hängt,
 * was die Batterie zuletzt gemeldet hat. Die Geräteliste weiß sie noch, sonst
 * hat Pleje sie sich zur Entity gemerkt, und im Zweifel hilft der Name.
 */
function mit_kennung(notes: HaBatterie[], gemerkte: BatterieStand[], erkannt: GeraetBatterie[] = []): Roh[] {
	const vergeben = new Set(notes.map((n) => n.id));
	const juengste = gemerkte.toSorted((a, b) => b.am.getTime() - a.am.getTime());
	const heisst = (n: HaBatterie) => ohne_zusatz(n.name ?? '');
	/** Zwei „Fenster“ hielte Pleje sonst für eins: Der Name gilt nur, wenn hier wie dort genau eins so heißt. */
	const dem_namen_nach = (n: HaBatterie) =>
		notes.filter((x) => heisst(x) === heisst(n)).length > 1 ? undefined : einzig(juengste.filter((x) => x.quelle === null && x.entity === null && x.name === heisst(n) && !vergeben.has(x.haGeraetId)));
	return notes.map((n) => {
		// So hieß sie, wenn niemand wusste, welches Gerät es ist. Auch darunter kann ein Wechsel stehen.
		const auch = [`entity:${n.entity}`];
		if (n.id !== auch[0]) return { ...n, auch: n.quelle ? [...auch, `entity:${n.quelle}`] : auch };
		const s = einzig(erkannt.filter((x) => x.notes.includes(n.entity)));
		if (s) return { ...n, id: s.id, auch: [...s.auch, ...auch] };
		const g = juengste.find((x) => x.entity === n.entity) ?? dem_namen_nach(n);
		return g ? { ...n, id: g.haGeraetId, name: g.name, quelle: g.liestAus, auch: g.liestAus ? [...auch, `entity:${g.liestAus}`] : auch } : { ...n, auch };
	});
}

/**
 * Battery Notes und die Batteriesensoren von Home Assistant zusammen. Wer
 * Battery Notes hatte, bevor Pleje dazukam, hat dort ausgesucht, was zählt:
 * Dann bleibt es dabei, bis jemand es umstellt. Hat Pleje ohne angefangen,
 * kommt Battery Notes später nur dazu, und nichts verschwindet. Was zuerst da
 * war, merkt sich Pleje: Sonst stellte ein kurz abgeschaltetes Battery Notes
 * den ganzen Haushalt um. Solange es fehlt, gelten die Sensoren. Für Haushalte
 * aus der Zeit davor steht es schon da (Migration 0023).
 */
async function roh_batterien(gemerkte: BatterieStand[]): Promise<{ liste: Roh[]; sensoren: 'mit' | 'ohne' | 'unbekannt' }> {
	const eingerichtet = await ha_batterien();
	const notes = eingerichtet.filter((n) => !n.verwaist);
	const alle = await einstellung_lesen('batterien_alle');
	if (notes.length && alle !== 'an') {
		if (alle === null) await einstellung_setzen('batterien_alle', 'aus');
		// Auch, was Battery Notes nicht mehr findet: Es steht dann als verstummt da. Sonst sagen die Sensoren selbst, was es gibt.
		return { liste: mit_kennung(eingerichtet, gemerkte), sensoren: 'ohne' };
	}
	// Antwortet nur die Geräteliste nicht, ist Home Assistant trotzdem erreichbar (der Grund steht im Log, ha_register.ts).
	const erkannt = await ha_geraete().then(batterien_aus_geraeten, () => null);
	if (!erkannt) return { liste: mit_kennung(notes, gemerkte), sensoren: 'unbekannt' };
	const bekannt = mit_kennung(notes, gemerkte, erkannt);
	const sensoren = ohne_bekannte(erkannt, bekannt);
	if (alle === null && sensoren.length && !eingerichtet.length) await einstellung_setzen('batterien_alle', 'an');
	return { liste: [...bekannt, ...sensoren.map((b) => ({ ...b, ersetzt: null, quelle: null, sensor: true }))], sensoren: 'mit' };
}

export async function batterien_alle_setzen(an: boolean) {
	await einstellung_setzen('batterien_alle', an ? 'an' : 'aus');
	geaendert('batterien');
}

/** Für die Einstellungen: ob Battery Notes läuft, ob Pleje auch die übrigen zeigt und wie viele das sind. */
export async function batterien_auswahl(): Promise<{ battery_notes: boolean; alle: boolean; uebrige: number }> {
	const notes = (await ha_batterien()).filter((n) => !n.verwaist);
	const uebrige = await fehlerfrei('HA', async () => ohne_bekannte(batterien_aus_geraeten(await ha_geraete('geduldig')), notes).length, 0);
	return { battery_notes: notes.length > 0, alle: !notes.length || (await einstellung_lesen('batterien_alle')) === 'an', uebrige };
}

/**
 * Alle Batterien aus Home Assistant, „still“ aus den vmalert-Alarmen für stumme
 * Geräte. Was Pleje von einem Gerät noch weiß, das gerade nichts meldet
 * (batterie_stand.ts), steht in `zuletzt`.
 */
export async function batterien(): Promise<{ ok: boolean; liste: Batterie[]; /** So viele hat jemand ausgeblendet. */ ausgeblendet: number; /** Home Assistant nennt seine Geräte gerade nicht: Dass hier etwas fehlt, heißt nichts. */ unklar?: true }> {
	if (PROBEDATEN) {
		const weg = await batterien_weg();
		const liste = PROBE_BATTERIEN.filter((b) => !weg.includes(b.id));
		return { ok: true, liste, ausgeblendet: PROBE_BATTERIEN.length - liste.length };
	}
	if (!(await ha.bereit())) return { ok: false, liste: [], ausgeblendet: 0 };
	try {
		const gemerkte = await gemerkte_staende();
		const [gelesen, stumm, weg] = await Promise.all([
			roh_batterien(gemerkte),
			fehlerfrei('vmalert', stumme_geraete, new Map<string, string>()),
			batterien_weg()
		]);
		const roh = gelesen.liste.filter((b) => !kennungen(b).some((id) => weg.includes(id)));
		const nach_id = new Map(gemerkte.map((g) => [g.haGeraetId, g]));
		/** Unter ihrer Kennung, sonst unter einer früheren. */
		const gemerkt_von = (b: Roh) => kennungen(b).map((id) => nach_id.get(id)).find((g) => g !== undefined);
		const liste = roh.map((b): Batterie => {
				// Ein leerer Zustand ist keine Null, sonst gälte die Batterie als leer.
				const zahl = b.stand === '' ? NaN : Number(b.stand);
				const still = b.stand === 'unavailable';
				const g = gemerkt_von(b);
				const schweigt = b.an_aus ? !b.meldet : Number.isNaN(zahl);
				const z = schweigt ? g : undefined;
				return {
					id: b.id,
					name: ohne_zusatz(b.name ?? b.entity),
					bereich: b.raum ?? null,
					stand: Number.isNaN(zahl) ? null : Math.round(zahl),
					sensor: b.sensor ?? false,
					an_aus: b.an_aus ?? false,
					meldet: b.meldet ?? null,
					auch: b.auch ?? [],
					nie_gesehen: (b.sensor ?? false) && schweigt && !g,
					// Nennt sie gerade niemand, weil Battery Notes neu lädt oder das Gerät schweigt, gilt die gemerkte.
					zelltyp: b.typ ?? (b.sensor || still ? (g?.zelltyp ?? null) : null),
					anzahl: b.anzahl ?? (!b.typ && (b.sensor || still) ? (g?.anzahl ?? null) : null),
					gewechselt_am: tag(b.ersetzt),
					still_seit: stumm.get(b.name ?? '') ?? (still ? b.seit : null),
					stand_seit: b.seit,
					entity: b.entity,
					liest_aus: b.quelle,
					zuletzt: z ? { stand: z.stand, am: z.am.toISOString() } : null,
					hoch_am: g?.hochAm?.toISOString() ?? null
				};
			});
		await staende_merken(liste, nach_id, gelesen.liste.map((b) => b.id));
		const da = new Set([...weg, ...gelesen.liste.flatMap(kennungen)]);
		const unklar = gelesen.sensoren === 'unbekannt';
		const letzter_blick = Math.max(...gemerkte.filter((g) => g.quelle !== null).map((g) => g.gesehenAm.getTime()));
		for (const g of gemerkte) {
			const sensor = g.quelle !== null;
			// Fehlt sie nur, weil Home Assistant seine Geräte gerade nicht nennt, gilt weiter, was sie zuletzt gesagt hat, wie lange das auch dauert.
			const gilt = sensor && unklar;
			if (da.has(g.haGeraetId) || (gilt ? letzter_blick : Date.now()) - g.gesehenAm.getTime() > FEHLT_NOCH_MS) continue;
			// Mit Absicht nicht dabei.
			if (sensor && gelesen.sensoren === 'ohne') continue;
			const an_aus = g.quelle === 'meldung';
			// Ein knapper Stand steht nur in `zuletzt`: Ist sie seitdem gewechselt, zählt er nicht mehr (pflege.ts).
			const gut = gilt && g.stand > BALD_AB;
			liste.push({
				id: g.haGeraetId,
				name: g.name,
				bereich: null,
				stand: gut && !an_aus ? g.stand : null,
				zelltyp: g.zelltyp,
				anzahl: g.anzahl,
				gewechselt_am: null,
				still_seit: gilt ? null : g.gesehenAm.toISOString(),
				entity: null,
				stand_seit: null,
				sensor,
				an_aus,
				meldet: gut && an_aus ? 'gut' : null,
				zuletzt: { stand: g.stand, am: g.am.toISOString() }
			});
		}
		return { ok: true, liste, ausgeblendet: gelesen.liste.length - roh.length, ...(unklar ? { unklar } : {}) };
	} catch (e) {
		console.warn('Pleje: Batterien aus HA nicht lesbar:', grund(e));
		return { ok: false, liste: [], ausgeblendet: 0 };
	}
}
