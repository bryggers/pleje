import type { RequestHandler } from './$types';
import { antworten, aufgabe_json, kennung, koerper, tag_feld } from '#lib/server/api_v1';
import { verschieben } from '#lib/server/bearbeiten';
import { EingabeFehler } from '#lib/server/fehler';
import { aufgabe_lesen } from '#lib/server/pflege';

export const POST: RequestHandler = antworten(async ({ params, request, locals }) => {
	const id = kennung(params.id);
	const d = await koerper(request);
	if (!('bis' in d)) throw new EingabeFehler('„bis“ fehlt; null hebt die Verschiebung auf.');
	await verschieben(id, tag_feld(d.bis, 'bis'));
	return { aufgabe: aufgabe_json(await aufgabe_lesen(id), locals.schluessel?.haFreigaben) };
});
