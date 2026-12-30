/**
 * Mitteilungen aufs Handy (Web Push), Muster aus Vink. Pleje schickt die
 * Wochenmitteilung (woche.ts) und die Abendmitteilung (abend.ts). Pleje gehört
 * dem Haushalt: Wer sie mag, schaltet sie auf seinem Gerät ein, jede für sich.
 *
 * Kein Aufruf hier wirft nach außen.
 */
import { and, eq } from 'drizzle-orm';
import { sendNotification, setVapidDetails, WebPushError } from 'web-push';
import { VAPID_PRIVATE_KEY, VAPID_SUBJECT } from '$app/env/private';
import { VAPID_PUBLIC_KEY } from '$app/env/public';
import { db } from './db';
import { pushAnmeldung, type PushAnmeldung } from './db/schema';
import { grund } from './log';
import { fertig, gemeldet, geraet_weg, type Fertig } from './zuletzt';

const PROJEKT = 'https://github.com/bryggers/pleje';
/** Als Kontakt gilt eine E-Mail-Adresse mit `mailto:` oder eine Adresse mit https (RFC 8292). Eine auf localhost lehnt Apple ab. */
const taugt = (k: string) => /^mailto:[^\s<>@]+@[^\s<>@]+\.[^\s<>@.]+$/i.test(k) || (/^https:\/\/\S+$/i.test(k) && URL.canParse(k) && new URL(k).hostname !== 'localhost');

/**
 * Der Kontakt für den Push-Dienst. Mit einem, den er nicht nimmt, scheiterte jede Mitteilung: Eine reine
 * E-Mail-Adresse bekommt `mailto:` davor, statt allem anderen gilt die Vorgabe aus start.sh.
 */
function kontakt(angabe: string): string {
	const k = /^[^\s:<>@]+@[^\s:<>@]+$/.test(angabe) ? `mailto:${angabe}` : angabe;
	if (taugt(k)) return k;
	console.warn(`Pleje: VAPID_SUBJECT taugt nicht als Kontakt für den Push-Dienst, es gilt ${PROJEKT}. Gebraucht wird eine E-Mail-Adresse oder eine Adresse mit https.`);
	return PROJEKT;
}

let eingerichtet: boolean | undefined;
/** Kann Pleje Mitteilungen schicken? Ohne alle drei Werte nicht, und auch nicht mit unbrauchbaren Schlüsseln. */
export function push_bereit(): boolean {
	if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) return false;
	if (eingerichtet === undefined) {
		try {
			setVapidDetails(kontakt(VAPID_SUBJECT), VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
			eingerichtet = true;
		} catch (f) {
			console.error('Pleje: Die VAPID-Schlüssel sind unbrauchbar, es gibt keine Mitteilungen:', grund(f));
			eingerichtet = false;
		}
	}
	return eingerichtet;
}

export type Mitteilung = {
	titel: string;
	text?: string;
	/** Wohin ein Tipp auf die Mitteilung führt. */
	pfad?: string;
	/** Gleiche Marke ersetzt die vorige Mitteilung. */
	marke?: string;
	/** So lange versucht es der Push-Dienst, wenn das Gerät aus ist. Danach ist sie überholt. */
	gilt_stunden?: number;
};

/** Welche Mitteilung, zugleich die Spalte in `push_anmeldung`. */
export type MitteilungArt = 'woche' | 'abend';

/**
 * Danach gilt der Push-Dienst als verstummt. Reißt die Verbindung mitten in seiner Antwort
 * ab, meldet `web-push` nie wieder etwas, auch das eigene `timeout` greift dann nicht. Wer
 * darauf wartet, wartete für immer, und mit ihm alle anderen Geräte.
 */
const GEDULD_MS = 8000;
/** So lange bis zum zweiten Versuch, wenn der Push-Dienst nur kurz nicht konnte. */
const PAUSE_MS = 500;

