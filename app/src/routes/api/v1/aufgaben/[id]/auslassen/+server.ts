import type { RequestHandler } from './$types';
import { antworten, aufgabe_json, kennung, koerper, tag_feld, wer } from '#lib/server/api_v1';
import { auslassen } from '#lib/server/bearbeiten';
import { aufgabe_lesen } from '#lib/server/pflege';

export const POST: RequestHandler = antworten(async (e) => {
	const id = kennung(e.params.id);
	// Einen Körper brauchte es hier nie. Was nicht zu lesen ist, stört deshalb nicht.
	const { termin }: { termin?: unknown } = await koerper(e.request).catch(() => ({}));
	const erledigt_id = await auslassen(id, wer(e), tag_feld(termin, 'termin'));
	return { erledigt_id, aufgabe: aufgabe_json(await aufgabe_lesen(id), e.locals.schluessel?.haFreigaben) };
});
