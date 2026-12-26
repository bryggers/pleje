/** Aufgaben nach einem Kalender aus Home Assistant: Müll hinausbringen am Tag vor der Abholung. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { aufgabe, erledigt } from '#lib/server/db/schema';
import { abendtext } from '#lib/server/abend';
import { vergessen } from '#lib/server/abruf';
import { auslassen, aufgabe_sichern_aktion, verschieben } from '#lib/server/bearbeiten';
import { ha, termine_ordnen } from '#lib/server/ha';
import { kalender_vergessen } from '#lib/server/kalender_stand';
import { aufgabe_lesen, erledigen, erledigt_loeschen, verlauf_lesen } from '#lib/server/pflege';
import { morgenzeile } from '#lib/server/ueberblick';
import { faellige_melden, vergessen_alles } from '#lib/server/waechter';
import { kalender_waehlen } from '#lib/server/werte';
import { wochentext } from '#lib/server/woche';
import { zuhoeren, type Ereignis } from '#lib/server/ereignisse';
import { aufgabe_aus_form } from '#lib/aufgabe_form';
import { faelligkeit, offene_termine, termin_als_zahl, zahl_als_termin, type Gedeckt, type Termin } from '#lib/faellig';
import { jahresplan, termine } from '#lib/jahr';
import { kalender } from '#lib/kalender';
import { schlicht } from '#lib/umbruch';
import { aufgabe_neu, geraet_neu, leeren } from './hilfe';
import { HA, TOKEN, welt } from './falsche_welt';

const t = (tag: string, was = 'Biomüll', bis = '12:00'): Termin => ({ tag, was, bis });
const am = (tag: string, uhr = '09:00') => new Date(`${tag}T${uhr}:00+01:00`);
/** Alles bis dahin ist erledigt. */
const bis = (tag: string): Gedeckt => ({ tage: [], bis: tag });
/** Mittwoch, Samstag, Mittwoch, Freitag. */
const PLAN = [t('2026-12-30'), t('2027-01-02', 'Altpapier'), t('2027-01-06', 'Restmüll'), t('2027-01-08', 'Gelbe Säcke')];