async function senden(g: PushAnmeldung, inhalt: string, gilt_stunden: number) {
	let uhr: NodeJS.Timeout | undefined;
	const zu_lange = new Promise<never>((_, nein) => (uhr = setTimeout(() => nein(new Error('Der Push-Dienst antwortet nicht.')), GEDULD_MS)));
	const antwort = sendNotification({ endpoint: g.endpunkt, keys: { p256dh: g.p256dh, auth: g.auth } }, inhalt, {
		timeout: GEDULD_MS,
		TTL: gilt_stunden * 3600,
		urgency: 'normal'
	});
	await Promise.race([antwort, zu_lange]).finally(() => clearTimeout(uhr));
}

/** Überlastet, gestört oder die Leitung gerissen: Gleich noch einmal, dann geht es meist. Wer gar nicht antwortet, hat schon lange genug aufgehalten. */
const nur_kurz = (f: unknown) => (f instanceof WebPushError ? f.statusCode === 429 || f.statusCode >= 500 : typeof (f as { code?: unknown } | null)?.code === 'string');

async function an_geraet(g: PushAnmeldung, m: Fertig, gilt_stunden: number): Promise<boolean> {
	try {
		await senden(g, m.inhalt, gilt_stunden).catch(async (f) => {
			if (!nur_kurz(f)) throw f;
			await new Promise((weiter) => setTimeout(weiter, PAUSE_MS));
			await senden(g, m.inhalt, gilt_stunden);
		});
		gemeldet(g.endpunkt, m);
		await db.update(pushAnmeldung).set({ zuletztBenutztAm: new Date(), letzterFehler: null }).where(eq(pushAnmeldung.id, g.id));
		return true;
	} catch (fehler) {
		const code = fehler instanceof WebPushError ? fehler.statusCode : 0;
		if (code === 404 || code === 410) {
			// Vom Home-Bildschirm geworfen oder vom Browser aufgeräumt.
			await db.delete(pushAnmeldung).where(eq(pushAnmeldung.id, g.id)).catch(() => undefined);
			geraet_weg(g.endpunkt);
			console.warn(`Pleje: Push-Anmeldung ${g.geraetename ?? g.id} ist abgelaufen, entfernt.`);
		} else {
			// `web-push` sagt nur „unexpected response code“. Woran es lag, steht in der Antwort, bei Apple etwa BadJwtToken.
			const text = fehler instanceof WebPushError ? `Antwort ${code} ${String(fehler.body ?? '').replace(/[\p{C}\s]+/gu, ' ').slice(0, 200)}`.trim() : fehler instanceof Error ? fehler.message : String(fehler);
			console.error(`Pleje: Push an ${g.geraetename ?? g.id} fehlgeschlagen:`, text);
			await db
				.update(pushAnmeldung)
				.set({ letzterFehler: `${new Date().toISOString()} ${text}`.slice(0, 300) })
				.where(eq(pushAnmeldung.id, g.id))
				.catch(() => undefined);
		}
		return false;
	}
}

/** An alle Geräte, die diese Art eingeschaltet haben, oder nur an die einer Person. `alle`: an jedes, das überhaupt etwas bekommt. Zurück kommt, wie viele angenommen haben. */
export async function verschicken(art: MitteilungArt | 'alle', { gilt_stunden = 12, ...m }: Mitteilung, benutzer_id?: string): Promise<{ geraete: number; zugestellt: number }> {
	if (!push_bereit()) return { geraete: 0, zugestellt: 0 };
	const geraete = await db
		.select()
		.from(pushAnmeldung)
		.where(and(art === 'alle' ? undefined : eq(pushAnmeldung[art], true), benutzer_id === undefined ? undefined : eq(pushAnmeldung.benutzerId, benutzer_id)));
	const f = fertig(m);
	const ergebnisse = await Promise.all(geraete.map((g) => an_geraet(g, f, gilt_stunden)));
	return { geraete: geraete.length, zugestellt: ergebnisse.filter(Boolean).length };
}
