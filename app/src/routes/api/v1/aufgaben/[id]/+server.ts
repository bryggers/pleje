import type { RequestHandler } from './$types';
import { antworten, aufgabe_json, kennung } from '#lib/server/api_v1';
import { aufgabe_lesen } from '#lib/server/pflege';

export const GET: RequestHandler = antworten(async ({ params, locals }) => ({ aufgabe: aufgabe_json(await aufgabe_lesen(kennung(params.id)), locals.schluessel?.haFreigaben) }));
