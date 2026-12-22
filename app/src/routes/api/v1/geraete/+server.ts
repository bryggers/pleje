import type { RequestHandler } from './$types';
import { antworten, faelligkeit_json } from '#lib/server/api_v1';
import { geraete_nach_raum } from '#lib/server/pflege';

export const GET: RequestHandler = antworten(async () => ({
	geraete: (await geraete_nach_raum()).flatMap((r) =>
		r.geraete.map((g) => ({
			id: g.id,
			name: g.name,
			art: g.art,
			raum: g.raum,
			aufgaben: g.aufgaben,
			faellig: g.faellig,
			naechste: g.naechste ? { id: g.naechste.id, titel: g.naechste.titel, ...faelligkeit_json(g.naechste.faellig) } : null,
			pfad: `/geraete/${g.id}`
		}))
	)
}));
