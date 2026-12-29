/**
 * Batterien aus den Sensoren, die Home Assistant ohnehin hat. Rein, getestet
 * (tests/ha_batterien.test.ts). Battery Notes weiß mehr (Zelltyp, letzter
 * Wechsel) und geht vor, aber die wenigsten Haushalte haben es.
 *
 * `device_class: battery` tragen auch Handys, Saugroboter, Autos und der
 * Hausspeicher. Pleje zeigt nur, wo jemand Zellen wechselt.
 */
import type { HaEntity, HaGeraet } from './ha_geraete';

export type GeraetBatterie = {
	entity: string;
	/** `device_id`, dieselbe wie später in Battery Notes; hat ein Gerät mehrere Batterien, `entity:<Entity>` wie dort. */
	id: string;
	/** Wie sie sonst noch hieß oder heißen könnte: Daran hängt vielleicht der letzte Wechsel. */
	auch: string[];
	/** Was Battery Notes an dieses Gerät gehängt hat. Leer, wenn es dort weniger sind als Batterien: Dann ist unklar, welche. */
	notes: string[];
	name: string;
	raum: string | null;
	stand: string;
	/** Sagt nur, ob sie leer ist, nie wie voll. */
	an_aus: boolean;
	meldet: 'leer' | 'gut' | null;
	typ: string | null;
	anzahl: number | null;
	seit: string;
};

/** Hier steckt immer ein Akku drin, oder es ist gar keine Batterie zum Anfassen. */
const AKKU = new RegExp(
	`^(${[
		'mobile_app|icloud3?|fully_kiosk|system_bridge|glances|hass_agent|androidtv\\w*|apple_tv|sonos|bluesound|playstation\\w*|steam\\w*',
		'nut|apcupsd|fronius|solaredge\\w*|sma|enphase_envoy|powerwall|sonnenbatterie|huawei_solar|ecoflow\\w*|anker_solix|goodwe|growatt_server|victron\\w*|solax|sungrow\\w*|kostal_plenticore|e3dc\\w*|byd\\w*|zendure\\w*|bluetti\\w*',
		'reolink|eufy_security|arlo|aarlo|ring|ezviz|android_ip_webcam|tedee|toniebox|ondilo_ico|petkit|acaia',
		'roborock|robovac|ecovacs|dreame\\w*|roomba|neato|sharkiq|mammotion|husqvarna_automower\\w*|landroid\\w*|navimow',
		'withings|garmin\\w*|fitbit|oura|whoop|oralb|specialized_turbo|bosch_ebike\\w*|xiaomi_scooter|niu\\w*',
		'tesla_fleet|teslemetry|tessie|bmw_\\w+|volkswagencarnet|myskoda|audiconnect|mbapi2020|renault|volvo|polestar_api|kia_uvo|toyota|subaru|mazda|fordpass|stellantis_vehicles|\\w+_eu_data_act'
	].join('|')})$`
);

const bereich = (e: HaEntity) => e.entity.slice(0, e.entity.indexOf('.'));

/**
 * Fährt von selbst, lädt sich auf, speichert Strom oder misst ihn: Da wechselt niemand eine Zelle. Es zählt nur, was dieselbe
 * Integration dazu sagt: Kennt der Router einen Sensor im WLAN, ist der deshalb noch kein Handy.
 */
const hat_akku = (entities: HaEntity[]) =>
	entities.some(
		(e) =>
			AKKU.test(e.quelle) ||
			// Kameras haben Akkus, nur die von Blink zwei Lithium-Zellen.
			(bereich(e) === 'camera' && e.quelle !== 'blink') ||
			['vacuum', 'lawn_mower', 'device_tracker', 'media_player', 'cover'].includes(bereich(e)) ||
			['energy_storage', 'power', 'energy'].includes(e.klasse ?? '') ||
			// Nuki nennt einen Ladestatus auch, wo gewöhnliche Batterien drin sind.
			(e.klasse === 'battery_charging' && e.quelle !== 'nuki')
	);

/** „Fensterkontakt Bad Batterie“ → „Fensterkontakt Bad“. */
const ohne_wort = (name: string) => name.replace(/[\s:–-]*\b(batterie(stand|ladung)?|battery( level)?|akku(stand)?)\s*$/i, '').trim() || name;

