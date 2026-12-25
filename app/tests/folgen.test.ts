/** Was eine Korrektur an anderer Stelle anrichtete: Jeder Fall ging vorher gut oder war nur halb behoben. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { batteriewechsel, erledigt, material, zugang } from '#lib/server/db/schema';
import { vergessen } from '#lib/server/abruf';
import { auslassen } from '#lib/server/bearbeiten';
import { zuhoeren, type Ereignis } from '#lib/server/ereignisse';
import { verbrauch_nachziehen } from '#lib/server/material';
import { aufgaben_mit_stand, batterie_gewechselt, batterien_mit_stand, batterien_uebernehmen, batteriewechsel_loeschen, erledigen } from '#lib/server/pflege';
import { staende_nachziehen } from '#lib/server/staende';
import { faellige_melden, vergessen_alles } from '#lib/server/waechter';
import { faelligkeit, heute } from '#lib/faellig';
import { termine, type JahrAufgabe } from '#lib/jahr';
import { aufgabe_neu, geraet_neu, leeren } from './hilfe';
import { HA, STYR, STYR_KEY, TOKEN, welt } from './falsche_welt';

const ZAEHLER = 'sensor.zaehler';
const leer = { intervallWert: null, intervallEinheit: null };
let w: ReturnType<typeof welt>;
const um = (t: string) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(t) });
const setzen = (wert: string) => {
	w.states[ZAEHLER] = wert;
	vergessen('ha:');
};
const lies = async (id: number) => (await aufgaben_mit_stand()).find((a) => a.id === id)!.faellig;
const abhaken = (aufgabe_id: number) => erledigen({ aufgabe_id, am: heute(), notiz: null, kosten_cent: null, benutzer_id: null });

beforeEach(async () => {
	await leeren();
	vergessen_alles();
	await db.insert(zugang).values({ dienst: 'ha', url: HA, schluessel: TOKEN });
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	w = welt();
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('Kleine Zählbereiche', () => {
	it.each([
		['100 %, dran bei 45', 45, [60, 46, 44, 100]],
		['30 Tage, dran bei 7', 7, [12, 8, 6, 30]],
		['14 Läufe, dran bei 0', 0, [5, 2, 0, 14]],
		['10 Läufe, dran bei 0', 0, [4, 1, 0, 10]]
	])('ein Countdown von %s, wird gemacht: erkannt', async (_, schwelle, werte) => {
		await aufgabe_neu((await geraet_neu()).id, { ...leer, art: 'zaehler', entity: ZAEHLER, schwelle, richtung: 'ab' });
		for (const x of werte) {
			setzen(String(x));
			await staende_nachziehen();
		}
		expect((await db.select().from(erledigt)).map((e) => e.quelle)).toEqual(['ha']);
	});
});

describe('Zum zweiten Mal fällig', () => {
	/** Alles Gespeicherte wird um so viele Tage älter. */
	const vergehen = async (tage: number) => {
		await db.execute(sql`update erledigt set am = am - ${tage}::int, angelegt_am = angelegt_am - make_interval(days => ${tage}::int)`);
		await db.execute(sql`update aufgabe set letzter_wert_am = letzter_wert_am - interval '1 hour'`);
	};
	it.each([
		['Countdown bis 0', 'ab', 0, [60, 0], [200, 120, 40, 0]],
		['Verschleiß bis 90', 'auf', 90, [60, 90], [0, 40, 80, 90]]
	])('%s: Sie bleibt fällig, wenn die Maschine aus ist oder der Zähler kurz auf 0 steht', async (_, richtung, schwelle, erst, dann) => {
		const a = await aufgabe_neu((await geraet_neu()).id, { ...leer, art: 'zaehler', entity: ZAEHLER, schwelle, richtung });
		const laufen = async (werte: number[]) => {
			for (const x of werte) {
				for (let i = 0; i < 2; i++) {
					setzen(String(x));
					await staende_nachziehen();
				}
			}
		};
		await laufen(erst);
		await abhaken(a.id);
		await laufen(dann.slice(0, 1));
		await vergehen(60);
		await laufen(dann.slice(1));
		expect((await lies(a.id)).stand).toBe('ueberfaellig');
		for (const x of ['unavailable', '0']) {
			setzen(x);
			await staende_nachziehen();
			expect((await lies(a.id)).stand, x).toBe('ueberfaellig');
			await laufen(dann.slice(-1));
		}
	});
});

