/**
 * Schutz vor dem zweiten Tipp, der etwas anderes trifft als gemeint: Nach
 * einer Änderung rückt oft ein anderer Knopf an dieselbe Stelle. Wer nur
 * ungeduldig noch einmal tippt, hakte sonst etwas ab, das niemand gemacht hat.
 */
const RUHE_MS = 600;

/**
 * Dasselbe (`was`) nicht zweimal zugleich, und kurz nach jeder Änderung gar
 * nichts. Etwas anderes geht, solange das Vorige noch läuft: Bis dahin ist
 * nichts verrutscht, der Tipp ist also gemeint.
 */
export function einzeln() {
	let frei_ab = 0;
	const laeuft = new Set<number>();
	return async (was: number, tun: () => Promise<unknown>): Promise<void> => {
		if (laeuft.has(was) || Date.now() < frei_ab) return;
		laeuft.add(was);
		try {
			await tun();
		} finally {
			laeuft.delete(was);
			frei_ab = Date.now() + RUHE_MS;
		}
	};
}

let gefragt_um = 0;

/** Beim ersten Tipp auf etwas, das erst nachfragt („Wirklich entfernen?“). Liefert `true`, für `sicher = nachfragen()`. */
export function nachfragen(): true {
	gefragt_um = Date.now();
	return true;
}

/** Beim zweiten: Die Frage steht am selben Fleck. Wer doppelt getippt hat, konnte sie nicht lesen. */
export const gelesen = () => Date.now() - gefragt_um >= RUHE_MS;
