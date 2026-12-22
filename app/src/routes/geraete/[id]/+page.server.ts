import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { PAPERLESS_URL } from '$app/env/private';
import { geraet_lesen, geraete_wahl } from '#lib/server/pflege';
import { material_lesen } from '#lib/server/material';
import { erledigen_aktion, zuruecknehmen_aktion } from '#lib/server/aktionen';
import {
	aufgabe_entfernen_aktion,
	aufgabe_sichern_aktion,
	bezuege_lesen,
	geraet_entfernen_aktion,
	geraet_sichern_aktion,
	raeume_lesen
} from '#lib/server/bearbeiten';

export const load: PageServerLoad = async ({ params, depends }) => {
	depends('app:pflege');
	const id = Number(params.id);
	const g = Number.isInteger(id) ? await geraet_lesen(id) : null;
	if (!g) error(404, 'Dieses Gerät gibt es nicht (mehr).');
	return {
		...g,
		geraete: await geraete_wahl(),
		raeume: await raeume_lesen(),
		bezuege: await bezuege_lesen(),
		material_namen: (await material_lesen()).map((m) => m.name),
		paperless: g.geraet.paperlessId && PAPERLESS_URL ? `${PAPERLESS_URL}/documents/${g.geraet.paperlessId}/details` : null
	};
};

export const actions: Actions = {
	erledigen: erledigen_aktion,
	zuruecknehmen: zuruecknehmen_aktion,
	geraet: geraet_sichern_aktion,
	geraet_entfernen: geraet_entfernen_aktion,
	aufgabe: aufgabe_sichern_aktion,
	aufgabe_entfernen: aufgabe_entfernen_aktion
};
