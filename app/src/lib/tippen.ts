/**
 * Schutz vor dem zweiten Tipp, der etwas anderes trifft als gemeint: Nach
 * einer Änderung rückt oft ein anderer Knopf an dieselbe Stelle. Wer nur
 * ungeduldig noch einmal tippt, hakte sonst etwas ab, das niemand gemacht hat.
 */
import { selber_fleck } from './doppelklick';

const RUHE_MS = 600;
/** Woanders ist er gemeint, sobald man sehen konnte, was jetzt wo steht. */
const SEHEN_MS = 300;
/** So lange gleiten Zeilen, wo eine Liste das tut (lib/gleiten.ts). */
export const GLEITET_MS = 300;

/**
 * Dasselbe (`was`) nicht zweimal zugleich, und kurz nach jeder Änderung gar
 * nichts, am selben Fleck etwas länger als woanders. Etwas anderes geht,
 * solange das Vorige noch läuft: Bis dahin ist nichts verrutscht, der Tipp
 * ist also gemeint. `gleitet`: So lange rücken die Zeilen nach der Änderung.
 */
export function einzeln(gleitet = 0) {
	let geaendert = -Infinity;
	const laeuft = new Set<number>();
	return async (was: number, tun: () => Promise<unknown>): Promise<void> => {
		if (laeuft.has(was) || Date.now() < geaendert + (selber_fleck() ? RUHE_MS : gleitet + SEHEN_MS)) return;
		laeuft.add(was);
		try {
			await tun();
		} finally {
			laeuft.delete(was);
			geaendert = Date.now();
		}
	};
}

let gefragt_um = 0;

/** Beim ersten Tipp auf etwas, das erst nachfragt („Wirklich löschen?“). Liefert `true`, für `sicher = nachfragen()`. */
export function nachfragen(): true {
	gefragt_um = Date.now();
	return true;
}

/** Beim zweiten: Die Frage steht am selben Fleck. Wer doppelt getippt hat, konnte sie nicht lesen. */
export const gelesen = () => Date.now() - gefragt_um >= RUHE_MS;
