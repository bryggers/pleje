import type { RequestHandler } from './$types';
import { antworten, material_json } from '#lib/server/api_v1';
import { material_mit_stand } from '#lib/server/pflege';

export const GET: RequestHandler = antworten(async () => ({ material: (await material_mit_stand()).map(material_json) }));
