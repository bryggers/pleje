import type { RequestHandler } from './$types';
import { antworten, aufgabe_json, kennung, wer } from '#lib/server/api_v1';
import { auslassen } from '#lib/server/bearbeiten';
import { aufgabe_lesen } from '#lib/server/pflege';

export const POST: RequestHandler = antworten(async (e) => {
	const id = kennung(e.params.id);
	const erledigt_id = await auslassen(id, wer(e));
	return { erledigt_id, aufgabe: aufgabe_json(await aufgabe_lesen(id)) };
});
