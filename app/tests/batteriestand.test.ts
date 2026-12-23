/** Wie lange eine gewechselte Batterie als voll gilt, und wann zwei Einträge derselbe Wechsel sind (lib/server/pflege.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { batteriewechsel, zugang } from '#lib/server/db/schema';
import { vergessen } from '#lib/server/abruf';
import { einstellung_setzen } from '#lib/server/einstellung';
import { batterie_gewechselt, batterien_mit_stand, batterien_uebernehmen } from '#lib/server/pflege';
import { heute, plus } from '#lib/faellig';
import { leeren } from './hilfe';
import { HA, STYR, STYR_KEY, TOKEN, welt } from './falsche_welt';

type Sensor = { entity_id: string; state: string; last_changed: string; attributes: Record<string, unknown> };
let tuer: Sensor;
const vor = (stunden: number) => new Date(Date.now() - stunden * 3600_000).toISOString();
beforeEach(async () => {
	await leeren();
	await db.insert(zugang).values({ dienst: 'ha', url: HA, schluessel: TOKEN });
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	tuer = { entity_id: 'sensor.tuer_battery_plus', state: '5', last_changed: vor(24 * 20), attributes: { device_id: 'd1', device_name: 'Haustür', battery_type: 'AAA', battery_quantity: 2, battery_last_replaced: '2026-01-01T12:00:00Z' } };
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});
const eine = async () => (vergessen(''), (await batterien_mit_stand()).liste[0]);
const wechseln = (am = heute()) => batterie_gewechselt({ id: 'd1', am, benutzer_id: null });
/** Lässt Tage vergehen: Alles Gespeicherte wird um so viel älter. */
const vergehen = (tage: number) => db.execute(sql`update batteriewechsel set am = am - ${tage}::int, angelegt_am = angelegt_am - make_interval(days => ${tage}::int)`);

describe('Eigener Wechsel, Battery Notes erfährt nichts davon (Zurückmelden ist ab Werk aus)', () => {
	it.each([['nie eingetragen', null], ['vor Jahren eingetragen', '2024-01-01T12:00:00Z']])('ein Jahr später ist die Batterie wieder leer und steht als leer da (in Battery Notes %s)', async (_, ersetzt) => {
		tuer.attributes.battery_last_replaced = ersetzt;
		welt({ mehr: [tuer] });
		await wechseln();
		expect(await eine()).toMatchObject({ stand: 100, leer: false });
		await vergehen(365);
		tuer.state = '4';
		tuer.last_changed = vor(3);
		expect(await eine()).toMatchObject({ stand: 4, leer: true });
	});
	it('auch mit Zurückmelden, wenn Home Assistant den einen Aufruf nicht annahm', async () => {
		tuer.attributes.battery_last_replaced = '2024-01-01T12:00:00Z';
		await einstellung_setzen('batterien_melden', 'an');
		welt({ mehr: [tuer], nach_dienst: () => Promise.reject(new TypeError('fetch failed')) });
		expect((await wechseln())!.hinweise).toEqual(['Home Assistant hat den Wechsel nicht übernommen.']);
		await vergehen(365);
		tuer.state = '4';
		tuer.last_changed = vor(3);
		expect(await eine()).toMatchObject({ stand: 4, leer: true });
	});
	it('nach den 14 Tagen aus der Doku fällt ein Gerät auf, das weiter den alten Stand meldet', async () => {
		welt({ mehr: [tuer] });
		await wechseln();
		await vergehen(20);
		expect(await eine()).toMatchObject({ leer: true });
	});
});

describe('Wechsel am selben Tag, an dem der Stand gefallen ist', () => {
	it('morgens meldet das Gerät 5 %, abends gewechselt und nach Battery Notes geschrieben: Sie gilt als voll, bis es sich meldet', async () => {
		vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T18:00:00Z') });
		tuer.last_changed = '2026-12-10T07:00:00Z';
		welt({ mehr: [tuer], nach_dienst: (d, daten) => void (d.endsWith('set_battery_replaced') && (tuer.attributes.battery_last_replaced = daten.datetime_replaced)) });
		await einstellung_setzen('batterien_melden', 'an');
		expect((await eine()).leer).toBe(true);
		await wechseln();
		expect(await eine()).toMatchObject({ gewechselt_am: '2026-12-10', leer: false });
	});
});

