/**
 * Probedaten statt Home Assistant, für die Entwicklung (`PROBEDATEN=1`).
 * Namen und Zahlen sind ausgedacht. Dazu passt `npm run db:testdaten`
 * (werkzeuge/testdaten.ts).
 */
import type { Batterie } from './quelle';
import { heute, plus, type Termin } from '#lib/faellig';
import type { HaEntity, HaGeraet } from '#lib/ha_geraete';

/** Zählerstände je Entity. */
export const PROBE_ZAEHLER: Record<string, number> = {
	'sensor.kaffeemaschine_getraenke_bis_entkalken': 34,
	'sensor.kaffeemaschine_tassen': 4120,
	'sensor.maehroboter_klingen_verschleiss': 86,
	'sensor.drucker_schwarz': 60,
	'sensor.drucker_cyan': 22,
	'sensor.drucker_magenta': 50,
	'sensor.drucker_gelb': 50,
	'sensor.spuelmaschine_zyklen': 212,
	'sensor.waschmaschine_zyklen': 341,
	'sensor.energy_production_today': 4,
	// Dieselben Werte wie in probe_geraete().
	'sensor.saugroboter_hauptbuerste': 187,
	'sensor.saugroboter_seitenbuerste': 6,
	'sensor.saugroboter_filter': 97,
	'sensor.geschirrspueler_salz': 1,
	'sensor.luftreiniger_filter': 42
};

/** Läufe seit dem letzten Erledigen, je Entity. */
export const PROBE_LAEUFE: Record<string, number> = {
	'sensor.spuelmaschine_zyklen': 52,
	'sensor.waschmaschine_zyklen': 12
};

/** Eine Müllabfuhr: morgen, in sechs Tagen und dann alle paar Tage. */
export const PROBE_KALENDER = [{ entity: 'calendar.muellabfuhr', name: 'Müllabfuhr' }, { entity: 'calendar.familie', name: 'Familie' }];
export const probe_termine = (): Termin[] =>
	([[1, 'Restmüll'], [6, 'Altpapier'], [9, 'Biomüll'], [12, 'Gelbe Säcke'], [15, 'Restmüll'], [20, 'Biomüll und Gartenabfälle'], [29, 'Restmüll'], [34, 'Altpapier']] as const).map(([in_tagen, was]) => ({ tag: plus(heute(), in_tagen, 'tage'), was, bis: '12:00' }));

const vor_tagen = (n: number) => new Date(Date.now() - n * 24 * 3600 * 1000).toISOString().slice(0, 10);
const still = (tage: number) => new Date(Date.now() - tage * 86400e3).toISOString();

const batterie = (id: string, name: string, bereich: string, stand: number, zelltyp: string, gewechselt: number | null, mehr: Partial<Batterie> = {}): Batterie => ({
	id: `probe-${id}`,
	name,
	bereich,
	stand,
	zelltyp,
	anzahl: 1,
	gewechselt_am: gewechselt === null ? null : vor_tagen(gewechselt),
	still_seit: null,
	entity: null,
	stand_seit: null,
	...mehr
});

export const PROBE_BATTERIEN: Batterie[] = [
	batterie('briefkasten', 'Briefkasten', 'Draußen', 100, 'CR2032', 300, { still_seit: still(5) }),
	batterie('bad-tuer', 'Bad Türkontakt', 'Bad', 6, 'CR2032', 340),
	batterie('flur-bewegung', 'Flur Bewegungsmelder', 'Flur', 9, 'CR2450', 410),
	batterie('buero-thermostat', 'Büro Thermostat', 'Büro', 24, 'AAA', 500, { anzahl: 2 }),
	batterie('wohnen-taster', 'Wohnzimmer Taster', 'Wohnzimmer', 18, 'CR1632', 380),
	batterie('kueche-wasser', 'Küche Wassermelder', 'Küche', 71, 'CR2032', 120),
	batterie('garage-tuer', 'Garage Türkontakt', 'Garage', 88, 'CR1632', 60),
	batterie('schlafen-fenster', 'Schlafzimmer Fensterkontakt', 'Schlafzimmer', 54, 'CR1632', 200),
	batterie('keller-wasser', 'Keller Wassermelder', 'Keller', 93, 'CR2032', 30),
	batterie('garten-sensor', 'Garten Bodenfeuchte', 'Draußen', 40, 'AA', null, { anzahl: 2, still_seit: still(2) })
];

