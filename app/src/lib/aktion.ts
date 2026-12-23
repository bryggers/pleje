/**
 * Eine Formular-Aktion von SvelteKit aus Code aufrufen (Wischen,
 * Rückgängig), ohne Formular auf der Seite. Antwortet mit den Daten der
 * Aktion oder mit der Fehlermeldung, die sie mit `fail()` gab.
 */
import { deserialize } from '$app/forms';
import { pfad } from './pfad';

/** `netz`: Es kam nicht durch, der Server hat nichts dazu gesagt. */
export type Ergebnis<T> = { ok: true; daten: T } | { ok: false; fehler: string; netz?: true };

export async function aktion<T = Record<string, unknown>>(ziel: string, felder: Record<string, string | Blob>): Promise<Ergebnis<T>> {
	const form = new FormData();
	for (const [k, v] of Object.entries(felder)) form.set(k, v);
	try {
		const antwort = await fetch(pfad(ziel), {
			method: 'POST',
			body: form,
			headers: { 'x-sveltekit-action': 'true' }
		});
		const r = deserialize(await antwort.text());
		if (r.type === 'success') return { ok: true, daten: (r.data ?? {}) as T };
		if (r.type === 'failure') return { ok: false, fehler: String(r.data?.fehler ?? 'Das ging nicht.') };
		// Ohne Sitzung antwortet hooks.server.ts selbst, mit einem Satz statt einem Ergebnis.
		return { ok: false, fehler: antwort.status === 401 ? 'Nicht angemeldet.' : 'Das ging nicht.' };
	} catch {
		return { ok: false, fehler: 'Keine Verbindung zu Pleje.', netz: true };
	}
}

/**
 * Hat der Server geantwortet, auch mit Nein? Nur dann danach neu laden: Sonst
 * scheiterte auch das, und SvelteKit ersetzte die ganze Seite durch „Keine Verbindung“.
 */
export const kam_an = (r: Ergebnis<unknown>) => r.ok || !r.netz;
