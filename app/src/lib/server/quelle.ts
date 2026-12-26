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
import { ha, ha_batterien, ha_stand_am, ha_termine, ha_vorhersage, ha_wetter_entity, ha_zahlen, ha_zustaende, termine_ordnen } from './ha';
import { gemerkt } from './abruf';
import { FEHLT_NOCH_MS, gemerkte_staende, staende_merken } from './batterie_stand';
import { stumme_geraete, vm_bereit, vm_wert, zaehler_am } from './vm';
import { einstellung_lesen } from './einstellung';
import { heute, plus, tage_zwischen, type Termin, type Wettertag } from '#lib/faellig';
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
	/** Seit wann HA diesen Stand meldet (letzte Änderung). Älter als der Wechsel = alter Stand. */
	stand_seit: string | null;
	/** Meldet das Gerät gerade keinen Stand: der letzte, den Pleje kennt, und wann (ISO). */
	zuletzt?: { stand: number; am: string } | null;
	/** Wann der Stand zuletzt nicht knapp war (ISO), so weit Pleje das weiß. */
	hoch_am?: string | null;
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
 * deshalb zählt der gemerkte Wert dann mit.
 */
export async function zaehlerstaende(anfragen: { entity: string; richtung: string | null; gemerkt?: Gemerkt }[]): Promise<{ wert: number | null; vollstaendig: boolean }[]> {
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
			if (alle.some(fehlt)) return { wert: null, vollstaendig: false };
			const vollstaendig = !alle.some(schweigt);
			const gemerkt = noch_gueltig(a.gemerkt);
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

/** Was zuletzt in einem Kalender stand. Antwortet er kurz nicht, gilt es weiter, wie bei den Zählern. */
const zuletzt_im_kalender = new Map<string, { am: number; termine: Termin[] }>();
/** Für Tests. */
export const kalender_vergessen = () => zuletzt_im_kalender.clear();

/** Termine je Kalender, alle halbe Stunde neu. Fehlt einer, weiß Pleje ihn gerade nicht. */
export async function kalender_termine(entities: string[]): Promise<Map<string, Termin[]>> {
	const gesucht = [...new Set(entities)];
	if (!gesucht.length) return new Map();
	if (PROBEDATEN) return new Map(gesucht.map((e) => [e, probe_termine()]));
	if (!(await ha.bereit())) return new Map();
	const m = new Map<string, Termin[]>();
	await Promise.all(
		gesucht.map(async (e) => {
			const termine = await fehlerfrei(`Kalender ${e}`, () => gemerkt(`ha:termine:${e}`, async () => termine_ordnen(await ha_termine(e)), 30 * 60_000), null);
			if (termine) {
				zuletzt_im_kalender.set(e, { am: Date.now(), termine });
				m.set(e, termine);
				return;
			}
			const alt = zuletzt_im_kalender.get(e);
			if (!alt || Date.now() - alt.am >= WERT_GILT_TAGE * 86_400_000) return;
			// Gibt es ihn in Home Assistant gar nicht mehr, muss jemand etwas ändern.
			const zustaende = await fehlerfrei('HA', ha_zustaende, null);
			if (!zustaende || zustaende.has(e)) m.set(e, alt.termine);
		})
	);
	return m;
}

/** Kalendertag in Berlin: Battery Notes speichert UTC, ein Wechsel um 0:30 gehört zum neuen Tag. */
const tag = (s: string | null) => {
	if (!s) return null;
	const d = new Date(s);
	return Number.isNaN(d.getTime()) ? null : heute(d);
};

/**
 * Batterien aus Battery Notes, „still“ aus den vmalert-Alarmen für stumme
 * Geräte. Was Pleje von einem Gerät noch weiß, das gerade nichts meldet
 * (batterie_stand.ts), steht in `zuletzt`.
 */
export async function batterien(): Promise<{ ok: boolean; liste: Batterie[] }> {
	if (PROBEDATEN) return { ok: true, liste: PROBE_BATTERIEN };
	if (!(await ha.bereit())) return { ok: false, liste: [] };
	try {
		const [roh, stumm, gemerkte] = await Promise.all([
			ha_batterien(),
			fehlerfrei('vmalert', stumme_geraete, new Map<string, string>()),
			gemerkte_staende()
		]);
		const zuletzt = new Map(gemerkte.map((g) => [g.haGeraetId, g]));
		const liste = roh.map((b): Batterie => {
				// Ein leerer Zustand ist keine Null, sonst gälte die Batterie als leer.
				const zahl = b.stand === '' ? NaN : Number(b.stand);
				const weg = b.stand === 'unavailable';
				const z = Number.isNaN(zahl) ? zuletzt.get(b.id) : undefined;
				return {
					id: b.id,
					name: (b.name ?? b.entity).replace(/ Batter(?:ie|y)\+$/, ''),
					bereich: null,
					stand: Number.isNaN(zahl) ? null : Math.round(zahl),
					zelltyp: b.typ,
					anzahl: b.anzahl,
					gewechselt_am: tag(b.ersetzt),
					still_seit: stumm.get(b.name ?? '') ?? (weg ? b.seit : null),
					stand_seit: b.seit,
					entity: b.entity,
					zuletzt: z ? { stand: z.stand, am: z.am.toISOString() } : null,
					hoch_am: zuletzt.get(b.id)?.hochAm?.toISOString() ?? null
				};
			});
		await staende_merken(liste, zuletzt);
		const da = new Set(liste.map((b) => b.id));
		for (const g of gemerkte) {
			if (da.has(g.haGeraetId) || Date.now() - g.gesehenAm.getTime() > FEHLT_NOCH_MS) continue;
			liste.push({
				id: g.haGeraetId,
				name: g.name,
				bereich: null,
				stand: null,
				zelltyp: g.zelltyp,
				anzahl: g.anzahl,
				gewechselt_am: null,
				still_seit: g.gesehenAm.toISOString(),
				entity: null,
				stand_seit: null,
				zuletzt: { stand: g.stand, am: g.am.toISOString() }
			});
		}
		return { ok: true, liste };
	} catch (e) {
		console.warn('Pleje: Batterien aus HA nicht lesbar:', grund(e));
		return { ok: false, liste: [] };
	}
}
