/** Neu laden nach einer Aktion und „Rückgängig“ im Hinweis, für Aufgaben, Material und Batterien. */
import { invalidate } from '$app/navigation';
import { aktion, kam_an, type Ergebnis } from './aktion';
import { hinweis_zeigen } from './hinweis.svelte';
import { server_abwarten } from './wecken';

/** Mit `true` bleibt ein offenes Einstellungsblatt offen. */
const laden = () => invalidate('app:pflege', true);

/**
 * Nach einer Aktion. Kam keine Antwort, ist sie vielleicht trotzdem angekommen:
 * Dann lädt Pleje im Hintergrund, sobald der Server wieder da ist. Sonst stünde der
 * alte Bestand da, und jemand füllte ein zweites Mal auf.
 */
export async function auffrischen(r: Ergebnis<unknown>) {
	if (kam_an(r)) await laden();
	else void server_abwarten().then((da) => (da ? laden() : undefined));
}

type Schritt = { ziel: string; felder: Record<string, string> };

/**
 * Nimmt der Reihe nach zurück. Reißt die Verbindung ab, bleibt der Knopf für
 * den Rest stehen: Einen falschen Haken wird man sonst nirgends wieder los.
 */
export function rueckgaengig(...schritte: Schritt[]): () => Promise<void> {
	return async () => {
		for (const [i, s] of schritte.entries()) {
			const r = await aktion(s.ziel, s.felder);
			if (r.ok) continue;
			hinweis_zeigen({ text: r.fehler, rueckgaengig: kam_an(r) ? undefined : rueckgaengig(...schritte.slice(i)) });
			if (!kam_an(r)) return auffrischen(r);
		}
		await laden();
	};
}
