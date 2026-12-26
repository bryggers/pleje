/**
 * Bemerkt, wenn eine Aufgabe fällig wird: Der Kalender rückt weiter, ein
 * Zähler läuft voll, der Frost kommt. Alle fünf Minuten vergleicht Pleje
 * den Stand jeder Aufgabe mit dem vorigen und meldet es auf dem
 * Ereigniskanal (`aufgabe_faellig`). Nach einem Neustart merkt es sich
 * zuerst nur, was ist: Dass etwas schon fällig war, ist keine Neuigkeit.
 */
import { STAND_RANG, type Stand } from '#lib/faellig';
import { schlicht } from '#lib/umbruch';
import { geaendert, melden } from './ereignisse';
import { aufgaben_mit_stand, type AufgabeMitStand } from './pflege';

/** Je Aufgabe der letzte bekannte Stand und was zuletzt zu sehen war. */
const vorher = new Map<number, { stand: Stand; faellig_am: string | null; gesehen: string; vorhersage_am: number | null }>();
/** So lange zählt nach dem Ausfall der Vorhersage noch der Stand mit ihr. Danach gilt allein der Monat, sonst bliebe Fälliges für immer still. */
const OHNE_VORHERSAGE_MS = 24 * 3600_000;
let bekannt = false;

/** Neu dringend: von „später“ nach „diese Woche“ oder von dort nach „überfällig“. „Kein Wert“ zählt nicht. */
export function wird_faellig(alt: Stand | undefined, neu: Stand): boolean {
	if (neu !== 'woche' && neu !== 'ueberfaellig') return false;
	return alt !== undefined && alt !== 'unbekannt' && STAND_RANG[neu] < STAND_RANG[alt];
}

/** Abholung an zwei Tagen hintereinander: Ist die erste vorbei, ist für die zweite schon wieder „heute“. Dringender wird es dabei nicht, neu ist es trotzdem. */
const naechster_dran = (a: AufgabeMitStand, alt: { faellig_am: string | null } | undefined) =>
	a.art === 'kalender' && !!alt?.faellig_am && !!a.faellig.faellig_am && a.faellig.faellig_am > alt.faellig_am && (a.faellig.stand === 'woche' || a.faellig.stand === 'ueberfaellig');

export async function faellige_melden(lesen: () => Promise<AufgabeMitStand[]> = aufgaben_mit_stand): Promise<number> {
	const aufgaben = await lesen();
	let neu = 0;
	let anders = false;
	for (const a of aufgaben) {
		const alt = vorher.get(a.id);
		const gesehen = `${a.faellig.stand}|${a.faellig.rechts}`;
		if (alt?.gesehen !== gesehen) anders = true;
		// Ohne Wert aus HA oder plötzlich ohne Vorhersage den alten Stand behalten: Kommt beides wieder, ist nichts neu.
		if (alt && (a.faellig.stand === 'unbekannt' || (a.ohne_vorhersage && alt.vorhersage_am !== null && Date.now() - alt.vorhersage_am < OHNE_VORHERSAGE_MS))) {
			vorher.set(a.id, { ...alt, gesehen });
			continue;
		}
		if (bekannt && (wird_faellig(alt?.stand, a.faellig.stand) || naechster_dran(a, alt))) {
			neu++;
			melden({
				art: 'aufgabe_faellig',
				daten: {
					aufgabe_id: a.id,
					titel: a.titel,
					geraet: a.geraet.name,
					raum: a.raum,
					stand: a.faellig.stand,
					wichtig: a.wichtig,
					faellig_am: a.faellig.faellig_am,
					text: schlicht(a.faellig.rechts)
				}
			});
		}
		vorher.set(a.id, { stand: a.faellig.stand, faellig_am: a.faellig.faellig_am, gesehen, vorhersage_am: (a.felder.wetter || a.felder.pvMinKwh != null) && !a.ohne_vorhersage ? Date.now() : null });
	}
	if (bekannt && anders) geaendert('pflege');
	bekannt = true;
	return neu;
}

/** Für Tests. */
export function vergessen_alles() {
	vorher.clear();
	bekannt = false;
}
