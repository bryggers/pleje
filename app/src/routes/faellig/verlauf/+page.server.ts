import type { Actions, PageServerLoad } from './$types';
import { jahreszahlen, verlauf_stueck } from '#lib/server/pflege';
import { zuruecknehmen_aktion } from '#lib/server/aktionen';

export const load: PageServerLoad = async ({ depends }) => {
	depends('app:pflege');
	const [{ zeilen, weiter }, jahre] = await Promise.all([verlauf_stueck(), jahreszahlen()]);
	return { eintraege: zeilen, weiter, jahre };
};

export const actions: Actions = { zuruecknehmen: zuruecknehmen_aktion };