describe('Der Zähler steht kurz auf 0', () => {
	it('und jemand hakt genau dann ab: Danach sind es 0 Läufe, nicht alle, die die Maschine je lief', async () => {
		const a = await aufgabe_neu((await geraet_neu()).id, { ...leer, art: 'laeufe', entity: ZAEHLER, schwelle: 30, wichtig: true });
		for (const x of ['500', '531']) {
			setzen(x);
			await staende_nachziehen();
		}
		setzen('0');
		await abhaken(a.id);
		setzen('532');
		await staende_nachziehen();
		expect((await lies(a.id)).rechts).toBe('noch 29\u00a0Läufe');
	});
	it('zehn Minuten lang, dann ist die Maschine bis zum Morgen aus: ein Lauf, nicht der ganze Vorrat', async () => {
		await db.insert(material).values({ name: 'Tabs', bestand: 20, entity: ZAEHLER });
		let t = Date.now();
		for (const [wert, minuten] of [['487', 5], ['0', 5], ['0', 5], ['unavailable', 5], ['488', 600]] as const) {
			setzen(wert);
			await verbrauch_nachziehen(new Date((t += minuten * 60_000)));
		}
		expect((await db.select().from(material))[0].bestand).toBeGreaterThanOrEqual(19);
	});
	it('oder fällt nach einem Absturz von Home Assistant einen Lauf zurück: Derselbe Lauf kostet einen Tab, nicht zwei', async () => {
		await db.insert(material).values({ name: 'Tabs', bestand: 20, entity: ZAEHLER });
		let t = Date.now();
		for (const wert of ['487', '488', '487', '488', '489']) {
			setzen(wert);
			await verbrauch_nachziehen(new Date((t += 5 * 60_000)));
		}
		expect((await db.select().from(material))[0].bestand).toBe(18);
	});
});