const entity = (entity: string, name: string, stand: string, mehr: Partial<HaEntity> = {}): HaEntity => ({ entity, eintrag: '', quelle: 'mqtt', schluessel: null, name, stand, einheit: null, klasse: null, versteckt: false, seit: '', ...mehr });
const ha_geraet = (id: string, name: string, raum: string | null, entities: HaEntity[]): HaGeraet => ({ id: `probe-${id}`, ids: [`probe-${id}`], name, benannt: true, hersteller: null, modell: null, raum, unter: false, entities });
const steckdose = (id: string, name: string, raum: string | null) => ha_geraet(id, name, raum, [entity(`switch.${id}`, name, 'on', { klasse: 'outlet' }), entity(`sensor.${id}_leistung`, `${name} Leistung`, '2', { einheit: 'W', klasse: 'power' })]);

/** Was Home Assistant an Geräten kennt, für `/geraete/home-assistant`. */
export const probe_geraete = (): HaGeraet[] => [
	ha_geraet('saugroboter', 'Saugroboter', 'Wohnzimmer', [
		entity('vacuum.saugroboter', 'Saugroboter', 'docked', { quelle: 'roborock' }),
		entity('sensor.saugroboter_hauptbuerste', 'Saugroboter Restzeit für Hauptbürste', '187', { quelle: 'roborock', schluessel: 'main_brush_time_left', einheit: 'h', klasse: 'duration' }),
		entity('sensor.saugroboter_seitenbuerste', 'Saugroboter Restzeit für Seitenbürste', '6', { quelle: 'roborock', schluessel: 'side_brush_time_left', einheit: 'h', klasse: 'duration' }),
		entity('sensor.saugroboter_filter', 'Saugroboter Verbleibende Filterzeit', '97', { quelle: 'roborock', schluessel: 'filter_time_left', einheit: 'h', klasse: 'duration' })
	]),
	steckdose('waschmaschine', 'Waschmaschine', 'Waschküche'),
	steckdose('trockner', 'Steckdose Trockner', 'Waschküche'),
	ha_geraet('spuelmaschine', 'Geschirrspüler', 'Küche', [
		entity('sensor.geschirrspueler_status', 'Geschirrspüler Betriebszustand', 'ready', { quelle: 'home_connect', schluessel: 'operation_state', klasse: 'enum' }),
		entity('sensor.geschirrspueler_salz', 'Geschirrspüler Salz fast leer', 'present', { quelle: 'home_connect', schluessel: 'salt_nearly_empty', klasse: 'enum' })
	]),
	ha_geraet('luftreiniger', 'Luftreiniger', 'Schlafzimmer', [
		entity('fan.luftreiniger', 'Luftreiniger', 'on', { quelle: 'vesync' }),
		entity('sensor.luftreiniger_filter', 'Luftreiniger Restlebensdauer des Filters', '42', { quelle: 'vesync', schluessel: 'filter_life', einheit: '%' })
	]),
	ha_geraet('drucker', 'Drucker', 'Büro', ['schwarz', 'cyan', 'magenta', 'gelb'].map((f, i) => entity(`sensor.drucker_${f}`, `Drucker ${f}-Tinte`, String([60, 22, 50, 50][i]), { quelle: 'ipp', einheit: '%' }))),
	...['Flur', 'Küche', 'Schlafzimmer', 'Kinderzimmer'].map((r) => ha_geraet(`rauch-${r}`, `Rauchmelder ${r}`, r, [entity(`binary_sensor.rauch_${r}`, `Rauchmelder ${r}`, 'off', { klasse: 'smoke' })])),
	...['Wohnzimmer', 'Küche', 'Büro'].map((r) => ha_geraet(`rollladen-${r}`, `Rollladen ${r}`, r, [entity(`cover.rollladen_${r}`, `Rollladen ${r}`, 'open', { klasse: 'shutter' })])),
	ha_geraet('lampe', 'Stehlampe', 'Wohnzimmer', [entity('light.stehlampe', 'Stehlampe', 'off')]),
	ha_geraet('router', 'Router', null, [entity('sensor.router_empfangen', 'Router Empfangen', '12', { einheit: 'GB' })])
];
