import type { Actions, PageServerLoad } from './$types';
import { PROBEDATEN } from '$app/env/private';
import { als_aktion } from '#lib/server/fehler';
import { zeilen_feld } from '#lib/server/formular';
import { ha, ha_schweigt } from '#lib/server/ha';
import { ha_anlegen, ha_uebersicht, ha_zuruecknehmen } from '#lib/server/ha_uebernehmen';

export const load: PageServerLoad = async ({ depends }) => {
	depends('app:pflege');
	const nichts = { vorschlaege: [], weitere: [] };
	const verbunden = PROBEDATEN || (await ha.bereit());
	if (!verbunden) return { verbunden, fehler: 'Nicht verbunden', ...nichts };
	try {
		return { verbunden, fehler: null, ...(await ha_uebersicht()) };
	} catch (e) {
		// Mehr steht im Log (lib/server/ha_register.ts).
		return { verbunden, fehler: ha_schweigt(e), ...nichts };
	}
};

export const actions: Actions = {
	anlegen: als_aktion(async ({ request }) => ha_anlegen(zeilen_feld(await request.formData(), 'geraete'))),
	zuruecknehmen: als_aktion(async ({ request }) => {
		const form = await request.formData();
		const zahlen = (name: string) => String(form.get(name) ?? '').split(',').map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
		await ha_zuruecknehmen({ geraete: zahlen('geraete'), raeume: zahlen('raeume') });
		return { ok: true };
	})
};
