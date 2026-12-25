import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ist_tag } from '#lib/faellig';
import { verlauf_stueck } from '#lib/server/pflege';

/** Wie es unten im Verlauf weitergeht, mit `geraet` in dem eines Geräts. Mit `bis` alles bis zu diesem Tag, leer: bis zum Anfang. */
export const GET: RequestHandler = async ({ url }) => {
	const [vor, bis, geraet] = ['vor', 'bis', 'geraet'].map((n) => url.searchParams.get(n));
	if (!ist_tag(vor) || (bis && !ist_tag(bis)) || (geraet && !/^\d{1,9}$/.test(geraet))) error(400, 'So geht der Verlauf nicht weiter.');
	return json(await verlauf_stueck({ geraet_id: geraet ? Number(geraet) : undefined, vor, bis: bis === null ? undefined : bis || null }));
};
