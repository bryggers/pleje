/**
 * Zählerstände aus Home Assistant, alle fünf Minuten (hooks.server.ts).
 * Pleje merkt sich je Aufgabe den letzten Wert. Damit geht dreierlei ohne
 * eine Datenbank für Zeitreihen:
 *
 * - Läufe zählen ab dem Stand, den der Zähler beim Anlegen hatte
 *   (`zaehler_basis`), später ab dem Stand beim Erledigen.
 * - Springt ein Zähler zurück, war jemand dran (erkennen.ts). Was zwischen
 *   zwei Blicken passiert, fällt am nächsten Wert auf, auch nach einem
 *   Neustart.
 * - Verstummt ein Gerät, gilt weiter, was es zuletzt gesagt hat (quelle.ts).
 */
import { and, eq, gte, inArray, isNotNull, lte } from 'drizzle-orm';
import { PROBEDATEN } from '$app/env/private';
import { db } from './db';
import { aufgabe, erledigt, geraet } from './db/schema';
import { erkennbar, sprung_tage, spruenge_eintragen } from './erkennen';
import { kurz_auf_null, zaehlerstaende } from './quelle';
import { vm_bereit } from './vm';
import { MELDUNG } from '#lib/faellig';

/** Weniger ist nur geschwankt, wie beim Sprung (erkennen.ts). Eine Meldung kennt nur 0 und 1. */
const bewegt = (einheit: string | null) => (einheit === MELDUNG ? 1 : 5);

export async function staende_nachziehen(jetzt = new Date()): Promise<number> {
	if (PROBEDATEN) return 0;
	const aufgaben = (
		await db
			.select({ a: aufgabe })
			.from(aufgabe)
			.innerJoin(geraet, eq(aufgabe.geraetId, geraet.id))
			.where(and(eq(aufgabe.aktiv, true), eq(geraet.aktiv, true), inArray(aufgabe.art, ['zaehler', 'laeufe']), isNotNull(aufgabe.entity)))
	)
		.map((z) => z.a)
		.filter((a) => !a.entity!.startsWith('vm:'));
	if (!aufgaben.length) return 0;
	const werte = await zaehlerstaende(aufgaben.map((a) => ({ entity: a.entity!, richtung: a.richtung })));
	let neu = 0;
	for (const [i, a] of aufgaben.entries()) {
		const { wert, vollstaendig } = werte[i];
		// Schweigt eine von mehreren, wäre es der Wert der anderen. Den nicht merken.
		if (wert === null || !vollstaendig || kurz_auf_null(`a${a.id}`, a.letzterWert, wert)) continue;
		if (!vm_bereit() && erkennbar(a) && a.letzterWert !== null && a.letzterWertAm) {
			neu += await spruenge_eintragen(a, sprung_tage(a, [[a.letzterWertAm.getTime() / 1000, a.letzterWert], [jetzt.getTime() / 1000, wert]]));
		}
		// Seit dem Abhaken hat er sich bewegt. Das merken: Ist es wieder so weit, steht er wieder genau dort (pflege.ts › stand_gilt_noch).
		if (a.art === 'zaehler' && wert !== a.letzterWert) {
			await db.update(erledigt).set({ zaehlerStand: null }).where(and(eq(erledigt.aufgabeId, a.id), a.richtung === 'auf' ? gte(erledigt.zaehlerStand, wert + bewegt(a.einheit)) : lte(erledigt.zaehlerStand, wert - bewegt(a.einheit))));
		}
		await db
			.update(aufgabe)
			.set({ letzterWert: wert, letzterWertAm: jetzt, ...(a.art === 'laeufe' && a.zaehlerBasis === null ? { zaehlerBasis: wert } : {}) })
			// Hat inzwischen jemand einen anderen Zähler gewählt, gehört der Wert nicht dazu.
			.where(and(eq(aufgabe.id, a.id), eq(aufgabe.entity, a.entity!), eq(aufgabe.art, a.art)));
	}
	return neu;
}
