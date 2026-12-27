import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { gefunden, ist_partner, lage } from '#lib/server/klopfen';

/** Für die Einstellungen: ohne `app`, wer nebenan antwortet, mit `app`, wie es um das eigene Klopfen steht. */
export const GET: RequestHandler = async ({ url }) => {
	const app = url.searchParams.get('app');
	return json(ist_partner(app) ? await lage(app) : { gefunden: await gefunden() }, { headers: { 'cache-control': 'no-store' } });
};
