import type { RequestHandler } from './$types';
import { antworten } from '#lib/server/api_v1';
import { instanz_info } from '#lib/server/haushalt';
import { klopft_bei } from '#lib/server/klopfen';

/** Wer hier antwortet, und was der Schlüssel darf. Bei dem vom Anklopfen auch, bei wem es klopft. */
export const GET: RequestHandler = antworten(async ({ locals: { schluessel: s } }) => ({
	...(await instanz_info()),
	bereich: s?.bereich ?? null,
	...(s?.bereich === 'klopfen' ? { klopft_bei: klopft_bei(s.id) } : {})
}));