describe('Wann sie dran ist', () => {
	const f = (jetzt: Date, gedeckt: Gedeckt | null = null, plan: Termin[] | null = PLAN, vorlaufTage = 1) => {
		const x = faelligkeit({ art: 'kalender', angelegtAm: '2026-12-01', termine: plan, gedeckt, vorlaufTage }, null, null, jetzt);
		return { ...x, rechts: schlicht(x.rechts), rhythmus: schlicht(x.rhythmus) };
	};
	it('am Tag davor, bis dahin unter „Demnächst“ und nie unter „Diese Woche“', () => {
		expect(f(am('2026-12-26'))).toMatchObject({ stand: 'bald', faellig_am: '2026-12-29', tage: 3, rechts: 'Di', rhythmus: 'Biomüll am Mittwoch', termin: '2026-12-30' });
		expect(f(am('2026-12-29'))).toMatchObject({ stand: 'woche', tage: 0, rechts: 'heute', rhythmus: 'Biomüll am Mittwoch', kurz: true });
	});
	it('am Morgen der Abholung ist es noch nicht zu spät, ab mittags schon', () => {
		expect(f(am('2026-12-30', '07:00'))).toMatchObject({ stand: 'ueberfaellig', rechts: 'seit gestern' });
		expect(f(am('2026-12-30', '11:59')).stand).toBe('ueberfaellig');
		expect(f(am('2026-12-30', '12:00'))).toMatchObject({ stand: 'bald', faellig_am: '2027-01-01', rhythmus: 'Altpapier am Samstag' });
	});
	it('erledigt gilt bis zum nächsten Termin, auch wenn der zwei Tage später kommt', () => {
		expect(f(am('2027-01-05', '18:00'), bis('2027-01-06'))).toMatchObject({ stand: 'bald', faellig_am: '2027-01-07' });
		expect(f(am('2027-01-07'), bis('2027-01-06'))).toMatchObject({ stand: 'woche', rhythmus: 'Gelbe Säcke am Freitag' });
	});
	it('weiter weg mit Datum, über den Jahreswechsel mit Jahr', () => {
		expect(f(am('2026-12-26'), bis('2027-01-02'))).toMatchObject({ stand: 'bald', rhythmus: 'Restmüll am 6. Januar 2027' });
		expect(f(am('2026-12-26'), null, [t('2027-03-04', 'Sperrmüll')])).toMatchObject({ stand: 'spaeter', faellig_am: '2027-03-03' });
	});
	it('ein Termin mit Uhrzeit ist vorbei, wenn er beginnt', () => {
		const plan = [t('2026-12-30', 'Schornsteinfeger', '09:30')];
		expect(f(am('2026-12-30', '09:29'), null, plan).stand).toBe('ueberfaellig');
		expect(f(am('2026-12-30', '09:30'), null, plan)).toMatchObject({ stand: 'spaeter', rechts: 'kein Termin', faellig_am: null });
	});
	it('ohne Vorlauf ist sie am Termin selbst dran, den ganzen Tag', () => {
		expect(f(am('2026-12-30', '23:30'), null, PLAN, 0)).toMatchObject({ stand: 'woche', faellig_am: '2026-12-30', rechts: 'heute' });
		expect(f(am('2026-12-31', '00:10'), null, PLAN, 0)).toMatchObject({ faellig_am: '2027-01-02' });
	});
	it('schweigt der Kalender, steht „kein Wert“ da, ist er leer, „kein Termin“', () => {
		expect(f(am('2026-12-29'), null, null)).toMatchObject({ stand: 'unbekannt', rhythmus: '1 Tag vor dem Termin' });
		expect(f(am('2026-12-29'), null, [])).toMatchObject({ stand: 'spaeter', rechts: 'kein Termin' });
	});
	it('nach der Uhr in Berlin, nicht nach der des Servers', () => {
		expect(offene_termine(PLAN, { vorlauf: 1 }, new Date('2026-12-30T10:59:00Z'))[0].tag).toBe('2026-12-30');
		expect(offene_termine(PLAN, { vorlauf: 1 }, new Date('2026-12-30T11:00:00Z'))[0].tag).toBe('2027-01-02');
	});
	it('ein Termin als Zahl und zurück, auch über die Zeitumstellung', () => {
		for (const d of ['2026-12-30', '2027-03-28', '2028-02-29', '2027-10-31']) expect(zahl_als_termin(termin_als_zahl(d))).toBe(d);
	});
});

describe('Was Home Assistant schickt', () => {
	it('ein Eintrag je Tag, mit allem, was dort steht', () => {
		expect(termine_ordnen([
			{ summary: 'Weihnachts&shy;bäume', start: { date: '2027-01-20' } },
			{ summary: 'Altpapier', start: { date: '2027-01-02' } },
			{ summary: 'Restmüll', start: { date: '2027-01-20' } },
			{ summary: 'Restmüll', start: { date: '2027-01-20' } }
		])).toEqual([t('2027-01-02', 'Altpapier'), t('2027-01-20', 'Weihnachtsbäume und Restmüll')]);
	});
	it('Uhrzeiten gelten in Berlin, und der späteste Termin eines Tages zählt', () => {
		expect(termine_ordnen([{ summary: 'Spät', start: { dateTime: '2026-12-30T23:30:00+00:00' } }])).toEqual([t('2026-12-31', 'Spät', '00:30')]);
		expect(termine_ordnen([{ summary: 'A', start: { dateTime: '2026-12-30T08:00:00+01:00' } }, { summary: 'B', start: { dateTime: '2026-12-30T17:15:00+01:00' } }])).toEqual([t('2026-12-30', 'A und B', '17:15')]);
	});
	it('Unbrauchbares fällt weg, ohne Namen heißt er „Termin“', () => {
		expect(termine_ordnen([{ summary: 'X' }, { summary: 'X', start: { date: '30.12.2026' } }, { summary: 'X', start: { dateTime: 'bald' } }, { summary: ' ', start: { date: '2026-12-30' } }])).toEqual([t('2026-12-30', 'Termin')]);
	});
});

