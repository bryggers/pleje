import type { Actions, PageServerLoad } from './$types';
import { als_aktion, EingabeFehler } from '#lib/server/fehler';
import { zeilen_feld } from '#lib/server/formular';
import { geraete_namen, vorlagen_anlegen } from '#lib/server/vorlagen';

export const load: PageServerLoad = async ({ depends }) => {
	depends('app:pflege');
	return { vorhanden: (await geraete_namen()).map((n) => n.trim().toLocaleLowerCase('de')) };
};

export const actions: Actions = {
	anlegen: als_aktion(async ({ request }) => {
		const zahl = await vorlagen_anlegen(zeilen_feld(await request.formData(), 'geraete'));
		if (!zahl) throw new EingabeFehler('Bitte mindestens ein Gerät wählen, das es noch nicht gibt.');
		return { zahl };
	})
};