describe('Home Assistant startet neu, das Gerät hat sich seit dem Wechsel noch nicht gemeldet', () => {
	it('der alte Stand trägt jetzt den Zeitpunkt des Neustarts und gilt trotzdem nicht als neu', async () => {
		vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T18:00:00Z') });
		tuer.last_changed = '2026-12-01T07:00:00Z';
		welt({ mehr: [tuer], nach_dienst: (d, daten) => void (d.endsWith('set_battery_replaced') && (tuer.attributes.battery_last_replaced = daten.datetime_replaced)) });
		await einstellung_setzen('batterien_melden', 'an');
		await wechseln();
		expect((await eine()).leer).toBe(false);
		vi.setSystemTime(new Date('2026-12-11T08:00:00Z'));
		// Alle Zustände beginnen in Home Assistant mit dem Start neu.
		tuer.last_changed = '2026-12-11T07:30:00Z';
		expect((await eine()).leer).toBe(false);
	});
	it('nach drei Tagen fällt sie wieder auf: Bis dahin hätte sich die neue gemeldet, der Eintrag war falsch', async () => {
		tuer.last_changed = vor(1);
		welt({ mehr: [tuer] });
		await wechseln();
		expect((await eine()).leer).toBe(false);
		await vergehen(3);
		expect((await eine()).leer).toBe(false);
		await vergehen(1);
		expect(await eine()).toMatchObject({ stand: 5, leer: true });
	});
});

describe('Seit dem Wechsel wieder leer', () => {
	const meldet = async (stand: string, vor_stunden = 0) => {
		tuer.state = stand;
		tuer.last_changed = vor(vor_stunden);
		return eine();
	};
	it('Home Assistant hielt einen Messfehler für einen Wechsel: Die leere Batterie bleibt leer', async () => {
		welt({ mehr: [tuer] });
		await eine();
		await meldet('100');
		tuer.attributes.battery_last_replaced = `${heute()}T06:00:00+00:00`;
		vergessen('');
		expect(await batterien_uebernehmen()).toBe(1);
		expect((await eine()).stand).toBe(100);
		expect(await meldet('5')).toMatchObject({ stand: 5, leer: true, gewechselt_am: heute() });
	});
	it('auch wenn der Eintrag von vorgestern stammt und Pleje nie einen höheren Stand sah', async () => {
		welt({ mehr: [tuer] });
		await db.insert(batteriewechsel).values({ haGeraetId: 'd1', name: 'Haustür', am: plus(heute(), -2, 'tage'), quelle: 'ha' });
		expect(await meldet('5', 3)).toMatchObject({ stand: 5, leer: true });
	});
	it('von Hand gewechselt, die neue meldet sich und ist nach einer Woche leer: Das fällt auf', async () => {
		welt({ mehr: [tuer] });
		await eine();
		await wechseln();
		expect((await eine()).stand).toBe(100);
		expect((await meldet('98')).stand).toBe(98);
		expect(await meldet('4')).toMatchObject({ stand: 4, leer: true });
	});
	it('in Home Assistant auf „gewechselt“ getippt, das Gerät meldet noch den alten Stand: Sie gilt als voll', async () => {
		vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-01T10:00:00Z') });
		welt({ mehr: [tuer] });
		await meldet('60');
		vi.setSystemTime(new Date('2026-12-10T07:00:00Z'));
		await meldet('5');
		vi.setSystemTime(new Date('2026-12-10T18:00:00Z'));
		tuer.attributes.battery_last_replaced = '2026-12-10T17:50:00+00:00';
		vergessen('');
		await batterien_uebernehmen();
		expect(await eine()).toMatchObject({ stand: 100, leer: false });
		expect((await meldet('97')).stand).toBe(97);
	});
});

describe('Vorsorglich gewechselt', () => {
	it('bei 40 %: Sie gilt als voll, bis das Gerät etwas Neues sagt', async () => {
		tuer.state = '40';
		tuer.last_changed = vor(24 * 9);
		welt({ mehr: [tuer] });
		await wechseln();
		expect((await eine()).stand).toBe(100);
		tuer.state = '97';
		tuer.last_changed = vor(0);
		expect((await eine()).stand).toBe(97);
	});
});

