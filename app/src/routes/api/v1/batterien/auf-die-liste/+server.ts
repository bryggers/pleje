import type { RequestHandler } from './$types';
import { antworten } from '#lib/server/api_v1';
import { fehlende_auf_die_liste } from '#lib/server/pflege';

export const POST: RequestHandler = antworten(async () => ({ eingetragen: await fehlende_auf_die_liste() }));
