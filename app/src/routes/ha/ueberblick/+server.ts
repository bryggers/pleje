import type { RequestHandler } from './$types';
import { timingSafeEqual } from 'node:crypto';
import { UEBERBLICK_SCHLUESSEL } from '$app/env/private';
import { aufgaben_mit_stand, material_mit_stand } from '#lib/server/pflege';
import { abends_offen, morgenzeile } from '#lib/server/ueberblick';

/**
 * Für Home Assistant: `morgen` als REST-Sensor, `abend` als `rest_command`. Der Schlüssel steht im
 * Kopf, nicht in der Adresse: HA schreibt Adressen ins Log.
 */
export const GET: RequestHandler = async ({ request }) => {
	const soll = Buffer.from(`Bearer ${UEBERBLICK_SCHLUESSEL ?? ''}`);
	const ist = Buffer.from(request.headers.get('authorization') ?? '');
	if (!UEBERBLICK_SCHLUESSEL || ist.length !== soll.length || !timingSafeEqual(ist, soll)) {
		return new Response('nicht erlaubt\n', { status: 401 });
	}
	const aufgaben = await aufgaben_mit_stand();
	return Response.json({ morgen: morgenzeile(aufgaben, await material_mit_stand(aufgaben)), abend: abends_offen(aufgaben) });
};