describe('Ein Wechsel, zwei Tage', () => {
	it('abends von Hand eingetragen, das Gerät meldet sich erst morgens, Home Assistant setzt das Datum: ein Wechsel, einmal ausgebucht', async () => {
		await db.insert(zugang).values({ dienst: 'styr', url: STYR, schluessel: STYR_KEY });
		const { rufe } = welt({ mehr: [tuer], styr: { vorrat: [{ id: 'v1', name: 'Batterien AAA', menge: 8, einheit: 'Stück', steht_auf_der_liste: false }] } });
		await wechseln(plus(heute(), -1, 'tage'));
		tuer.state = '100';
		tuer.last_changed = vor(1);
		tuer.attributes.battery_last_replaced = `${heute()}T06:00:00+00:00`;
		vergessen('');
		await batterien_uebernehmen();
		const gebucht = rufe.filter((r) => r.url.endsWith('/vorrat/buchen')).reduce((s, r) => s + r.body.menge, 0);
		expect({ wechsel: (await db.select().from(batteriewechsel)).length, zellen: gebucht }).toEqual({ wechsel: 1, zellen: 2 });
	});
	it('Home Assistant erkennt ihn heute, jemand trägt „gestern“ nach: ein Wechsel, einmal ausgebucht', async () => {
		await db.insert(zugang).values({ dienst: 'styr', url: STYR, schluessel: STYR_KEY });
		const { rufe } = welt({ mehr: [tuer], styr: { vorrat: [{ id: 'v1', name: 'Batterien AAA', menge: 8, einheit: 'Stück', steht_auf_der_liste: false }] } });
		tuer.attributes.battery_last_replaced = `${heute()}T06:00:00+00:00`;
		await batterien_uebernehmen();
		await wechseln(plus(heute(), -1, 'tage'));
		const gebucht = rufe.filter((r) => r.url.endsWith('/vorrat/buchen')).reduce((s, r) => s + r.body.menge, 0);
		expect({ wechsel: (await db.select().from(batteriewechsel)).length, zellen: gebucht }).toEqual({ wechsel: 1, zellen: 2 });
	});
});

describe('Styr antwortet gerade nicht', () => {
	it('ein von Home Assistant erkannter Wechsel wird ausgebucht, sobald Styr wieder da ist', async () => {
		await db.insert(zugang).values({ dienst: 'styr', url: STYR, schluessel: STYR_KEY });
		const w = welt({ mehr: [tuer], styr: { vorrat: [{ id: 'v1', name: 'Batterien AAA', menge: 8, einheit: 'Stück', steht_auf_der_liste: false }] } });
		tuer.attributes.battery_last_replaced = `${heute()}T06:00:00+00:00`;
		w.aus.add(STYR);
		await batterien_uebernehmen();
		w.aus.clear();
		vergessen('');
		await batterien_uebernehmen();
		expect(w.rufe.filter((r) => r.url.endsWith('/vorrat/buchen')).length).toBe(1);
		expect((await db.select().from(batteriewechsel)).map((z) => z.styrBuchung)).toEqual(['b-1']);
	});
});

describe('Styr ist verbunden, aber für immer weg', () => {
	it('der Wechsel steht spätestens zwei Tage danach da, nur ohne Buchung', async () => {
		await db.insert(zugang).values({ dienst: 'styr', url: STYR, schluessel: STYR_KEY });
		const w = welt({ mehr: [tuer], styr: { vorrat: [] } });
		w.aus.add(STYR);
		tuer.attributes.battery_last_replaced = `${plus(heute(), -1, 'tage')}T09:00:00+00:00`;
		expect(await batterien_uebernehmen()).toBe(0);
		tuer.attributes.battery_last_replaced = `${plus(heute(), -2, 'tage')}T09:00:00+00:00`;
		expect(await batterien_uebernehmen()).toBe(1);
		expect(await db.select().from(batteriewechsel)).toMatchObject([{ quelle: 'ha', styrBuchung: null }]);
	});
});

describe('Gilt weiter', () => {
	it('verstummt eine knappe Batterie, bleibt sie knapp, bis jemand wechselt', async () => {
		welt({ mehr: [tuer] });
		expect((await eine()).leer).toBe(true);
		for (const s of ['unavailable', 'unknown', '']) {
			tuer.state = s;
			expect((await eine()).leer, s).toBe(true);
		}
		await wechseln();
		expect((await eine()).leer).toBe(false);
	});
	it('ein Wechsel, drei gleichzeitige Tipps und die Übernahme: ein Eintrag', async () => {
		tuer.attributes.battery_last_replaced = `${heute()}T06:00:00+00:00`;
		welt({ mehr: [tuer] });
		await Promise.all([wechseln(), batterien_uebernehmen(), wechseln(), batterien_uebernehmen(), wechseln()]);
		expect(await db.select().from(batteriewechsel)).toHaveLength(1);
	});
});
