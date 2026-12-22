/** Was mit jedem Lauf eines Geräts weniger wird, etwa Spülmaschinentabs (lib/server/material.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { bestellung, geraet, material, zugang } from '#lib/server/db/schema';
import { vergessen } from '#lib/server/abruf';
import { zuhoeren, type Ereignis } from '#lib/server/ereignisse';
import {
	auffuellen,
	auffuellen_zurueck_aktion,
	bestand_setzen,
	bestellen,
	liste_aktion,
	liste_zurueck_aktion,
	material_neu_aktion,
	material_sichern_aktion,
	verbrauch_nachziehen
} from '#lib/server/material';
import { geraet_lesen, material_mit_stand } from '#lib/server/pflege';
import { morgenzeile } from '#lib/server/ueberblick';
import { heute } from '#lib/faellig';
import { aufgabe_neu, geraet_neu, leeren } from './hilfe';
import { HA, STYR, STYR_KEY, TOKEN, welt } from './falsche_welt';

const ZYKLEN = 'sensor.spuelmaschine_zyklen';
const MINUTE = 60_000;
let w: ReturnType<typeof welt>;
let jetzt: number;

beforeEach(async () => {
	await leeren();
	await db.insert(zugang).values({ dienst: 'ha', url: HA, schluessel: TOKEN });
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	jetzt = Date.now();
	w = welt({ states: { [ZYKLEN]: '487' } });
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const setzen = (wert: string) => {
	w.states[ZYKLEN] = wert;
	vergessen('ha:');
};
/** Der nächste Blick auf den Zähler, `minuten` nach dem vorigen. */
const blick = (minuten = 5) => verbrauch_nachziehen(new Date((jetzt += minuten * MINUTE)));
const tabs = async (werte: Partial<typeof material.$inferInsert> = {}) =>
	(await db.insert(material).values({ name: 'Spülmaschinentabs', bestand: 20, entity: ZYKLEN, erinnernAb: 10, ...werte }).returning())[0];
const zeile = async () => (await db.select().from(material))[0];
const bestand = async () => (await zeile()).bestand;

type Aktion = (e: never) => Promise<unknown>;
const senden = (aktion: Aktion, felder: Record<string, string>) => {
	const f = new FormData();
	for (const [k, v] of Object.entries(felder)) f.set(k, v);
	return aktion({ request: new Request('http://pleje.test/', { method: 'POST', body: f }), locals: {} } as never);
};

describe('Abzählen', () => {
	it('ab dem ersten Blick, mit jedem Lauf eins, nie unter null', async () => {
		await tabs({ bestand: 3 });
		expect([await blick(), await bestand()]).toEqual([0, 3]);
		setzen('488');
		expect([await blick(), await bestand()]).toEqual([1, 2]);
		expect([await blick(), await bestand()]).toEqual([0, 2]);
		setzen('492');
		expect([await blick(600), await bestand()]).toEqual([1, 0]);
		setzen('493');
		expect([await blick(), await bestand()]).toEqual([0, 0]);
	});
	it('ungezählt bleibt ungezählt', async () => {
		await tabs({ bestand: null });
		await blick();
		setzen('488');
		await blick();
		expect(await bestand()).toBeNull();
	});
	it('was lief, während der Zähler schwieg oder Home Assistant weg war, kommt nach', async () => {
		await tabs();
		await blick();
		setzen('unavailable');
		await blick();
		w.aus.add(HA);
		vergessen('ha:');
		await blick();
		expect(await bestand()).toBe(20);
		w.aus.clear();
		setzen('490');
		await blick(24 * 60);
		expect(await bestand()).toBe(17);
	});
	it('fällt der Zähler kurz auf 0 und springt zurück, ist nichts verbraucht', async () => {
		await tabs();
		await blick();
		for (const wert of ['0', '487']) {
			setzen(wert);
			await blick();
		}
		expect(await bestand()).toBe(20);
		setzen('488');
		await blick();
		expect(await bestand()).toBe(19);
	});
	it('neue Maschine: Es zählt ab ihrem Stand weiter', async () => {
		await tabs();
		await blick();
		for (const wert of ['2', '3']) {
			setzen(wert);
			await blick();
		}
		expect(await bestand()).toBe(19);
	});
	it('meldet nur, wenn sich etwas geändert hat', async () => {
		await tabs();
		const gehoert: Ereignis['art'][] = [];
		const weg = zuhoeren((e) => gehoert.push(e.art));
		await blick();
		expect(gehoert).toEqual([]);
		setzen('488');
		await blick();
		weg();
		expect(gehoert).toEqual(['material', 'pflege']);
	});
});

