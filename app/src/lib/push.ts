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
import { pfad } from './pfad';

export type Zustand =
	/** Der Browser kann kein Push (iPhone im Tab, alte Fassung). */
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

export function push_moeglich(): boolean {
	return (
		typeof window !== 'undefined' &&
		'serviceWorker' in navigator &&
		'PushManager' in window &&
		'Notification' in window
	);
}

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

async function anmeldung_holen(): Promise<PushSubscription | null> {
	if (!push_moeglich()) return null;
	const registrierung = await navigator.serviceWorker.getRegistration();
	return (await registrierung?.pushManager.getSubscription()) ?? null;
}

/** Was auf diesem Geraet gerade gilt – ohne etwas zu veraendern. */
export async function zustand_lesen(eingerichtet: boolean): Promise<Zustand> {
	if (!push_moeglich()) return 'unmoeglich';
	if (!eingerichtet) return 'nicht_eingerichtet';
	if (Notification.permission === 'denied') return 'verweigert';
	return (await anmeldung_holen()) ? 'an' : 'aus';
}

/** Welche Mitteilungen ein Gerät bekommt. */
export type Arten = { woche: boolean; abend: boolean };

/** Was dieses Gerät laut Server bekommt. Kennt er es nicht (mehr), nichts. */
export async function arten_lesen(geraete: (Arten & { endpunkt: string })[]): Promise<Arten> {
	const hier = (await anmeldung_holen())?.endpoint;
	const g = geraete.find((x) => x.endpunkt === hier);
	return { woche: g?.woche ?? false, abend: g?.abend ?? false };
}

/**
 * Erlaubnis holen und anmelden. Muss aus einem Tippen heraus laufen –
 * die Abfrage erscheint sonst nicht (auf iOS ist das zwingend).
 */
export async function anmelden(oeffentlicher_schluessel: string, arten: Arten): Promise<Zustand> {
	if (!push_moeglich()) return 'unmoeglich';

	const erlaubnis = await Notification.requestPermission();
	if (erlaubnis !== 'granted') return erlaubnis === 'denied' ? 'verweigert' : 'aus';

	// `ready` wartet, bis der von SvelteKit angemeldete Service Worker
	// wirklich steht – `getRegistration()` kaeme beim ersten Besuch zu
	// frueh zurueck.
	const registrierung = await navigator.serviceWorker.ready;

	const anmeldung =
		(await registrierung.pushManager.getSubscription()) ??
		(await registrierung.pushManager.subscribe({
			// Ohne das verweigern alle Browser die Anmeldung: Jeder Push
			// muss eine sichtbare Meldung zeigen.
			userVisibleOnly: true,
			applicationServerKey: schluessel_lesen(oeffentlicher_schluessel) as BufferSource
		}));

	const antwort = await fetch(pfad('/push/anmelden'), {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ anmeldung: anmeldung.toJSON(), geraetename: geraetename(), ...arten })
	});
	if (!antwort.ok) throw new Error(`Pleje hat die Anmeldung nicht angenommen (${antwort.status}).`);

	return 'an';
}

/** Abmelden: erst bei Pleje austragen, dann beim Browser. */
export async function abmelden(): Promise<Zustand> {
	const anmeldung = await anmeldung_holen();
	if (!anmeldung) return 'aus';

	await fetch(pfad('/push/abmelden'), {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ endpunkt: anmeldung.endpoint })
	});
	await anmeldung.unsubscribe();

	return 'aus';
}

/** Was eingeschaltet ist, wie es jetzt aussähe, an die Geräte dieses Benutzers. */
export async function probe_senden(): Promise<{ zugestellt: number }> {
	const antwort = await fetch(pfad('/push/probe'), { method: 'POST' });
	if (!antwort.ok) throw new Error(`Der Versand hat nicht geklappt (${antwort.status}).`);
	return (await antwort.json()) as { zugestellt: number };
}

/** Nimmt eine Mitteilung von diesem Gerät, die sich erledigt hat. Von allein verschwindet sie auf dem iPhone nicht. */
export async function mitteilung_schliessen(marke: string): Promise<void> {
	try {
		const r = await navigator.serviceWorker?.getRegistration();
		for (const n of (await r?.getNotifications?.({ tag: marke })) ?? []) n.close();
	} catch {
		// Kein Service Worker, keine Mitteilungen: nichts aufzuräumen.
	}
}
