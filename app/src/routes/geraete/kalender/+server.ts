import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { kalender_waehlen } from '#lib/server/werte';
import { grund } from '#lib/server/log';

/** Kalender aus Home Assistant, für das Blatt „Aufgabe“. */
export const GET: RequestHandler = async () => {
	try {
		return json(await kalender_waehlen());
	} catch (e) {
		console.warn('Pleje: Kalender aus Home Assistant nicht lesbar:', grund(e));
		return json({ fehler: 'Home Assistant antwortet gerade nicht.' }, { status: 502 });
	}
};
