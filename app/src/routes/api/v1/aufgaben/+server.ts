import type { RequestHandler } from './$types';
import { STAND_RANG, heute } from '#lib/faellig';
import { antworten, aufgabe_json } from '#lib/server/api_v1';
import { EingabeFehler } from '#lib/server/fehler';
import { aufgaben_mit_stand } from '#lib/server/pflege';

export const GET: RequestHandler = antworten(async ({ url, locals }) => {
	const staende = url.searchParams.get('stand')?.split(',').filter(Boolean);
	const falsch = staende?.find((s) => !Object.hasOwn(STAND_RANG, s));
	if (falsch) throw new EingabeFehler(`„stand“ kennt nur ${Object.keys(STAND_RANG).join(', ')}.`);
	const aufgaben = await aufgaben_mit_stand();
	return { heute: heute(), aufgaben: aufgaben.filter((a) => !staende?.length || staende.includes(a.faellig.stand)).map((a) => aufgabe_json(a, locals.schluessel?.haFreigaben)) };
});
