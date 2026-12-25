import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { aufgaben_mit_stand } from '#lib/server/pflege';
import { heute } from '#lib/faellig';
import { jahresplan } from '#lib/jahr';

export const load: PageServerLoad = async ({ params, depends }) => {
	depends('app:pflege');
	const plan = jahresplan(await aufgaben_mit_stand(), heute());
	const m = plan.monate.find((x) => x.monat === params.monat);
	if (!m) {
		// „Dezember 2026“ stand noch offen, als der Januar begann: Was davon übrig ist, steht jetzt im laufenden Monat.
		if (/^\d{4}-\d{2}$/.test(params.monat) && params.monat < plan.monate[0].monat) redirect(303, '/faellig/jahr');
		error(404, 'Diesen Monat zeigt der Jahresplan nicht.');
	}
	return { monat: m.monat, eintraege: m.eintraege, monatlich: plan.monatlich.length };
};