describe('Neu zählen', () => {
	it('Läufe bis dahin stecken schon im gezählten Bestand', async () => {
		const m = await tabs();
		await blick();
		setzen('489');
		await bestand_setzen(m.id, 25);
		await blick();
		expect(await bestand()).toBe(25);
		setzen('490');
		await blick();
		expect(await bestand()).toBe(24);
	});
	it('schweigt der Zähler gerade, fängt es mit seinem nächsten Wert an', async () => {
		const m = await tabs();
		await blick();
		setzen('unavailable');
		await bestand_setzen(m.id, 25);
		setzen('489');
		await blick();
		expect(await bestand()).toBe(25);
		setzen('490');
		await blick();
		expect(await bestand()).toBe(24);
	});
	it('gleichzeitig mit dem Abzählen: Das Gezählte gilt', async () => {
		const m = await tabs();
		await blick();
		for (let i = 1; i <= 5; i++) {
			setzen(String(487 + i));
			await Promise.all([blick(), bestand_setzen(m.id, 30)]);
			expect(await bestand()).toBe(30);
		}
	});
});

describe('Blatt', () => {
	it('umbenennen fasst weder Bestand noch Zähler an, der letzte Lauf geht noch ab', async () => {
		const m = await tabs();
		await blick();
		setzen('488');
		await senden(material_sichern_aktion, { id: String(m.id), name: 'Tabs' });
		await blick();
		expect(await zeile()).toMatchObject({ name: 'Tabs', bestand: 19, entity: ZYKLEN, erinnernAb: 10 });
	});
	it('neu mit Zähler zählt ab jetzt', async () => {
		await senden(material_neu_aktion, { name: 'Spülmaschinentabs', bestand: '40', wann: 'lauf', entity: ZYKLEN, erinnern_ab: '10', menge: '1' });
		expect(await zeile()).toMatchObject({ bestand: 40, entity: ZYKLEN, letzterWert: 487, erinnernAb: 10 });
		setzen('488');
		await blick();
		expect(await bestand()).toBe(39);
	});
	it('ohne Zähler oder mit Unsinn: Fehler, und nichts ist angelegt', async () => {
		const falsch = [{ entity: '' }, { entity: 'sensor.a, sensor.b' }, { entity: 'vm:up' }, { erinnern_ab: 'bald' }, { erinnern_ab: '1000' }];
		for (const f of falsch) {
			expect(await senden(material_neu_aktion, { name: 'Tabs', bestand: '', wann: 'lauf', entity: ZYKLEN, erinnern_ab: '', ...f })).toMatchObject({ status: 400 });
		}
		expect(await db.select().from(material)).toEqual([]);
	});
	it('wieder von Hand: Der Zähler ist weg, Bestand und Erinnerung bleiben', async () => {
		const m = await tabs();
		await blick();
		await senden(material_sichern_aktion, { id: String(m.id), name: m.name, wann: '', entity: ZYKLEN });
		expect(await zeile()).toMatchObject({ bestand: 20, entity: null, letzterWert: null, letzterWertAm: null, erinnernAb: 10 });
	});
	it('neu an einer Aufgabe geht wie vorher', async () => {
		const a = await aufgabe_neu((await geraet_neu()).id, { startAm: '2020-01-01' });
		await senden(material_neu_aktion, { name: 'Filter G4', bestand: '0', wann: String(a.id), menge: '2', entity: '', erinnern_ab: '' });
		expect((await material_mit_stand())[0]).toMatchObject({ name: 'Filter G4', zaehler: null, knapp: false, fehlt: 2, aufgaben: [{ titel: 'Filter tauschen' }] });
	});
});

