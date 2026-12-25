/** Neu laden nach einer Aktion und „Rückgängig“ im Hinweis, für Aufgaben, Material und Batterien. */
import { aktion, kam_an, type Ergebnis } from './aktion';
import { ansagen } from './ansage';
import { hinweis_zeigen } from './hinweis.svelte';
import { laden } from './nachlesen';

/** Nach einer Aktion. Kam keine Antwort, liest `aktion()` schon von selbst nach, sobald der Server wieder da ist. */
export async function auffrischen(r: Ergebnis<unknown>) {
	if (kam_an(r)) await laden();
}

type Schritt = { ziel: string; felder: Record<string, string> };

/**
 * Nimmt der Reihe nach zurück. Reißt die Verbindung ab, bleibt der Knopf für
 * den Rest stehen: Einen falschen Haken wird man sonst nirgends wieder los.
 */
export function rueckgaengig(...schritte: Schritt[]): () => Promise<void> {
	return async () => {
		let ging = true;
		for (const [i, s] of schritte.entries()) {
			const r = await aktion(s.ziel, s.felder);
			if (r.ok) continue;
			ging = false;
			hinweis_zeigen({ text: r.fehler, rueckgaengig: kam_an(r) ? undefined : rueckgaengig(...schritte.slice(i)) });
			if (!kam_an(r)) return;
		}
		await laden();
		if (ging) ansagen('Rückgängig gemacht.');
	};
}
