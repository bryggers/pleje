import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { pushAnmeldung } from '#lib/server/db/schema';

type Eingang = {
	anmeldung?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
	geraetename?: string;
	/** Was dieses Gerät bekommen soll. Fehlt es, bleibt es, wie es ist, bei einem neuen beides. */
	woche?: boolean;
	abend?: boolean;
};

/** Dorthin schickt Pleje später von selbst Anfragen: nur zu einem Dienst im Netz mit richtigem Namen, nie zu Nachbarn im Haus. */
function ist_push_dienst(adresse: string): boolean {
	if (!URL.canParse(adresse)) return false;
	const { protocol, hostname, username, port } = new URL(adresse);
	return protocol === 'https:' && !username && !port && /\.[a-z]{2,}$/.test(hostname) && !/\.(?:local|localhost|internal|lan|home|arpa|ts\.net|fritz\.box)$/.test(hostname);
}

/**
 * Traegt ein Geraet fuer Mitteilungen ein.
 *
 * Ein Eintrag je Geraet, nicht je Benutzer (iPhone und iPad).
 * Der Endpunkt ist eindeutig; meldet sich dasselbe Geraet erneut an
 * (neue Schluessel nach einem Browser-Update), wird die Zeile
 * aufgefrischt statt verdoppelt.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.benutzer) error(401, 'Nicht angemeldet.');

	const eingang = ((await request.json().catch(() => null)) ?? {}) as Eingang;
	const endpunkt = eingang.anmeldung?.endpoint;
	const p256dh = eingang.anmeldung?.keys?.p256dh;
	const auth = eingang.anmeldung?.keys?.auth;

	if (!endpunkt || !p256dh || !auth) error(400, 'Unvollständige Anmeldung.');
	if (!ist_push_dienst(endpunkt)) error(400, 'Das ist kein Push-Dienst.');
	const arten = {
		...(typeof eingang.woche === 'boolean' ? { woche: eingang.woche } : {}),
		...(typeof eingang.abend === 'boolean' ? { abend: eingang.abend } : {})
	};

	await db
		.insert(pushAnmeldung)
		.values({
			benutzerId: locals.benutzer.id,
			endpunkt,
			p256dh,
			auth,
			geraetename: String(eingang.geraetename ?? '').slice(0, 60) || null,
			zuletztBenutztAm: new Date(),
			...arten
		})
		.onConflictDoUpdate({
			target: pushAnmeldung.endpunkt,
			set: {
				// Auch der Benutzer wird gesetzt: Auf einem geteilten Geraet
				// gehoert die Anmeldung dem, der zuletzt angemeldet war.
				benutzerId: locals.benutzer.id,
				p256dh,
				auth,
				geraetename: String(eingang.geraetename ?? '').slice(0, 60) || null,
				zuletztBenutztAm: new Date(),
				...arten
			}
		});

	return json({ erfolg: true });
};
