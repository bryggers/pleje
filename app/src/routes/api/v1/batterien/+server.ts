import type { RequestHandler } from './$types';
import { antworten, batterie_json } from '#lib/server/api_v1';
import { batterien_mit_stand } from '#lib/server/pflege';

export const GET: RequestHandler = antworten(async () => {
	const b = await batterien_mit_stand();
	return {
		bekannt: b.ok,
		styr: b.styr,
		zahlen: b.zahl,
		batterien: b.liste.map(batterie_json),
		zettel: b.zettel.map((z) => ({ typ: z.typ, menge: z.n, vorrat: z.vorrat, fehlt: z.fehlt, auf_der_liste: z.auf_der_liste }))
	};
});
