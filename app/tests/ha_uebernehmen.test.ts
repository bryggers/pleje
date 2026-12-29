/** Geräte aus Home Assistant übernehmen: vom Websocket bis zur fälligen Aufgabe (lib/server/ha_register.ts, ha_uebernehmen.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { aufgabe, erledigt, geraet, raum, zugang } from '#lib/server/db/schema';
import { vergessen } from '#lib/server/abruf';
import { als_zahl, ha } from '#lib/server/ha';
import { ha_geraete, ha_register, websocket_adresse } from '#lib/server/ha_register';
import { ha_anlegen, ha_gefunden, ha_uebersicht, ha_zuruecknehmen } from '#lib/server/ha_uebernehmen';
import { aufgaben_mit_stand, erledigen } from '#lib/server/pflege';
import { staende_nachziehen } from '#lib/server/staende';
import { werte_filtern } from '#lib/server/werte';
import { MELDUNG, faelligkeit, heute, wert_text } from '#lib/faellig';
import { geraet_neu, leeren } from './hilfe';
import { HA, TOKEN, welt } from './falsche_welt';

/** Ein kleiner Haushalt, so geschrieben wie die Listen von Home Assistant. */
const zustand = (entity_id: string, state: string, friendly_name: string, attributes: object = {}) => ({ entity_id, state, attributes: { friendly_name, ...attributes }, last_changed: '2026-12-29T06:00:00Z' });
const ZUSTAENDE = [
	zustand('vacuum.robo', 'docked', 'Robo'),
	zustand('sensor.robo_brush', '187', 'Robo Restzeit für Hauptbürste', { unit_of_measurement: 'h', device_class: 'duration' }),
	zustand('sensor.robo_filter', '4', 'Robo Verbleibende Filterzeit', { unit_of_measurement: 'h', device_class: 'duration' }),
	zustand('sensor.spueler_salz', 'present', 'Spülmaschine Salz fast leer', { device_class: 'enum' }),
	zustand('light.lampe', 'off', 'Stehlampe'),
	zustand('calendar.abfuhr', 'off', 'Müllabfuhr'),
	zustand('calendar.pleje_pflege', 'off', 'Pleje Pflege')
];
const REGISTER = {
	geraete: [
		{ id: 'robo', name: 'Robo', identifiers: [['roborock', '1']], area_id: 'wohnen' },
		{ id: 'spueler', name: 'Spülmaschine', identifiers: [['home_connect', '2']], area_id: 'kueche' },
		{ id: 'lampe', name: 'Stehlampe', identifiers: [['hue', '3']], area_id: 'wohnen' }
	],
	entities: [
		{ ei: 'vacuum.robo', pl: 'roborock', di: 'robo' },
		{ ei: 'sensor.robo_brush', pl: 'roborock', di: 'robo', tk: 'main_brush_time_left' },
		{ ei: 'sensor.robo_filter', pl: 'roborock', di: 'robo', tk: 'filter_time_left' },
		{ ei: 'sensor.spueler_salz', pl: 'home_connect', di: 'spueler', tk: 'salt_nearly_empty' },
		{ ei: 'light.lampe', pl: 'hue', di: 'lampe' }
	],
	raeume: [{ area_id: 'wohnen', name: 'Wohnzimmer' }, { area_id: 'kueche', name: 'Küche' }]
};
const verbinden = async () => {
	const morgen = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
	const mehr = structuredClone(ZUSTAENDE);
	const w = welt({ mehr, register: structuredClone(REGISTER), kalender: { 'calendar.abfuhr': [{ summary: 'Restmüll', start: { date: morgen } }] } });
	await ha.verbinden({ url: HA, schluessel: TOKEN });
	const setzen = (entity: string, state: string) => {
		mehr.find((z) => z.entity_id === entity)!.state = state;
		vergessen('ha:states');
	};
	return { ...w, mehr, setzen };
};
const alle = async () => (await ha_uebersicht()).vorschlaege.map((v) => v.id);

