import type { RequestHandler } from './$types';
import { antworten, kennung, koerper } from '#lib/server/api_v1';
import { EingabeFehler } from '#lib/server/fehler';
import { bestellen } from '#lib/server/material';

export const POST: RequestHandler = antworten(async ({ params, request, locals }) => {
	const { menge = 1 } = await koerper(request);
	if (typeof menge !== 'number' || !Number.isInteger(menge) || menge < 1) throw new EingabeFehler('„menge“ bitte als ganze Zahl ab 1.');
	return { bestellung_id: await bestellen(kennung(params.id), menge, locals.benutzer?.id ?? null) };
});
