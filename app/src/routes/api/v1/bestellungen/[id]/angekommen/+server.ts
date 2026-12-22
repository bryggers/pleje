import type { RequestHandler } from './$types';
import { antworten, kennung } from '#lib/server/api_v1';
import { angekommen } from '#lib/server/material';

export const POST: RequestHandler = antworten(async ({ params }) => {
	const id = kennung(params.id);
	await angekommen(id);
	return { id, angekommen: true };
});