describe('Erinnern und auffüllen', () => {
	const eins = async () => (await material_mit_stand())[0];
	it('ab der Schwelle, bis genug da oder bestellt ist', async () => {
		const m = await tabs({ bestand: 11 });
		await blick();
		expect(await eins()).toMatchObject({ knapp: false, fehlt: 0 });
		setzen('488');
		await blick();
		expect(await eins()).toMatchObject({ bestand: 10, knapp: true, fehlt: 1 });
		expect(morgenzeile([], await material_mit_stand())).toBe('Geht zur Neige: Spülmaschinentabs (noch 10)');
		await bestellen(m.id, 60, null);
		expect(await eins()).toMatchObject({ knapp: false, fehlt: 0, zuletzt_dazu: 60 });
		expect(morgenzeile([], await material_mit_stand())).toBe('keine');
	});
	it('auffüllen rechnet zum Rest dazu, Rückgängig nimmt es wieder weg, Läufe dazwischen bleiben', async () => {
		const m = await tabs({ bestand: 8 });
		await blick();
		const r = await auffuellen(m.id, 60, null);
		expect(r.bestand).toBe(68);
		expect(await eins()).toMatchObject({ bestand: 68, knapp: false, unterwegs: [], zuletzt_dazu: 60 });
		setzen('488');
		await blick();
		expect(await senden(auffuellen_zurueck_aktion, { bestellung: String(r.bestellung_id) })).toEqual({ ok: true });
		expect([await bestand(), await db.select().from(bestellung)]).toEqual([7, []]);
		expect(await senden(auffuellen_zurueck_aktion, { bestellung: String(r.bestellung_id) })).toMatchObject({ status: 400 });
		expect(await bestand()).toBe(7);
	});
	it('Rückgängig bei etwas Ungezähltem: wieder „nicht gezählt“, nicht „keins da“', async () => {
		const m = await tabs({ bestand: null });
		const r = await auffuellen(m.id, 60, null);
		expect(r.bestand).toBe(60);
		await senden(auffuellen_zurueck_aktion, { bestellung: String(r.bestellung_id), ungezaehlt: '1' });
		expect(await eins()).toMatchObject({ bestand: null, knapp: false });
	});
	it('ohne Menge oder für etwas, das es nicht gibt: Fehler', async () => {
		const m = await tabs();
		await expect(auffuellen(m.id, 0, null)).rejects.toThrow('Wie viel');
		await expect(auffuellen(999, 5, null)).rejects.toMatchObject({ status: 404 });
		expect(await db.select().from(bestellung)).toEqual([]);
	});
});

