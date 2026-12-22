/** Einstellungen › Home Assistant: Wetter, PV-Prognose und ob Pleje Batteriewechsel zurückmeldet. */
import { einstellung_lesen, einstellung_setzen } from './einstellung';
import { EingabeFehler } from './fehler';
import { entity_gueltig, ha, ha_wetter_entity, ha_zustaende } from './ha';
import { batterien_melden } from './pflege';
import { PV_STANDARD } from './quelle';
import { vergessen } from './abruf';

export type HaOptionen = {
	/** Gewählte weather-Entity; leer = Pleje nimmt `wetter_standard`. */
	wetter: string;
	wetter_standard: string | null;
	wetter_moeglich: { entity: string; name: string }[];
	pv: string;
	/** Gibt es den Sensor von Forecast.Solar, den Pleje sonst nimmt? */
	pv_standard: boolean;
	batterien_melden: boolean;
	/** Ohne Battery Notes gibt es keine Batterien und nichts zurückzumelden. */
	battery_notes: boolean;
};

export async function ha_optionen(): Promise<HaOptionen | null> {
	if (!(await ha.bereit())) return null;
	const alle = await ha_zustaende();
	const name = (e: string) => String(alle.get(e)?.attributes.friendly_name ?? e);
	return {
		wetter: (await einstellung_lesen('wetter_entity')) ?? '',
		wetter_standard: await ha_wetter_entity(),
		wetter_moeglich: [...alle.keys()]
			.filter((e) => e.startsWith('weather.'))
			.map((entity) => ({ entity, name: name(entity) }))
			.sort((a, b) => a.name.localeCompare(b.name, 'de')),
		pv: (await einstellung_lesen('pv_entity')) ?? '',
		pv_standard: alle.has(PV_STANDARD),
		batterien_melden: await batterien_melden(),
		battery_notes: [...alle.keys()].some((e) => e.startsWith('sensor.') && e.endsWith('_battery_plus'))
	};
}

/** Eine davon setzen; leer heißt wieder Standard. */
export async function ha_option_setzen(was: string, wert: string) {
	if (was === 'batterien_melden') return einstellung_setzen('batterien_melden', wert === 'an' ? 'an' : 'aus');
	if (was !== 'wetter' && was !== 'pv') throw new EingabeFehler('Diese Einstellung gibt es nicht.');
	if (wert && (!entity_gueltig(wert) || (was === 'wetter') !== wert.startsWith('weather.'))) throw new EingabeFehler('Das ist keine passende Entity.');
	await einstellung_setzen(was === 'wetter' ? 'wetter_entity' : 'pv_entity', wert || null);
	vergessen('ha:wetter');
}
