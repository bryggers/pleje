/**
 * Mitteilungen auf diesem Geraet an- und abmelden.
 *
 * Die Gegenseite steht in lib/server/push.ts. Hier geht es nur um das
 * eine Geraet, vor dem gerade jemand sitzt: Erlaubnis holen, beim
 * Push-Dienst des Browsers anmelden, die Anmeldung an Pleje schicken.
 *
 * Auf dem iPhone geht das **nur in der installierten Fassung**. Im
 * Safari-Tab fehlt `PushManager` ganz, deshalb pruefen wir das und
 * sagen es, statt an einer Erlaubnisabfrage zu scheitern, die nie
 * erscheint.
 */
import { basis, pfad } from './pfad';

export type Zustand =
	/** Hier geht kein Push (iPhone im Tab, alte Fassung, Seitenleiste von Home Assistant). */
	| 'unmoeglich'
	/** Der Server hat keine VAPID-Schluessel. */
	| 'nicht_eingerichtet'
	/** Moeglich, aber dieses Geraet ist nicht angemeldet. */
	| 'aus'
	/** Angemeldet, Mitteilungen kommen an. */
	| 'an'
	/** Der Nutzer hat die Erlaubnis verweigert – nur in den
	 *  Systemeinstellungen zurueckzunehmen, nicht von hier. */
	| 'verweigert';

/**
 * In der Seitenleiste von Home Assistant nicht: Der Service Worker dort ist seiner. Pleje nähme sonst dessen
 * Anmeldung für die eigene, und „Abmelden“ kündigte sie: Von Home Assistant käme auf diesem Gerät nichts mehr.
 */
export function push_moeglich(): boolean {
	return (
		typeof window !== 'undefined' &&
		!basis() &&
		'serviceWorker' in navigator &&
		'PushManager' in window &&
		'Notification' in window
	);
}

/**
 * Ohne https gibt der Browser Mitteilungen nirgends frei, auch nicht vom Home-Bildschirm. Ausgenommen ist nur der
 * Rechner selbst (localhost).
 */
export const ohne_https = (): boolean => typeof window !== 'undefined' && !window.isSecureContext;

/**
 * Läuft Pleje vom Home-Bildschirm? Auf dem iPhone ist das die
 * Voraussetzung fuer Mitteilungen.
 */
export function als_app_installiert(): boolean {
	if (typeof window === 'undefined') return false;
	return (
		window.matchMedia('(display-mode: standalone)').matches ||
		// Safari auf iOS kennt `display-mode` erst spaet, aber immer `standalone`.
		(navigator as unknown as { standalone?: boolean }).standalone === true
	);
}

/**
 * Grober Name fuers Wiedererkennen. Das iPad meldet sich seit iPadOS 13
 * als Macintosh; unterscheiden laesst es sich am Touch (Muster aus Vink).
 */
function geraetename(): string {
	const ua = navigator.userAgent;
	if (/iPhone/.test(ua)) return 'iPhone';
	if (/iPad/.test(ua)) return 'iPad';
	if (/Android/.test(ua)) return 'Android';
	if (/Macintosh/.test(ua)) {
		return navigator.maxTouchPoints > 1 ? 'iPad' : 'Mac';
	}
	if (/Windows/.test(ua)) return 'Windows';
	return 'Gerät';
}

/** Der VAPID-Schluessel kommt als base64url und muss als Bytes rein. */
function schluessel_lesen(base64url: string): Uint8Array {
	const gefuellt = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4))
		.replace(/-/g, '+')
		.replace(/_/g, '/');
	const roh = atob(gefuellt);
	return Uint8Array.from([...roh].map((z) => z.charCodeAt(0)));
}

/**
 * Einmal beim Start (routes/+layout.svelte). Der gebaute Worker beginnt mit
 * `import`: Als `classic` angemeldet, lehnt ihn jeder Browser ab.
 */
export const worker_anmelden = () => navigator.serviceWorker.register('/service-worker.js', { type: 'module' });

const DIENST_MS = 10_000;

/**
 * Der Service Worker, ohne den es keine Mitteilungen gibt. Ging das Anmelden
 * beim Start schief, wartete `ready` für immer: deshalb notfalls noch einmal,
 * und nicht länger als zehn Sekunden warten.
 */
async function dienst(): Promise<ServiceWorkerRegistration> {
	const bereit = (async () => {
		if (!(await navigator.serviceWorker.getRegistration())) await worker_anmelden();
		return navigator.serviceWorker.ready;
	})();
	let frist: ReturnType<typeof setTimeout> | undefined;
	const zu_lang = new Promise<never>((_, nein) => (frist = setTimeout(() => nein(new Error()), DIENST_MS)));
	try {
		return await Promise.race([bereit, zu_lang]);
	} catch {
		throw new Error('Keine Verbindung zu Pleje.');
	} finally {
		clearTimeout(frist);
	}
}

