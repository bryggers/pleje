/** Batterien aus den Sensoren von Home Assistant (lib/ha_batterien.ts), mit und ohne Battery Notes, bis zur Seite „Batterien“. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { batterieStand, batteriewechsel } from '#lib/server/db/schema';
import { vergessen } from '#lib/server/abruf';
import { einstellung_lesen } from '#lib/server/einstellung';
import { ha } from '#lib/server/ha';
import { ha_option_setzen, ha_optionen } from '#lib/server/ha_optionen';
import { batterie_gewechselt, batterien_mit_stand, batterien_uebernehmen, batteriewechsel_loeschen } from '#lib/server/pflege';
import { batterie_ausblenden, batterien } from '#lib/server/quelle';
import { batterien_aus_geraeten, ohne_bekannte } from '#lib/ha_batterien';
import { heute, plus } from '#lib/faellig';
import type { HaEntity, HaGeraet } from '#lib/ha_geraete';
import { leeren } from './hilfe';
import { HA, TOKEN, welt } from './falsche_welt';
import { load as batterien_laden } from '../src/routes/batterien/+page.server';

type E = Partial<HaEntity> & { entity: string };
const geraet = (name: string, ...entities: E[]): HaGeraet => ({
	id: name,
	ids: [name],
	name,
	benannt: true,
	hersteller: null,
	modell: null,
	raum: 'Bad',
	unter: false,
	entities: entities.map((e) => ({ eintrag: name, quelle: 'mqtt', schluessel: null, name: `${name} Batterie`, stand: '41', einheit: null, klasse: null, versteckt: false, seit: '', ...e }))
});
const prozent = (stand = '41', mehr: Partial<HaEntity> = {}): E => ({ entity: 'sensor.b', klasse: 'battery', einheit: '%', stand, ...mehr });
const an_aus = (stand: string): E => ({ entity: 'binary_sensor.b', klasse: 'battery', stand });

describe('Welche Geräte Batterien haben', () => {
	it('Prozent geht vor an und aus', () => {
		expect(batterien_aus_geraeten([geraet('Fenster', an_aus('off'), prozent())])).toMatchObject([{ entity: 'sensor.b', id: 'Fenster', name: 'Fenster', raum: 'Bad', stand: '41', an_aus: false, meldet: null }]);
		expect(batterien_aus_geraeten([geraet('Fenster', an_aus('on'))])).toMatchObject([{ stand: '', meldet: 'leer' }]);
		expect(batterien_aus_geraeten([geraet('Fenster', an_aus('off'))])).toMatchObject([{ meldet: 'gut' }]);
		expect(batterien_aus_geraeten([geraet('Fenster', an_aus('unavailable'))])).toMatchObject([{ stand: 'unavailable', meldet: null }]);
	});
	it('Tuya sagt es in Worten', () => {
		expect(batterien_aus_geraeten([geraet('Melder', { entity: 'sensor.s', schluessel: 'battery_state', stand: 'low' })])).toMatchObject([{ meldet: 'leer' }]);
		expect(batterien_aus_geraeten([geraet('Melder', { entity: 'sensor.s', schluessel: 'battery_state', stand: 'high' })])).toMatchObject([{ meldet: 'gut' }]);
	});
	it('an einer Wetterstation hängen lauter Funksensoren, jeder mit seiner eigenen Batterie', () => {
		const funk = (n: number, stand: string): E => ({ entity: `binary_sensor.wh51_${n}`, klasse: 'battery', stand, name: `Bodenfeuchte ${n} Batterie`, quelle: 'ecowitt' });
		const liste = (...e: E[]) => batterien_aus_geraeten([geraet('GW2000A', ...e)]).map((b) => [b.name, b.meldet ?? b.stand]);
		expect(liste(funk(1, 'off'), funk(2, 'on'))).toEqual([['Bodenfeuchte 1', 'gut'], ['Bodenfeuchte 2', 'leer']]);
		expect(liste(prozent('70', { name: 'Regen Batterie' }), funk(1, 'off'), funk(2, 'on'), funk(3, 'off'))).toEqual([['Regen', '70'], ['Bodenfeuchte 1', 'gut'], ['Bodenfeuchte 2', 'leer'], ['Bodenfeuchte 3', 'gut']]);
	});
	it('kennt der Router einen Sensor im WLAN, ist der deshalb kein Handy', () => {
		const shelly = geraet('Shelly H&T', prozent('6', { quelle: 'shelly' }), { entity: 'device_tracker.shelly', quelle: 'unifi' });
		expect(batterien_aus_geraeten([shelly])).toMatchObject([{ stand: '6' }]);
		expect(batterien_aus_geraeten([geraet('Handy', prozent('6', { quelle: 'mobile_app' }), { entity: 'device_tracker.handy', quelle: 'unifi' })])).toEqual([]);
	});
	it('was sich auflädt, bleibt weg', () => {
		for (const dazu of [
			{ entity: 'vacuum.x' },
			{ entity: 'lawn_mower.x' },
			{ entity: 'device_tracker.x' },
			{ entity: 'cover.x' },
			{ entity: 'camera.x' },
			{ entity: 'sensor.x', klasse: 'power' },
			{ entity: 'binary_sensor.x', klasse: 'battery_charging' }
		]) {
			expect(batterien_aus_geraeten([geraet('Ding', prozent(), dazu)]), dazu.entity).toEqual([]);
		}
		expect(batterien_aus_geraeten([geraet('Türkamera', prozent('80', { quelle: 'blink' }), { entity: 'camera.x', quelle: 'blink' })])).toHaveLength(1);
		expect(batterien_aus_geraeten([geraet('Schloss', prozent('80', { quelle: 'nuki' }), { entity: 'binary_sensor.x', quelle: 'nuki', klasse: 'battery_charging' })])).toHaveLength(1);
	});
	it('zwei Batterien in einem Gerät heißen wie ihre Sensoren', () => {
		expect(batterien_aus_geraeten([geraet('Klima', prozent('80', { entity: 'sensor.innen', name: 'Klima innen Batterie' }), prozent('20', { entity: 'sensor.aussen', name: 'Klima außen Battery level' }))]).map((b) => [b.id, b.name])).toEqual([
			['entity:sensor.innen', 'Klima innen'],
			['entity:sensor.aussen', 'Klima außen']
		]);
	});
	it('den Zelltyp nennen Matter und ZHA, „Other“ ist keiner', () => {
		expect(batterien_aus_geraeten([geraet('Matter', prozent(), { entity: 'sensor.t', schluessel: 'battery_replacement_description', stand: 'cr2450' }, { entity: 'sensor.n', schluessel: 'battery_quantity', stand: '2' })])).toMatchObject([{ typ: 'CR2450', anzahl: 2 }]);
		expect(batterien_aus_geraeten([geraet('ZHA', prozent('41', { zelle: { typ: 'AAA', anzahl: 3 } }))])).toMatchObject([{ typ: 'AAA', anzahl: 3 }]);
		expect(batterien_aus_geraeten([geraet('ZHA', prozent('41', { zelle: { typ: 'Other', anzahl: 1 } }))])).toMatchObject([{ typ: null, anzahl: null }]);
	});
	it('was Battery Notes führt, zählt nicht doppelt', () => {
		const liste = batterien_aus_geraeten([geraet('A', prozent()), geraet('B', prozent('5', { entity: 'sensor.b2' })), geraet('C', prozent('9', { entity: 'sensor.c', versteckt: true }), prozent('9', { entity: 'sensor.c_battery_plus', quelle: 'battery_notes' }))]);
		expect(liste.map((b) => b.id)).toEqual(['A', 'B']);
		expect(ohne_bekannte(liste, [{ id: 'A', quelle: null, entity: 'sensor.a_battery_plus' }, { id: 'entity:x', quelle: 'sensor.b2', entity: 'sensor.b_battery_plus' }])).toEqual([]);
		// Nennt Battery Notes eine Kennung, die sonst niemand kennt, sagt die Geräteliste, woran es hängt.
		const melder = batterien_aus_geraeten([geraet('D', prozent(), { entity: 'sensor.d_battery_plus', quelle: 'battery_notes', klasse: 'battery', einheit: '%' })]);
		expect(melder).toHaveLength(1);
		expect(ohne_bekannte(melder, [{ id: 'von früher', quelle: null, entity: 'sensor.d_battery_plus' }])).toEqual([]);
		// Zwei Batterien, eine davon in Battery Notes: Welche es ist, sagt nur die Quelle.
		const zwei = (...e: E[]) => batterien_aus_geraeten([geraet('Klima', prozent('80', { entity: 'sensor.innen' }), prozent('20', { entity: 'sensor.aussen' }), ...e)]);
		const plus = (x: string): E => ({ entity: `sensor.${x}_battery_plus`, quelle: 'battery_notes', klasse: 'battery', einheit: '%' });
		expect(ohne_bekannte(zwei(plus('innen')), [{ id: 'Klima', quelle: 'sensor.innen', entity: 'sensor.innen_battery_plus' }]).map((b) => b.entity)).toEqual(['sensor.aussen']);
		expect(ohne_bekannte(zwei(plus('innen'), plus('aussen')), [{ id: 'Klima', quelle: null, entity: 'sensor.innen_battery_plus' }, { id: 'Klima', quelle: null, entity: 'sensor.aussen_battery_plus' }])).toEqual([]);
	});
});

describe('Auf der Seite', () => {
	const TAG = 86_400_000;
	const NOTES = { entity_id: 'sensor.tuer_battery_plus', state: '40', attributes: { device_id: 'tuer', device_name: 'Haustür', battery_type: 'CR2032', source_entity_id: 'sensor.tuer_batterie' }, last_changed: '2026-12-01T10:00:00Z' };
	/** Schweigt das Gerät, lässt Home Assistant alles bis auf den Namen weg. */
	const STUMM = (mehr: object = {}) => ({ ...NOTES, state: 'unavailable', attributes: { friendly_name: 'Haustür Batterie+', device_class: 'battery', ...mehr } });
	const sensor = (id: string, state: string, einheit: string | null = '%') => ({ entity_id: `${einheit ? 'sensor' : 'binary_sensor'}.${id}_batterie`, state, attributes: { device_class: 'battery', ...(einheit ? { unit_of_measurement: einheit } : {}), friendly_name: `${id} Batterie` }, last_changed: '2026-12-01T10:00:00Z' });
	const register = (...ids: [string, string][]) => ({
		geraete: ids.map(([id, name]) => ({ id, name, identifiers: [['t', id]], area_id: 'bad' })),
		entities: ids.flatMap(([id]) => [{ ei: `sensor.${id}_batterie`, pl: 'mqtt', di: id }, { ei: `binary_sensor.${id}_batterie`, pl: 'mqtt', di: id }]),
		raeume: [{ area_id: 'bad', name: 'Bad' }]
	});
	const verbinden = async (mehr: object[], ids: [string, string][]) => {
		const w = welt({ mehr, register: register(...ids) });
		await ha.verbinden({ url: HA, schluessel: TOKEN });
		return w;
	};
	const namen = async () => (await batterien_mit_stand()).liste.map((b) => b.name);

	beforeEach(async () => {
		await leeren();
		vi.spyOn(console, 'log').mockImplementation(() => {});
		vi.spyOn(console, 'warn').mockImplementation(() => {});
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('sagt der Seite, ob Home Assistant überhaupt verbunden ist: Ohne ist es keine Störung', async () => {
		const seite = async () => (await batterien_laden({ depends: () => {} } as never)) as { verbunden: boolean };
		expect(await seite()).toMatchObject({ verbunden: false, liste: [] });
		await verbinden([], []);
		expect(await seite()).toMatchObject({ verbunden: true });
	});

	it('ohne Battery Notes stehen da, was die Geräte selbst melden', async () => {
		await verbinden([sensor('fenster', '6'), sensor('melder', 'on', null), sensor('thermostat', '80')], [['fenster', 'Fenster'], ['melder', 'Melder'], ['thermostat', 'Thermostat']]);
		const b = await batterien_mit_stand();
		expect(b.liste.map((x) => [x.name, x.stand, x.meldet, x.leer, x.bereich, x.sensor])).toEqual([
			['Melder', null, 'leer', true, 'Bad', true],
			['Fenster', 6, null, true, 'Bad', true],
			['Thermostat', 80, null, false, 'Bad', true]
		]);
		expect(b).toMatchObject({ ok: true, zettel: [], zahl: { alle: 3, leer: 2 } });
	});

	it('wer schon Battery Notes hatte, behält genau das, bis jemand umschaltet', async () => {
		const w = await verbinden([NOTES, sensor('tuer', '40'), sensor('fenster', '6')], [['tuer', 'Haustür'], ['fenster', 'Fenster']]);
		expect(await namen()).toEqual(['Haustür']);
		expect(w.ws.verbindungen).toBe(0);
		expect(await ha_optionen()).toMatchObject({ battery_notes: true, batterien_alle: false, batterien_uebrige: 1, batterien: { alle: 1, knapp: 0 } });
		await ha_option_setzen('batterien_alle', 'an');
		expect(await namen()).toEqual(['Fenster', 'Haustür']);
		await ha_option_setzen('batterien_alle', 'aus');
		vergessen('');
		expect(await namen()).toEqual(['Haustür']);
	});

	it('kommt Battery Notes später dazu, verschwindet nichts, und niemand steht doppelt da', async () => {
		const mehr: object[] = [sensor('tuer', '40'), sensor('fenster', '6')];
		await verbinden(mehr, [['tuer', 'Haustür'], ['fenster', 'Fenster']]);
		expect(await namen()).toEqual(['Fenster', 'Haustür']);
		expect(await einstellung_lesen('batterien_alle')).toBe('an');
		mehr.push(NOTES);
		vergessen('ha:');
		const b = await batterien_mit_stand();
		expect(b.liste.map((x) => [x.name, x.zelltyp, x.still])).toEqual([['Fenster', null, false], ['Haustür', 'CR2032', false]]);
	});

	it('ist Battery Notes nur kurz weg, stellt das den Haushalt nicht um', async () => {
		const mehr: object[] = [NOTES, sensor('tuer', '40'), sensor('fenster', '6')];
		await verbinden(mehr, [['tuer', 'Haustür'], ['fenster', 'Fenster']]);
		expect(await namen()).toEqual(['Haustür']);
		mehr.shift();
		vergessen('ha:');
		// So lange gelten die Sensoren, und niemand steht als Geist daneben.
		expect((await batterien_mit_stand()).liste.map((b) => [b.name, b.still])).toEqual([['Fenster', false], ['Haustür', false]]);
		mehr.push(NOTES);
		vergessen('ha:');
		expect(await namen()).toEqual(['Haustür']);
	});

	it('lädt Battery Notes gerade beim ersten Blick nicht, legt sich Pleje nicht fest', async () => {
		const mehr: object[] = [STUMM({ restored: true }), sensor('tuer', '40'), sensor('fenster', '6')];
		await verbinden(mehr, [['tuer', 'Haustür'], ['fenster', 'Fenster']]);
		expect(await namen()).toEqual(['Fenster', 'Haustür']);
		expect(await einstellung_lesen('batterien_alle')).toBeNull();
		mehr[0] = NOTES;
		vergessen('ha:');
		expect(await namen()).toEqual(['Haustür']);
		expect(await einstellung_lesen('batterien_alle')).toBe('aus');
	});

	it('findet Battery Notes ein Gerät nicht mehr, steht es weiter als verstummt da, wie bisher', async () => {
		const verkauft = { ...NOTES, entity_id: 'sensor.verkauft_battery_plus', state: 'unavailable', attributes: { restored: true, friendly_name: 'Verkauft Batterie+' } };
		await verbinden([NOTES, verkauft, sensor('tuer', '40'), sensor('fenster', '6')], [['tuer', 'Haustür'], ['fenster', 'Fenster']]);
		const liste = async () => (vergessen('ha:'), (await batterien_mit_stand()).liste.map((b) => [b.name, b.still]));
		expect(await liste()).toEqual([['Haustür', false], ['Verkauft', true]]);
		// Mit allen Sensoren sagen die, was es gibt.
		await ha_option_setzen('batterien_alle', 'an');
		expect(await liste()).toEqual([['Fenster', false], ['Haustür', false]]);
	});

	it('lädt es neu, weiß Pleje noch, welche Zelle hineingehört', async () => {
		const mehr: object[] = [{ ...NOTES, state: '5', attributes: { ...NOTES.attributes, battery_quantity: 2 } }, sensor('tuer', '5')];
		await verbinden(mehr, [['tuer', 'Haustür']]);
		const zettel = async () => (vergessen('ha:'), (await batterien_mit_stand()).zettel.map((z) => [z.typ, z.n]));
		expect(await zettel()).toEqual([['CR2032', 2]]);
		mehr.shift();
		expect(await zettel()).toEqual([['CR2032', 2]]);
		// Und hat es sich dabei auch selbst gemerkt.
		expect(await zettel()).toEqual([['CR2032', 2]]);
	});

	it.each(['aus', 'an'])('verstummt ein Gerät aus Battery Notes, steht es einmal da, mit letztem Stand und Zelle, und ein Wechsel landet dort (alle: %s)', async (alle) => {
		const mehr: object[] = [{ ...NOTES, state: '8' }, sensor('tuer', '8')];
		const w = await verbinden(mehr, [['tuer', 'Haustür']]);
		w.register.entities.push({ ei: NOTES.entity_id, pl: 'battery_notes', di: 'tuer' });
		await ha_option_setzen('batterien_alle', alle);
		await ha_option_setzen('batterien_melden', 'an');
		expect(await namen()).toEqual(['Haustür']);
		mehr.splice(0, 2, STUMM(), sensor('tuer', 'unavailable'));
		vergessen('ha:');
		expect((await batterien_mit_stand()).liste).toMatchObject([{ id: 'tuer', name: 'Haustür', stand: 8, leer: true, still: true, zelltyp: 'CR2032', sensor: false }]);
		await batterie_gewechselt({ id: 'tuer', am: heute(), benutzer_id: null });
		expect(w.rufe.filter((r) => r.url.includes('battery_notes')).map((r) => r.body.device_id)).toEqual(['tuer']);
		expect((await batterien_mit_stand()).liste).toMatchObject([{ stand: 100, leer: false, alter_tage: 0 }]);
	});

	it('verstummt es, während Battery Notes neu lädt, erkennt Pleje es danach trotzdem wieder', async () => {
		const mehr: object[] = [{ ...NOTES, state: '8' }, sensor('tuer', '8')];
		await verbinden(mehr, [['tuer', 'Haustür']]);
		await namen();
		mehr.shift();
		vergessen('ha:');
		await namen();
		// Es zählt die Entity, der Name hilft hier nicht.
		mehr.splice(0, 1, STUMM({ friendly_name: 'Eingang Batterie+' }), sensor('tuer', 'unavailable'));
		vergessen('ha:');
		expect((await batterien_mit_stand()).liste).toMatchObject([{ id: 'tuer', name: 'Haustür', stand: 8, leer: true }]);
	});

	it('gleich nach dem Update hat sich Pleje die Entity noch nicht gemerkt, da hilft der Name', async () => {
		const mehr: object[] = [{ ...NOTES, state: '8' }];
		await verbinden(mehr, []);
		await namen();
		await db.update(batterieStand).set({ entity: null });
		mehr[0] = STUMM();
		vergessen('ha:');
		expect((await batterien_mit_stand()).liste).toMatchObject([{ id: 'tuer', name: 'Haustür', stand: 8, leer: true, zelltyp: 'CR2032' }]);
		// Heißen zwei so, rät Pleje nicht.
		const vorhin = new Date(Date.now() - 2 * 3_600_000);
		await db.insert(batterieStand).values({ haGeraetId: 'andere', name: 'Haustür', stand: 50, am: vorhin, gesehenAm: vorhin });
		await db.update(batterieStand).set({ entity: null, gesehenAm: vorhin });
		vergessen('ha:');
		expect((await batterien_mit_stand()).liste).toMatchObject([{ id: `entity:${NOTES.entity_id}`, name: 'Haustür', stand: null }]);
		// Umgekehrt genauso: Zwei schweigen und heißen gleich, gemerkt ist nur eine.
		await db.delete(batterieStand).where(eq(batterieStand.haGeraetId, 'andere'));
		mehr.push({ ...STUMM(), entity_id: 'sensor.tuer_2_battery_plus' });
		vergessen('ha:');
		expect((await batterien_mit_stand()).liste.map((b) => [b.id, b.stand])).toEqual([[`entity:${NOTES.entity_id}`, null], ['entity:sensor.tuer_2_battery_plus', null]]);
	});

	it('der Wechsel an einer stummen Batterie stand bis zum Update unter ihrer Entity: Er gilt weiter', async () => {
		const mehr: object[] = [{ ...NOTES, state: '8' }];
		const w = await verbinden(mehr, []);
		await namen();
		await db.update(batterieStand).set({ entity: null });
		await db.insert(batteriewechsel).values({ haGeraetId: `entity:${NOTES.entity_id}`, name: 'Haustür', am: plus(heute(), -2, 'tage'), quelle: 'hand' });
		mehr[0] = STUMM();
		vergessen('ha:');
		expect(await batterien_mit_stand()).toMatchObject({ zettel: [], liste: [{ id: 'tuer', stand: 100, leer: false, alter_tage: 2 }] });
		// Sie meldet sich, und die Automation in Home Assistant setzt das Datum: derselbe Wechsel, kein zweiter.
		mehr[0] = { ...NOTES, state: '100', attributes: { ...NOTES.attributes, battery_last_replaced: `${plus(heute(), -1, 'tage')}T09:00:00Z` } };
		expect(await batterien_uebernehmen()).toBe(0);
		expect((await batterien_mit_stand()).liste).toMatchObject([{ id: 'tuer', stand: 100 }]);
		// Und eine Seite, die noch die alte Kennung hat, trifft trotzdem die richtige.
		await ha_option_setzen('batterien_melden', 'an');
		expect(await batterie_gewechselt({ id: `entity:${NOTES.entity_id}`, am: plus(heute(), -2, 'tage'), benutzer_id: null })).toMatchObject({ hinweise: ['Der Wechsel stand schon drin.'] });
		await batterie_gewechselt({ id: `entity:${NOTES.entity_id}`, am: heute(), benutzer_id: null });
		expect(w.rufe.filter((r) => r.url.includes('battery_notes')).map((r) => r.body.device_id)).toEqual(['tuer']);
	});

	it.each(['aus', 'an'])('zwei Fenster heißen gleich, eins davon ist neu und stumm: Keins bekommt den Stand des anderen (alle: %s)', async (alle) => {
		const stumm = { ...STUMM({ friendly_name: 'Fenster Batterie+' }), entity_id: 'sensor.fenster_2_battery_plus' };
		const mehr: object[] = [sensor('bad', '6'), sensor('uhr', '60')];
		const w = await verbinden(mehr, [['bad', 'Fenster'], ['uhr', 'Uhr'], ['kueche', 'Fenster']]);
		await namen();
		mehr.push(sensor('kueche', 'unavailable'), stumm, { ...NOTES, entity_id: 'sensor.uhr_battery_plus', attributes: { ...NOTES.attributes, device_id: 'uhr', device_name: 'Uhr' } });
		// Battery Notes versteckt den Sensor, aus dem es liest.
		w.register.entities.find((e) => e.ei === 'sensor.kueche_batterie')!.hb = true;
		w.register.entities.push({ ei: 'sensor.fenster_2_battery_plus', pl: 'battery_notes', di: 'kueche' });
		await ha_option_setzen('batterien_alle', alle);
		vergessen('');
		const fenster = (await batterien_mit_stand()).liste.filter((b) => b.name === 'Fenster').map((b) => [b.id, b.stand]);
		expect(fenster).toEqual(alle === 'an' ? [['bad', 6], ['entity:sensor.fenster_2_battery_plus', null]] : [['entity:sensor.fenster_2_battery_plus', null]]);
	});

	it('von zwei Batterien in einem Gerät steht eine in Battery Notes: Verstummt es, bleiben es zwei', async () => {
		const klima = (x: string, state: string) => ({ ...sensor('klima', state), entity_id: `sensor.klima_${x}`, attributes: { device_class: 'battery', unit_of_measurement: '%', friendly_name: `Klima ${x} Batterie` } });
		const notiz = { ...NOTES, entity_id: 'sensor.klima_aussen_battery_plus', state: '20', attributes: { device_id: 'klima', device_name: 'Klima aussen', battery_type: 'AAA', source_entity_id: 'sensor.klima_aussen' } };
		const mehr: object[] = [klima('innen', '20'), klima('aussen', '20')];
		const w = await verbinden(mehr, []);
		w.register.geraete.push({ id: 'klima', name: 'Klima', identifiers: [['t', 'k']] });
		w.register.entities.push({ ei: 'sensor.klima_innen', pl: 'mqtt', di: 'klima' }, { ei: 'sensor.klima_aussen', pl: 'mqtt', di: 'klima' }, { ei: notiz.entity_id, pl: 'battery_notes', di: 'klima' });
		await namen();
		mehr.push(notiz);
		vergessen('ha:');
		expect(await namen()).toEqual(['Klima aussen', 'Klima innen']);
		mehr.splice(0, 3, klima('innen', 'unavailable'), klima('aussen', 'unavailable'), { ...STUMM({ friendly_name: 'Klima aussen Batterie+' }), entity_id: notiz.entity_id });
		vergessen('ha:');
		expect((await batterien_mit_stand()).liste.map((b) => [b.name, b.zuletzt?.stand, b.zelltyp])).toEqual([['Klima aussen', 20, 'AAA'], ['Klima innen', 20, null]]);
	});

	it('kommt Battery Notes dazu, während das Gerät schweigt, steht es trotzdem nur einmal da', async () => {
		const mehr: object[] = [sensor('tuer', '8')];
		const w = await verbinden(mehr, [['tuer', 'Haustür']]);
		w.register.entities.push({ ei: NOTES.entity_id, pl: 'battery_notes', di: 'tuer' });
		expect(await namen()).toEqual(['Haustür']);
		mehr.splice(0, 1, STUMM({ friendly_name: 'Eingang Batterie+' }), sensor('tuer', 'unavailable'));
		vergessen('ha:');
		expect((await batterien_mit_stand()).liste).toMatchObject([{ id: 'tuer', stand: 8, leer: true }]);
		expect(await ha_optionen()).toMatchObject({ batterien_uebrige: 0 });
	});

	it('ausgeschaltet und Battery Notes dann entfernt: Es bleibt nicht für immer leer', async () => {
		const mehr: object[] = [NOTES, sensor('fenster', '6')];
		await verbinden(mehr, [['fenster', 'Fenster']]);
		await ha_option_setzen('batterien_alle', 'aus');
		mehr.shift();
		vergessen('ha:');
		expect(await namen()).toEqual(['Fenster']);
	});

	it('lädt Battery Notes nach einem Neustart nicht, steht nichts doppelt da', async () => {
		const mehr: object[] = [sensor('tuer', '40'), sensor('fenster', '6')];
		await verbinden(mehr, [['tuer', 'Haustür'], ['fenster', 'Fenster']]);
		await namen();
		mehr.push(STUMM({ restored: true }));
		vergessen('ha:');
		expect(await namen()).toEqual(['Fenster', 'Haustür']);
	});

	it('nennt Home Assistant seine Geräte nicht, ist es trotzdem erreichbar, und Battery Notes bleibt stehen', async () => {
		const w = await verbinden([NOTES, sensor('fenster', '6')], [['fenster', 'Fenster']]);
		await ha_option_setzen('batterien_alle', 'an');
		w.ws.ablehnen = 'unknown_command';
		expect(await batterien_mit_stand()).toMatchObject({ ok: true, liste: [{ name: 'Haustür' }] });
		// Bekannte bleiben mit ihrem letzten Stand stehen, statt als verstummt zu gelten.
		w.ws.ablehnen = null;
		vergessen('');
		expect(await namen()).toEqual(['Fenster', 'Haustür']);
		w.ws.ablehnen = 'unknown_command';
		vergessen('');
		expect((await batterien_mit_stand()).liste.map((b) => [b.name, b.stand, b.still])).toEqual([['Fenster', 6, false], ['Haustür', 40, false]]);
	});

	it('hängt der Websocket, wartet eine Seite höchstens drei Sekunden, danach gar nicht', async () => {
		const w = await verbinden([sensor('fenster', '6')], [['fenster', 'Fenster']]);
		w.ws.stumm = true;
		vi.useFakeTimers();
		try {
			const seite = batterien_mit_stand();
			await vi.advanceTimersByTimeAsync(3100);
			expect(await seite).toMatchObject({ ok: true, liste: [] });
			await vi.advanceTimersByTimeAsync(6000);
			// Dass sie leer ist, heißt nichts, und das steht dann auch so da.
			expect(await batterien_mit_stand()).toMatchObject({ ok: true, liste: [], unklar: true });
			expect(w.ws.verbindungen).toBe(1);
		} finally {
			vi.useRealTimers();
		}
	});

	it('nur an und aus: leer gemeldet und dann verstummt bleibt leer, bis jemand wechselt', async () => {
		const mehr = [sensor('melder', 'on', null)];
		await verbinden(mehr, [['melder', 'Melder']]);
		await namen();
		const eine = async () => (await batterien_mit_stand()).liste[0];
		for (const schweigt of ['unavailable', 'unknown']) {
			mehr[0].state = schweigt;
			vergessen('ha:');
			expect(await eine(), schweigt).toMatchObject({ meldet: 'leer', leer: true, stand: null });
		}
		mehr[0].state = 'unavailable';
		vergessen('ha:');
		await batterie_gewechselt({ id: 'melder', am: heute(), benutzer_id: null });
		// Eine Zahl hat sie nie genannt.
		expect(await eine()).toMatchObject({ meldet: null, leer: false, stand: null });
		// Home Assistant startet neu und weiß noch das alte „leer“: Drei Tage lang gilt der Wechsel.
		Object.assign(mehr[0], { state: 'on', last_changed: new Date().toISOString() });
		vergessen('ha:');
		expect(await eine()).toMatchObject({ meldet: 'gut', leer: false });
	});

	it('gewechselt, und am Tag darauf steht in Home Assistant noch der alte Stand: Startet es dann neu, bleibt sie gut', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		try {
			const mehr = [sensor('melder', 'on', null), sensor('fenster', '6')];
			await verbinden(mehr, [['melder', 'Melder'], ['fenster', 'Fenster']]);
			const leer = async () => (vergessen('ha:'), (await batterien_mit_stand()).liste.filter((b) => b.leer).map((b) => b.name).sort());
			expect(await leer()).toEqual(['Fenster', 'Melder']);
			for (const id of ['melder', 'fenster']) await batterie_gewechselt({ id, am: heute(), benutzer_id: null });
			vi.setSystemTime(Date.now() + TAG);
			expect(await leer()).toEqual([]);
			for (const schweigt of ['unknown', 'unavailable']) {
				for (const z of mehr) z.state = schweigt;
				expect(await leer(), schweigt).toEqual([]);
			}
			// Zwei Wochen lang. Danach hätte sich die neue gemeldet.
			vi.setSystemTime(Date.now() + 14 * TAG);
			expect(await leer()).toEqual(['Fenster', 'Melder']);
		} finally {
			vi.useRealTimers();
		}
	});

	it('Pleje startet neu, und Home Assistant nennt seine Geräte nicht: Was zuletzt dastand, gilt weiter, auch nach einem Tag', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		try {
			const mehr = [sensor('fenster', '6'), sensor('melder', 'on', null), sensor('uhr', '70'), sensor('weg', '50')];
			const w = await verbinden(mehr, [['fenster', 'Fenster'], ['melder', 'Melder'], ['uhr', 'Uhr'], ['weg', 'Verkauft']]);
			const stand = async () => (vergessen(''), (await batterien_mit_stand()).liste.map((b) => [b.name, b.stand ?? b.meldet, b.leer, b.still]).sort());
			await stand();
			await batterie_gewechselt({ id: 'fenster', am: heute(), benutzer_id: null });
			mehr.pop();
			vi.setSystemTime(Date.now() + 5 * TAG);
			const vorher = await stand();
			expect(vorher).toEqual([['Fenster', 100, false, false], ['Melder', 'leer', true, false], ['Uhr', 70, false, false]]);
			w.ws.ablehnen = 'unknown_command';
			for (const minuten of [1, 90, 1440]) {
				vi.setSystemTime(Date.now() + minuten * 60_000);
				expect(await stand(), `${minuten} Minuten`).toEqual(vorher);
			}
			// Ist die Liste wieder da, steht niemand als Geist daneben.
			w.ws.ablehnen = null;
			expect(await stand()).toEqual(vorher);
		} finally {
			vi.useRealTimers();
		}
	});

	it('was noch nie etwas gemeldet hat, ist nicht verstummt', async () => {
		await verbinden([sensor('deko', 'unavailable'), sensor('fenster', '80')], [['deko', 'Weihnachtsstern'], ['fenster', 'Fenster']]);
		const b = await batterien_mit_stand();
		expect(b.liste.map((x) => [x.name, x.still, x.nie_gesehen])).toEqual([['Fenster', false, false], ['Weihnachtsstern', false, true]]);
		expect(b.zahl.still).toBe(0);
	});

	it('ausblenden und Rückgängig: Danach steht dasselbe da, auch wenn sie inzwischen schweigt', async () => {
		const mehr = [sensor('fenster', '5')];
		await verbinden(mehr, [['fenster', 'Fenster']]);
		await namen();
		mehr[0].state = 'unavailable';
		vergessen('ha:');
		const vorher = (await batterien_mit_stand()).liste;
		expect(vorher).toMatchObject([{ stand: 5, leer: true, still: true }]);
		await batterie_ausblenden('fenster', true);
		expect(await batterien()).toMatchObject({ liste: [], ausgeblendet: 1 });
		await batterie_ausblenden('fenster', false);
		expect((await batterien_mit_stand()).liste).toMatchObject([{ stand: 5, leer: true, still: true }]);
	});

	it('umschalten: Die übrigen verschwinden sofort, ohne als verstummt dazustehen, und kommen mit ihrem Stand zurück', async () => {
		const mehr = [NOTES, sensor('fenster', '5')];
		await verbinden(mehr, [['fenster', 'Fenster']]);
		await ha_option_setzen('batterien_alle', 'an');
		expect(await namen()).toEqual(['Fenster', 'Haustür']);
		await ha_option_setzen('batterien_alle', 'aus');
		expect(await namen()).toEqual(['Haustür']);
		mehr[1].state = 'unavailable';
		vergessen('ha:');
		await ha_option_setzen('batterien_alle', 'an');
		expect((await batterien_mit_stand()).liste[0]).toMatchObject({ name: 'Fenster', stand: 5, leer: true });
	});

	it('kommt Battery Notes dazu, bleibt der letzte Wechsel am Gerät', async () => {
		const mehr: { entity_id: string; state: string; attributes: object; last_changed: string }[] = ['innen', 'aussen'].map((x) => ({ ...sensor('klima', '20'), entity_id: `sensor.klima_${x}`, attributes: { device_class: 'battery', unit_of_measurement: '%', friendly_name: `Klima ${x} Batterie` } }));
		const w = await verbinden(mehr, []);
		w.register.geraete.push({ id: 'klima', name: 'Klima', identifiers: [['t', 'k']] });
		w.register.entities.push({ ei: 'sensor.klima_innen', pl: 'mqtt', di: 'klima' }, { ei: 'sensor.klima_aussen', pl: 'mqtt', di: 'klima' });
		expect(await namen()).toEqual(['Klima aussen', 'Klima innen']);
		await batterie_gewechselt({ id: 'entity:sensor.klima_aussen', am: plus(heute(), -5, 'tage'), benutzer_id: null });
		for (const x of ['innen', 'aussen']) mehr.push({ entity_id: `sensor.klima_${x}_battery_plus`, state: '20', attributes: { device_id: 'klima', device_name: `Klima ${x}`, battery_type: 'AAA', source_entity_id: `sensor.klima_${x}` }, last_changed: '2026-12-01T10:00:00Z' });
		vergessen('ha:');
		expect((await batterien_mit_stand()).liste.map((b) => [b.name, b.alter_tage, b.still]).sort()).toEqual([['Klima aussen', 5, false], ['Klima innen', null, false]]);
	});

	it('ein gelöschtes Gerät bleibt eine Sensor-Batterie, solange es noch dasteht', async () => {
		const mehr = [NOTES, sensor('fenster', '50')];
		const w = await verbinden(mehr, [['fenster', 'Fenster']]);
		await ha_option_setzen('batterien_alle', 'an');
		await ha_option_setzen('batterien_melden', 'an');
		await namen();
		mehr.pop();
		vergessen('ha:');
		expect((await batterien_mit_stand()).liste.find((b) => b.name === 'Fenster')).toMatchObject({ sensor: true, still: true });
		await batterie_gewechselt({ id: 'fenster', am: heute(), benutzer_id: null });
		expect(w.rufe.filter((r) => r.url.includes('battery_notes'))).toEqual([]);
	});

	it('ausblenden und zurückholen, auch zwei zugleich', async () => {
		await verbinden([sensor('fenster', '6'), sensor('akku', '55'), sensor('uhr', '70')], [['fenster', 'Fenster'], ['akku', 'Akkuschrauber'], ['uhr', 'Uhr']]);
		await Promise.all([batterie_ausblenden('akku', true), batterie_ausblenden('uhr', true)]);
		expect(await batterien()).toMatchObject({ ausgeblendet: 2, liste: [{ name: 'Fenster' }] });
		await batterie_ausblenden('uhr', false);
		expect(await namen()).toEqual(['Fenster', 'Uhr']);
		await batterie_ausblenden(null, false);
		expect(await batterien()).toMatchObject({ ausgeblendet: 0, liste: { length: 3 } });
	});

	it('ausgeblendet bleibt weg, auch wenn Battery Notes das Gerät unter einer anderen Kennung nennt', async () => {
		const mehr: object[] = ['innen', 'aussen'].map((x) => ({ ...sensor('klima', '20'), entity_id: `sensor.klima_${x}`, attributes: { device_class: 'battery', unit_of_measurement: '%', friendly_name: `Klima ${x}` } }));
		const w = await verbinden(mehr, []);
		w.register.geraete.push({ id: 'klima', name: 'Klima', identifiers: [['t', 'k']] });
		w.register.entities.push({ ei: 'sensor.klima_innen', pl: 'mqtt', di: 'klima' }, { ei: 'sensor.klima_aussen', pl: 'mqtt', di: 'klima' });
		expect(await namen()).toEqual(['Klima aussen', 'Klima innen']);
		await batterie_ausblenden('entity:sensor.klima_aussen', true);
		mehr.push({ entity_id: 'sensor.klima_aussen_battery_plus', state: '20', attributes: { device_id: 'klima', device_name: 'Klima aussen', source_entity_id: 'sensor.klima_aussen' }, last_changed: '2026-12-01T10:00:00Z' });
		vergessen('ha:');
		expect(await batterien()).toMatchObject({ ausgeblendet: 1, liste: [{ name: 'Klima innen' }] });
	});

	it('auch nach einem halben Jahr, wenn das Gerät dann einmal schweigt', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		try {
			const mehr: object[] = [sensor('tuer', '40'), sensor('uhr', '70')];
			const w = await verbinden(mehr, [['tuer', 'Haustür'], ['uhr', 'Uhr']]);
			await namen();
			mehr.push(NOTES);
			w.register.entities.push({ ei: NOTES.entity_id, pl: 'battery_notes', di: 'tuer' });
			vergessen('ha:');
			await namen();
			await batterie_ausblenden('tuer', true);
			await ha_option_setzen('batterien_alle', 'aus');
			mehr.push({ ...NOTES, entity_id: 'sensor.uhr_battery_plus', attributes: { ...NOTES.attributes, device_id: 'uhr', device_name: 'Uhr' } });
			for (let i = 0; i < 20; i++) {
				vi.setSystemTime(Date.now() + 10 * TAG);
				vergessen('ha:');
				expect(await namen()).toEqual(['Uhr']);
			}
			mehr[2] = STUMM();
			vergessen('ha:');
			expect(await namen()).toEqual(['Uhr']);
		} finally {
			vi.useRealTimers();
		}
	});

	it('einen Wechsel merkt sich Pleje selbst, Battery Notes bekommt nur seine eigenen', async () => {
		const w = await verbinden([NOTES, sensor('tuer', '40'), sensor('melder', 'on', null)], [['tuer', 'Haustür'], ['melder', 'Melder']]);
		await ha_option_setzen('batterien_alle', 'an');
		await ha_option_setzen('batterien_melden', 'an');
		const am = heute();
		expect(await batterie_gewechselt({ id: 'melder', am, benutzer_id: null })).toMatchObject({ name: 'Melder', hinweise: [] });
		expect(w.rufe.filter((r) => r.url.includes('battery_notes'))).toEqual([]);
		// Meldet noch „leer“ von vorhin: Gewechselt gilt.
		expect((await batterien_mit_stand()).liste.find((b) => b.name === 'Melder')).toMatchObject({ meldet: 'gut', leer: false, alter_tage: 0 });
		await batterie_gewechselt({ id: 'tuer', am, benutzer_id: null });
		expect(w.rufe.filter((r) => r.url.includes('battery_notes'))).toHaveLength(1);
	});

	it('nennt Home Assistant seine Geräte einmal nicht, gelten die letzten Listen', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		try {
			const w = await verbinden([sensor('fenster', '6')], [['fenster', 'Fenster']]);
			expect(await namen()).toEqual(['Fenster']);
			w.ws.ablehnen = 'unauthorized';
			vi.setSystemTime(Date.now() + 10 * 60_000);
			expect(await namen()).toEqual(['Fenster']);
			// Gefragt hat Pleje im Hintergrund, und nicht gleich noch einmal, erst nach einer Minute.
			await vi.waitFor(() => expect(w.ws.verbindungen).toBe(2));
			await new Promise((r) => setTimeout(r, 20));
			await namen();
			expect(w.ws.verbindungen).toBe(2);
			vi.setSystemTime(Date.now() + 61_000);
			w.ws.ablehnen = null;
			expect(await namen()).toEqual(['Fenster']);
			await vi.waitFor(() => expect(w.ws.verbindungen).toBe(3));
		} finally {
			vi.useRealTimers();
		}
	});

	/*
	 * Gewürfelt: Battery Notes kommt und geht, Werte springen, die Geräteliste fällt aus, jemand blendet aus, wechselt, nimmt zurück.
	 * Vier Geräte, A und B führt Battery Notes, D kennt nur an und aus. Was auch passiert: Niemand steht doppelt da, Ausgeblendetes
	 * bleibt weg, eben Gewechseltes ist nicht leer, und wer mit Battery Notes anfing, sieht nur dessen Batterien.
	 * Eine Ausnahme: Hat Battery Notes ein Gerät noch nie mit einem Wert gezeigt und die Geräteliste hilft nicht, weiß niemand,
	 * welches es meint.
	 */
	it('gewürfelte Abläufe', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		try {
			const [von, bis] = (process.env.ABLAEUFE ?? '1-60').split('-').map(Number);
			for (let saat = von; saat <= bis; saat++) {
				// mulberry32: jede Saat ein anderer Ablauf, und immer derselbe
				let n = saat;
				const wuerfel = <T>(l: readonly T[]): T => {
					n = (n + 0x6d2b79f5) | 0;
					let t = Math.imul(n ^ (n >>> 15), 1 | n);
					t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
					return l[((t ^ (t >>> 14)) >>> 0) % l.length];
				};
				await leeren();
				vi.setSystemTime(new Date('2026-12-29T10:00:00+01:00'));
				const minute = () => vi.setSystemTime(Date.now() + 60_000);

				const ids = ['a', 'b', 'c', 'd'] as const;
				const stand: Record<string, string> = Object.fromEntries(ids.map((x) => [x, '50']));
				const seit: Record<string, string> = Object.fromEntries(ids.map((x) => [x, '2026-12-28T10:00:00Z']));
				const zuerst = wuerfel(['da', 'weg'] as const);
				let notes: 'da' | 'weg' | 'nicht geladen' | 'halb' = zuerst;
				let umgestellt = false;
				const mehr: object[] = [];
				const bauen = () => {
					mehr.length = 0;
					for (const x of ids) {
						const an_aus = x === 'd' && stand.d !== 'unavailable';
						mehr.push({ ...sensor(x, an_aus ? (Number(stand.d) < 10 ? 'on' : 'off') : stand[x], x === 'd' ? null : '%'), last_changed: seit[x] });
					}
					if (notes === 'weg') return;
					for (const x of ['a', 'b']) {
						const friendly_name = `${x.toUpperCase()} Batterie+`;
						const da = notes === 'da' || (notes === 'halb' && x === 'a');
						const attributes = !da ? { friendly_name, restored: true } : stand[x] === 'unavailable' ? { friendly_name } : { friendly_name, device_id: x, device_name: x.toUpperCase(), battery_type: 'AAA' };
						mehr.push({ entity_id: `sensor.${x}_battery_plus`, state: da ? stand[x] : 'unavailable', attributes, last_changed: seit[x] });
					}
				};
				bauen();
				const w = await verbinden(mehr, ids.map((x): [string, string] => [x, x.toUpperCase()]));
				for (const x of ['a', 'b']) w.register.entities.push({ ei: `sensor.${x}_battery_plus`, pl: 'battery_notes', di: x });
				const ausgeblendet = new Set<string>();
				const gezeigt = new Set<string>();
				const geladen = (x: string) => notes === 'da' || (notes === 'halb' && x === 'a');
				const wechsel: number[] = [];
				const verlauf = [`Saat ${saat}`, zuerst];

				const lesen = async () => {
					bauen();
					vergessen('ha:');
					return batterien_mit_stand();
				};
				const pruefen = async () => {
					const b = await lesen();
					for (const x of ['a', 'b']) if (geladen(x) && stand[x] !== 'unavailable' && b.liste.some((y) => y.id === x)) gezeigt.add(x);
					const hilft_nicht = b.unklar || (await einstellung_lesen('batterien_alle')) === 'aus';
					const raetsel = (name: string) => ['A', 'B'].includes(name) && !gezeigt.has(name.toLowerCase()) && (notes === 'da' || notes === 'halb') && hilft_nicht;
					const da = b.liste.map((x) => x.name).filter((x) => !raetsel(x));
					const sage = `${verlauf.join(' → ')} ⇒ ${da}`;
					expect(b.ok, sage).toBe(true);
					expect(new Set(da).size, sage).toBe(da.length);
					expect(da.filter((x) => ausgeblendet.has(x.toLowerCase())), sage).toEqual([]);
					if ((notes === 'da' || notes === 'halb') && zuerst === 'da' && !umgestellt) expect(da.filter((x) => !['A', 'B'].includes(x)), sage).toEqual([]);
				};
				const schritte: Record<string, () => unknown> = {
					notes: () => verlauf.push((notes = wuerfel(['da', 'weg', 'nicht geladen', 'halb'] as const))),
					wert: () => {
						const x = wuerfel(ids);
						const neu = wuerfel(['5', '20', '80', '100', 'unavailable']);
						minute();
						if (neu !== stand[x]) seit[x] = new Date().toISOString();
						stand[x] = neu;
						minute();
						verlauf.push(`${x}=${neu}`);
					},
					ausblenden: async () => {
						const x = wuerfel(ids);
						const weg = !ausgeblendet.has(x);
						if (weg) ausgeblendet.add(x);
						else ausgeblendet.delete(x);
						await batterie_ausblenden(x, weg);
						verlauf.push(`${x} ${weg ? 'weg' : 'zurück'}`);
					},
					umstellen: async () => {
						const an = wuerfel([true, false]);
						await ha_option_setzen('batterien_alle', an ? 'an' : 'aus');
						umgestellt = an || zuerst !== 'da';
						verlauf.push(`alle ${an ? 'an' : 'aus'}`);
					},
					liste: () => verlauf.push(`Liste ${(w.ws.ablehnen = w.ws.ablehnen ? null : 'unauthorized') ? 'aus' : 'an'}`),
					spaeter: () => {
						vi.setSystemTime(Date.now() + wuerfel([60_000, 3_700_000, 86_400_000, 4 * 86_400_000]));
						verlauf.push('später');
					},
					wechseln: async () => {
						const { liste } = await lesen();
						if (!liste.length) return;
						const { id, name } = wuerfel(liste);
						minute();
						const r = await batterie_gewechselt({ id, am: heute(), benutzer_id: null });
						if (r) wechsel.push(r.id);
						verlauf.push(`${name} gewechselt`);
						expect((await lesen()).liste.find((x) => x.id === id)?.leer ?? false, verlauf.join(' → ')).toBe(false);
					},
					zuruecknehmen: async () => {
						if (wechsel.length) await batteriewechsel_loeschen(wechsel.pop()!);
						verlauf.push('zurückgenommen');
					},
					neustart: () => {
						vergessen('');
						verlauf.push('Neustart');
					}
				};
				await pruefen();
				for (let i = 0; i < 9; i++) {
					await schritte[wuerfel(Object.keys(schritte))]();
					await pruefen();
				}
			}
		} finally {
			vi.useRealTimers();
		}
	});
});
