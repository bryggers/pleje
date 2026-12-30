/**
 * Abrufe nach außen (HA, VictoriaMetrics, vmalert, Styr) mit Zeitlimit
 * und einem kurzen Zwischenspeicher. Fällig, Geräte und der Tab-Zähler
 * fragen dieselben Werte oft kurz nacheinander; 30 Sekunden alt ist für
 * Pflege genau genug.
 */
const ZEITLIMIT_MS = 8000;
const SPEICHER_MS = 30_000;
const speicher = new Map<string, { bis: number; wert: Promise<unknown> }>();

/** `http://name:passwort@server/…` nimmt `fetch` nicht an, etwa bei VM_URL und METRIK_URL. Dann gehen Name und Passwort in die Kopfzeile. */
export function mit_zugang(adresse: string): { url: string; kopf: Record<string, string> } {
	const u = new URL(adresse);
	if (!u.username && !u.password) return { url: adresse, kopf: {} };
	// Ein loses % ist keine Kodierung, dann gilt es, wie es dasteht.
	const wer = [u.username, u.password].map((s) => (/%(?![\da-f]{2})/i.test(s) ? s : decodeURIComponent(s))).join(':');
	u.username = u.password = '';
	return { url: u.href, kopf: { authorization: `Basic ${Buffer.from(wer).toString('base64')}` } };
}

export async function json_holen<T>(adresse: string, init: RequestInit = {}): Promise<T> {
	const { url, kopf } = mit_zugang(adresse);
	const antwort = await fetch(url, { ...init, headers: { ...kopf, ...(init.headers as Record<string, string>) }, signal: AbortSignal.timeout(ZEITLIMIT_MS) });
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

/** Wie `gemerkt()`, aber nur, was `gut` ist: Wer gerade etwas repariert, lädt neu und soll es gleich sehen. */
export async function gut_gemerkt<T>(schluessel: string, holen: () => Promise<T>, gut: (wert: T) => boolean): Promise<T> {
	const wert = await gemerkt(schluessel, holen);
	if (!gut(wert)) vergessen(schluessel);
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
