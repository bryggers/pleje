import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ha_schweigt } from '#lib/server/ha';
import { ha_optionen } from '#lib/server/ha_optionen';
import { grund } from '#lib/server/log';

/** Was Pleje aus Home Assistant benutzt; lädt erst mit dem Blatt, die Liste der Zustände ist groß. */
export const GET: RequestHandler = async () => {
	try {
		return json(await ha_optionen());
	} catch (e) {
		console.warn('Pleje: Optionen für Home Assistant nicht lesbar:', grund(e));
		return json({ fehler: ha_schweigt(e) }, { status: 502 });
	}
};
