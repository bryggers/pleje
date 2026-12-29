/**
 * Was Pleje an den Geräten aus Home Assistant erkennt (lib/ha_geraete.ts) und wie es die Listen zusammensetzt
 * (lib/ha_zusammen.ts). Namen, Schlüssel und Klassen sind so geschrieben, wie die Integrationen sie wirklich nennen,
 * die Haushalte sind erfunden.
 */
import { describe, expect, it, vi } from 'vitest';
import { aufgaben_text, glatt, vorschlaege, wert_aufgaben, type HaEntity, type HaGeraet } from '#lib/ha_geraete';
import { geraete_zusammensetzen, type RohEntity, type RohGeraet, type Zustand } from '#lib/ha_zusammen';
import { ARTEN } from '#lib/arten';

type E = Partial<HaEntity> & { entity: string };
const entity = (e: E): HaEntity => ({ eintrag: '', quelle: 'mqtt', schluessel: null, name: e.entity, stand: '1', einheit: null, klasse: null, versteckt: false, seit: '', ...e });
let nr = 0;
const geraet = (name: string, entities: E[], mehr: Partial<HaGeraet> = {}): HaGeraet => {
	const id = `g${++nr}`;
	return { id, ids: [id], name, benannt: true, hersteller: null, modell: null, raum: null, unter: false, entities: entities.map(entity), ...mehr };
};
const steckdose = (name: string, mehr: Partial<HaGeraet> = {}) =>
	geraet(name, [{ entity: 'switch.dose', klasse: 'outlet', quelle: 'shelly' }, { entity: 'sensor.dose_leistung', klasse: 'power', einheit: 'W', quelle: 'shelly' }], mehr);
const erkannt = (...g: HaGeraet[]) => vorschlaege(g).vorschlaege.map((v) => v.name);
const titel = (...g: HaGeraet[]) => vorschlaege(g).vorschlaege.flatMap((v) => v.aufgaben.map((a) => a.titel));

