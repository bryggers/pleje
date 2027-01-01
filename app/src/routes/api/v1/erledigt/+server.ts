import type { RequestHandler } from './$types';
import { heute, plus } from '#lib/faellig';
import { antworten, verlauf_json, zahl_aus } from '#lib/server/api_v1';
import { verlauf_lesen } from '#lib/server/pflege';

export const GET: RequestHandler = antworten(async ({ url, locals }) => {
	const tage = zahl_aus(url, 'tage', 7, 1, 3650);
	return { eintraege: (await verlauf_lesen({ ab: plus(heute(), 1 - tage, 'tage'), grenze: 10_000 })).map((e) => verlauf_json(e, locals.schluessel?.haFreigaben)) };
});
