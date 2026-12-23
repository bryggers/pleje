/**
 * Bemerkt, wenn eine Aufgabe fällig wird: Der Kalender rückt weiter, ein
 * Zähler läuft voll, der Frost kommt. Alle fünf Minuten vergleicht Pleje
 * den Stand jeder Aufgabe mit dem vorigen und meldet es auf dem
 * Ereigniskanal (`aufgabe_faellig`). Nach einem Neustart merkt es sich
 * zuerst nur, was ist: Dass etwas schon fällig war, ist keine Neuigkeit.
 */
import { STAND_RANG, type Stand } from '#lib/faellig';
import { geaendert, melden } from './ereignisse';
import { aufgaben_mit_stand, type AufgabeMitStand } from './pflege';

/** Je Aufgabe der letzte bekannte Stand und was zuletzt zu sehen war. */
const vorher = new Map<number, { stand: Stand; gesehen: string; mit_vorhersage: boolean }>();
let bekannt = false;

/** Neu dringend: von „später“ nach „diese Woche“ oder von dort nach „überfällig“. „Kein Wert“ zählt nicht. */
export function wird_faellig(alt: Stand | undefined, neu: Stand): boolean {
	if (neu !== 'woche' && neu !== 'ueberfaellig') return false;
	return alt !== undefined && alt !== 'unbekannt' && STAND_RANG[neu] < STAND_RANG[alt];
}

export async function faellige_melden(lesen: () => Promise<AufgabeMitStand[]> = aufgaben_mit_stand): Promise<number> {
	const aufgaben = await lesen();
	let neu = 0;
	let anders = false;
	for (const a of aufgaben) {
		const alt = vorher.get(a.id);
		const gesehen = `${a.faellig.stand}|${a.faellig.rechts}`;
		if (alt?.gesehen !== gesehen) anders = true;
		// Ohne Wert aus HA oder plötzlich ohne Vorhersage den alten Stand behalten: Kommt beides wieder, ist nichts neu.
		if (alt && (a.faellig.stand === 'unbekannt' || (alt.mit_vorhersage && a.ohne_vorhersage))) {
			vorher.set(a.id, { ...alt, gesehen });
			continue;
		}
		if (bekannt && wird_faellig(alt?.stand, a.faellig.stand)) {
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
					text: a.faellig.rechts
				}
			});
		}
		vorher.set(a.id, { stand: a.faellig.stand, gesehen, mit_vorhersage: (!!a.felder.wetter || a.felder.pvMinKwh != null) && !a.ohne_vorhersage });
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
