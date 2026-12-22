import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/** Die App öffnet mit dem, was fällig ist. */
export const load: PageServerLoad = () => {
	redirect(307, '/faellig');
};
