import type { Actions, PageServerLoad } from './$types';
import { aufgaben_mit_stand, geraete_wahl, material_mit_stand } from '#lib/server/pflege';
import { ohne_material } from '#lib/material';
import {
	angekommen_aktion,
	angekommen_zurueck_aktion,
	auffuellen_aktion,
	auffuellen_zurueck_aktion,
	bestellen_aktion,
	liste_aktion,
	liste_zurueck_aktion,
	material_entfernen_aktion,
	material_neu_aktion,
	material_sichern_aktion,
	stornieren_aktion
} from '#lib/server/material';

export const load: PageServerLoad = async ({ depends }) => {
	depends('app:pflege');
	const aufgaben = await aufgaben_mit_stand();
	return { material: await material_mit_stand(aufgaben), aufgaben: ohne_material(aufgaben), geraete: await geraete_wahl() };
};

export const actions: Actions = {
	neu: material_neu_aktion,
	bestellen: bestellen_aktion,
	angekommen: angekommen_aktion,
	angekommen_zurueck: angekommen_zurueck_aktion,
	auffuellen: auffuellen_aktion,
	auffuellen_zurueck: auffuellen_zurueck_aktion,
	liste: liste_aktion,
	liste_zurueck: liste_zurueck_aktion,
	stornieren: stornieren_aktion,
	sichern: material_sichern_aktion,
	entfernen: material_entfernen_aktion
};
