import type { Actions, PageServerLoad } from './$types';
import { PROBEDATEN } from '$app/env/private';
import { ha } from '#lib/server/ha';
import { ha_gefunden } from '#lib/server/ha_uebernehmen';
import { aufgaben_mit_stand, batterien_mit_stand, geraete_wahl, material_mit_stand } from '#lib/server/pflege';
import { anleitung_aktion, foto_neu_aktion, foto_weg_aktion } from '#lib/server/anleitung';
import { zu_bestellen } from '#lib/material';
import { auslassen_aktion, erledigen_aktion, verschieben_aktion, zuruecknehmen_aktion } from '#lib/server/aktionen';

/** So lange wartet die Seite beim ersten Mal auf die Geräte aus Home Assistant. Gewöhnlich dauert es eine Sekunde. */
const WARTEN_MS = 3000;

/** Noch gar nichts da: Dann zeigt die Seite, wie man anfängt. */
async function anfang() {
	const verbunden = PROBEDATEN || (await ha.bereit());
	return { ha: verbunden, gefunden: verbunden ? await ha_gefunden(WARTEN_MS) : null };
}

export const load: PageServerLoad = async ({ depends }) => {
	depends('app:pflege');
	const [aufgaben, b] = await Promise.all([aufgaben_mit_stand(), batterien_mit_stand()]);
	const [material, geraete] = await Promise.all([material_mit_stand(aufgaben), geraete_wahl()]);
	return {
		bestellen: material.filter(zu_bestellen),
		geraete,
		ueberfaellig: aufgaben.filter((a) => a.faellig.stand === 'ueberfaellig'),
		woche: aufgaben.filter((a) => a.faellig.stand === 'woche'),
		bald: aufgaben.filter((a) => a.faellig.stand === 'bald'),
		ohne_wert: aufgaben.filter((a) => a.faellig.stand === 'unbekannt').length,
		gesamt: aufgaben.length,
		anfang: aufgaben.length === 0 && geraete.length === 0 ? await anfang() : null,
		batterien: { ok: b.ok, zahl: b.zahl, zettel: b.zettel, still: b.liste.filter((x) => x.still).map((x) => x.name), /** Leer oder bald leer, aber welche Zelle hineingehört, weiß niemand. */ ohne_typ: b.liste.filter((x) => (x.leer || x.bald) && !x.zelltyp).map((x) => x.name) }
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