/** So lange darf Pleje für eine Antwort brauchen. Eine Probe geht erst noch an die Push-Dienste. */
const FRIST_MS = 10_000;
const PROBE_FRIST_MS = 25_000;
const schicken = (weg: string, inhalt?: unknown, frist = FRIST_MS) =>
	fetch(pfad(weg), {
		method: 'POST',
		...(inhalt === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(inhalt) }),
		signal: AbortSignal.timeout(frist)
	});

async function anmeldung_holen(): Promise<PushSubscription | null> {
	// Ohne erteilte Erlaubnis gibt es keine Anmeldung. Die Frage danach
	// kann in WebKit hängen, deshalb gar nicht erst stellen.
	if (!push_moeglich() || Notification.permission !== 'granted') return null;
	const registrierung = await navigator.serviceWorker.getRegistration();
	return (await registrierung?.pushManager.getSubscription()) ?? null;
}

/** Was ohne Warten feststeht. `null`: Dazu muss der Browser erst nach der Anmeldung sehen. */
function gleich_klar(eingerichtet: boolean): Zustand | null {
	if (!push_moeglich()) return 'unmoeglich';
	if (!eingerichtet) return 'nicht_eingerichtet';
	if (Notification.permission === 'denied') return 'verweigert';
	return Notification.permission === 'granted' ? null : 'aus';
}

const angemeldet = (hier: string | null, bekannt: string[]): Zustand => (hier && bekannt.includes(hier) ? 'an' : 'aus');

/**
 * Was auf diesem Geraet gerade gilt – ohne etwas zu veraendern. `bekannt` sind
 * die Endpunkte, an die Pleje schickt: Hat der Push-Dienst das Geraet
 * abgemeldet, weiß der Browser davon nichts, und es käme nie etwas an.
 */
export async function zustand_lesen(eingerichtet: boolean, bekannt: string[]): Promise<Zustand> {
	const klar = gleich_klar(eingerichtet);
	if (klar) return klar;
	const hier = (await anmeldung_holen())?.endpoint ?? null;
	merken(hier);
	return angemeldet(hier, bekannt);
}

const GEMERKT = 'pleje_endpunkt';
function merken(endpunkt: string | null) {
	try {
		if (endpunkt) localStorage.setItem(GEMERKT, endpunkt);
		else localStorage.removeItem(GEMERKT);
	} catch {
		// Ohne Speicher rückt die Seite beim Öffnen eben kurz.
	}
}
function gemerkt(): string | null {
	try {
		return localStorage.getItem(GEMERKT);
	} catch {
		return null;
	}
}

/** Welche Mitteilungen ein Gerät bekommt. */
export type Arten = { woche: boolean; abend: boolean };

type Geraet = Arten & { endpunkt: string };
const arten_von = (geraete: Geraet[], hier: string | null | undefined): Arten => {
	const g = geraete.find((x) => x.endpunkt === hier);
	return { woche: g?.woche ?? false, abend: g?.abend ?? false };
};
/** Was dieses Gerät laut Server bekommt. Kennt er es nicht (mehr), nichts. */
export const arten_lesen = async (geraete: Geraet[]): Promise<Arten> => arten_von(geraete, (await anmeldung_holen())?.endpoint);

/**
 * Was vermutlich gilt, sofort: Der Browser braucht für die Antwort einen
 * Augenblick, und danach rückte in den Einstellungen sonst alles nach unten.
 * Zum Ansehen, bis `zustand_lesen()` da ist. Auf dem Server und beim allerersten
 * Mal: aus.
 */
export function zustand_vermutet(eingerichtet: boolean, geraete: Geraet[]): { zustand: Zustand; arten: Arten } {
	if (typeof window === 'undefined') return { zustand: 'aus', arten: arten_von([], null) };
	const klar = gleich_klar(eingerichtet);
	const hier = klar ? null : gemerkt();
	return { zustand: klar ?? angemeldet(hier, geraete.map((g) => g.endpunkt)), arten: arten_von(geraete, hier) };
}

/**
 * Erlaubnis holen und anmelden. Muss aus einem Tippen heraus laufen –
 * die Abfrage erscheint sonst nicht (auf iOS ist das zwingend).
 */
