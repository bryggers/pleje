import type { RequestHandler } from './$types';
import { timingSafeEqual } from 'node:crypto';
import { UEBERBLICK_SCHLUESSEL } from '$app/env/private';
import { aufgaben_mit_stand } from '#lib/server/pflege';
import { morgenzeile } from '#lib/server/ueberblick';

/**
 * Für den REST-Sensor in HA (Muster Torterei). Der Schlüssel steht im
 * Kopf, nicht in der Adresse: HA schreibt Adressen ins Log.
 */
export const GET: RequestHandler = async ({ request }) => {
	const soll = Buffer.from(`Bearer ${UEBERBLICK_SCHLUESSEL ?? ''}`);
	const ist = Buffer.from(request.headers.get('authorization') ?? '');
	if (!UEBERBLICK_SCHLUESSEL || ist.length !== soll.length || !timingSafeEqual(ist, soll)) {
		return new Response('nicht erlaubt\n', { status: 401 });
	}
	return Response.json({ morgen: morgenzeile(await aufgaben_mit_stand()) });
};
