import type { Actions, PageServerLoad } from './$types';
import { verlauf_lesen } from '#lib/server/pflege';
import { zuruecknehmen_aktion } from '#lib/server/aktionen';

export const load: PageServerLoad = async ({ depends }) => {
	depends('app:pflege');
	return { eintraege: await verlauf_lesen({ grenze: 500, buendeln: true }) };
};

export const actions: Actions = { zuruecknehmen: zuruecknehmen_aktion };
