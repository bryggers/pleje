/** Einstellungen › Home Assistant: was dort zu finden ist, Wetter, PV-Prognose und was Pleje mit den Batterien macht. */
import { einstellung_lesen, einstellung_setzen } from './einstellung';
import { EingabeFehler } from './fehler';
import { entity_gueltig, ha, ha_lesekonto, ha_wetter_entity, ha_zustaende } from './ha';
import { ha_gefunden, type Gefunden } from './ha_uebernehmen';
import { batterien_melden, batterien_mit_stand } from './pflege';
import { batterien_alle_setzen, batterien_auswahl, PV_STANDARD } from './quelle';
import { vergessen } from './abruf';

export type HaOptionen = {
	/** Was Pleje dort an Geräten erkennt, `null`, wenn Home Assistant sie gerade nicht nennt. */
	geraete: Gefunden | null;
	/** So viele Batterien zeigt Pleje, und wie viele davon leer oder bald leer sind. `unklar`: Home Assistant nennt sie gerade nicht. */
	batterien: { alle: number; knapp: number; unklar: boolean };
	/** Gewählte weather-Entity; leer = Pleje nimmt `wetter_standard`. */
	wetter: string;
	wetter_standard: string | null;
	wetter_moeglich: { entity: string; name: string }[];
	pv: string;
	/** Gibt es den Sensor von Forecast.Solar, den Pleje sonst nimmt? */
	pv_standard: boolean;
	lesekonto: boolean;
	batterien_melden: boolean;
	/** Nur mit Battery Notes gibt es etwas zurückzumelden und etwas auszuwählen. */
	battery_notes: boolean;
	/** Auch Batterien, die Battery Notes nicht führt, und wie viele das sind. */
	batterien_alle: boolean;
	batterien_uebrige: number;
};

export async function ha_optionen(): Promise<HaOptionen | null> {
	if (!(await ha.bereit())) return null;
	const alle = await ha_zustaende();
	// Nacheinander: Erst was Pleje bei Batterien nimmt, dann was dabei herauskommt.
	const geraete = await ha_gefunden();
	const b = await batterien_mit_stand();
	const auswahl = await batterien_auswahl();
	const name = (e: string) => String(alle.get(e)?.attributes.friendly_name ?? e);
	return {
		geraete,
		batterien: { alle: b.zahl.alle, knapp: b.zahl.leer + b.zahl.bald, unklar: b.unklar },
		wetter: (await einstellung_lesen('wetter_entity')) ?? '',
		wetter_standard: await ha_wetter_entity(),
		wetter_moeglich: [...alle.keys()]
			.filter((e) => e.startsWith('weather.'))
			.map((entity) => ({ entity, name: name(entity) }))
			.sort((a, b) => a.name.localeCompare(b.name, 'de')),
		pv: (await einstellung_lesen('pv_entity')) ?? '',
		pv_standard: alle.has(PV_STANDARD),
		lesekonto: await ha_lesekonto(),
		batterien_melden: await batterien_melden(),
		battery_notes: auswahl.battery_notes,
		batterien_alle: auswahl.alle,
		batterien_uebrige: auswahl.uebrige
	};
}

/** Eine davon setzen; leer heißt wieder Standard. */
export async function ha_option_setzen(was: string, wert: string) {
	if (was === 'batterien_melden') {
		if (wert === 'an' && await ha_lesekonto()) throw new EingabeFehler('Mit dem Lesekonto kann Pleje keine Batteriewechsel zurückmelden.');
		return einstellung_setzen(was, wert === 'an' ? 'an' : 'aus');
	}
	if (was === 'batterien_alle') return batterien_alle_setzen(wert === 'an');
	if (was !== 'wetter' && was !== 'pv') throw new EingabeFehler('Diese Einstellung gibt es nicht.');
	if (wert && (!entity_gueltig(wert) || (was === 'wetter') !== wert.startsWith('weather.'))) throw new EingabeFehler('Das ist keine passende Entity.');
	await einstellung_setzen(was === 'wetter' ? 'wetter_entity' : 'pv_entity', wert || null);
	vergessen('ha:wetter');
}