describe('Beim Gerät', () => {
	const am = async (id: number) => (await geraet_lesen(id))!.material.map((p) => [p.name, p.bestand]);
	it('steht, was dort eingetragen ist oder was eine Aufgabe dort braucht', async () => {
		await db.insert(zugang).values({ dienst: 'styr', url: STYR, schluessel: STYR_KEY });
		const [maschine, lueftung] = [await geraet_neu('Spülmaschine', 'Küche'), await geraet_neu()];
		const [filter] = await db.insert(material).values([{ name: 'Filter G4', bestand: 1 }, { name: 'Ersatzlampe', bestand: 3 }]).returning();
		await aufgabe_neu(maschine.id, { titel: 'Sieb reinigen', art: 'laeufe', entity: ZYKLEN, schwelle: 30 });
		await aufgabe_neu(lueftung.id, { materialId: filter.id });
		await tabs({ geraetId: maschine.id });
		const gefragt = () => w.rufe.filter((r) => r.url.includes('/api/v1/liste')).length;
		expect([await am(lueftung.id), gefragt()]).toEqual([[['Filter G4', 1]], 0]);
		expect([await am(maschine.id), gefragt()]).toEqual([[['Spülmaschinentabs', 20]], 1]);
	});
	it('Einheit und Gerät im Blatt: sichern, einzeln ändern, wieder weg; ein entferntes Gerät geht nicht', async () => {
		const g = await geraet_neu('Kaffeemaschine', 'Küche');
		await senden(material_neu_aktion, { name: 'Kaffee', bestand: '45', einheit: ' Tassen ', wann: 'lauf', entity: ZYKLEN, geraet: String(g.id), erinnern_ab: '40', menge: '1' });
		expect((await material_mit_stand())[0]).toMatchObject({ name: 'Kaffee', bestand: 45, einheit: 'Tassen', geraet: { id: g.id, name: 'Kaffeemaschine' }, erinnern_ab: 40 });
		expect(await am(g.id)).toEqual([['Kaffee', 45]]);
		const { id } = await zeile();
		await senden(material_sichern_aktion, { id: String(id), name: 'Kaffee', erinnern_ab: '20' });
		expect(await zeile()).toMatchObject({ einheit: 'Tassen', geraetId: g.id, entity: ZYKLEN, erinnernAb: 20, bestand: 45 });
		await senden(material_sichern_aktion, { id: String(id), name: 'Kaffee', einheit: '', geraet: '' });
		expect(await zeile()).toMatchObject({ einheit: null, geraetId: null, entity: ZYKLEN, erinnernAb: 20 });
		await db.update(geraet).set({ aktiv: false });
		expect(await senden(material_sichern_aktion, { id: String(id), name: 'Kaffee', geraet: String(g.id) })).toMatchObject({ status: 400 });
	});
	it('rechnet mit allen Geräten: ihr Bedarf zählt, und eine Kauf-Aufgabe kennt das Material von nebenan', async () => {
		const [lueftung, reiniger] = [await geraet_neu(), await geraet_neu('Luftreiniger', 'Büro')];
		const [filter] = await db.insert(material).values({ name: 'Filter G4', bestand: 1 }).returning();
		const tauschen = await aufgabe_neu(lueftung.id, { startAm: '2020-01-01', materialId: filter.id });
		await aufgabe_neu(reiniger.id, { startAm: '2020-01-01', materialId: filter.id });
		await aufgabe_neu(reiniger.id, { titel: 'Filter kaufen', art: 'vorlauf', bezugAufgabeId: tauschen.id, vorlaufTage: 14 });
		const g = (await geraet_lesen(reiniger.id))!;
		expect(g.material).toMatchObject([{ name: 'Filter G4', fehlt: 1 }]);
		expect(g.aufgaben.find((a) => a.art === 'vorlauf')!.faellig.rechts).toBe('liegt bereit');
	});
});

