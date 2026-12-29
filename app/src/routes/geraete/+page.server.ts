import type { Actions, PageServerLoad } from './$types';
import { PROBEDATEN } from '$app/env/private';
import { ha } from '#lib/server/ha';
import { geraete_nach_raum } from '#lib/server/pflege';
import { geraet_sichern_aktion, raeume_lesen } from '#lib/server/bearbeiten';

export const load: PageServerLoad = async ({ depends }) => {
	depends('app:pflege');
	const [gruppen, raeume, verbunden] = await Promise.all([geraete_nach_raum(), raeume_lesen(), ha.bereit()]);
	return { gruppen, raeume, ha: PROBEDATEN || verbunden };
};

export const actions: Actions = { geraet: geraet_sichern_aktion };
