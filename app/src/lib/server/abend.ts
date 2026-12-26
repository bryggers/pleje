/**
 * Die Abendmitteilung: um 19 Uhr Berliner Zeit, nur wenn Tägliches oder
 * Wöchentliches noch offen ist. Wer tagsüber abhakt, hört nichts. Ein Tipp
 * darauf öffnet es zum Abhaken (`/faellig?offen`).
 *
 * Wer laut Home Assistant unterwegs ist, bekommt sie beim Heimkommen,
 * längstens bis 22 Uhr: Unterwegs kann niemand gießen, und im Urlaub kommt so
 * gar nichts. Läuft Pleje um 19 Uhr nicht, holt es das bis dahin nach.
 */
import { eq } from 'drizzle-orm';
import { PROBEDATEN } from '$app/env/private';
import { db } from './db';
import { benutzer, pushAnmeldung, versand, type Benutzer } from './db/schema';
import { ha, ha_zustaende, type HaZustand } from './ha';
import { kalender_schweigt } from './kalender_stand';
import { grund } from './log';
import { aufgaben_mit_stand, type AufgabeMitStand } from './pflege';
import { push_bereit, verschicken, type Mitteilung } from './push';
import { abends_offen } from './ueberblick';
import { aufzaehlen } from '#lib/aufzaehlen';
import { heute } from '#lib/faellig';
import { stunde_in_berlin } from '#lib/zeit';

export const ABEND_VON = 19;
export const ABEND_BIS = 22;

/** Was rausginge, oder null, wenn alles abgehakt ist. Rein, getestet. */
export function abendtext(aufgaben: AufgabeMitStand[]): Mitteilung | null {
	const offen = abends_offen(aufgaben).map((a) => a.titel);
	return offen.length ? { titel: 'Heute noch offen', text: aufzaehlen(offen), pfad: '/faellig?offen', marke: 'abend' } : null;
}

type Person = Pick<Benutzer, 'id' | 'benutzername' | 'anzeigename' | 'haBenutzerId'>;

const gleich = (a: unknown, b: string) => typeof a === 'string' && a.trim().toLocaleLowerCase('de') === b.trim().toLocaleLowerCase('de');

/**
 * Ist diese Person unterwegs? Gefunden wird sie in Home Assistant über ihr
 * Konto, sonst über den Namen. Unbekannt heißt nein: Lieber einmal zu viel
 * erinnern als nie. Rein, getestet.
 */
export function unterwegs(p: Person, zustaende: Iterable<HaZustand>): boolean {
	const personen = [...zustaende].filter((z) => z.entity_id.startsWith('person.'));
	const da =
		personen.find((z) => p.haBenutzerId !== null && z.attributes.user_id === p.haBenutzerId) ??
		personen.find((z) => gleich(z.attributes.friendly_name, p.anzeigename)) ??
		personen.find((z) => gleich(z.entity_id.slice('person.'.length), p.benutzername));
	return da !== undefined && !['home', 'unknown', 'unavailable'].includes(da.state);
}

async function ist_unterwegs(p: Person): Promise<boolean> {
	if (PROBEDATEN || !(await ha.bereit())) return false;
	try {
		return unterwegs(p, (await ha_zustaende()).values());
	} catch (e) {
		console.warn('Pleje: HA nicht erreichbar, die Abendmitteilung wartet nicht:', grund(e));
		return false;
	}
}

/** Wie sie jetzt aussähe (Probe in den Einstellungen). */
export const abendtext_jetzt = async () => abendtext(await aufgaben_mit_stand());

export async function abend_pruefen(jetzt = new Date()) {
	const stunde = stunde_in_berlin(jetzt);
	if (stunde < ABEND_VON || stunde >= ABEND_BIS || !push_bereit()) return;
	// Erst nachsehen, dann den Platz belegen: Scheitert das Nachsehen, versucht es der nächste Blick in fünf Minuten.
	let aufgaben: Promise<AufgabeMitStand[]> | undefined;
	const personen = await db
		.selectDistinct({ id: benutzer.id, benutzername: benutzer.benutzername, anzeigename: benutzer.anzeigename, haBenutzerId: benutzer.haBenutzerId })
		.from(pushAnmeldung)
		.innerJoin(benutzer, eq(pushAnmeldung.benutzerId, benutzer.id))
		.where(eq(pushAnmeldung.abend, true));

	for (const p of personen) {
		const schluessel = `abend-${heute(jetzt)}-${p.id}`;
		const [schon] = await db.select({ s: versand.schluessel }).from(versand).where(eq(versand.schluessel, schluessel));
		// Unterwegs: beim nächsten Mal wieder nachsehen.
		if (schon || (await ist_unterwegs(p))) continue;
		const alle = await (aufgaben ??= aufgaben_mit_stand());
		// Home Assistant startet gerade neu, und ob morgen der Müll geholt wird, weiß noch niemand. Die letzte Stunde nimmt, was da ist.
		if (stunde < ABEND_BIS - 1 && alle.some((a) => a.art === 'kalender' && a.faellig.stand === 'unbekannt' && kalender_schweigt(a.felder.entity ?? ''))) return;
		const m = abendtext(alle);
		// Erst den Platz belegen, dann schicken. Auch wenn nichts offen ist, gilt das für den ganzen Abend.
		const [frei] = await db.insert(versand).values({ schluessel }).onConflictDoNothing().returning({ s: versand.schluessel });
		if (!frei) continue;
		let ergebnis = 'alles abgehakt';
		if (m) {
			// Nach Mitternacht ist sie überholt.
			const r = await verschicken('abend', { ...m, gilt_stunden: 24 - stunde }, p.id);
			ergebnis = `${r.zugestellt} von ${r.geraete} Geräten: ${m.text}`;
			console.log(`Pleje: Abendmitteilung für ${p.benutzername}, ${ergebnis}`);
		}
		await db.update(versand).set({ ergebnis: ergebnis.slice(0, 500) }).where(eq(versand.schluessel, schluessel));
	}
}
