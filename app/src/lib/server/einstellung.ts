/**
 * Einzelne Einstellungen des Haushalts (Tabelle `einstellung`). Fehlt eine,
 * gilt der Standard. Was zu einer Verbindung gehört, steht dagegen in
 * `zugang` (zugang.ts).
 */
import { eq, like } from 'drizzle-orm';
import type { Tx } from './api_schluessel';
import { db } from './db';
import { einstellung } from './db/schema';

/**
 * - `wetter_entity`: weather-Entity für die Vorhersage; leer = die erste, die es gibt.
 * - `pv_entity`: Prognose für heute in kWh; leer = der Sensor von Forecast.Solar.
 * - `batterien_melden`: `an` = Batteriewechsel an Battery Notes zurückgeben.
 * - `batterien_alle`: `an` = auch Batterien zeigen, die Battery Notes nicht kennt (quelle.ts › batterien).
 * - `batterien_weg`: Kennungen, die jemand ausgeblendet hat, als JSON.
 * - `vink_melden`: `aus` = Überfälliges nicht an Vink melden, weil es schon anders dorthin kommt.
 * - `erste_schritte`: `aus` = Vorlagen nicht mehr anbieten.
 * - `kalender:<entity>`: was zuletzt in diesem Kalender stand (kalender_stand.ts).
 */
export type EinstellungName = 'wetter_entity' | 'pv_entity' | 'batterien_melden' | 'batterien_alle' | 'batterien_weg' | 'vink_melden' | 'erste_schritte' | `kalender:${string}`;

export async function einstellung_lesen(name: EinstellungName): Promise<string | null> {
	const [z] = await db.select({ wert: einstellung.wert }).from(einstellung).where(eq(einstellung.schluessel, name));
	return z?.wert ?? null;
}

/** `null` löscht sie, dann gilt wieder der Standard. */
export async function einstellung_setzen(name: EinstellungName, wert: string | null, tx: Tx = db) {
	if (wert === null) await tx.delete(einstellung).where(eq(einstellung.schluessel, name));
	else await tx.insert(einstellung).values({ schluessel: name, wert }).onConflictDoUpdate({ target: einstellung.schluessel, set: { wert } });
}

/** Alle, deren Name so beginnt. */
export const einstellungen_loeschen = (anfang: 'kalender:') => db.delete(einstellung).where(like(einstellung.schluessel, `${anfang}%`));
