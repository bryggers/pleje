import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/** Am 2026-12-22 zum eigenen Tab geworden; alte Links führen weiter. */
export const load: PageServerLoad = () => {
	redirect(307, '/material');
};
