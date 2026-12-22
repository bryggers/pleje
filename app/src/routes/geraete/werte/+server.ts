import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { werte_suchen } from '#lib/server/werte';
import { grund } from '#lib/server/log';

/** Suche nach einem Wert aus Home Assistant, für das Blatt „Aufgabe“ und die Einstellungen. */
export const GET: RequestHandler = async ({ url }) => {
	try {
		return json(await werte_suchen((url.searchParams.get('suche') ?? '').slice(0, 80)));
	} catch (e) {
		console.warn('Pleje: Werte aus Home Assistant nicht lesbar:', grund(e));
		return json({ fehler: 'Home Assistant antwortet gerade nicht.' }, { status: 502 });
	}
};
