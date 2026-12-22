import type { Actions, PageServerLoad } from './$types';
import { ha } from '#lib/server/ha';
import { geraete_namen } from '#lib/server/vorlagen';
import { aufgaben_mit_stand, batterien_mit_stand, material_mit_stand } from '#lib/server/pflege';
import { anleitung_aktion, foto_neu_aktion, foto_weg_aktion } from '#lib/server/anleitung';
import { zu_bestellen } from '#lib/material';
import { auslassen_aktion, erledigen_aktion, verschieben_aktion, zuruecknehmen_aktion } from '#lib/server/aktionen';

export const load: PageServerLoad = async ({ depends }) => {
	depends('app:pflege');
	const [aufgaben, b] = await Promise.all([aufgaben_mit_stand(), batterien_mit_stand()]);
	const material = await material_mit_stand(aufgaben);
	return {
		bestellen: material.filter(zu_bestellen),
		ueberfaellig: aufgaben.filter((a) => a.faellig.stand === 'ueberfaellig'),
		woche: aufgaben.filter((a) => a.faellig.stand === 'woche'),
		bald: aufgaben.filter((a) => a.faellig.stand === 'bald'),
		ohne_wert: aufgaben.filter((a) => a.faellig.stand === 'unbekannt').length,
		gesamt: aufgaben.length,
		/** Noch gar nichts da: Dann zeigt die Seite, wie man anfängt. */
		anfang: aufgaben.length === 0 && (await geraete_namen()).length === 0 ? { ha: await ha.bereit() } : null,
		batterien: { ok: b.ok, zahl: b.zahl, zettel: b.zettel, still: b.liste.filter((x) => x.still).map((x) => x.name) }
	};
};

export const actions: Actions = {
	erledigen: erledigen_aktion,
	zuruecknehmen: zuruecknehmen_aktion,
	verschieben: verschieben_aktion,
	auslassen: auslassen_aktion,
	anleitung: anleitung_aktion,
	foto: foto_neu_aktion,
	foto_weg: foto_weg_aktion
};
