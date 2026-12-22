import type { RequestHandler } from './$types';
import { antworten, kennung } from '#lib/server/api_v1';
import { EingabeFehler } from '#lib/server/fehler';
import { batteriewechsel_loeschen } from '#lib/server/pflege';

export const DELETE: RequestHandler = antworten(async ({ params }) => {
	const id = kennung(params.id);
	if (!(await batteriewechsel_loeschen(id))) throw new EingabeFehler('Das war schon weg.', 404);
	return { id, zurueckgenommen: true };
});
