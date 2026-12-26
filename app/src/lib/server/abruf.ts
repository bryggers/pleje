/**
 * Abrufe nach außen (HA, VictoriaMetrics, vmalert, Styr) mit Zeitlimit
 * und einem kurzen Zwischenspeicher. Fällig, Geräte und der Tab-Zähler
 * fragen dieselben Werte oft kurz nacheinander; 30 Sekunden alt ist für
 * Pflege genau genug.
 */
const ZEITLIMIT_MS = 8000;
const SPEICHER_MS = 30_000;
const speicher = new Map<string, { bis: number; wert: Promise<unknown> }>();

export async function json_holen<T>(url: string, init: RequestInit = {}): Promise<T> {
	const antwort = await fetch(url, { ...init, signal: AbortSignal.timeout(ZEITLIMIT_MS) });
	if (!antwort.ok) {
		const text = await antwort.text().catch(() => '');
		throw Object.assign(new Error(`${antwort.status} von ${new URL(url).host}: ${text.slice(0, 200)}`), { status: antwort.status });
	}
	return (await antwort.json()) as T;
}

/** Gleiche Anfrage innerhalb von 30 s: dieselbe Antwort. Fehler werden nicht gemerkt. */
export function gemerkt<T>(schluessel: string, holen: () => Promise<T>, ms = SPEICHER_MS): Promise<T> {
	const jetzt = Date.now();
	const da = speicher.get(schluessel);
	if (da && da.bis > jetzt) return da.wert as Promise<T>;
	const wert = holen();
	speicher.set(schluessel, { bis: jetzt + ms, wert });
	wert.catch(() => speicher.delete(schluessel));
	if (speicher.size > 500) for (const [k, v] of speicher) if (v.bis <= jetzt) speicher.delete(k);
	return wert;
}

/** Was unter diesem Namen noch gilt, ohne es zu holen. */
export function noch_da<T>(schluessel: string): Promise<T> | undefined {
	const da = speicher.get(schluessel);
	return da && da.bis > Date.now() ? (da.wert as Promise<T>) : undefined;
}

/** Nach einer eigenen Änderung (Wechsel, Styr-Buchung) frisch holen. */
export function vergessen(praefix: string) {
	for (const k of speicher.keys()) if (k.startsWith(praefix)) speicher.delete(k);
}