describe('Formular', () => {
	const form = (d: Record<string, string>) => {
		const f = new FormData();
		for (const [k, v] of Object.entries({ art: 'kalender', ...d })) f.set(k, v);
		return aufgabe_aus_form(f, '2026-12-26');
	};
	it('Kalender und Tage vorher, auch null', () => {
		expect(form({ entity: 'calendar.muellabfuhr', tage: '1' })).toMatchObject({ art: 'kalender', entity: 'calendar.muellabfuhr', vorlaufTage: 1, schwelle: null });
		expect(form({ entity: 'calendar.muellabfuhr', tage: '0' })).toMatchObject({ vorlaufTage: 0 });
	});
	it('sagt, was fehlt', () => {
		for (const entity of ['', 'sensor.muell', "calendar.x'); drop", 'calendar.a, calendar.b']) expect(form({ entity, tage: '1' }), entity).toMatch(/Kalender wählen/);
		for (const tage of ['', '-1', '366', '1,5']) expect(form({ entity: 'calendar.a', tage }), tage).toMatch(/Tage vorher/);
	});
});

describe('Abhaken', () => {
	const K = 'calendar.muellabfuhr';
	const roh = (tag: string, summary: string) => ({ summary, start: { date: tag }, end: { date: tag } });
	const ROH = [roh('2026-12-30', 'Biomüll'), roh('2027-01-02', 'Altpapier'), roh('2027-01-06', 'Restmüll'), roh('2027-01-08', 'Gelber Sack')];
	let w: ReturnType<typeof welt>;
	let id: number;
	const um = (tag: string, uhr = '18:00') => {
		vi.setSystemTime(am(tag, uhr));
		vergessen('');
	};
	const lesen = async () => {
		const { faellig: f } = await aufgabe_lesen(id);
		return [f.stand, f.faellig_am, schlicht(f.rhythmus)];
	};
	const abhaken = async (tag: string) => {
		const e = (await erledigen({ aufgabe_id: id, am: tag, notiz: null, kosten_cent: null, benutzer_id: null }))!;
		// Wie zu verschiedenen Zeiten: Kurz hintereinander zählte es als derselbe Tipp.
		await db.update(erledigt).set({ angelegtAm: new Date('2020-01-01') }).where(eq(erledigt.id, e.id));
		return e;
	};
	beforeEach(async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		await leeren();
		kalender_vergessen();
		vergessen_alles();
		vi.spyOn(console, 'log').mockImplementation(() => {});
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		um('2026-12-29');
		w = welt({ states: { [K]: 'off', 'calendar.familie': 'off', 'calendar.pleje_muster_pflege': 'off' }, kalender: { [K]: ROH } });
		await ha.verbinden({ url: HA, schluessel: TOKEN });
		id = (await aufgabe_neu((await geraet_neu('Mülltonnen', 'Außen')).id, { titel: 'Müll rausbringen', art: 'kalender', intervallWert: null, intervallEinheit: null, entity: K, vorlaufTage: 1 })).id;
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	it('gilt für die Abholung, die dasteht, dann ist die nächste dran', async () => {
		expect(await lesen()).toEqual(['woche', '2026-12-29', 'Biomüll am Mittwoch']);
		const { naechste } = await abhaken('2026-12-29');
		expect([naechste.stand, naechste.faellig_am]).toEqual(['bald', '2027-01-01']);
		expect(await lesen()).toEqual(['bald', '2027-01-01', 'Altpapier am Samstag']);
		um('2027-01-01');
		expect((await lesen())[0]).toBe('woche');
	});
	it('zurückgenommen ist sie sofort wieder dran', async () => {
		const e = await abhaken('2026-12-29');
		await erledigt_loeschen(e.id);
		expect((await lesen())[0]).toBe('woche');
	});
	it('drei Tage früher hinausgestellt: Am Tag davor fragt niemand noch einmal', async () => {
		um('2026-12-27');
		await abhaken('2026-12-27');
		um('2026-12-29');
		expect(await lesen()).toEqual(['bald', '2027-01-01', 'Altpapier am Samstag']);
	});
	it('mittwochs früh für mittwochs, abends für donnerstags: beides zählt für sich', async () => {
		w.kalender[K] = [roh('2027-03-03', 'Restmüll'), roh('2027-03-04', 'Sperrmüll'), roh('2027-03-05', 'Gelber Sack')];
		um('2027-03-03', '07:00');
		expect((await lesen())[2]).toBe('Restmüll am Mittwoch');
		await abhaken('2027-03-03');
		expect(await lesen()).toEqual(['woche', '2027-03-03', 'Sperrmüll am Donnerstag']);
		um('2027-03-03', '19:00');
		await abhaken('2027-03-03');
		expect(await lesen()).toEqual(['bald', '2027-03-04', 'Gelber Sack am Freitag']);
	});
	it('nicht abgehakt und abgeholt: Sie wartet auf die nächste, statt überfällig zu bleiben', async () => {
		um('2026-12-30', '13:00');
		expect(await lesen()).toEqual(['bald', '2027-01-01', 'Altpapier am Samstag']);
	});
	it('nachgetragen für gestern zählt es für heute, aber nicht für die Abholung danach', async () => {
		um('2026-12-30', '08:00');
		await abhaken('2026-12-29');
		expect(await lesen()).toEqual(['bald', '2027-01-01', 'Altpapier am Samstag']);
	});
	it('„Diesmal auslassen“ überspringt genau eine', async () => {
		await auslassen(id, { benutzer_id: null });
		expect((await lesen())[1]).toBe('2027-01-01');
	});
	it('„Später“ gilt bis zu dem Tag, aber nicht über den Termin hinaus: Der danach fiele still aus', async () => {
		await verschieben(id, '2026-12-30');
		expect((await lesen()).slice(0, 2)).toEqual(['spaeter', '2026-12-30']);
		await expect(verschieben(id, '2026-12-31')).rejects.toThrow('Da ist der Termin schon vorbei.');
		// Rückt der Termin danach nach vorn, gilt es auch nicht mehr.
		w.kalender[K] = [roh('2026-12-29', 'Biomüll'), ...ROH.slice(1)];
		um('2026-12-28');
		expect((await lesen()).slice(0, 2)).toEqual(['woche', '2026-12-28']);
	});
	it('verschiebt die Gemeinde die Abholung, verschiebt sie sich mit', async () => {
		w.kalender[K] = [roh('2026-12-31', 'Biomüll'), ...ROH.slice(1)];
		vergessen('');
		expect(await lesen()).toEqual(['bald', '2026-12-30', 'Biomüll am Donnerstag']);
	});
	it('nach dem Abhaken verschoben: Zum neuen Tag steht sie wieder da', async () => {
		await abhaken('2026-12-29');
		w.kalender[K] = [roh('2026-12-31', 'Biomüll'), ...ROH.slice(1)];
		um('2026-12-30');
		expect(await lesen()).toEqual(['woche', '2026-12-30', 'Biomüll am Donnerstag']);
	});
	it('antwortet Home Assistant kurz nicht, gilt der letzte Stand, nach zwei Wochen nicht mehr', async () => {
		await lesen();
		w.aus.add(HA);
		um('2027-01-05');
		expect(await lesen()).toEqual(['woche', '2027-01-05', 'Restmüll am Mittwoch']);
		um('2027-01-13');
		expect((await lesen())[0]).toBe('unbekannt');
	});
	it('gibt es den Kalender nicht mehr, steht „kein Wert“ da und nicht der alte Stand', async () => {
		await lesen();
		delete w.kalender[K];
		delete w.states[K];
		vergessen('');
		expect((await lesen())[0]).toBe('unbekannt');
	});
	it('abgehakt, während Home Assistant schweigt: Morgen gilt trotzdem als erledigt', async () => {
		w.aus.add(HA);
		vergessen('');
		await abhaken('2026-12-29');
		w.aus.clear();
		vergessen('');
		expect((await lesen())[1]).toBe('2027-01-01');
	});
	it('fragt den Kalender höchstens alle halbe Stunde', async () => {
		await lesen();
		await lesen();
		expect(w.rufe.filter((r) => r.url.includes('/api/calendars/'))).toHaveLength(1);
	});
	it('meldet sich morgens an ihrem Tag und abends, solange sie offen ist. In der Wochenmitteilung steht sie nicht', async () => {
		const a = [await aufgabe_lesen(id)];
		expect(morgenzeile(a)).toBe('Heute dran: Müll rausbringen (Biomüll)');
		expect(abendtext(a)?.text).toBe('Müll rausbringen (Biomüll)');
		expect(wochentext(a, { ok: false, styr: false, liste: [], zettel: [] } as never)).toBeNull();
		await abhaken('2026-12-29');
		const danach = [await aufgabe_lesen(id)];
		expect([morgenzeile(danach), abendtext(danach)]).toEqual(['keine', null]);
	});
	it('im Verlauf steht, welche Tonne es war, auch neben einer eigenen Notiz', async () => {
		const notizen = async () => (await verlauf_lesen()).map((x) => [x.quelle, x.notiz]);
		await abhaken('2026-12-29');
		um('2027-01-01');
		await erledigen({ aufgabe_id: id, am: '2027-01-01', notiz: 'Tonne war übervoll', kosten_cent: null, benutzer_id: null });
		um('2027-01-05');
		await auslassen(id, { benutzer_id: null });
		expect(await notizen()).toEqual([['uebersprungen', 'Restmüll'], ['hand', 'Altpapier. Tonne war übervoll'], ['hand', 'Biomüll']]);
		// Nachgetragen: die erste offene ab diesem Tag, auch wenn der Kalender sie nicht mehr nennt.
		um('2027-01-10');
		w.kalender[K] = [roh('2027-01-13', 'Biomüll')];
		await abhaken('2027-01-06');
		expect([(await notizen())[0], (await lesen())[2]]).toEqual([['hand', 'Gelber Sack'], 'Biomüll am Mittwoch']);
	});
	it('sagt Home Assistant Bescheid, wenn sie dran ist', async () => {
		const e: Ereignis[] = [];
		const weg = zuhoeren((x) => e.push(x));
		um('2026-12-28');
		await faellige_melden();
		um('2026-12-29', '00:03');
		await faellige_melden();
		weg();
		expect(e.filter((x) => x.art === 'aufgabe_faellig').map((x) => x.daten)).toMatchObject([{ aufgabe_id: id, stand: 'woche', text: 'heute' }]);
	});
	it('im Kalender steht jede Abholung an ihrem Tag, im Jahresplan einmal unter „Jeden Monat“', async () => {
		const a = await aufgabe_lesen(id);
		expect(termine(a, new Map([[a.id, a]]), '2026-12-29', '2027-01-31')).toEqual(['2026-12-29', '2027-01-01', '2027-01-05', '2027-01-07']);
		expect(kalender([a], [], '2026-12-29', '2027-01-31', '2026-12-29').map((x) => `${x.datum} ${x.beschreibung}`)).toEqual(['2026-12-29 Biomüll am Mittwoch', '2027-01-01 Altpapier am Samstag', '2027-01-05 Restmüll am 6. Januar 2027', '2027-01-07 Gelber Sack am 8. Januar 2027']);
		expect(jahresplan([a], '2026-12-29').monatlich).toMatchObject([{ titel: 'Müll rausbringen', wie: 'Kalender' }]);
	});
	it('„Tonnen waschen“ eine Woche vor dem Müll geht auch', async () => {
		const g = await geraet_neu('Haus', 'Haus');
		const davor = await aufgabe_neu(g.id, { titel: 'Tonnen waschen', art: 'vorlauf', bezugAufgabeId: id, vorlaufTage: 1, intervallWert: null, intervallEinheit: null });
		expect((await aufgabe_lesen(davor.id)).faellig.faellig_am).toBe('2026-12-28');
	});
	it('anlegen und ändern über das Blatt, und die Auswahl der Kalender ohne den eigenen', async () => {
		const g = await geraet_neu('Tonnen', 'Hof');
		const sichern = (d: Record<string, string>) => aufgabe_sichern_aktion({ request: new Request('http://pleje.test/', { method: 'POST', body: new URLSearchParams({ titel: 'Müll', art: 'kalender', entity: K, tage: '2', ...d }) }) } as never);
		expect(await sichern({ geraet: String(g.id) })).toEqual({ ok: true });
		const [neu] = await db.select().from(aufgabe).where(eq(aufgabe.geraetId, g.id));
		expect(neu).toMatchObject({ art: 'kalender', entity: K, vorlaufTage: 2, schwelle: null });
		expect((await aufgabe_lesen(neu.id)).felder).toMatchObject({ entity: K, schwelle: 2 });
		expect(await sichern({ id: String(neu.id), tage: '1' })).toEqual({ ok: true });
		expect((await aufgabe_lesen(neu.id)).faellig.faellig_am).toBe('2026-12-29');
		expect(await kalender_waehlen()).toEqual({ verbunden: true, kalender: [{ entity: 'calendar.familie', name: 'calendar.familie' }, { entity: K, name: K }] });
	});
});
