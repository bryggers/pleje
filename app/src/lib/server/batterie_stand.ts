/**
 * Was die Batteriegeräte zuletzt gemeldet haben (Tabelle `batterie_stand`).
 * Gerade die leere Batterie meldet sich irgendwann nicht mehr; ohne dieses
 * Gedächtnis gälte sie von da an als „unbekannt“ statt als leer. In der
 * Datenbank, damit es auch einen Neustart von Pleje übersteht.
 */
import { inArray, lt, sql } from 'drizzle-orm';
import { db } from './db';
import { batterieStand, type BatterieStand } from './db/schema';

/** Unter diesem Stand gilt eine Batterie als leer bzw. bald leer. */
export const LEER_AB = 10;
export const BALD_AB = 25;

type Gemeldet = { id: string; name: string; zelltyp: string | null; anzahl: number | null; stand: number | null; entity?: string | null; liest_aus?: string | null; sensor?: boolean; an_aus?: boolean; meldet?: 'leer' | 'gut' | null };

const MINUTE = 60_000;
/** Wann sich ein Gerät zuletzt meldete, muss auf den Tag stimmen: Danach entscheidet sich, ob ein Wechsel später kam. */
const AUFFRISCHEN_MS = 6 * 60 * MINUTE;
/** So lange steht ein Gerät noch da, das in Home Assistant auf einmal fehlt (Battery Notes lädt gerade neu). */
export const FEHLT_NOCH_MS = 60 * MINUTE;

export const gemerkte_staende = () => db.select().from(batterieStand);

/** Schreibt nur, was sich geändert hat, und dass ein Gerät noch da ist höchstens alle zwanzig Minuten. */
export async function staende_merken(liste: Gemeldet[], gemerkt: Map<string, BatterieStand>, /** Alles, was es gibt, auch Ausgeblendetes. */ alle = liste.map((b) => b.id), jetzt = new Date()) {
	for (const b of liste) {
		const stand = b.meldet ? (b.meldet === 'leer' ? 0 : 100) : b.stand;
		if (stand === null) continue;
		const quelle = b.sensor ? (b.an_aus ? 'meldung' : 'sensor') : null;
		const a = gemerkt.get(b.id);
		// Springt für Battery Notes gerade der Sensor ein, kommt es unter derselben Entity zurück.
		const entity = (b.sensor ? a?.entity : b.entity) ?? null;
		const liestAus = (b.sensor || !b.liest_aus ? a?.liestAus : b.liest_aus) ?? null;
		if (a && a.stand === stand && a.name === b.name && a.zelltyp === b.zelltyp && a.anzahl === b.anzahl && a.quelle === quelle && a.entity === entity && a.liestAus === liestAus && jetzt.getTime() - a.am.getTime() < AUFFRISCHEN_MS) continue;
		const werte = { name: b.name, zelltyp: b.zelltyp, anzahl: b.anzahl, quelle, entity, liestAus, stand, am: jetzt, gesehenAm: jetzt, ...(stand > BALD_AB ? { hochAm: jetzt } : {}) };
		await db.insert(batterieStand).values({ haGeraetId: b.id, ...werte }).onConflictDoUpdate({ target: batterieStand.haGeraetId, set: werte });
	}
	const da = alle.filter((id) => (gemerkt.get(id)?.gesehenAm.getTime() ?? Infinity) < jetzt.getTime() - 20 * MINUTE);
	if (da.length) await db.update(batterieStand).set({ gesehenAm: jetzt }).where(inArray(batterieStand.haGeraetId, da));
	// Seit einem halben Jahr nicht mehr gesehen: gibt es wohl nicht mehr.
	if (liste.length && [...gemerkt.values()].some((g) => g.gesehenAm.getTime() < jetzt.getTime() - 180 * 24 * 60 * MINUTE)) {
		await db.delete(batterieStand).where(lt(batterieStand.gesehenAm, sql`now() - interval '180 days'`));
	}
}
