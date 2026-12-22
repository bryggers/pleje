import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/** Wer (wieder) angemeldet ist, hat hier nichts verloren. */
export const load: PageServerLoad = ({ locals }) => {
	if (locals.benutzer) redirect(303, '/faellig');
};
