import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { aufgaben_mit_stand } from '#lib/server/pflege';
import { heute } from '#lib/faellig';
import { jahresplan } from '#lib/jahr';

export const load: PageServerLoad = async ({ params, depends }) => {
	depends('app:pflege');
	const plan = jahresplan(await aufgaben_mit_stand(), heute());
	const m = plan.monate.find((x) => x.monat === params.monat);
	if (!m) error(404, 'Diesen Monat zeigt der Jahresplan nicht.');
	return { monat: m.monat, eintraege: m.eintraege, monatlich: plan.monatlich.length };
};
