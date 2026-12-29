/**
 * Eine Formular-Aktion von SvelteKit aus Code aufrufen (Wischen,
 * Rückgängig), ohne Formular auf der Seite. Antwortet mit den Daten der
 * Aktion oder mit der Fehlermeldung, die sie mit `fail()` gab.
 */
import { deserialize } from '$app/forms';
import { nachlesen } from './nachlesen';
import { pfad } from './pfad';

/**
 * So lange darf eine Antwort dauern. Fürs Erledigen fragt Pleje höchstens noch
 * Home Assistant nach einem Zählerstand, und das gibt nach acht Sekunden auf
 * (server/abruf.ts). Danach hängt der Aufruf, und die Zeile stünde für immer
 * in Arbeit.
 */
const FRIST_MS = 10_000;
/** Dafür fragt Pleje eine andere App, manchmal zweimal: Styr nach Vorrat und Einkaufsliste, beim Verbinden, Trennen und Anklopfen die Adresse. */
const MIT_ANDEREN = /\?\/(liste|liste_zurueck|gewechselt|\w+_(?:verbinden|trennen)|klopfen(_erlauben|_zurueck)?)$|^\/batterien\?\/zuruecknehmen$|^\/geraete\/home-assistant\?\/anlegen$/;
const MIT_ANDEREN_MS = 25_000;
/** Ein Foto ist über den Funk eine Weile unterwegs. */
const FOTO_MS = 60_000;

/**
 * `netz`: Es kam keine Antwort. Ob es ankam, weiß nur der Server. Deshalb liest
 * Pleje nach, sobald er wieder da ist (lib/nachlesen.ts), und schickt nie von
 * selbst ein zweites Mal.
 */
export type Ergebnis<T> = { ok: true; daten: T } | { ok: false; fehler: string; netz?: true };

let fotos = 0;
/** Lädt gerade eins hoch? Neu geladen (lib/neue_fassung.ts) bräche das ab, und niemand erführe es. */
export const foto_unterwegs = () => fotos > 0;

export async function aktion<T = Record<string, unknown>>(ziel: string, felder: Record<string, string | Blob>): Promise<Ergebnis<T>> {
	const form = new FormData();
	for (const [k, v] of Object.entries(felder)) form.set(k, v);
	const mit_foto = Object.values(felder).some((v) => typeof v !== 'string');
	const frist = mit_foto ? FOTO_MS : MIT_ANDEREN.test(ziel) ? MIT_ANDEREN_MS : FRIST_MS;
	const halt = new AbortController();
	const ende = setTimeout(() => halt.abort(), frist);
	if (mit_foto) fotos++;
	try {
		const antwort = await fetch(pfad(ziel), {
			method: 'POST',
			body: form,
			headers: { 'x-sveltekit-action': 'true' },
			signal: halt.signal
		});
		const r = deserialize(await antwort.text());
		if (r.type === 'success') return { ok: true, daten: (r.data ?? {}) as T };
		if (r.type === 'failure') return { ok: false, fehler: String(r.data?.fehler ?? 'Das ging nicht.') };
		// Ohne Sitzung antwortet hooks.server.ts selbst, mit einem Satz statt einem Ergebnis. Sonst ist es ein Proxy davor, und der weiß nicht, ob es ankam.
		if (r.type !== 'error' && antwort.status >= 500) throw new Error(`Status ${antwort.status}`);
		return { ok: false, fehler: antwort.status === 401 ? 'Nicht angemeldet.' : 'Das ging nicht.' };
	} catch {
		void nachlesen();
		return { ok: false, fehler: halt.signal.aborted ? 'Pleje antwortet nicht. Ob es ankam, ist noch unklar.' : 'Keine Verbindung zu Pleje.', netz: true };
	} finally {
		clearTimeout(ende);
		if (mit_foto) fotos--;
	}
}

/**
 * Hat der Server geantwortet, auch mit Nein? Nur dann danach neu laden: Sonst
 * scheiterte auch das, und SvelteKit ersetzte die ganze Seite durch „Keine Verbindung“.
 */
export const kam_an = (r: Ergebnis<unknown>) => r.ok || !r.netz;