export async function anmelden(oeffentlicher_schluessel: string, arten: Arten, bekannt: string[]): Promise<Zustand> {
	if (!push_moeglich()) return 'unmoeglich';

	const erlaubnis = await Notification.requestPermission();
	if (erlaubnis !== 'granted') return erlaubnis === 'denied' ? 'verweigert' : 'aus';

	// Warten, bis der Service Worker wirklich steht – `getRegistration()`
	// kaeme beim ersten Besuch zu frueh zurueck.
	const registrierung = await dienst();

	let anmeldung = await registrierung.pushManager.getSubscription();
	// Kennt Pleje sie nicht mehr, hat der Push-Dienst sie beendet. Noch einmal dieselbe wäre wieder tot.
	if (anmeldung && !bekannt.includes(anmeldung.endpoint)) {
		await anmeldung.unsubscribe().catch(() => false);
		anmeldung = null;
	}
	anmeldung ??= await registrierung.pushManager.subscribe({
		// Ohne das verweigern alle Browser die Anmeldung: Jeder Push
		// muss eine sichtbare Meldung zeigen.
		userVisibleOnly: true,
		applicationServerKey: schluessel_lesen(oeffentlicher_schluessel) as BufferSource
	});

	const antwort = await schicken('/push/anmelden', { anmeldung: anmeldung.toJSON(), geraetename: geraetename(), ...arten });
	if (!antwort.ok) throw new Error(`Pleje hat die Anmeldung nicht angenommen (${antwort.status}).`);

	return 'an';
}

/** Abmelden: erst bei Pleje austragen, dann beim Browser. */
export async function abmelden(): Promise<Zustand> {
	const anmeldung = await anmeldung_holen();
	if (!anmeldung) return 'aus';

	await schicken('/push/abmelden', { endpunkt: anmeldung.endpoint });
	await anmeldung.unsubscribe();

	return 'aus';
}

/** Hält nie auf: Was der Browser nach zwei Sekunden nicht beantwortet, zählt als `null`. */
const hoechstens = <T>(p: Promise<T>): Promise<T | null> => Promise.race([p.catch(() => null), new Promise<null>((fertig) => setTimeout(() => fertig(null), 2000))]);

/** Wohin Mitteilungen auf dieses Gerät gehen, leer ohne. Ändert jemand das Passwort, bleibt nur dieses dabei. */
export const endpunkt_hier = async (): Promise<string> => (await hoechstens(anmeldung_holen()))?.endpoint ?? '';

/**
 * Abmelden von Pleje. Der Server beendet die Sitzung und nimmt dieses Gerät aus
 * den Mitteilungen. Erst wenn das angekommen ist, endet die Anmeldung auch im
 * Browser: Sonst wären die Mitteilungen aus, und angemeldet bliebe man trotzdem.
 *
 * Nicht als Formular: Lädt die Seite gerade etwas nach, bricht Safari das beim
 * Wechsel ab, SvelteKit springt auf die alte zurück, und das Abmelden käme nie
 * an. `null`: Es kam nicht an, alles ist wie vorher. Mit einem Satz hat der
 * Server abgelehnt (server/ingress.ts › formular_ablehnen).
 */
export async function vom_konto_abmelden(): Promise<true | string | null> {
	const anmeldung = await hoechstens(anmeldung_holen());
	const koerper = new URLSearchParams({ endpunkt: anmeldung?.endpoint ?? '' });
	const r = await fetch(pfad('/abmelden'), { method: 'POST', body: koerper, signal: AbortSignal.timeout(10_000) }).catch(() => null);
	if (!r?.ok) return ((await r?.json().catch(() => null)) as { fehler?: string } | null)?.fehler ?? null;
	if (anmeldung) await hoechstens(anmeldung.unsubscribe());
	merken(null);
	return true;
}

/** Was eingeschaltet ist, wie es jetzt aussähe, an die Geräte dieses Benutzers. */
export async function probe_senden(): Promise<{ zugestellt: number }> {
	const antwort = await schicken('/push/probe', undefined, PROBE_FRIST_MS);
	if (!antwort.ok) throw new Error(`Der Versand hat nicht geklappt (${antwort.status}).`);
	return (await antwort.json()) as { zugestellt: number };
}

/** Nimmt eine Mitteilung von diesem Gerät, die sich erledigt hat. Von allein verschwindet sie auf dem iPhone nicht. */
export async function mitteilung_schliessen(marke: string): Promise<void> {
	// In der Seitenleiste lägen dort die von Home Assistant, vielleicht mit derselben Marke.
	if (basis()) return;
	try {
		const r = await navigator.serviceWorker?.getRegistration();
		for (const n of (await r?.getNotifications?.({ tag: marke })) ?? []) n.close();
	} catch {
		// Kein Service Worker, keine Mitteilungen: nichts aufzuräumen.
	}
}