describe('Was ist es?', () => {
	it('das Gerät selbst sagt es, egal wie es heißt', () => {
		expect(vorschlaege([geraet('Robbie', [{ entity: 'vacuum.robbie', quelle: 'dreame_vacuum' }], { raum: 'Flur' })]).vorschlaege).toMatchObject([
			{ name: 'Robbie', raum: 'Flur', aufgaben: [{ titel: 'Bürsten und Sensoren reinigen' }, { titel: 'Filter tauschen' }] }
		]);
		expect(titel(geraet('Schaf', [{ entity: 'lawn_mower.schaf', quelle: 'husqvarna_automower' }]))).toContain('Klingen tauschen');
		expect(erkannt(geraet('Einfahrt', [{ entity: 'cover.einfahrt', klasse: 'gate' }]))).toEqual(['Einfahrt']);
	});

	it('eine Steckdose zählt nur, wenn nichts weiter dasteht', () => {
		expect(erkannt(steckdose('Steckdose Waschmaschine'))).toEqual(['Waschmaschine']);
		expect(erkannt(steckdose('Trockner Keller', { raum: 'Keller' }))).toEqual(['Trockner']);
		expect(erkannt(steckdose('Licht Dunstabzug'), steckdose('Kaffee Ecke'), steckdose('Weihnachtsbaum'))).toEqual([]);
		// Dahinter steckt ein Heizlüfter.
		expect(erkannt(steckdose('Heizung'))).toEqual([]);
	});

	it('Lampen, Fühler und Kameras schlägt Pleje nicht vor, sie stehen in der Suche', () => {
		const lampe = geraet('Stehlampe', [{ entity: 'light.stehlampe', quelle: 'hue' }]);
		const fuehler = geraet('Temperatur Waschküche', [{ entity: 'sensor.t', klasse: 'temperature', einheit: '°C' }]);
		// Sie hört nur, dass ein anderer piept.
		const kamera = geraet('Kamera Flur', [{ entity: 'camera.flur', quelle: 'unifiprotect' }, { entity: 'binary_sensor.flur_rauch', klasse: 'smoke', quelle: 'unifiprotect' }]);
		const v = vorschlaege([lampe, fuehler, kamera]);
		expect(v.vorschlaege).toEqual([]);
		expect(v.weitere.map((w) => w.name)).toEqual(['Kamera Flur', 'Stehlampe', 'Temperatur Waschküche']);
	});

	it('ein Fühler im Kühlschrank steht für den Kühlschrank', () => {
		expect(erkannt(geraet('Temperatur Gefrierschrank', [{ entity: 'sensor.t', klasse: 'temperature', einheit: '°C' }, { entity: 'sensor.b', klasse: 'battery', einheit: '%' }]))).toEqual(['Gefrierschrank']);
	});

	it('der Hersteller sagt nur etwas über seine Haushaltsgeräte', () => {
		expect(erkannt(geraet('Washer', [{ entity: 'sensor.washer_operation_state', quelle: 'home_connect' }]))).toEqual(['Washer']);
		expect(erkannt(geraet('Leak Sensor Boiler', [{ entity: 'binary_sensor.leak', klasse: 'moisture' }, { entity: 'sensor.leak_battery', klasse: 'battery', einheit: '%' }]))).toEqual([]);
	});

	it('Rauchmelder und Rollläden stehen zusammen in einer Zeile, mit den Namen in der Notiz', () => {
		const melder = ['Küche', 'Flur 10', 'Flur 2'].map((r) => geraet(`Rauchmelder ${r}`, [{ entity: `binary_sensor.${glatt(r)}`, klasse: 'smoke' }], { raum: r }));
		expect(vorschlaege(melder).vorschlaege).toMatchObject([{ id: 'art:rauch', name: 'Rauchmelder', raum: 'Überall', notiz: '3 Stück: Flur 2, Flur 10, Küche' }]);
		expect(vorschlaege([melder[0]]).vorschlaege).toMatchObject([{ name: 'Rauchmelder', raum: 'Küche', notiz: null }]);
	});

	it('was nur wie sein Modell heißt, bekommt den Namen der Sorte, zwei davon nicht', () => {
		const drucker = (name: string, benannt = false) => geraet(name, [{ entity: 'sensor.schwarz', quelle: 'ipp', schluessel: 'marker', name: `${name} Black`, stand: '8', einheit: '%' }], { benannt, modell: null });
		expect(vorschlaege([drucker('HL-L3230CDW')]).vorschlaege).toMatchObject([{ name: 'Drucker', notiz: 'HL-L3230CDW' }]);
		expect(vorschlaege([drucker('HL-L3230CDW', true)]).vorschlaege).toMatchObject([{ name: 'HL-L3230CDW', notiz: null }]);
		expect(erkannt(drucker('HL-L3230CDW'), drucker('DCP-J1200DW'))).toEqual(['DCP-J1200DW', 'HL-L3230CDW']);
		// Beim Auto sagt jeder „der Golf“.
		expect(erkannt(geraet('Golf Variant', [{ entity: 'sensor.golf', quelle: 'volkswagencarnet' }], { benannt: false, modell: 'Golf Variant' }))).toEqual(['Golf Variant']);
	});

	it('der Raum fällt aus dem Namen, wenn danach noch dasteht, was es ist', () => {
		const im = (name: string) => geraet(name, [{ entity: 'sensor.x', quelle: 'home_connect' }], { raum: 'EG' });
		expect(erkannt(im('EG Waschmaschine'))).toEqual(['Waschmaschine']);
		expect(erkannt(geraet('Flur unten', [{ entity: 'vacuum.flur', quelle: 'roborock' }], { raum: 'Flur' }))).toEqual(['Flur unten']);
	});

	it('Gerät und Steckdose im selben Raum sind eins, zwei Kühlschränke bleiben zwei', () => {
		const maschine = geraet('Geschirrspüler', [{ entity: 'sensor.g', quelle: 'home_connect' }], { raum: 'Küche' });
		const dose = steckdose('Spülmaschine', { raum: 'Küche' });
		const [v, ...rest] = vorschlaege([dose, maschine]).vorschlaege;
		expect(rest).toEqual([]);
		expect(v).toMatchObject({ id: maschine.id, name: 'Geschirrspüler', auch: [maschine.id, dose.id] });
		expect(vorschlaege([steckdose('Kühlschrank', { raum: 'Küche' }), steckdose('Kühlschrank', { raum: 'Keller' })]).vorschlaege.map((x) => x.raum)).toEqual(['Keller', 'Küche']);
	});

	it('die Station gehört zu ihrem Saugroboter', () => {
		const robo = geraet('Roborock S8', [{ entity: 'vacuum.s8', quelle: 'roborock' }]);
		const station = geraet('Roborock S8 Dock', [{ entity: 'sensor.s8_dock_strainer', quelle: 'roborock', schluessel: 'strainer_time_left', name: 'Roborock S8 Dock Strainer time left', stand: '63', einheit: 'h', klasse: 'duration' }]);
		const { vorschlaege: v, weitere } = vorschlaege([station, robo]);
		expect(v).toHaveLength(1);
		expect(v[0].auch).toEqual([robo.id, station.id]);
		expect(v[0].aufgaben.map((a) => a.titel)).toContain('Sieb der Station reinigen');
		expect(weitere).toEqual([]);
	});

	it('heißt ein Gerät nur nach dem daneben, ist es das nicht', () => {
		const wasser = (quelle: string, name: string) => geraet(name, [{ entity: 'binary_sensor.w', quelle, klasse: 'moisture' }, { entity: 'sensor.b', quelle, klasse: 'battery', einheit: '%' }]);
		const lampe = (quelle: string, name: string) => geraet(name, [{ entity: 'light.l', quelle }]);
		for (const q of ['tuya', 'matter', 'smartthings', 'switchbot', 'mqtt']) {
			expect(erkannt(wasser(q, 'Wassermelder Spülmaschine'), lampe(q, 'Licht Dunstabzug'), lampe(q, 'Boiler Room Light'), geraet('Temperatur Heizung Vorlauf', [{ entity: 'sensor.t', quelle: q, klasse: 'temperature', einheit: '°C' }])), q).toEqual([]);
		}
		// So viel sagen die echten: Matter nennt die Zelle, SwitchBot die Helligkeit, SmartThings die Lage. Was Pleje nicht kennt, verrät der Name.
		const echte: [string, string, E[]][] = [
			['matter', 'Leck Spülmaschine', [{ entity: 'binary_sensor.w', klasse: 'moisture' }, { entity: 'sensor.b', klasse: 'battery', einheit: '%' }, { entity: 'sensor.typ', schluessel: 'battery_replacement_description', stand: 'CR2450' }, { entity: 'sensor.zahl', schluessel: 'battery_quantity' }]],
			['switchbot', 'Klappe Trockner', [{ entity: 'binary_sensor.t', klasse: 'door' }, { entity: 'sensor.hell', schluessel: 'light_level' }]],
			['smartthings', 'Schwingung Waschmaschine', [{ entity: 'binary_sensor.v', klasse: 'moving' }, { entity: 'sensor.x', schluessel: 'x_coordinate' }]],
			['matter', 'Türkontakt Kühlschrank', [{ entity: 'binary_sensor.k', klasse: 'door' }, { entity: 'sensor.neu', schluessel: 'was_neues' }]],
			['smartthings', 'Washer Vibration', [{ entity: 'binary_sensor.v2', klasse: 'moving' }, { entity: 'sensor.neu2', schluessel: 'was_neues' }]]
		];
		for (const [quelle, name, e] of echte) {
			const v = vorschlaege([geraet(name, e.map((x) => ({ quelle, ...x })))]);
			expect([v.vorschlaege, v.weitere.map((w) => w.name)], name).toEqual([[], [name]]);
		}
		// Was lüftet oder befeuchtet, ist trotz Licht im Namen keine Lampe.
		expect(erkannt(geraet('Dunstabzugshaube mit Licht', [{ entity: 'fan.haube', quelle: 'tuya' }, { entity: 'light.haube', quelle: 'tuya' }]), geraet('Humidifier Night Light', [{ entity: 'humidifier.h', quelle: 'smartthings' }]))).toHaveLength(2);
		// Die Maschine selbst ist damit nicht gemeint.
		expect(erkannt(geraet('Waschmaschine', [{ entity: 'sensor.phase', quelle: 'smartthings', schluessel: 'washer_job_state' }]))).toEqual(['Waschmaschine']);
		// Der Rauchmelder über dem Drucker ist ein Rauchmelder.
		const melder = geraet('Rauchmelder Drucker', [{ entity: 'binary_sensor.r', quelle: 'tuya', klasse: 'smoke' }, { entity: 'sensor.b', quelle: 'tuya', schluessel: 'battery_state', stand: 'low' }]);
		expect(erkannt(melder)).toEqual(['Rauchmelder']);
	});

	it('Thermostate, Badlüfter, Warmwasserspeicher und Gartenbrunnen sind keine Anlagen', () => {
		const thermostat = (name: string, raum: string) => geraet(name, [{ entity: 'climate.t', quelle: 'homematicip_local', betriebsarten: ['heat', 'off'] }, { entity: 'sensor.v', quelle: 'homematicip_local', einheit: '%' }], { raum });
		expect(erkannt(thermostat('Heizung Bad', 'Bad'), thermostat('Heizung Küche', 'Küche'), thermostat('Heizung', 'Büro'), thermostat('Heizung Kesselraum', 'Kesselraum'))).toEqual([]);
		expect(erkannt(steckdose('Lüftung Bad', { raum: 'Bad' }), steckdose('Lüftung WC', { raum: 'WC' }), steckdose('Brunnen', { raum: 'Garten' }))).toEqual([]);
		expect(erkannt(geraet('Boiler', [{ entity: 'water_heater.b', quelle: 'tuya' }], { raum: 'Bad' }))).toEqual([]);
		// Die richtigen schon.
		expect(erkannt(geraet('Heizung', [{ entity: 'sensor.vorlauf', quelle: 'modbus' }, { entity: 'sensor.druck', quelle: 'modbus', klasse: 'pressure' }]))).toEqual(['Heizung']);
		expect(erkannt(geraet('ems-esp Kessel', [{ entity: 'water_heater.k' }, { entity: 'sensor.k', name: 'Kessel Brennerstarts' }]))).toEqual(['Ems-esp Kessel']);
		for (const name of ['Gasheizungsanlage', 'Ölheizungsanlage', 'Gasbrennwerttherme']) expect(erkannt(thermostat(name, 'Keller')), name).toEqual([name]);
		expect(erkannt(thermostat('Heizkessel', 'Keller'), geraet('Heizung Kesselraum', [{ entity: 'climate.k', quelle: 'tuya' }]))).toEqual(['Heizkessel']);
		expect(erkannt(steckdose('Lüftungsanlage'), steckdose('Katzenbrunnen'))).toEqual(['Trinkbrunnen', 'Lüftungsanlage']);
	});

	it('Salz im Pool ist keine Enthärtungsanlage', () => {
		const salz = (einheit: string) => geraet('Keller', [{ entity: 'sensor.salt', name: 'Salt level', stand: '40', einheit }]);
		expect(erkannt(salz('ppm'), salz('g/L'))).toEqual([]);
		expect(vorschlaege([salz('%')]).vorschlaege[0].aufgaben.map((a) => a.titel)).toEqual(['Salz nachfüllen', 'Warten lassen']);
	});

	it('Räume, Heizkreise, Melder und Wallbox sind Teile, keine eigenen Anlagen', () => {
		const vicare = (name: string, unter: boolean, mehr: Partial<HaGeraet> = {}) => geraet(name, [{ entity: 'climate.x', quelle: 'vicare' }], { unter, ...mehr });
		expect(erkannt(vicare('Vitodens', false), vicare('Bad', true), vicare('Küche', true))).toEqual(['Vitodens']);
		expect(erkannt(geraet('Wohnzimmer Motion Sensor', [{ entity: 'binary_sensor.m', quelle: 'sensibo', klasse: 'motion' }], { unter: true }))).toEqual([]);
		const tesla = (name: string, ...e: E[]) => geraet(name, e.map((x) => ({ quelle: 'teslemetry', ...x })));
		expect(erkannt(tesla('Model Y', { entity: 'lock.tueren' }), tesla('Zuhause', { entity: 'sensor.solar', klasse: 'power', einheit: 'W' }), tesla('Wall Connector', { entity: 'sensor.zustand' }))).toEqual(['Model Y']);
	});

	it('führt eine Integration Verschiedenes, geht vor, wie es heißt', () => {
		const wer = (g: HaGeraet) => vorschlaege([g]).vorschlaege[0].aufgaben.map((a) => a.titel);
		expect(wer(geraet('Lüftung', [{ entity: 'fan.l', quelle: 'vicare' }], { modell: 'E3_ViAir_300F' }))).toEqual(['Filter tauschen']);
		// Nicht umbenannt heißt es wie sein Modell.
		for (const modell of ['E3_ViAir_300F', 'E3_Vitoair_FS_300E', 'Vitovent 300-W']) expect(wer(geraet(modell, [{ entity: 'fan.l', quelle: 'vicare' }], { modell, benannt: false })), modell).toEqual(['Filter tauschen']);
		expect(wer(geraet('Keller', [{ entity: 'water_heater.e', quelle: 'melcloud' }, { entity: 'sensor.t', quelle: 'melcloud' }]))).toContain('Außengerät von Laub befreien');
		expect(wer(geraet('Wohnzimmer', [{ entity: 'climate.k', quelle: 'melcloud' }]))).toEqual(['Filter reinigen']);
		expect(wer(geraet('Kitchen', [{ entity: 'climate.p', quelle: 'sensibo' }], { modell: 'pure' }))).toContain('Filter tauschen');
	});

	it('ein Garagentor, das sich als Rollladen meldet, zählt nicht noch einmal bei den Rollläden', () => {
		const rollladen = (name: string) => geraet(name, [{ entity: `cover.${glatt(name).replaceAll(' ', '_')}`, klasse: 'shutter' }]);
		const { vorschlaege: v } = vorschlaege([rollladen('Garagentor'), rollladen('Rollladen Küche'), rollladen('Rollladen Bad')]);
		expect(v.map((x) => x.name)).toEqual(['Garagentor', 'Rollläden']);
		expect(new Set(v.flatMap((x) => x.auch)).size).toBe(3);
		expect(v[1].notiz).toBe('2 Stück: Bad, Küche');
		expect(vorschlaege([rollladen('Rollladen 1'), rollladen('Rollladen 2')]).vorschlaege[0].notiz).toBe('2 Stück: Rollladen 1, Rollladen 2');
	});

	it('kein Gerät verschwindet: Es ist ein Vorschlag oder steht in der Suche', () => {
		// Heißt der Roboter wie der Raum, sind die Lampen dort nicht seine Station.
		const robo = geraet('Flur', [{ entity: 'vacuum.flur' }]);
		const lampe = geraet('Flur Deckenlampe', [{ entity: 'light.flur' }]);
		// Ein Drucker, der nichts über sich sagt, hat keine Aufgabe.
		const drucker = geraet('Drucker', [{ entity: 'sensor.status', quelle: 'ipp' }]);
		const { vorschlaege: v, weitere } = vorschlaege([robo, lampe, drucker]);
		expect(v.flatMap((x) => x.auch)).toEqual([robo.id]);
		expect(weitere.map((w) => w.name)).toEqual(['Drucker', 'Flur Deckenlampe']);
	});

	it('jede Sorte hat ein Symbol und einen Raum', () => {
		for (const v of vorschlaege([steckdose('Wasserkocher'), steckdose('Dunstabzug'), steckdose('Entfeuchter'), geraet('Drucker', [{ entity: 'sensor.t', quelle: 'brother', schluessel: 'black_toner_remaining', stand: '40', einheit: '%' }])]).vorschlaege) {
			expect(ARTEN[v.art], v.name).toBeDefined();
			expect(v.raum, v.name).not.toBe('Ohne Raum');
		}
	});
});

