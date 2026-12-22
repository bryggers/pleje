import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/** Bis 2026-12-22 ein eigener Tab; alte Links führen weiter. */
export const load: PageServerLoad = () => {
	redirect(307, '/faellig/verlauf');
};