/** „CR2032“, „AAA“. „Other“ und „Unknown“ sagt ZHA, wenn es nichts weiß. */
const zelltyp = (w: string | null | undefined) => (w && /^(?=.*\d|A{2,4}$|[CD]$)[A-Z0-9/-]{1,10}$/i.test(w.trim()) ? w.trim().toUpperCase() : null);
const menge = (w: string | number | null | undefined) => (Number(w) >= 1 && Number(w) <= 24 ? Math.round(Number(w)) : null);

export function batterien_aus_geraeten(geraete: HaGeraet[]): GeraetBatterie[] {
	return geraete.flatMap((g): GeraetBatterie[] => {
		// Battery Notes legt neben jeden Sensor einen eigenen: dieselbe Batterie noch einmal.
		const alle = g.entities.filter((e) => e.klasse === 'battery' && !e.versteckt && e.quelle !== 'battery_notes');
		const prozent = alle.filter((e) => bereich(e) === 'sensor' && e.einheit === '%');
		const nur_an_aus = alle.filter((e) => bereich(e) === 'binary_sensor');
		// Bei Tuya sagt sie nur „low“, „middle“ oder „high“ und trägt keine Klasse.
		const stufe = alle.length ? undefined : g.entities.find((e) => bereich(e) === 'sensor' && !e.versteckt && e.schluessel === 'battery_state');
		const quellen = new Set([...alle, ...(stufe ? [stufe] : [])].map((e) => e.quelle));
		if (!quellen.size || hat_akku(g.entities.filter((e) => quellen.has(e.quelle)))) return [];
		// Zelltyp: Matter nennt ihn in eigenen Entities, ZHA am Sensor selbst.
		const dazu = (schluessel: string) => g.entities.find((e) => e.schluessel === schluessel)?.stand;
		const typ = zelltyp(dazu('battery_replacement_description')) ?? zelltyp(alle.find((e) => e.zelle)?.zelle?.typ);
		const anzahl = menge(dazu('battery_quantity')) ?? menge(alle.find((e) => e.zelle)?.zelle?.anzahl);
		// Prozent und dazu „schwach“ sind zwei Angaben zu derselben Batterie, der Prozentwert sagt mehr. Drei und mehr sind eine
		// Wetterstation, an der lauter Funksensoren hängen, jeder mit seiner eigenen.
		const da = prozent.length ? [...prozent, ...(nur_an_aus.length > 2 ? nur_an_aus : [])] : stufe ? [stufe] : nur_an_aus;
		const notes = g.entities.filter((x) => x.quelle === 'battery_notes' && x.entity.endsWith('_battery_plus')).map((x) => x.entity);
		return da.map((e) => {
			const an_aus = !prozent.includes(e);
			const [id, ...auch] = da.length === 1 ? [...new Set([e.eintrag, ...g.ids, `entity:${e.entity}`])] : [`entity:${e.entity}`];
			return {
				entity: e.entity,
				id,
				auch,
				notes: notes.length >= da.length ? notes : [],
				name: da.length === 1 ? g.name : ohne_wort(e.name),
				raum: g.raum,
				stand: !an_aus || e.stand === 'unavailable' ? e.stand : '',
				an_aus,
				meldet: !an_aus ? null : /^(on|low)$/.test(e.stand) ? 'leer' : /^(off|middle|high)$/.test(e.stand) ? 'gut' : null,
				typ,
				anzahl: typ ? anzahl : null,
				seit: e.seit
			};
		});
	});
}

/** Welche davon Battery Notes schon führt: über das Gerät, die Entity, aus der es liest, oder die, die es selbst daran gehängt hat. */
export const ohne_bekannte = (liste: GeraetBatterie[], bekannt: { id: string; quelle: string | null; entity: string }[]): GeraetBatterie[] => {
	const da = new Set(bekannt.flatMap((b) => [b.id, b.entity, b.quelle, b.quelle && `entity:${b.quelle}`]));
	return liste.filter((b) => ![b.id, ...b.auch, b.entity, ...b.notes].some((x) => da.has(x)));
};