describe('Was sagt es selbst?', () => {
	const werte = (sorte: string | null, ...e: E[]) => wert_aufgaben(geraet('Ding', e), sorte);

	it('Restzeiten: Tage, Stunden, Minuten und Sekunden zählen herunter, vorgewarnt wird jeweils zehn Stunden oder zwei Wochen vorher', () => {
		const rest = (stand: string, einheit: string) => werte('Saugroboter', { entity: 'sensor.a', quelle: 'roborock', schluessel: 'main_brush_time_left', stand, einheit, klasse: 'duration' })[0];
		expect(rest('187', 'h')).toMatchObject({ titel: 'Hauptbürste tauschen', richtung: 'ab', schwelle: 0, vorwarnung: 10, einheit: 'Stunden', jetzt: 187 });
		expect(rest('673214', 's')).toMatchObject({ vorwarnung: 36_000, einheit: 's', jetzt: 673214 });
		expect(rest('900', 'min')).toMatchObject({ vorwarnung: 600, einheit: 'min' });
		expect(rest('23', 'd')).toMatchObject({ vorwarnung: 14, einheit: 'Tage' });
	});

	it('verbraucht und übrig sind zweierlei', () => {
		expect(werte(null, { entity: 'sensor.a', schluessel: 'filter_life', name: 'Restlebensdauer des Filters', stand: '42', einheit: '%' })).toMatchObject([{ titel: 'Filter tauschen', richtung: 'ab', schwelle: 0, vorwarnung: 15 }]);
		expect(werte(null, { entity: 'sensor.a', name: 'Filterverbrauch', stand: '62', einheit: '%' })).toMatchObject([{ titel: 'Filter tauschen', richtung: 'auf', schwelle: 100, vorwarnung: 85 }]);
		// Zählt nur mit, wie lange sie läuft: Nach so vielen Stunden ist eine neue dran.
		expect(werte('Saugroboter', { entity: 'sensor.a', schluessel: 'side_brush_used', name: 'Side brush used', stand: '80', einheit: 'h', klasse: 'duration' })).toMatchObject([{ titel: 'Seitenbürste tauschen', richtung: 'auf', schwelle: 200 }]);
	});

	it('ein Sensor, der nur Bescheid sagt: an, aus oder ein Ereignis von Home Connect', () => {
		const salz = (e: E) => werte('Spülmaschine', { schluessel: 'salt_nearly_empty', name: 'Salz fast leer', ...e });
		expect(salz({ entity: 'sensor.salz', stand: 'present', klasse: 'enum' })).toMatchObject([{ titel: 'Salz nachfüllen', richtung: 'auf', schwelle: 1, einheit: 'Meldung', jetzt: 1 }]);
		expect(salz({ entity: 'sensor.salz', stand: 'off', klasse: 'enum' })).toMatchObject([{ jetzt: 0 }]);
		expect(salz({ entity: 'binary_sensor.salz', stand: 'on', klasse: 'problem' })).toMatchObject([{ jetzt: 1 }]);
		expect(salz({ entity: 'binary_sensor.salz', stand: 'unavailable', klasse: 'problem' })).toMatchObject([{ jetzt: null }]);
	});

	it('vier Patronen sind eine Aufgabe, die leerste zählt', () => {
		const farben = ['Black', 'Cyan', 'Magenta', 'Yellow'].map((f, i) => ({ entity: `sensor.${f.toLowerCase()}`, quelle: 'ipp', name: `${f} ink`, stand: String([60, 22, 50, 48][i]), einheit: '%' }));
		expect(werte('Drucker', ...farben)).toMatchObject([{ titel: 'Patrone tauschen', entity: 'sensor.black, sensor.cyan, sensor.magenta, sensor.yellow', jetzt: 22 }]);
	});

	it('von zwei Angaben zu demselben Teil gilt die, unter der man sich etwas vorstellt', () => {
		expect(werte(null, { entity: 'sensor.p', name: 'Filter left', stand: '40', einheit: '%' }, { entity: 'sensor.t', name: 'Filter days left', stand: '73', einheit: 'd', klasse: 'duration' })).toMatchObject([{ entity: 'sensor.t', einheit: 'Tage' }]);
	});

	it('was keine Pflege ist, bleibt draußen', () => {
		expect(
			werte(
				'Saugroboter',
				{ entity: 'button.a', name: 'Reset filter' },
				{ entity: 'sensor.b', name: 'Mop drying remaining time', stand: '40', einheit: 'min', klasse: 'duration' },
				{ entity: 'sensor.c', schluessel: 'last_clean_filter', name: 'Letzter Filterwechsel', stand: '2026-01-01T00:00:00+00:00', klasse: 'timestamp' },
				{ entity: 'sensor.d', name: 'Filter left', stand: '40', einheit: '%', versteckt: true },
				{ entity: 'sensor.e', name: 'Filter left', stand: 'unknown', einheit: '%' }
			)
		).toEqual([]);
	});

	it('letzter Wechsel, Intervall und Filterpumpe sagen nicht, wann er dran ist', () => {
		expect(
			werte(
				null,
				{ entity: 'sensor.a', name: 'Zuletzt durchgeführter Filterwechsel', stand: '2026-09-01T08:00:00+00:00', klasse: 'timestamp' },
				{ entity: 'sensor.b', name: 'Filterwechsel Intervall', stand: '180', einheit: 'd', klasse: 'duration' },
				{ entity: 'sensor.c', name: 'Filterpumpe Restlaufzeit', stand: '84', einheit: 'min', klasse: 'duration' }
			)
		).toEqual([]);
	});

	it('ein Datum zählt nach dem Kalender: morgen ist noch ein Tag, auch wenn es keine 24 Stunden sind', () => {
		vi.useFakeTimers({ now: new Date('2026-12-29T22:00:00+01:00') });
		try {
			const wechsel = (stand: string, klasse: string) => werte(null, { entity: 'sensor.a', name: 'Nächster Filterwechsel', stand, klasse })[0].jetzt;
			expect([wechsel('2026-12-30', 'date'), wechsel('2026-12-30T06:00:00+01:00', 'timestamp'), wechsel('2026-12-29', 'date'), wechsel('2026-12-20', 'date')]).toEqual([1, 1, 0, -9]);
		} finally {
			vi.useRealTimers();
		}
	});

	it('der volle Auffangbehälter ist keine leere Patrone', () => {
		expect(werte('Drucker', { entity: 'sensor.schwarz', name: 'Black ink', stand: '80', einheit: '%' }, { entity: 'sensor.box', name: 'Lebensdauer Tintenauffangbehälter', stand: '3', einheit: '%' })).toMatchObject([
			{ titel: 'Patrone tauschen', jetzt: 80 },
			{ titel: 'Auffangbehälter tauschen', jetzt: 3 }
		]);
	});

	it('die gleiche Aufgabe aus der Vorlage entfällt', () => {
		const luft = geraet('Luftreiniger', [{ entity: 'fan.l', quelle: 'vesync' }, { entity: 'sensor.l', quelle: 'vesync', schluessel: 'filter_life', name: 'Luftreiniger Filter life', stand: '42', einheit: '%' }]);
		expect(titel(luft)).toEqual(['Filter tauschen', 'Vorfilter absaugen']);
	});

	it('auch ohne zu wissen, was es ist: Ein Filter ist zu tauschen', () => {
		expect(vorschlaege([geraet('Ding im Keller', [{ entity: 'sensor.x', name: 'Ding im Keller Filter remaining', stand: '80', einheit: '%' }], { raum: 'Keller' })]).vorschlaege).toMatchObject([{ name: 'Ding im Keller', art: 'luft', aufgaben: [{ titel: 'Filter tauschen' }] }]);
	});

	it('ein Elektroauto hat keinen Ölstand', () => {
		const auto = (mehr: E[]) => geraet('Kombi', [{ entity: 'sensor.km', quelle: 'volvo', einheit: 'km', schluessel: 'odometer' }, ...mehr]);
		expect(titel(auto([{ entity: 'sensor.akku', quelle: 'volvo', klasse: 'battery', einheit: '%' }]))).toContain('Luftdruck prüfen');
		expect(titel(auto([{ entity: 'sensor.tank', quelle: 'volvo', name: 'Fuel level' }]))).toContain('Ölstand und Luftdruck prüfen');
	});
});

