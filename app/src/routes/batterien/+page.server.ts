import type { Actions, PageServerLoad } from './$types';
import { batterie_gewechselt, batterien_mit_stand, batteriewechsel_loeschen } from '#lib/server/pflege';
import { datum_feld, falsch, text_feld, zahl_feld } from '#lib/server/formular';
import { ha } from '#lib/server/ha';
import { batterie_ausblenden } from '#lib/server/quelle';
import { auf_die_liste, styr, zellvorrat } from '#lib/server/styr';

export const load: PageServerLoad = async ({ depends }) => {
	depends('app:pflege');
	return { ...(await batterien_mit_stand()), verbunden: await ha.bereit() };
};

export const actions: Actions = {
	gewechselt: async ({ request, locals }) => {
		const form = await request.formData();
		const id = text_feld(form, 'id', 200);
		const am = datum_feld(form, 'am');
		if (!id || !am) return falsch('Welches Gerät?');
		const r = await batterie_gewechselt({ id, am, benutzer_id: locals.benutzer?.id ?? null });
		if (!r) return falsch('Dieses Gerät kennt Home Assistant nicht mehr.');
		return { wechsel_id: r.id, name: r.name, hinweise: r.hinweise };
	},
	/** Eine, die hier nichts verloren hat, etwa ein Akku. */
	ausblenden: async ({ request }) => {
		const id = text_feld(await request.formData(), 'id', 200);
		if (!id) return falsch('Welches Gerät?');
		await batterie_ausblenden(id, true);
		return { ok: true };
	},
	/** Mit `id` nur diese, sonst alle. */
	einblenden: async ({ request }) => {
		await batterie_ausblenden(text_feld(await request.formData(), 'id', 200), false);
		return { ok: true };
	},
	/** Fehlende Zellen eines Typs auf die Einkaufsliste in Styr. */
	liste: async ({ request }) => {
		if (!(await styr.bereit())) return falsch('Styr ist nicht angebunden.');
		const form = await request.formData();
		const typ = text_feld(form, 'typ', 20);
		const menge = zahl_feld(form, 'menge');
		if (!typ || !menge) return falsch('Welche Zellen?');
		const v = (await zellvorrat([typ])).je_typ.get(typ);
		try {
			const r = await auf_die_liste(v?.name ?? `Batterien ${typ}`, menge);
			return { schon_drauf: r.schon_drauf };
		} catch {
			return falsch('Styr hat den Eintrag nicht angenommen.');
		}
	},
	zuruecknehmen: async ({ request }) => {
		const id = zahl_feld(await request.formData(), 'id');
		if (id === null || !(await batteriewechsel_loeschen(id))) return falsch('Das war schon weg.');
		return { ok: true };
	}
};
