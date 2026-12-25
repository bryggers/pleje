import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { foto_lesen } from '#lib/server/anleitung';

/** Ein Foto der Anleitung, nur angemeldet (hooks.server.ts). Neue Fotos bekommen neue Nummern. */
export const GET: RequestHandler = async ({ params }) => {
	const daten = /^\d{1,9}$/.test(params.id) ? await foto_lesen(Number(params.id)) : null;
	if (!daten) error(404, 'Dieses Foto gibt es nicht mehr.');
	return new Response(new Uint8Array(daten), {
		headers: {
			'content-type': 'image/jpeg',
			'x-content-type-options': 'nosniff',
			'cache-control': 'private, max-age=31536000, immutable'
		}
	});
};