describe('Einkaufsliste in Styr', () => {
	const eins = async () => (await material_mit_stand())[0];
	const satz = async () => morgenzeile([], await material_mit_stand());
	beforeEach(async () => {
		await db.insert(zugang).values({ dienst: 'styr', url: STYR, schluessel: STYR_KEY });
	});
	it('auf die Liste, dann Ruhe; abgehakt, aber nicht aufgefüllt: wieder eine Erinnerung', async () => {
		const m = await tabs({ bestand: 8 });
		expect([(await eins()).auf_der_liste, await satz()]).toEqual([false, 'Geht zur Neige: Spülmaschinentabs (noch 8)']);
		expect(await senden(liste_aktion, { material: String(m.id) })).toEqual({ schon_drauf: false, posten_id: 'p-1' });
		// Nur der Name: Wie viele in der Packung sind, entscheidet sich im Laden.
		expect(w.rufe.find((r) => r.method === 'POST')?.body).toEqual({ name: 'Spülmaschinentabs', notiz: 'Von Pleje', doppelt: false });
		expect([await eins(), await satz()]).toEqual([expect.objectContaining({ auf_der_liste: true, knapp: true, bestand: 8 }), 'keine']);
		w.liste.length = 0;
		vergessen('styr:');
		expect([(await eins()).auf_der_liste, await satz()]).toEqual([false, 'Geht zur Neige: Spülmaschinentabs (noch 8)']);
		await auffuellen(m.id, 57, null);
		expect(await satz()).toBe('keine');
	});
	it('auch ohne Zähler: Tabs, die eine Aufgabe verbraucht, sobald „Erinnern ab“ gesetzt ist', async () => {
		const a = await aufgabe_neu((await geraet_neu('Kaffeemaschine', 'Küche')).id, { titel: 'Entkalken', startAm: heute() });
		await senden(material_neu_aktion, { name: 'Entkalkungstabs', bestand: '1', wann: String(a.id), menge: '1', entity: '', erinnern_ab: '' });
		expect(await eins()).toMatchObject({ bestand: 1, erinnern_ab: null, knapp: false, fehlt: 0, auf_der_liste: null });
		const { id } = await zeile();
		await senden(material_sichern_aktion, { id: String(id), name: 'Entkalkungstabs', erinnern_ab: '1' });
		expect([await eins(), await satz()]).toEqual([
			expect.objectContaining({ bestand: 1, erinnern_ab: 1, knapp: true, fehlt: 1, auf_der_liste: false, aufgaben: [{ titel: 'Entkalken', geraet: 'Kaffeemaschine' }] }),
			'Geht zur Neige: Entkalkungstabs (noch 1)'
		]);
		await senden(liste_aktion, { material: String(id) });
		expect([(await eins()).auf_der_liste, await satz()]).toEqual([true, 'keine']);
		await auffuellen(id, 3, null);
		expect(await eins()).toMatchObject({ bestand: 4, knapp: false, fehlt: 0, zuletzt_dazu: 3 });
	});
	it('steht es schon drauf, kommt es nicht doppelt; Rückgängig nimmt das eigene wieder weg', async () => {
		const m = await tabs({ bestand: 8 });
		w.liste.push({ id: 'von-hand', name: 'spülmaschinentabs' });
		expect((await eins()).auf_der_liste).toBe(true);
		expect(await senden(liste_aktion, { material: String(m.id) })).toEqual({ schon_drauf: true, posten_id: 'von-hand' });
		expect(w.liste.length).toBe(1);
		w.liste.length = 0;
		vergessen('styr:');
		const r = (await senden(liste_aktion, { material: String(m.id) })) as { posten_id: string };
		await senden(liste_zurueck_aktion, { posten: r.posten_id });
		expect([w.liste, (await eins()).auf_der_liste]).toEqual([[], false]);
	});
	it('antwortet Styr nicht, geht der Rest weiter, und die Erinnerung bleibt', async () => {
		const m = await tabs({ bestand: 8 });
		w.aus.add(STYR);
		expect([(await eins()).auf_der_liste, await satz()]).toEqual([null, 'Geht zur Neige: Spülmaschinentabs (noch 8)']);
		expect(await senden(liste_aktion, { material: String(m.id) })).toMatchObject({ status: 400, data: { fehler: expect.stringContaining('Styr') } });
	});
	it('Filter bestellt man: Ohne Zähler fragt Pleje die Liste gar nicht', async () => {
		await db.insert(material).values({ name: 'Filter G4', bestand: 0 });
		w.liste.push({ id: 'x', name: 'Filter G4' });
		expect((await eins()).auf_der_liste).toBeNull();
		expect(w.rufe.filter((r) => r.url.startsWith(STYR))).toEqual([]);
	});
	it('ohne Styr gibt es keinen Knopf', async () => {
		await db.delete(zugang).where(eq(zugang.dienst, 'styr'));
		const m = await tabs({ bestand: 8 });
		expect((await eins()).auf_der_liste).toBeNull();
		expect(await senden(liste_aktion, { material: String(m.id) })).toMatchObject({ status: 400, data: { fehler: 'Styr ist nicht verbunden.' } });
	});
});