describe('Müllabfuhr', () => {
	const mit = (...namen: string[]) => vorschlaege([], namen.map((name, i) => ({ entity: `calendar.k${i}`, name }))).vorschlaege;

	it('ein Kalender für alles oder je Tonne einer', () => {
		expect(mit('Müllabfuhr', 'Familie')).toMatchObject([{ name: 'Mülltonnen', aufgaben: [{ titel: 'Müll rausbringen', kalender: 'calendar.k0', vorlauf: 1 }] }]);
		expect(mit('Restmüll', 'Gelbe Säcke')[0].aufgaben.map((a) => a.titel)).toEqual(['Restmüll rausbringen', 'Gelbe Säcke rausbringen']);
		expect(mit('calendar.muell')).toHaveLength(1);
	});
	it('Familie Müller ist keine Müllabfuhr', () => {
		expect(mit('Familie Müller', 'Müllheim', 'Papierkram')).toEqual([]);
	});
});

describe('Die Zeile unter dem Namen', () => {
	const wert = (titel: string, jetzt: number | null, mehr = {}) => ({ titel, entity: 'sensor.x', richtung: 'ab' as const, schwelle: 0, vorwarnung: 10, einheit: 'Stunden', jetzt, ...mehr });
	it('Eiliges zuerst, höchstens drei, der Rest als Zahl', () => {
		expect(aufgaben_text([wert('Bürste tauschen', 187.4), wert('Filter tauschen', 0), wert('Sensoren reinigen', 6.2), { titel: 'Absaugen', alle: [1, 'monate'] }, wert('Tücher tauschen', 50)])).toBe('Filter tauschen (jetzt), Sensoren reinigen (noch\u00a06\u00a0Stunden), Tücher tauschen (noch\u00a050\u00a0Stunden) und 2\u00a0weitere'.replaceAll('noch\u00a0', 'noch '));
	});
	it('vier passen noch, denn „und 1 weitere“ hilft niemandem', () => {
		expect(aufgaben_text(['A', 'B', 'C', 'D'].map((titel) => ({ titel, alle: [1, 'monate'] })))).toBe('A, B, C und D');
	});
	it('Meldungen haben keine Zahl, Verbrauch schon', () => {
		expect(aufgaben_text([wert('Salz nachfüllen', 0, { richtung: 'auf', schwelle: 1, vorwarnung: null, einheit: 'Meldung' }), wert('Filter tauschen', 62, { richtung: 'auf', schwelle: 100, vorwarnung: 85, einheit: '%' })])).toBe('Salz nachfüllen und Filter tauschen (62\u00a0% verbraucht)');
	});
});

