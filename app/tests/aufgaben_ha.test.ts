/** Aufgaben nach Werten aus Home Assistant und nach anderen Aufgaben anlegen, Wertesuche, Vorlagen, HA-Optionen. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { aufgabe, erledigt, geraet, raum } from '#lib/server/db/schema';
import { aufgabe_aus_form, entities_gueltig } from '#lib/aufgabe_form';
import { aufgabe_sichern_aktion, bezuege_lesen } from '#lib/server/bearbeiten';
import { ha_option_setzen, ha_optionen } from '#lib/server/ha_optionen';
import { batterien_melden, aufgaben_mit_stand } from '#lib/server/pflege';
import { ha } from '#lib/server/ha';
import { vergessen } from '#lib/server/abruf';
import { vorlagen_anlegen } from '#lib/server/vorlagen';
import { werte_filtern, werte_suchen } from '#lib/server/werte';
import { ARTEN } from '#lib/arten';
import { VORLAGEN } from '#lib/vorlagen';
import { leeren } from './hilfe';
import { HA, TOKEN, welt } from './falsche_welt';

const HEUTE = '2026-12-22';
const form = (felder: Record<string, string>) => {
	const f = new FormData();
	for (const [k, v] of Object.entries(felder)) f.set(k, v);
	return f;
};

beforeEach(async () => {
	await leeren();
	vergessen('');
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const neues_geraet = async () => (await db.insert(geraet).values({ name: 'Spülmaschine', art: 'spuelmaschine' }).returning())[0];
const sichern = async (felder: Record<string, string>) => {
	const request = new Request('http://pleje.test/', { method: 'POST', body: new URLSearchParams({ titel: 'Maschinenreiniger', ...felder }) });
	return (await aufgabe_sichern_aktion({ request } as never)) as { ok?: boolean; status?: number; data?: { fehler: string } };
};
const verbinden = (states: Record<string, string>) => {
	const w = welt({ states });
	return ha.verbinden({ url: HA, schluessel: TOKEN }).then(() => w);
};

describe('Formular', () => {
	it('Läufe: Zahl mit Komma, Einheit freiwillig', () => {
		expect(aufgabe_aus_form(form({ art: 'laeufe', entity: 'sensor.zyklen', schwelle: '60' }), HEUTE)).toMatchObject({ entity: 'sensor.zyklen', schwelle: 60, einheit: 'Läufe', richtung: null });
		expect(aufgabe_aus_form(form({ art: 'laeufe', entity: 'sensor.zyklen', schwelle: '12,5', masseinheit: 'Stunden', zuletzt: '2026-12-01' }), HEUTE)).toMatchObject({ schwelle: 12.5, einheit: 'Stunden', startAm: '2026-12-01' });
	});
	it('Stand: höchstens oder mindestens', () => {
		expect(aufgabe_aus_form(form({ art: 'zaehler', entity: 'sensor.rest', schwelle: '0' }), HEUTE)).toMatchObject({ richtung: 'ab', schwelle: 0, einheit: null });
		expect(aufgabe_aus_form(form({ art: 'zaehler', entity: 'sensor.filter', schwelle: '90', richtung: 'auf', masseinheit: '%' }), HEUTE)).toMatchObject({ richtung: 'auf', einheit: '%' });
	});
	it('sagt, was fehlt', () => {
		const f = (d: Record<string, string>) => aufgabe_aus_form(form(d), HEUTE);
		expect(f({ art: 'laeufe', schwelle: '3' })).toMatch(/Wert aus Home Assistant/);
		expect(f({ art: 'laeufe', entity: 'sensor.a', schwelle: '0' })).toMatch(/nach wie vielen/);
		expect(f({ art: 'laeufe', entity: 'sensor.a', schwelle: '1.250,5' })).toMatch(/nach wie vielen/);
		expect(f({ art: 'zaehler', entity: 'sensor.a', schwelle: '' })).toMatch(/Stand/);
		expect(f({ art: 'zaehler', entity: "sensor.a'); drop", schwelle: '1' })).toMatch(/keine Entity/);
		expect(f({ art: 'laeufe', entity: 'sensor.a', schwelle: '1', zuletzt: '2027-01-01' })).toMatch(/Datum/);
		expect(f({ art: 'vorlauf', tage: '14' })).toMatch(/vor welcher Aufgabe/);
		expect(f({ art: 'vorlauf', bezug: '3', tage: '0' })).toMatch(/Tage vorher/);
	});
	it('eine VictoriaMetrics-Abfrage lässt sich behalten, aber nicht eintippen', () => {
		const vm = 'vm:sum_over_time(x[$DAUER:5m])';
		expect(aufgabe_aus_form(form({ art: 'laeufe', entity: vm, schwelle: '1' }), HEUTE)).toMatch(/keine Entity/);
		expect(aufgabe_aus_form(form({ art: 'laeufe', entity: vm, schwelle: '1' }), HEUTE, vm)).toMatchObject({ entity: vm });
		expect(entities_gueltig('sensor.a, sensor.b')).toBe(true);
	});
});

describe('Speichern', () => {
	it('Läufe zählen ab dem Stand beim Anlegen', async () => {
		const { states } = await verbinden({ 'sensor.zyklen': '212' });
		const g = await neues_geraet();
		expect(await sichern({ geraet: String(g.id), art: 'laeufe', entity: 'sensor.zyklen', schwelle: '60' })).toEqual({ ok: true });
		expect((await db.select().from(aufgabe))[0]).toMatchObject({ art: 'laeufe', zaehlerBasis: 212, einheit: 'Läufe' });
		expect((await aufgaben_mit_stand())[0].faellig).toMatchObject({ stand: 'spaeter', rechts: 'noch 60\u00a0Läufe' });
		states['sensor.zyklen'] = '272';
		vergessen('');
		expect((await aufgaben_mit_stand())[0].faellig.stand).toBe('ueberfaellig');
	});
	it('ein anderer Zähler fängt neu an, der gemerkte Stand gilt nicht mehr', async () => {
		await verbinden({ 'sensor.alt': '500', 'sensor.neu': '7' });
		const g = await neues_geraet();
		await sichern({ geraet: String(g.id), art: 'laeufe', entity: 'sensor.alt', schwelle: '60' });
		const [a] = await db.select().from(aufgabe);
		await db.insert(erledigt).values({ aufgabeId: a.id, am: HEUTE, zaehlerStand: 490 });
		await sichern({ id: String(a.id), art: 'laeufe', entity: 'sensor.neu', schwelle: '60' });
		expect((await db.select().from(aufgabe))[0]).toMatchObject({ entity: 'sensor.neu', zaehlerBasis: 7, letzterWert: null });
		expect((await db.select().from(erledigt))[0].zaehlerStand).toBeNull();
	});
	it('nur die Schwelle ändern lässt den Zähler in Ruhe', async () => {
		const { states } = await verbinden({ 'sensor.zyklen': '212' });
		const g = await neues_geraet();
		await sichern({ geraet: String(g.id), art: 'laeufe', entity: 'sensor.zyklen', schwelle: '60' });
		states['sensor.zyklen'] = '230';
		vergessen('');
		const [a] = await db.select().from(aufgabe);
		await sichern({ id: String(a.id), art: 'laeufe', entity: 'sensor.zyklen', schwelle: '40' });
		expect((await db.select().from(aufgabe))[0]).toMatchObject({ zaehlerBasis: 212, schwelle: 40 });
	});
	it('Vorlauf: vor einer anderen, nie vor sich selbst oder einem anderen Vorlauf', async () => {
		const g = await neues_geraet();
		await sichern({ geraet: String(g.id), titel: 'Filter tauschen', art: 'intervall', wert: '6', einheit: 'monate' });
		const [tauschen] = await db.select().from(aufgabe);
		expect(await sichern({ geraet: String(g.id), titel: 'Filter kaufen', art: 'vorlauf', bezug: String(tauschen.id), tage: '14' })).toEqual({ ok: true });
		const [kaufen] = await db.select().from(aufgabe).where(eq(aufgabe.titel, 'Filter kaufen'));
		expect(kaufen).toMatchObject({ bezugAufgabeId: tauschen.id, vorlaufTage: 14 });
		expect((await sichern({ geraet: String(g.id), art: 'vorlauf', bezug: String(kaufen.id), tage: '3' })).status).toBe(400);
		expect((await sichern({ id: String(kaufen.id), art: 'vorlauf', bezug: String(kaufen.id), tage: '3' })).status).toBe(400);
		expect((await sichern({ geraet: String(g.id), art: 'vorlauf', bezug: '999', tage: '3' })).status).toBe(400);
		expect((await bezuege_lesen()).map((b) => b.titel)).toEqual(['Filter tauschen']);
	});
	it('die Art lässt sich wechseln, alte Felder verschwinden', async () => {
		await verbinden({ 'sensor.zyklen': '5' });
		const g = await neues_geraet();
		await sichern({ geraet: String(g.id), art: 'laeufe', entity: 'sensor.zyklen', schwelle: '60' });
		const [a] = await db.select().from(aufgabe);
		await sichern({ id: String(a.id), art: 'saison', monate: '4,10' });
		expect((await db.select().from(aufgabe))[0]).toMatchObject({ art: 'saison', monate: [4, 10], entity: null, schwelle: null, einheit: null });
	});
});

describe('Wertesuche', () => {
	const z = (entity_id: string, state: string, attributes: Record<string, unknown> = {}) => ({ entity_id, state, attributes, last_changed: '' });
	const alle = [
		z('sensor.spuelmaschine_leistung', '3.5', { friendly_name: 'Spülmaschine Leistung', unit_of_measurement: 'W' }),
		z('sensor.spuelmaschine_zyklen', '212', { friendly_name: 'Spülmaschine Zyklen', state_class: 'total_increasing' }),
		z('sensor.spuelmaschine_zustand', 'fertig', { friendly_name: 'Spülmaschine Zustand' }),
		z('light.spuelmaschine', '1'),
		z('counter.waschgaenge', '9', { friendly_name: 'Waschgänge' }),
		z('sensor.leer', '')
	];
	it('findet nach Name ohne Umlaute, Zähler zuerst, nur Zahlen', () => {
		expect(werte_filtern(alle, 'spulmaschine').map((w) => w.entity)).toEqual(['sensor.spuelmaschine_zyklen', 'sensor.spuelmaschine_leistung']);
		expect(werte_filtern(alle, 'waschgänge')).toEqual([{ entity: 'counter.waschgaenge', name: 'Waschgänge', stand: 9, einheit: null }]);
		expect(werte_filtern(alle, 'sensor.spuelmaschine_zyklen')).toHaveLength(1);
		expect(werte_filtern(alle, 'gibt es nicht')).toEqual([]);
	});
	it('sagt, wenn Home Assistant nicht verbunden ist', async () => {
		welt();
		expect(await werte_suchen('x')).toEqual({ verbunden: false, werte: [] });
	});
});

describe('Vorlagen', () => {
	it('jede ist gültig: Art, Monate, Namen nur einmal', () => {
		const alle = VORLAGEN.flatMap((g) => g.geraete);
		expect(new Set(alle.map((v) => v.name)).size).toBe(alle.length);
		for (const v of alle) {
			expect(ARTEN[v.art], v.name).toBeDefined();
			expect(v.aufgaben.length, v.name).toBeGreaterThan(0);
			for (const a of v.aufgaben) if ('monate' in a) expect(a.monate.every((m) => m >= 1 && m <= 12), v.name).toBe(true);
		}
	});
	it('alle auf einmal, jede Aufgabe rechnet sauber, ein zweites Mal legt nichts doppelt an', async () => {
		const namen = VORLAGEN.flatMap((g) => g.geraete.map((v) => v.name));
		expect(await vorlagen_anlegen(namen)).toBe(namen.length);
		const aufgaben = await aufgaben_mit_stand();
		expect(aufgaben).toHaveLength(VORLAGEN.flatMap((g) => g.geraete.flatMap((v) => v.aufgaben)).length);
		expect(aufgaben.filter((a) => a.faellig.stand === 'unbekannt')).toEqual([]);
		const raeume = (await db.select().from(raum)).length;
		expect(await vorlagen_anlegen([...namen, 'Gibt es nicht'])).toBe(0);
		expect((await db.select().from(raum)).length).toBe(raeume);
	});
	it('nimmt einen Raum, den es schon gibt, auch anders geschrieben', async () => {
		await db.insert(raum).values({ name: 'küche' });
		await vorlagen_anlegen(['Spülmaschine']);
		expect(await db.select().from(raum)).toHaveLength(1);
	});
});

describe('Was Pleje aus Home Assistant benutzt', () => {
	it('sagt, was dort liegt; der eigene Kalender zählt nicht mit', async () => {
		await verbinden({ 'counter.waschgaenge': '12', 'calendar.pleje': 'off', 'calendar.muell': 'on' });
		expect(await ha_optionen()).toMatchObject({ geraete: { zahl: 1, namen: ['Mülltonnen'], da: 0 }, batterien: { alle: 0, knapp: 0 }, battery_notes: false });
	});
	it('Wetter automatisch oder gewählt, Unpassendes geht nicht', async () => {
		await verbinden({ 'weather.garten': 'sunny', 'weather.home': 'sunny', 'sensor.tuer_battery_plus': '40' });
		expect(await ha_optionen()).toMatchObject({ wetter: '', wetter_standard: 'weather.home', battery_notes: true, batterien_melden: false, pv_standard: false });
		await ha_option_setzen('wetter', 'weather.garten');
		await ha_option_setzen('batterien_melden', 'an');
		expect(await ha_optionen()).toMatchObject({ wetter: 'weather.garten' });
		expect(await batterien_melden()).toBe(true);
		await expect(ha_option_setzen('wetter', 'sensor.x')).rejects.toThrow(/passende Entity/);
		await expect(ha_option_setzen('pv', 'weather.home')).rejects.toThrow(/passende Entity/);
		await expect(ha_option_setzen('instanz_id', 'x')).rejects.toThrow(/gibt es nicht/);
		await ha_option_setzen('wetter', '');
		expect((await ha_optionen())!.wetter).toBe('');
	});
	it('ohne Verbindung gibt es nichts einzustellen', async () => {
		welt();
		expect(await ha_optionen()).toBeNull();
	});
});
