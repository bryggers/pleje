import type { Actions, PageServerLoad } from './$types';
import { geraete_nach_raum } from '#lib/server/pflege';
import { geraet_sichern_aktion, raeume_lesen } from '#lib/server/bearbeiten';

export const load: PageServerLoad = async ({ depends }) => {
	depends('app:pflege');
	const [gruppen, raeume] = await Promise.all([geraete_nach_raum(), raeume_lesen()]);
	return { gruppen, raeume };
};

export const actions: Actions = { geraet: geraet_sichern_aktion };
