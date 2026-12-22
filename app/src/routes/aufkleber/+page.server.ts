import type { PageServerLoad } from './$types';
import { direkte_origin_lesen } from '#lib/server/ingress';
import { geraete_nach_raum } from '#lib/server/pflege';

export const load: PageServerLoad = async ({ depends, locals, url }) => {
	depends('app:pflege');
	return {
		/** Adresse für die Codes. Die von Ingress gilt nur in Home Assistant; ohne ORIGIN gibt es keine. */
		adresse: locals.ingressPfad ? direkte_origin_lesen() : url.origin,
		gruppen: (await geraete_nach_raum()).map((g) => ({
			raum: g.raum,
			geraete: g.geraete.map((x) => ({ id: x.id, name: x.name }))
		}))
	};
};