describe('Batterien', () => {
	let tuer: { entity_id: string; state: string; last_changed: string; attributes: Record<string, unknown> };
	let vorrat: { id: string; name: string; menge: number; einheit: string; steht_auf_der_liste: boolean }[];
	beforeEach(async () => {
		await db.insert(zugang).values({ dienst: 'styr', url: STYR, schluessel: STYR_KEY });
		vorrat = [{ id: 'v1', name: 'Batterien AAA', menge: 8, einheit: 'Stück', steht_auf_der_liste: false }];
		tuer = { entity_id: 'sensor.tuer_battery_plus', state: '60', last_changed: '2026-12-01T10:00:00Z', attributes: { device_id: 'd1', device_name: 'Haustür', battery_type: 'AAA', battery_quantity: 2, battery_last_replaced: '2026-01-01T12:00:00Z' } };
		w = welt({ mehr: [tuer], styr: { vorrat } });
		// Wie das echte Styr: Derselbe Schlüssel bucht nie noch einmal, auch nicht nach einer Rücknahme.
		const echt = globalThis.fetch;
		const gebucht = new Map<string, { id: string; menge: number }>();
		vi.stubGlobal('fetch', async (ziel: string, init: RequestInit = {}) => {
			if (!String(ziel).includes('/vorrat/')) return echt(ziel, init);
			const d = JSON.parse(String(init.body));
			if (String(ziel).endsWith('/rueckgaengig')) vorrat[0].menge += [...gebucht.values()].find((b) => b.id === d.buchung_id)!.menge;
			else if (!gebucht.has(d.schluessel)) {
				gebucht.set(d.schluessel, { id: `b-${gebucht.size + 1}`, menge: d.menge });
				vorrat[0].menge -= d.menge;
			}
			return new Response(JSON.stringify({ buchung_id: gebucht.get(d.schluessel)?.id }), { status: 200 });
		});
	});
	const eine = async () => (vergessen(''), (await batterien_mit_stand()).liste[0]);
	const melde = async (stand: string, t: string) => {
		um(t);
		[tuer.state, tuer.last_changed] = [stand, t];
		return eine();
	};
	const wischen = async () => {
		const r = (await batterie_gewechselt({ id: 'd1', am: heute(), benutzer_id: null }))!;
		// Die Uhr einer echten Datenbank geht nicht mit.
		await db.update(batteriewechsel).set({ angelegtAm: new Date() }).where(eq(batteriewechsel.id, r.id));
		return r;
	};
	/** Am 10. ein einzelner falscher Wert: Home Assistant hält ihn für einen Wechsel, Pleje übernimmt ihn. */
	async function messfehler() {
		await melde('60', '2026-12-01T10:00:00Z');
		await melde('5', '2026-12-09T08:00:00Z');
		await melde('100', '2026-12-10T08:00:00Z');
		tuer.attributes.battery_last_replaced = '2026-12-10T08:00:10Z';
		vergessen('');
		expect(await batterien_uebernehmen()).toBe(1);
		expect(await melde('5', '2026-12-10T09:00:00Z')).toMatchObject({ leer: true });
	}
	const eintraege = async () => (await db.select().from(batteriewechsel).where(eq(batteriewechsel.verworfen, false))).map((z) => `${z.am} ${z.quelle}`);

	it.each(['2026-12-10', '2026-12-11', '2026-12-13'])('ein Messfehler am 10. galt als Wechsel, am %s wechselt jemand wirklich und wischt: Sie gilt als voll, ein Wechsel, einmal gebucht', async (tag) => {
		await messfehler();
		um(`${tag}T17:00:00Z`);
		const r = await wischen();
		expect(await eine()).toMatchObject({ leer: false, gewechselt_am: tag });
		expect([await eintraege(), vorrat[0].menge]).toEqual([[`${tag} hand`], 6]);
		// War das Wischen ein Versehen, ist sie wieder leer und die Zellen liegen wieder da.
		await batteriewechsel_loeschen(r.id);
		await batterien_uebernehmen();
		expect(await eine()).toMatchObject({ leer: true });
		expect([await eintraege(), vorrat[0].menge]).toEqual([[], 8]);
	});
	it('den falschen Wechsel nahm jemand zurück, zwei Tage später erkennt Home Assistant den echten: Der zählt', async () => {
		await messfehler();
		await batteriewechsel_loeschen((await db.select().from(batteriewechsel))[0].id);
		expect(await batterien_uebernehmen()).toBe(0);
		await melde('100', '2026-12-12T18:00:00Z');
		tuer.attributes.battery_last_replaced = '2026-12-12T18:00:10Z';
		vergessen('');
		expect(await batterien_uebernehmen()).toBe(1);
		expect([await eintraege(), vorrat[0].menge]).toEqual([['2026-12-12 ha'], 6]);
	});
	it('in Home Assistant versehentlich auf „gewechselt“ getippt und in Pleje zurückgenommen: Sie ist wieder leer, auch wenn das Datum dort stehen bleibt', async () => {
		await melde('60', '2026-12-01T10:00:00Z');
		await melde('5', '2026-12-08T07:00:00Z');
		um('2026-12-10T18:00:00Z');
		tuer.attributes.battery_last_replaced = '2026-12-10T17:50:00Z';
		vergessen('');
		expect(await batterien_uebernehmen()).toBe(1);
		expect(await eine()).toMatchObject({ leer: false });
		await batteriewechsel_loeschen((await db.select().from(batteriewechsel))[0].id);
		expect(await eine()).toMatchObject({ stand: 5, leer: true });
	});
	it('morgens leer, abends gewechselt, das Gerät meldet sich nur alle paar Tage: Fünf Tage später gilt sie noch als voll, nach zwei Wochen nicht mehr', async () => {
		await melde('60', '2026-12-01T10:00:00Z');
		await melde('5', '2026-12-10T07:00:00Z');
		um('2026-12-10T18:00:00Z');
		await wischen();
		um('2026-12-15T08:00:00Z');
		expect(await eine()).toMatchObject({ leer: false });
		um('2026-12-25T08:00:00Z');
		expect(await eine()).toMatchObject({ leer: true });
	});
	it.each([['Winter', '2026-12-10', '2026-12-09T23:10:00Z', '2026-12-09T23:40:00Z'], ['Sommer', '2026-07-10', '2026-07-09T22:10:00Z', '2026-07-09T23:40:00Z']])('ein Messfehler kurz nach Mitternacht (%s): Die leere Batterie bleibt leer', async (_, tag, falsch, richtig) => {
		await melde('5', '2026-07-01T10:00:00Z');
		await melde('100', falsch);
		tuer.attributes.battery_last_replaced = falsch;
		vergessen('');
		expect(await batterien_uebernehmen()).toBe(1);
		expect(await melde('5', richtig)).toMatchObject({ stand: 5, leer: true, gewechselt_am: tag });
	});
	it('gewischt, zurückgenommen, noch einmal gewischt: Zwei Zellen sind weg, nicht keine', async () => {
		await melde('5', '2026-12-10T07:00:00Z');
		await batteriewechsel_loeschen((await wischen()).id);
		vi.setSystemTime(new Date('2026-12-10T07:01:00Z'));
		await wischen();
		expect(vorrat[0].menge).toBe(6);
	});
});

