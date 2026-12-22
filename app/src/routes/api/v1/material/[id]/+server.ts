import type { RequestHandler } from './$types';
import { antworten, kennung, koerper } from '#lib/server/api_v1';
import { EingabeFehler } from '#lib/server/fehler';
import { bestand_setzen } from '#lib/server/material';

export const PATCH: RequestHandler = antworten(async ({ params, request }) => {
	const d = await koerper(request);
	if (d.bestand !== null && typeof d.bestand !== 'number') throw new EingabeFehler('„bestand“ bitte als ganze Zahl; null heißt nicht gezählt.');
	return await bestand_setzen(kennung(params.id), d.bestand);
});