beforeEach(async () => {
	await leeren();
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('Websocket', () => {
	it('die Adresse liegt neben der für REST, beim Supervisor woanders', () => {
		expect(websocket_adresse('https://ha.example.net')).toBe('wss://ha.example.net/api/websocket');
		expect(websocket_adresse('http://192.0.2.7:8123/')).toBe('ws://192.0.2.7:8123/api/websocket');
		expect(websocket_adresse('http://supervisor/core')).toBe('ws://supervisor/core/websocket');
	});
	it('eine Verbindung für alle drei Listen, danach gilt die Antwort', async () => {
		const { ws } = await verbinden();
		expect((await ha_geraete()).map((g) => g.name)).toEqual(['Robo', 'Spülmaschine', 'Stehlampe']);
		await ha_geraete();
		expect(ws).toMatchObject({ verbindungen: 1, fragen: ['config/device_registry/list', 'config/entity_registry/list_for_display', 'config/area_registry/list'] });
		await ha_register('frisch');
		expect(ws.verbindungen).toBe(2);
	});
	it('zwei zugleich fragen einmal', async () => {
		const { ws } = await verbinden();
		await Promise.all([ha_geraete(), ha_geraete()]);
		expect(ws.verbindungen).toBe(1);
	});
	it('abgelehnt, falscher Token, nicht da: Es wirft, und die Startseite weiß es eben nicht', async () => {
		const w = await verbinden();
		w.ws.ablehnen = 'unauthorized';
		await expect(ha_uebersicht()).rejects.toThrow(/lehnt .* ab: unauthorized/);
		expect(await ha_gefunden()).toBeNull();
		await expect(ha_anlegen(['robo'])).rejects.toThrow('Home Assistant antwortet gerade nicht.');
		w.aus.add(HA);
		vergessen('');
		await expect(ha_uebersicht()).rejects.toThrow();
	});
	it('antwortet dort etwas ganz anderes, scheitert nur die Abfrage, nicht der Server', async () => {
		const w = await verbinden();
		for (const unsinn of ['null', '5', '"hallo"', '<html>', '[]', '{"type":"result"}']) {
			w.ws.unsinn = unsinn;
			const frage = ha_register('frisch').then(() => 'da', (e: Error) => e.message);
			if (/^[[{]/.test(unsinn)) continue; // Gültig, nur ohne Sinn: Da läuft die Frist ab.
			expect(await frage, unsinn).toMatch(/schickt über Websocket etwas anderes/);
		}
	});
	it('eine neue Adresse wartet nicht, weil die alte eben gescheitert ist', async () => {
		const w = await verbinden();
		w.ws.ablehnen = 'unauthorized';
		await expect(ha_geraete()).rejects.toThrow();
		await expect(ha_geraete()).rejects.toThrow();
		expect(w.ws.verbindungen).toBe(1);
		// Dieselbe Attrappe unter einem anderen Token.
		await db.update(zugang).set({ schluessel: 'eyJ.neu' }).where(eq(zugang.dienst, 'ha'));
		await expect(ha_register()).rejects.toThrow();
		expect(w.ws.verbindungen).toBe(2);
	});
	it('kommt nichts, wartet die Startseite nicht darauf', async () => {
		const w = await verbinden();
		w.ws.stumm = true;
		const davor = Date.now();
		expect(await ha_gefunden(50)).toBeNull();
		expect(Date.now() - davor).toBeLessThan(2000);
	});
	it('fährt Home Assistant gerade hoch, steht das da', async () => {
		const w = await verbinden();
		w.ha.state = 'STARTING';
		vergessen('');
		await expect(ha_anlegen(['robo'])).rejects.toThrow('Home Assistant startet gerade.');
	});
});

describe('Übersicht', () => {
	it('Vorschläge mit Raum und Werten, der Rest zum Suchen, der eigene Kalender fehlt', async () => {
		await verbinden();
		const u = await ha_uebersicht();
		expect(u.vorschlaege).toEqual([
			{ id: 'art:muell', name: 'Mülltonnen', art: 'muell', raum: 'Draußen', text: 'Müll rausbringen', da: false, vielleicht: null },
			{ id: 'spueler', name: 'Spülmaschine', art: 'spuelmaschine', raum: 'Küche', text: 'Salz nachfüllen (jetzt), Sieb reinigen und Maschinenreiniger', da: false, vielleicht: null },
			{ id: 'robo', name: 'Robo', art: 'saugroboter', raum: 'Wohnzimmer', text: 'Filter tauschen (noch 4\u00a0Stunden), Hauptbürste tauschen (noch 187\u00a0Stunden) und Bürsten und Sensoren reinigen', da: false, vielleicht: null }
		]);
		expect(u.weitere).toEqual([{ id: 'lampe', name: 'Stehlampe', raum: 'Wohnzimmer', da: false }]);
		expect(await ha_gefunden()).toEqual({ zahl: 3, namen: ['Mülltonnen', 'Spülmaschine', 'Robo'], weitere: 0, da: 0 });
	});
	it('die ersten Namen für die Startseite: Gleiche einmal mit Zahl, der Rest geht auf', async () => {
		const w = await verbinden();
		for (const [i, name] of ['Kühlschrank', 'Kühlschrank', 'Trockner', 'Backofen'].entries()) {
			w.mehr.push(zustand(`sensor.g${i}`, 'ready', name));
			w.register.geraete.push({ id: `g${i}`, name, identifiers: [['home_connect', `g${i}`]], area_id: 'kueche' });
			w.register.entities.push({ ei: `sensor.g${i}`, pl: 'home_connect', di: `g${i}` });
		}
		vergessen('ha:');
		const g = (await ha_gefunden())!;
		expect(g).toMatchObject({ zahl: 7, da: 0 });
		expect(g.namen).toContain('Kühlschrank (2)');
		expect(g.namen).toHaveLength(3);
		expect(g.weitere + g.namen.reduce((s, n) => s + (/\(2\)$/.test(n) ? 2 : 1), 0)).toBe(7);
	});
	it('nicht verbunden: nichts', async () => {
		welt();
		expect(await ha_gefunden()).toBeNull();
	});
	it('von Hand angelegt zählt als da, auch in einem anderen Raum, solange es davon nur eins gibt', async () => {
		await verbinden();
		await geraet_neu('spülmaschine', 'Hauswirtschaft');
		expect((await ha_uebersicht()).vorschlaege.filter((v) => v.da).map((v) => v.id)).toEqual(['spueler']);
	});
	it('heißt sie anders, ist sie vielleicht schon da und deshalb nicht ausgewählt', async () => {
		await verbinden();
		const g = await geraet_neu('Unsere Bosch', 'Küche');
		await db.update(geraet).set({ art: 'spuelmaschine' }).where(eq(geraet.id, g.id));
		expect((await ha_uebersicht()).vorschlaege.map((v) => [v.id, v.vielleicht])).toEqual([['art:muell', null], ['spueler', 'Unsere Bosch'], ['robo', null]]);
		expect(await ha_gefunden()).toMatchObject({ zahl: 2, namen: ['Mülltonnen', 'Robo'] });
	});
	it.each([['Saugroboter', 'sonstiges'], ['Robbie', 'saugroboter']])('den Saugroboter hatte schon jemand angelegt (%s, %s)', async (name, art) => {
		await verbinden();
		await db.insert(geraet).values({ name, art });
		expect((await ha_uebersicht()).vorschlaege.find((v) => v.id === 'robo')).toMatchObject({ da: false, vielleicht: name });
	});
});

describe('Anlegen', () => {
	it('mit Raum und Aufgaben, und sie sind gleich richtig fällig', async () => {
		await verbinden();
		await db.insert(raum).values({ name: 'küche' });
		expect((await ha_anlegen(await alle())).geraete).toHaveLength(3);
		expect((await db.select().from(raum)).map((r) => r.name).sort()).toEqual(['Draußen', 'Wohnzimmer', 'küche']);
		expect((await db.select().from(geraet)).map((g) => [g.name, g.haGeraetId])).toEqual([['Mülltonnen', 'art:muell'], ['Spülmaschine', 'spueler'], ['Robo', 'robo']]);
		const stand = new Map((await aufgaben_mit_stand()).map((a) => [`${a.geraet.name}: ${a.titel}`, a.faellig]));
		expect(stand.get('Spülmaschine: Salz nachfüllen')).toMatchObject({ stand: 'ueberfaellig', rechts: 'jetzt' });
		expect(stand.get('Robo: Filter tauschen')).toMatchObject({ stand: 'woche', rechts: 'noch 4\u00a0Stunden' });
		expect(stand.get('Robo: Hauptbürste tauschen')).toMatchObject({ stand: 'spaeter' });
		expect(stand.get('Mülltonnen: Müll rausbringen')).toMatchObject({ rechts: 'heute' });
		expect([...stand.values()].filter((f) => f.stand === 'unbekannt')).toEqual([]);
	});
	it('durchs Formular kommen alle an: Der Browser schickt jeden Umbruch als zwei Zeichen', async () => {
		await verbinden();
		const { actions } = await import('../src/routes/geraete/home-assistant/+page.server');
		const schicken = (was: 'anlegen' | 'zuruecknehmen', felder: Record<string, string>) => {
			const form = new FormData();
			for (const [k, v] of Object.entries(felder)) form.set(k, v);
			return actions[was]({ request: new Request('http://pleje.test/', { method: 'POST', body: form }) } as never) as Promise<{ geraete: number[]; raeume: number[] }>;
		};
		const angelegt = await schicken('anlegen', { geraete: (await alle()).join('\n') });
		expect(angelegt).toMatchObject({ geraete: { length: 3 }, raeume: { length: 3 } });
		await schicken('zuruecknehmen', { geraete: angelegt.geraete.join(), raeume: angelegt.raeume.join() });
		expect(await db.select().from(geraet)).toEqual([]);
		expect(await db.select().from(raum)).toEqual([]);
	});
	it('zweimal getippt oder zwei zugleich: nichts doppelt', async () => {
		await verbinden();
		const ids = await alle();
		const zahlen = await Promise.all([ha_anlegen(ids), ha_anlegen(ids)]);
		expect(zahlen.map((z) => z.geraete.length).sort()).toEqual([0, 3]);
		expect(await db.select().from(geraet)).toHaveLength(3);
		expect((await ha_uebersicht()).vorschlaege.every((v) => v.da)).toBe(true);
		expect(await ha_gefunden()).toMatchObject({ zahl: 0, da: 3 });
	});
	it('über die Suche gewählt: ohne Aufgaben, die trägt jemand selbst ein', async () => {
		await verbinden();
		expect((await ha_anlegen(['lampe'])).geraete).toHaveLength(1);
		expect(await db.select().from(geraet)).toMatchObject([{ name: 'Stehlampe', art: 'sonstiges', haGeraetId: 'lampe' }]);
		expect(await db.select().from(aufgabe)).toEqual([]);
		expect((await ha_uebersicht()).weitere).toMatchObject([{ id: 'lampe', da: true }]);
	});
	it('führt später eine andere Integration dasselbe Gerät, ist es immer noch da', async () => {
		const w = await verbinden();
		Object.assign(w.register.geraete.find((g) => g.id === 'lampe')!, { connections: [['mac', 'aa:bb']] });
		await ha_anlegen(['lampe']);
		// Der Router kennt sie jetzt auch, mit mehr Angaben. Deshalb steht er vorn.
		w.register.geraete.push({ id: 'router-lampe', name: 'Stehlampe', identifiers: [['unifi', '9']], connections: [['mac', 'aa:bb']], area_id: 'wohnen' });
		for (const x of ['sensor.lampe_ip', 'sensor.lampe_wlan']) {
			w.mehr.push(zustand(x, '1', x));
			w.register.entities.push({ ei: x, pl: 'unifi', di: 'router-lampe' });
		}
		vergessen('ha:');
		expect((await ha_uebersicht()).weitere).toEqual([{ id: 'router-lampe', name: 'Stehlampe', raum: 'Wohnzimmer', da: true }]);
		expect((await ha_anlegen(['router-lampe'])).geraete).toEqual([]);
	});
	it('gelöscht lässt es sich wieder übernehmen', async () => {
		await verbinden();
		await ha_anlegen(['robo']);
		await db.update(geraet).set({ aktiv: false }).where(eq(geraet.haGeraetId, 'robo'));
		expect((await ha_uebersicht()).vorschlaege.find((v) => v.id === 'robo')?.da).toBe(false);
		expect((await ha_anlegen(['robo'])).geraete).toHaveLength(1);
	});
	it('Rückgängig nimmt Geräte, Aufgaben und neue Räume wieder weg, nur nicht, was schon abgehakt ist', async () => {
		await verbinden();
		await db.insert(raum).values({ name: 'Küche' });
		const eigenes = await geraet_neu('Lüftung', 'Technik');
		const angelegt = await ha_anlegen(await alle());
		expect(angelegt).toMatchObject({ geraete: { length: 3 }, raeume: { length: 2 } });
		const [filter] = await db.select().from(aufgabe).where(eq(aufgabe.titel, 'Filter tauschen'));
		await db.insert(erledigt).values({ aufgabeId: filter.id, am: '2026-12-29' });
		// Auch was jemand dazuschreibt, trifft nur Übernommenes.
		await ha_zuruecknehmen({ geraete: [...angelegt.geraete, eigenes.id], raeume: angelegt.raeume });
		expect((await db.select().from(geraet)).map((g) => g.name).sort()).toEqual(['Lüftung', 'Robo']);
		expect((await db.select().from(raum)).map((r) => r.name).sort()).toEqual(['Küche', 'Technik', 'Wohnzimmer']);
		expect(new Set((await db.select().from(aufgabe)).map((a) => a.geraetId)).size).toBe(1);
	});
	it('setzt jemand Home Assistant neu auf, steht nichts doppelt da, obwohl jedes Gerät eine neue Kennung hat', async () => {
		const w = await verbinden();
		await ha_anlegen(await alle());
		for (const g of w.register.geraete) g.id = `neu-${g.id}`;
		for (const e of w.register.entities) e.di = `neu-${e.di}`;
		expect((await ha_uebersicht()).vorschlaege.map((v) => [v.id, v.da])).toEqual([['art:muell', true], ['neu-spueler', true], ['neu-robo', true]]);
	});
	it('heißt eins davon in Pleje inzwischen anders, steht das dabei, und es ist nicht ausgewählt', async () => {
		const w = await verbinden();
		await ha_anlegen(await alle());
		await db.update(geraet).set({ name: 'Unsere Bosch' }).where(eq(geraet.haGeraetId, 'spueler'));
		const spueler = async () => (await ha_uebersicht()).vorschlaege.find((v) => v.art === 'spuelmaschine');
		expect(await spueler()).toMatchObject({ da: true, vielleicht: null });
		for (const g of w.register.geraete) g.id = `neu-${g.id}`;
		for (const e of w.register.entities) e.di = `neu-${e.di}`;
		expect(await spueler()).toMatchObject({ id: 'neu-spueler', da: false, vielleicht: 'Unsere Bosch' });
		expect(await ha_gefunden()).toMatchObject({ zahl: 0 });
	});
	it('Garagentor und Rollläden melden sich gleich, und beide entstehen', async () => {
		const w = await verbinden();
		for (const [id, name] of [['tor', 'Garagentor'], ['r1', 'Rollladen Küche'], ['r2', 'Rollladen Bad']]) {
			w.mehr.push(zustand(`cover.${id}`, 'open', name, { device_class: 'shutter' }));
			w.register.geraete.push({ id, name, identifiers: [['hm', id]] });
			w.register.entities.push({ ei: `cover.${id}`, pl: 'homematicip_local', di: id });
		}
		vergessen('ha:');
		await ha_uebersicht();
		expect((await ha_anlegen(['tor', 'art:rolladen'])).geraete).toHaveLength(2);
		expect((await db.select().from(geraet)).map((g) => g.name)).toEqual(['Garagentor', 'Rollläden']);
	});
	it('nichts, zu viel oder Unbekanntes: ein Satz statt eines Fehlers', async () => {
		await verbinden();
		await expect(ha_anlegen([])).rejects.toThrow('mindestens ein Gerät');
		await expect(ha_anlegen(Array.from({ length: 201 }, (_, i) => `x${i}`))).rejects.toThrow('höchstens 200');
		await expect(ha_anlegen(['gibt-es-nicht'])).rejects.toThrow('nennt Home Assistant nicht mehr');
	});
});

describe('In den Wochen danach', () => {
	const TAG = 86_400_000;
	const aufgabe_von = async (titel: string) => (await aufgaben_mit_stand()).find((a) => a.titel === titel)!;
	const abhaken = async (titel: string) => erledigen({ aufgabe_id: (await aufgabe_von(titel)).id, am: heute(), notiz: null, kosten_cent: null, benutzer_id: null });
	const spaeter = async (tage: number) => {
		vi.setSystemTime(Date.now() + tage * TAG);
		vergessen('ha:');
		await staende_nachziehen();
	};
	beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }));
	afterEach(() => void vi.useRealTimers());

	it('Salz: abgehakt, die Maschine meldet es erst beim nächsten Lauf, Monate später ist es wieder leer', async () => {
		const w = await verbinden();
		await ha_anlegen(['spueler']);
		const salz = async () => (await aufgabe_von('Salz nachfüllen')).faellig;
		expect(await salz()).toMatchObject({ stand: 'ueberfaellig', rechts: 'jetzt' });
		await abhaken('Salz nachfüllen');
		await spaeter(1);
		expect((await salz()).rechts).toBe('erledigt');
		w.setzen('sensor.spueler_salz', 'off');
		await spaeter(1);
		expect(await salz()).toMatchObject({ stand: 'spaeter', rechts: 'in Ordnung' });
		w.setzen('sensor.spueler_salz', 'present');
		await spaeter(60);
		expect((await salz()).rechts).toBe('jetzt');
		// Danach ist die Maschine aus: Es gilt, was sie zuletzt gesagt hat.
		w.setzen('sensor.spueler_salz', 'unavailable');
		await spaeter(1);
		expect((await salz()).rechts).toBe('jetzt');
		// Bis jemand nachfüllt. Gemeldet hat sie es noch nicht, aus ist sie auch, und doch ist es erledigt.
		await abhaken('Salz nachfüllen');
		expect((await salz()).rechts).not.toBe('kein Wert');
		await spaeter(3);
		expect(await salz()).toMatchObject({ stand: 'spaeter', rechts: 'in Ordnung' });
		// Gibt es die Entity nicht mehr, muss jemand etwas ändern.
		w.mehr.splice(w.mehr.findIndex((z) => z.entity_id === 'sensor.spueler_salz'), 1);
		await spaeter(0);
		expect((await salz()).rechts).toBe('kein Wert');
	});

	it('Salz: abgehakt, und die Maschine meldet sich nie wieder. Nach zwei Wochen steht es da', async () => {
		const w = await verbinden();
		await ha_anlegen(['spueler']);
		await spaeter(0);
		w.setzen('sensor.spueler_salz', 'unavailable');
		await abhaken('Salz nachfüllen');
		const rechts = async () => (await aufgabe_von('Salz nachfüllen')).faellig.rechts;
		await spaeter(13);
		expect(await rechts()).toBe('in Ordnung');
		// Auch, wenn Home Assistant nur gerade nicht antwortet. Ist es gar nicht mehr verbunden, kommt nichts nach.
		w.aus.add(HA);
		vergessen('ha:');
		expect(await rechts()).toBe('in Ordnung');
		await db.delete(zugang).where(eq(zugang.dienst, 'ha'));
		vergessen('');
		expect(await rechts()).toBe('kein Wert');
		await db.insert(zugang).values({ dienst: 'ha', url: HA, schluessel: TOKEN });
		w.aus.clear();
		vergessen('');
		await spaeter(1);
		expect(await rechts()).toBe('kein Wert');
	});

	it('ein Datum rückt näher, auch wenn das Gerät schweigt', async () => {
		const w = await verbinden();
		w.mehr.push(zustand('sensor.luft_filter', new Date(Date.now() + 4.4 * TAG).toISOString(), 'Lüftung Nächster Filterwechsel', { device_class: 'timestamp' }));
		w.register.geraete.push({ id: 'luft', name: 'Lüftungsanlage', identifiers: [['mqtt', 'l']] });
		w.register.entities.push({ ei: 'sensor.luft_filter', pl: 'mqtt', di: 'luft' });
		vergessen('ha:');
		await ha_uebersicht();
		await ha_anlegen(['luft']);
		const filter = async () => (await aufgabe_von('Filter tauschen')).faellig;
		expect(['noch 4\u00a0Tage', 'noch 5\u00a0Tage']).toContain((await filter()).rechts);
		await spaeter(0);
		w.setzen('sensor.luft_filter', 'unavailable');
		await spaeter(3);
		expect((await filter()).rechts).toMatch(/^noch [12]\u00a0Tage?$/);
		vi.setSystemTime(Date.now() + 3 * TAG);
		vergessen('ha:');
		expect(await filter()).toMatchObject({ stand: 'ueberfaellig', rechts: 'jetzt' });
		// Auch ganz ohne Home Assistant.
		w.aus.add(HA);
		vergessen('ha:');
		expect(await filter()).toMatchObject({ stand: 'ueberfaellig', rechts: 'jetzt' });
	});

	it('der Filter ist getauscht: Pleje sieht den Sprung und trägt es selbst ein', async () => {
		const w = await verbinden();
		await ha_anlegen(['robo']);
		expect((await aufgabe_von('Filter tauschen')).faellig.stand).toBe('woche');
		await spaeter(0);
		w.setzen('sensor.robo_filter', '150');
		await spaeter(1);
		expect(await aufgabe_von('Filter tauschen')).toMatchObject({ letzte: heute(), faellig: { stand: 'spaeter' } });
		expect(await db.select().from(erledigt)).toMatchObject([{ quelle: 'ha' }]);
	});
});

describe('Werte', () => {
	const z = (state: string, device_class?: string) => als_zahl({ state, attributes: device_class ? { device_class } : {} }, Date.parse('2026-12-29T12:00:00Z'));
	it('gerundet wird nie auf eine Schwelle, die noch nicht erreicht ist', () => {
		const f = (messung: number) => faelligkeit({ art: 'zaehler', richtung: 'auf', schwelle: 80, einheit: '%', angelegtAm: '2026-12-01' }, null, messung);
		expect([f(79.6).rechts, f(79.6).stand, f(80.2).rechts, f(80.2).stand]).toEqual(['79\u00a0%', 'spaeter', '80\u00a0%', 'ueberfaellig']);
		// Zählt die Nachkommastelle, steht sie da, statt dass die Anzeige kurz vor dem Ziel zurückfällt.
		const wasser = (messung: number, schwelle: number, einheit: string) => faelligkeit({ art: 'zaehler', richtung: 'auf', schwelle, einheit, angelegtAm: '2026-12-01' }, null, messung).rechts;
		expect([wasser(1.4, 2, 'bar'), wasser(1.6, 2, 'bar'), wasser(49.7, 50, 'm³'), wasser(35_900, 36_000, 's')]).toEqual(['1,4\u00a0bar', '1,6\u00a0bar', '49,7\u00a0m³', '9\u00a0Stunden']);
	});
	it('was eine Aufgabe benutzt, findet auch das Blatt, sonst zeigt die Suche nur Zahlen', () => {
		const alle = ZUSTAENDE.concat(zustand('binary_sensor.salz', 'on', 'Salz fehlt', { device_class: 'problem' }), zustand('sensor.wechsel', '2027-01-08T12:00:00+00:00', 'Nächster Wechsel', { device_class: 'timestamp' }));
		expect(werte_filtern(alle, 'salz')).toEqual([]);
		expect(werte_filtern(alle, 'binary_sensor.salz')).toEqual([{ entity: 'binary_sensor.salz', name: 'Salz fehlt', stand: 1, einheit: MELDUNG }]);
		expect(werte_filtern(alle, 'sensor.spueler_salz')).toMatchObject([{ stand: 1, einheit: MELDUNG }]);
		expect(werte_filtern(alle, 'sensor.wechsel')).toMatchObject([{ name: 'Nächster Wechsel', einheit: 'Tage' }]);
	});
	it('Zahl, an und aus, Ereignis von Home Connect, Datum', () => {
		expect([z('42.5'), z('on'), z('off'), z('present'), z('confirmed')]).toEqual([42.5, 1, 0, 1, 1]);
		expect(z('2027-01-08T12:00:00+00:00', 'timestamp')).toBe(10);
		expect(z('2026-12-20', 'date')).toBeLessThan(0);
		expect([z(''), z('unknown'), z('unavailable'), z('unknown', 'timestamp'), z('ready')]).toEqual([null, null, null, null, null]);
	});
	it('Restzeiten in Stunden, Nachkommastellen nur, wo sie etwas sagen', () => {
		expect([wert_text(673214, 's'), wert_text(600, 'min'), wert_text(5400, 's'), wert_text(45, 's')]).toEqual(['187\u00a0Stunden', '10\u00a0Stunden', '90\u00a0min', '45\u00a0s']);
		expect([wert_text(6.17, 'Stunden'), wert_text(1.2, 'Tage'), wert_text(0.4, 'Stunden'), wert_text(1.4, 'bar'), wert_text(1, 'Getränke'), wert_text(7, null)]).toEqual(['6\u00a0Stunden', '1\u00a0Tag', '0,4\u00a0Stunden', '1,4\u00a0bar', '1\u00a0Getränk', '7']);
	});
	it('eine Meldung zeigt keine Zahl', () => {
		const f = (messung: number) => faelligkeit({ art: 'zaehler', richtung: 'auf', schwelle: 1, einheit: MELDUNG, angelegtAm: '2026-12-01' }, null, messung);
		expect(f(1)).toMatchObject({ stand: 'ueberfaellig', rechts: 'jetzt' });
		expect(f(0)).toMatchObject({ stand: 'spaeter', rechts: 'in Ordnung' });
	});
});
