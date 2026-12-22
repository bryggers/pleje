import type { RequestHandler } from './$types';
import { antworten } from '#lib/server/api_v1';
import { instanz_info } from '#lib/server/haushalt';

export const GET: RequestHandler = antworten(async ({ locals }) => ({ ...(await instanz_info()), bereich: locals.schluessel?.bereich ?? null }));