describe('Wetter', () => {
	it('gibt es für immer keine Vorhersage mehr, kommt „wird fällig“ trotzdem, wenn der Monat beginnt und wenn er vorbei ist', async () => {
		um('2026-10-20T10:00:00Z');
		const a = await aufgabe_neu((await geraet_neu('Außenhahn', 'Draußen')).id, { ...leer, titel: 'Abdrehen', art: 'saison', monate: [12], wetter: 'frost' });
		await db.insert(erledigt).values({ aufgabeId: a.id, am: '2025-12-03' });
		w = welt({ states: { 'weather.home': 'sunny' } });
		const echt = globalThis.fetch;
		vi.stubGlobal('fetch', async (ziel: string, init?: RequestInit) =>
			String(ziel).includes('get_forecasts') ? new Response(JSON.stringify({ service_response: { 'weather.home': { forecast: [{ datetime: '2026-10-22T11:00:00Z', templow: 8, precipitation: 0 }] } } }), { status: 200 }) : echt(ziel, init)
		);
		const gehoert: string[] = [];
		const weg = zuhoeren((e: Ereignis) => void (e.art === 'aufgabe_faellig' && gehoert.push(`${heute()} ${e.daten.stand}`)));
		vergessen('');
		await faellige_melden();
		// Die Wetter-Integration wird entfernt.
		delete w.states['weather.home'];
		for (const t of ['2026-11-01', '2026-12-01', '2026-12-15', '2027-01-01']) {
			vi.setSystemTime(new Date(`${t}T10:00:00Z`));
			vergessen('');
			await faellige_melden();
		}
		weg();
		expect(gehoert).toEqual(['2026-12-01 woche', '2027-01-01 ueberfaellig']);
	});
	it('vor dem ersten Frost gemacht, im nächsten Jahr ausgelassen: Sie ist weg, nicht weiter dran', async () => {
		um('2027-11-20T10:00:00Z');
		const a = await aufgabe_neu((await geraet_neu('Außenhahn', 'Draußen')).id, { ...leer, art: 'saison', monate: [12], wetter: 'frost', angelegtAm: new Date('2026-01-01') });
		await db.insert(erledigt).values({ aufgabeId: a.id, am: '2026-10-10' });
		expect(await lies(a.id)).toMatchObject({ stand: 'bald', faellig_am: '2027-12-01' });
		await auslassen(a.id, { benutzer_id: null });
		expect((await lies(a.id)).faellig_am).toBe('2028-12-01');
	});
	it('vor dem Frost vorgezogen, steht sie im Kalender einmal, nicht noch einmal im Dezember', () => {
		const h = '2026-10-10';
		const r = { art: 'saison', monate: [12], wetter: 'frost', angelegtAm: '2025-01-01', vorhersage: [{ tag: '2026-10-12', min: -3, regen: 0 }] };
		const a: JahrAufgabe = { id: 1, titel: 'Abdrehen', art: 'saison', geraet: { id: 1, name: 'Hahn', art: 'garten' }, faellig: faelligkeit(r, '2025-12-05', null, new Date(`${h}T10:00:00Z`)), felder: { intervallWert: null, intervallEinheit: null, monate: [12], pvMinKwh: null, wetter: 'frost', schwelle: null, bezugId: null } };
		expect(termine(a, new Map([[1, a]]), h, '2028-01-31')).toEqual(['2026-10-11', '2027-12-01']);
	});
	it('zieht der Frost eine Aufgabe vor, ist auch das Kaufen davor früher dran, und der Kalender nennt denselben Tag', async () => {
		um('2026-10-12T10:00:00Z');
		const g = await geraet_neu('Außenhahn', 'Draußen');
		const zu = await aufgabe_neu(g.id, { ...leer, titel: 'Abdrehen', art: 'saison', monate: [11], wetter: 'frost', angelegtAm: new Date('2026-01-01') });
		const kauf = await aufgabe_neu(g.id, { ...leer, titel: 'Frostschutz kaufen', art: 'vorlauf', bezugAufgabeId: zu.id, vorlaufTage: 3, angelegtAm: new Date('2026-01-01') });
		await db.insert(erledigt).values({ aufgabeId: zu.id, am: '2025-11-03' });
		w = welt({ states: { 'weather.home': 'sunny' } });
		const echt = globalThis.fetch;
		vi.stubGlobal('fetch', async (ziel: string, init?: RequestInit) =>
			String(ziel).includes('get_forecasts') ? new Response(JSON.stringify({ service_response: { 'weather.home': { forecast: [{ datetime: '2026-10-17T11:00:00Z', templow: -3, precipitation: 0 }] } } }), { status: 200 }) : echt(ziel, init)
		);
		vergessen('');
		const alle = await aufgaben_mit_stand();
		const tage = alle.map((a) => [a.titel, a.faellig.faellig_am, termine(a, new Map(alle.map((x) => [x.id, x])), heute(), '2027-01-31')[0]]);
		expect(tage.sort()).toEqual([['Abdrehen', '2026-10-16', '2026-10-16'], ['Frostschutz kaufen', '2026-10-13', '2026-10-13']]);
		expect(kauf.id).toBeGreaterThan(0);
	});
	it('im Januar dran und im Oktober gemacht: Der Frost zog da nichts vor, im Januar ist es wieder dran', () => {
		const r = { art: 'saison', monate: [1], wetter: 'frost', angelegtAm: '2025-01-01' };
		expect(faelligkeit(r, '2026-10-20', null, new Date('2026-10-21T10:00:00Z')).faellig_am).toBe('2027-01-01');
	});
});