describe('Aus den Listen von Home Assistant', () => {
	const roh = (id: string, mehr: Partial<RohGeraet> = {}): RohGeraet => ({ id, name: id, identifiers: [['test', id]], connections: [], ...mehr });
	const stand = (state = '1', attributes: Record<string, unknown> = {}): Zustand => ({ state, attributes, last_changed: '2026-12-29T06:00:00+00:00' });
	const ent = (ei: string, di: string, pl = 'test'): RohEntity => ({ ei, di, pl });
	const zusammen = (geraete: RohGeraet[], entities: RohEntity[], raeume = [{ area_id: 'kueche', name: 'Küche' }]) => geraete_zusammensetzen({ geraete, entities, raeume }, new Map(entities.map((e) => [e.ei, stand('1', { friendly_name: e.ei })])));

	it('dasselbe Gerät in drei Integrationen wird eins, das mit den meisten Entities führt', () => {
		const [g, ...rest] = zusammen(
			[
				roh('washdata', { name: 'WashData', identifiers: [['shelly', 'abc']] }),
				roh('shelly', { name: 'Steckdose', name_by_user: 'Waschmaschine', identifiers: [['shelly', 'abc']], connections: [['mac', 'aa:bb']], area_id: 'kueche' }),
				roh('router', { name: 'shelly-abc', identifiers: [['unifi', 'x']], connections: [['mac', 'aa:bb']] })
			],
			[ent('sensor.phase', 'washdata', 'ha_washdata'), ent('switch.dose', 'shelly'), ent('sensor.watt', 'shelly'), ent('device_tracker.dose', 'router', 'unifi')]
		);
		expect(rest).toEqual([]);
		expect(g).toMatchObject({ id: 'shelly', name: 'Waschmaschine', benannt: true, raum: 'Küche', ids: ['shelly', 'washdata', 'router'] });
		expect(g.entities.map((e) => e.quelle)).toEqual(['test', 'test', 'ha_washdata', 'unifi']);
	});

	it('eins verbindet zwei, die schon getrennt dastanden', () => {
		expect(zusammen([roh('a', { identifiers: [['t', '1']] }), roh('b', { identifiers: [['t', '2']] }), roh('c', { identifiers: [['t', '1'], ['t', '2']] })], [ent('sensor.a', 'a'), ent('sensor.b', 'b'), ent('sensor.c', 'c')])).toHaveLength(1);
	});

	it('Teil eines anderen ist nur, was aus derselben Integration kommt: An einer Bridge hängt alles', () => {
		const unter = (geraete: RohGeraet[], entities: RohEntity[]) => Object.fromEntries(zusammen(geraete, entities).map((g) => [g.id, g.unter]));
		expect(unter([roh('regler'), roh('kreis', { via_device_id: 'regler' }), roh('raum', { parent_device_id: 'regler' })], [ent('sensor.r', 'regler', 'bsblan'), ent('climate.k', 'kreis', 'bsblan'), ent('climate.r', 'raum', 'bsblan')])).toEqual({ regler: false, kreis: true, raum: true });
		expect(unter([roh('bridge'), roh('fuehler', { via_device_id: 'bridge' })], [ent('sensor.b', 'bridge', 'esphome'), ent('sensor.f', 'fuehler', 'bthome')])).toMatchObject({ fuehler: false });
		// Ein Gateway ohne eigene Werte zählt nicht.
		expect(unter([roh('gateway'), roh('kessel', { via_device_id: 'gateway' })], [ent('sensor.k', 'kessel', 'vicare')])).toEqual({ kessel: false });
	});

	it('Abgeschaltetes, Dienste und Leeres fehlen', () => {
		expect(zusammen([roh('aus', { disabled_by: 'user' }), roh('dienst', { entry_type: 'service' }), roh('leer'), roh('ohne', { name: null })], [ent('sensor.aus', 'aus'), ent('sensor.dienst', 'dienst'), ent('sensor.ohne', 'ohne')])).toEqual([]);
	});

	it('der Raum steht am Gerät, sonst an einer seiner Entities', () => {
		expect(zusammen([roh('a')], [{ ...ent('sensor.a', 'a'), ai: 'kueche' }])[0].raum).toBe('Küche');
		expect(zusammen([roh('a', { area_id: 'weg' })], [ent('sensor.a', 'a')])[0].raum).toBeNull();
	});
});
