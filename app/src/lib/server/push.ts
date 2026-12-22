/**
 * Mitteilungen aufs Handy (Web Push), Muster aus Vink. Pleje schickt nur
 * die Wochenmitteilung (lib/server/woche.ts), an alle angemeldeten Geräte:
 * Pleje gehört dem Haushalt, und wer mag, schaltet sie auf seinem Gerät ein.
 *
 * Kein Aufruf hier wirft nach außen.
 */
import { eq } from 'drizzle-orm';
import { sendNotification, setVapidDetails, WebPushError } from 'web-push';
import { VAPID_PRIVATE_KEY, VAPID_SUBJECT } from '$app/env/private';
import { VAPID_PUBLIC_KEY } from '$app/env/public';
import { db } from './db';
import { pushAnmeldung, type PushAnmeldung } from './db/schema';

export function push_bereit(): boolean {
	return Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT);
}

let eingerichtet = false;
function einrichten(): boolean {
	if (!push_bereit()) return false;
	if (!eingerichtet) {
		setVapidDetails(VAPID_SUBJECT!, VAPID_PUBLIC_KEY!, VAPID_PRIVATE_KEY!);
		eingerichtet = true;
	}
	return true;
}

export type Mitteilung = {
	titel: string;
	text?: string;
	/** Wohin ein Tipp auf die Mitteilung führt. */
	pfad?: string;
	/** Gleiche Marke ersetzt die vorige Mitteilung. */
	marke?: string;
};

async function an_geraet(g: PushAnmeldung, nutzlast: string): Promise<boolean> {
	try {
		// Die Woche gilt bis zum Abend; danach ist die Mitteilung überholt.
		await sendNotification({ endpoint: g.endpunkt, keys: { p256dh: g.p256dh, auth: g.auth } }, nutzlast, {
			timeout: 8000,
			TTL: 12 * 3600,
			urgency: 'normal'
		});
		await db.update(pushAnmeldung).set({ zuletztBenutztAm: new Date(), letzterFehler: null }).where(eq(pushAnmeldung.id, g.id));
		return true;
	} catch (fehler) {
		const code = fehler instanceof WebPushError ? fehler.statusCode : 0;
		if (code === 404 || code === 410) {
			// Vom Home-Bildschirm geworfen oder vom Browser aufgeräumt.
			await db.delete(pushAnmeldung).where(eq(pushAnmeldung.id, g.id));
			console.warn(`Pleje: Push-Anmeldung ${g.geraetename ?? g.id} ist abgelaufen, entfernt.`);
		} else {
			const text = fehler instanceof Error ? fehler.message : String(fehler);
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

/** An alle angemeldeten Geräte; zurück kommt, wie viele angenommen haben. */
export async function an_alle(m: Mitteilung): Promise<{ geraete: number; zugestellt: number }> {
	if (!einrichten()) return { geraete: 0, zugestellt: 0 };
	const geraete = await db.select().from(pushAnmeldung);
	const ergebnisse = await Promise.all(geraete.map((g) => an_geraet(g, JSON.stringify(m))));
	return { geraete: geraete.length, zugestellt: ergebnisse.filter(Boolean).length };
}

/** An die Geräte eines Benutzers (Probe aus den Einstellungen). */
export async function an_benutzer(benutzer_id: string, m: Mitteilung): Promise<number> {
	if (!einrichten()) return 0;
	const geraete = await db.select().from(pushAnmeldung).where(eq(pushAnmeldung.benutzerId, benutzer_id));
	const ergebnisse = await Promise.all(geraete.map((g) => an_geraet(g, JSON.stringify(m))));
	return ergebnisse.filter(Boolean).length;
}