describe('Zwei Monate hintereinander auslassen', () => {
	it('geht auch gleich nacheinander, ein doppelter Tipp zählt trotzdem einmal', async () => {
		um('2026-04-02T10:00:00Z');
		const a = await aufgabe_neu((await geraet_neu()).id, { ...leer, art: 'saison', monate: [4, 5, 6], angelegtAm: new Date('2026-01-01') });
		await Promise.all([auslassen(a.id, { benutzer_id: null }), auslassen(a.id, { benutzer_id: null })]);
		expect((await lies(a.id)).faellig_am).toBe('2026-05-01');
		await db.update(erledigt).set({ angelegtAm: sql`now() - interval '20 seconds'` });
		await auslassen(a.id, { benutzer_id: null });
		expect((await lies(a.id)).faellig_am).toBe('2026-06-01');
	});
});

describe('Kaufen vor einer Aufgabe, die jemand im Voraus ausließ', () => {
	it('abgehakt ist abgehakt, auch bevor der ausgelassene Monat beginnt', async () => {
		um('2026-05-10T10:00:00Z');
		const g = await geraet_neu();
		const tausch = await aufgabe_neu(g.id, { ...leer, titel: 'Filter tauschen', art: 'saison', monate: [6, 10], angelegtAm: new Date('2026-01-01') });
		const kauf = await aufgabe_neu(g.id, { ...leer, titel: 'Filter kaufen', art: 'vorlauf', bezugAufgabeId: tausch.id, vorlaufTage: 14, angelegtAm: new Date('2026-01-01') });
		await db.insert(erledigt).values({ aufgabeId: tausch.id, am: '2025-10-12' });
		const r = await auslassen(tausch.id, { benutzer_id: null });
		await db.update(erledigt).set({ angelegtAm: new Date('2026-05-10T10:00:00Z') }).where(eq(erledigt.id, r));
		um('2026-05-20T10:00:00Z');
		await abhaken(kauf.id);
		expect(await lies(kauf.id)).toMatchObject({ stand: 'spaeter', rechts: 'erledigt' });
	});
});

describe('Ein Datum, mit dem niemand rechnen kann', () => {
	it('an der Aufgabe, vor der eine andere dran ist: Auch dann zeigt Pleje noch alles an', async () => {
		const g = await geraet_neu();
		const tausch = await aufgabe_neu(g.id, { ...leer, titel: 'Filter tauschen', art: 'saison', monate: [4, 10] });
		await aufgabe_neu(g.id, { ...leer, titel: 'Filter kaufen', art: 'vorlauf', bezugAufgabeId: tausch.id, vorlaufTage: 14 });
		await db.insert(erledigt).values({ aufgabeId: tausch.id, am: '0026-12-20' });
		vi.spyOn(console, 'error').mockImplementation(() => {});
		await expect(aufgaben_mit_stand()).resolves.toHaveLength(2);
	});
});
