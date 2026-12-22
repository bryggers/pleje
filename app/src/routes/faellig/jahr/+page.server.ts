import type { PageServerLoad } from './$types';
import { aufgaben_mit_stand } from '#lib/server/pflege';
import { heute } from '#lib/faellig';
import { jahresplan } from '#lib/jahr';

export const load: PageServerLoad = async ({ depends }) => {
	depends('app:pflege');
	return jahresplan(await aufgaben_mit_stand(), heute());
};
