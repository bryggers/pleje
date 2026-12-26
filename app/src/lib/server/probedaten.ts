/**
 * Probedaten statt Home Assistant, für die Entwicklung (`PROBEDATEN=1`).
 * Namen und Zahlen sind ausgedacht. Dazu passt `npm run db:testdaten`
 * (werkzeuge/testdaten.ts).
 */
import type { Batterie } from './quelle';
import { heute, plus, type Termin } from '#lib/faellig';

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
	'sensor.energy_production_today': 4
};

/** Läufe seit dem letzten Erledigen, je Entity. */
export const PROBE_LAEUFE: Record<string, number> = {
	'sensor.spuelmaschine_zyklen': 52,
	'sensor.waschmaschine_zyklen': 12
};

/** Eine Müllabfuhr: morgen, in vier Tagen und dann jede Woche. */
export const PROBE_KALENDER = [{ entity: 'calendar.muellabfuhr', name: 'Müllabfuhr' }, { entity: 'calendar.familie', name: 'Familie' }];
export const probe_termine = (): Termin[] =>
	([[1, 'Biomüll'], [4, 'Altpapier'], [8, 'Restmüll'], [10, 'Gelbe Säcke'], [15, 'Biomüll'], [22, 'Restmüll und Weihnachtsbäume'], [24, 'Gelbe Säcke'], [32, 'Altpapier']] as const).map(([in_tagen, was]) => ({ tag: plus(heute(), in_tagen, 'tage'), was, bis: '12:00' }));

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
