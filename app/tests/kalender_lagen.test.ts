/** Aufgaben nach einem Kalender, wenn nicht alles glatt läuft: Keine Abholung darf still ausfallen. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
const { schluessel, sendNotification } = vi.hoisted(() => ({
	schluessel: { VAPID_PUBLIC_KEY: 'oeffentlich', VAPID_PRIVATE_KEY: 'privat', VAPID_SUBJECT: 'mailto:pleje@example.net' },
	sendNotification: vi.fn(async (..._a: unknown[]) => ({}))
}));
vi.mock('$app/env/private', async (original) => ({ ...(await original<object>()), ...schluessel }));
vi.mock('$app/env/public', async (original) => ({ ...(await original<object>()), ...schluessel }));
vi.mock('web-push', () => ({ setVapidDetails: vi.fn(), sendNotification, WebPushError: class extends Error {} }));
import { db } from '#lib/server/db';
import { aufgabe, benutzer, einstellung, erledigt, pushAnmeldung } from '#lib/server/db/schema';
import { abend_pruefen } from '#lib/server/abend';
import { vergessen } from '#lib/server/abruf';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { auslassen, aufgabe_sichern_aktion, verschieben } from '#lib/server/bearbeiten';
import { zuhoeren, type Ereignis } from '#lib/server/ereignisse';
import { ha } from '#lib/server/ha';
import { kalender_aus_ha, kalender_vergessen, zusammenfuehren } from '#lib/server/kalender_stand';
import { aufgabe_lesen, erledigen, erledigt_loeschen, verlauf_lesen } from '#lib/server/pflege';
import { morgenzeile } from '#lib/server/ueberblick';
import { alarme_melden, pflege_alarme, vink, vink_vergessen } from '#lib/server/vink';
import { faellige_melden, vergessen_alles } from '#lib/server/waechter';
import { wochentext } from '#lib/server/woche';
import { schlicht } from '#lib/umbruch';
import { aufgabe_neu, geraet_neu, leeren, rufen } from './hilfe';
import { HA, TOKEN, VINK, VINK_KEY, welt } from './falsche_welt';

const am = (tag: string, uhr = '09:00') => new Date(`${tag}T${uhr}:00+01:00`);
const K = 'calendar.muellabfuhr';
const roh = (tag: string, summary: string) => ({ summary, start: { date: tag }, end: { date: tag } });
/** Montag, Freitag, Donnerstag, Dienstag. */
const ROH = [roh('2027-02-08', 'Altpapier'), roh('2027-02-12', 'Restmüll'), roh('2027-02-18', 'Gelber Sack'), roh('2027-02-23', 'Biomüll')];
let w: ReturnType<typeof welt>;
let id: number;
const um = (tag: string, uhr = '18:00') => {
	vi.setSystemTime(am(tag, uhr));
	vergessen('');
};
const lesen = async (n = id) => {
	const { faellig: f } = await aufgabe_lesen(n);
	return [f.stand, f.faellig_am, schlicht(f.rhythmus)];
};
/** `termin`, wie ihn die Ansicht schickt. Ohne ihn kommt es über die Schnittstelle. */
const abhaken = async (tag: string, termin: string | null = null, mehr = {}) => (await erledigen({ aufgabe_id: id, am: tag, termin, notiz: null, kosten_cent: null, benutzer_id: null, ...mehr }))!;
/** Kurz hintereinander zählt es als derselbe Tipp. Die Uhr der Datenbank läuft hier nicht mit. */
const spaeter = () => db.update(erledigt).set({ angelegtAm: new Date('2020-01-01') });
const eintraege = async () => (await verlauf_lesen()).map((x) => x.notiz);
const setzen = (d: Partial<typeof aufgabe.$inferInsert>) => db.update(aufgabe).set(d).where(eq(aufgabe.id, id));
const blatt = (d: Record<string, string>) =>
	aufgabe_sichern_aktion({ request: new Request('http://pleje.test/', { method: 'POST', body: new URLSearchParams({ id: String(id), titel: 'Müll rausbringen', art: 'kalender', entity: K, tage: '1', ...d }) }) } as never);
const hinaus = () => sendNotification.mock.calls.splice(0).map(([, n]) => JSON.parse(n as string).text);
const ohne_batterien = { ok: false, styr: false, liste: [], zettel: [] } as never;

beforeEach(async () => {
	vi.useFakeTimers({ toFake: ['Date'] });
	await leeren();
	kalender_vergessen();
	vergessen_alles();
	sendNotification.mockClear();
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	um('2027-02-07');
	w = welt({ states: { [K]: 'off', 'calendar.neu': 'off' }, kalender: { [K]: ROH, 'calendar.neu': ROH }, vink: {} });
	await ha.verbinden({ url: HA, schluessel: TOKEN });
	const [{ id: anna }] = await db.insert(benutzer).values({ benutzername: 'anna', anzeigename: 'Anna' }).returning({ id: benutzer.id });
	await db.insert(pushAnmeldung).values({ benutzerId: anna, endpunkt: 'iphone', p256dh: 'p', auth: 'a', abend: true });
	id = (await aufgabe_neu((await geraet_neu('Mülltonnen', 'Außen')).id, { titel: 'Müll rausbringen', art: 'kalender', intervallWert: null, intervallEinheit: null, entity: K, vorlaufTage: 1, angelegtAm: am('2027-01-11') })).id;
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	vi.useRealTimers();
});

describe('Ein Haken gilt für genau eine Abholung', () => {
	it('hakt zehn Minuten später noch jemand ab, bleibt die nächste offen', async () => {
		const a = await abhaken('2027-02-07', '2027-02-08');
		await spaeter();
		um('2027-02-07', '18:10');
		expect((await abhaken('2027-02-07', '2027-02-08')).id).toBe(a.id);
		um('2027-02-11');
		expect(await lesen()).toEqual(['woche', '2027-02-11', 'Restmüll am Freitag']);
	});
	it('auch über die Schnittstelle, die keinen Termin nennt', async () => {
		const token = (await schluessel_anlegen({ name: 'HA' })).klartext;
		const tun = async (body = {}) => (await rufen('POST', `/api/v1/aufgaben/${id}/erledigen`, { token, body })).daten;
		const a = await tun();
		await spaeter();
		const b = await tun();
		expect([b.erledigt_id, b.naechste.faellig_am]).toEqual([a.erledigt_id, '2027-02-11']);
		// Wer den nächsten jetzt schon meint, nennt ihn.
		const { daten } = await rufen('GET', `/api/v1/aufgaben/${id}`, { token });
		expect((daten.aufgabe ?? daten).termin).toBe('2027-02-12');
		expect((await tun({ termin: '2027-02-12' })).naechste.faellig_am).toBe('2027-02-17');
	});
	it('um 11:58 geladen, um 12:01 getippt: Es gilt für das, was dastand', async () => {
		um('2027-02-08', '11:58');
		const { termin } = (await aufgabe_lesen(id)).faellig;
		um('2027-02-08', '12:01');
		await abhaken('2027-02-08', termin);
		expect([await eintraege(), (await lesen())[1]]).toEqual([['Altpapier'], '2027-02-11']);
		// Ohne den Termin genauso: Dran war heute dieser.
		await erledigt_loeschen((await verlauf_lesen())[0].id);
		await abhaken('2027-02-08');
		expect([await eintraege(), (await lesen())[1]]).toEqual([['Altpapier'], '2027-02-11']);
	});
	it('auf einer Ansicht von vor drei Tagen getippt: Es gilt für das, was dort steht', async () => {
		um('2027-02-11');
		await abhaken('2027-02-11', '2027-02-08');
		expect([await eintraege(), await lesen()]).toEqual([['Altpapier'], ['woche', '2027-02-11', 'Restmüll am Freitag']]);
	});
	it('wer lange vorher abhakt, was dasteht, meint es auch', async () => {
		w.kalender[K] = [roh('2027-04-10', 'Schadstoffe')];
		expect((await abhaken('2027-02-07', '2027-04-10')).naechste.rechts).toBe('kein Termin');
	});
	it('zwei Termine kurz nacheinander abgehakt sind zwei, und „Rückgängig“ nimmt nur den zweiten zurück', async () => {
		await setzen({ vorlaufTage: 4 });
		const a = await abhaken('2027-02-07', '2027-02-08');
		expect((await lesen())[2]).toBe('Restmüll am Freitag');
		const b = await abhaken('2027-02-07', '2027-02-12');
		expect([b.id === a.id, (await lesen())[2]]).toEqual([false, 'Gelber Sack am 18. Februar']);
		await erledigt_loeschen(b.id);
		expect((await lesen())[2]).toBe('Restmüll am Freitag');
	});
	it('zwei Geräte im selben Augenblick', async () => {
		const [a, b] = await Promise.all([abhaken('2027-02-07', '2027-02-08'), abhaken('2027-02-07')]);
		expect([a.id === b.id, (await lesen())[1]]).toEqual([true, '2027-02-11']);
	});
	it('zweimal ausgelassen, von zwei Geräten: Es fällt nur eine aus', async () => {
		const a = await auslassen(id, { benutzer_id: null }, '2027-02-08');
		await spaeter();
		expect([await auslassen(id, { benutzer_id: null }, '2027-02-08'), await auslassen(id, { benutzer_id: null })]).toEqual([a, a]);
		expect((await lesen())[1]).toBe('2027-02-11');
		// Wer die nächste auch auslassen will, sieht sie und meint sie.
		await auslassen(id, { benutzer_id: null }, '2027-02-12');
		expect((await lesen())[1]).toBe('2027-02-17');
	});
	it('kommt nach dem Abhaken ein früherer Termin dazu, ist der noch offen', async () => {
		um('2027-02-05');
		await abhaken('2027-02-05', '2027-02-08');
		w.kalender[K] = [roh('2027-02-07', 'Sperrmüll'), ...ROH];
		um('2027-02-06');
		expect(await lesen()).toEqual(['woche', '2027-02-06', 'Sperrmüll am Sonntag']);
	});
	it('ein anderer Kalender mit denselben Terminen: Erledigt bleibt erledigt', async () => {
		um('2027-02-05');
		await abhaken('2027-02-05', '2027-02-08');
		expect(await blatt({ entity: 'calendar.neu' })).toEqual({ ok: true });
		expect((await lesen())[1]).toBe('2027-02-11');
	});
	it('aus einem festen Abstand wird ein Kalender mit langem Vorlauf: Nur was gleich danach kam, gilt als erledigt', async () => {
		await setzen({ art: 'intervall', entity: null, vorlaufTage: null, intervallWert: 1, intervallEinheit: 'wochen' });
		await abhaken('2027-02-07');
		await blatt({ tage: '7' });
		expect((await lesen())[2]).toBe('Restmüll am Freitag');
	});
	it('montags für mittwochs abgehakt, und dienstags sagt noch jemand „Müll ist draußen“', async () => {
		um('2027-02-06');
		const a = await abhaken('2027-02-06', '2027-02-08');
		await spaeter();
		um('2027-02-07');
		expect([(await abhaken('2027-02-07')).id, (await lesen())[1]]).toEqual([a.id, '2027-02-11']);
	});
	it('ohne Termin gilt, was dasteht: der von heute Mittag nur noch eine Stunde lang', async () => {
		w.kalender[K] = [roh('2027-02-08', 'Gelber Sack'), roh('2027-02-09', 'Sperrmüll'), ...ROH.slice(1)];
		um('2027-02-08', '12:55');
		const a = await abhaken('2027-02-08');
		expect(await eintraege()).toEqual(['Gelber Sack']);
		await erledigt_loeschen(a.id);
		um('2027-02-08', '13:05');
		await abhaken('2027-02-08');
		expect([await eintraege(), (await lesen())[2]]).toEqual([['Sperrmüll'], 'Restmüll am Freitag']);
	});
	it('ist der nächste noch weit, zählt ein Haken ohne Termin nicht für ihn', async () => {
		w.kalender[K] = [roh('2027-02-16', 'Schadstoffe')];
		expect((await abhaken('2027-02-07')).naechste.faellig_am).toBe('2027-02-15');
		w.kalender[K] = [roh('2027-02-15', 'Schadstoffe')];
		vergessen('');
		await spaeter();
		// Eine Woche vorher meint er ihn schon.
		expect((await abhaken('2027-02-07')).naechste.rechts).toBe('kein Termin');
	});
	it('Wichtiges ohne Vorlauf: Der Haken am Alarm vom Tag danach gilt der Tonne von gestern', async () => {
		await setzen({ vorlaufTage: 0, wichtig: true });
		um('2027-02-09', '08:00');
		await abhaken('2027-02-09');
		expect([await eintraege(), pflege_alarme([await aufgabe_lesen(id)], null), (await lesen())[2]]).toEqual([['Altpapier'], [], 'Restmüll am Freitag']);
	});
	it('eine Notiz beim zweiten Tipp verdrängt nicht, welche Tonne es war', async () => {
		await abhaken('2027-02-07', '2027-02-08');
		await abhaken('2027-02-07', '2027-02-08', { notiz: 'Tonne war übervoll' });
		expect(await eintraege()).toEqual(['Altpapier. Tonne war übervoll']);
	});
});

describe('Nachgetragen', () => {
	it('gestern hinausgestellt und mit „gestern“ eingetragen: Heute erinnert niemand mehr', async () => {
		await abhaken('2027-02-06', '2027-02-08');
		expect([await eintraege(), (await lesen())[1]]).toEqual([['Altpapier'], '2027-02-11']);
	});
	it('ohne Vorlauf, am Vorabend hinausgestellt', async () => {
		await setzen({ vorlaufTage: 0 });
		um('2027-02-08', '08:00');
		await abhaken('2027-02-07', '2027-02-08');
		expect((await lesen())[1]).toBe('2027-02-12');
	});
	it('für die vorige Abholung: Die nächste bleibt offen, und im Verlauf steht, welche es war', async () => {
		await lesen();
		w.kalender[K] = ROH.slice(1);
		um('2027-02-11');
		await abhaken('2027-02-07', '2027-02-12');
		expect([await eintraege(), await lesen()]).toEqual([['Altpapier'], ['woche', '2027-02-11', 'Restmüll am Freitag']]);
	});
	it('was schon abgehakt ist, gilt nicht für die nächste: alte Ansicht, dasselbe Blatt noch einmal, die Schnittstelle', async () => {
		const a = await abhaken('2027-02-07', '2027-02-08');
		await spaeter();
		um('2027-02-08', '08:00');
		expect((await abhaken('2027-02-07', '2027-02-08')).id).toBe(a.id);
		expect((await abhaken('2027-02-06', '2027-02-08')).id).toBe(a.id);
		expect((await abhaken('2027-02-07')).id).toBe(a.id);
		expect(await lesen()).toEqual(['bald', '2027-02-11', 'Restmüll am Freitag']);
	});
	it('auch bei langem Vorlauf nicht, wenn die nächste auch schon dran ist', async () => {
		await setzen({ vorlaufTage: 4 });
		const a = await abhaken('2027-02-07', '2027-02-08');
		await spaeter();
		um('2027-02-08', '08:00');
		expect((await abhaken('2027-02-07', '2027-02-08')).id).toBe(a.id);
		expect((await lesen())[2]).toBe('Restmüll am Freitag');
	});
	it('auch nicht vom Blatt aus, das schon die nächste zeigt', async () => {
		const a = await abhaken('2027-02-07', '2027-02-08');
		await spaeter();
		um('2027-02-11');
		expect((await abhaken('2027-02-07', '2027-02-12')).id).toBe(a.id);
		expect((await lesen())[0]).toBe('woche');
	});
	it('auch nicht für die, die heute schon dran ist', async () => {
		w.kalender[K] = [roh('2027-02-08', 'Gelber Sack'), roh('2027-02-09', 'Sperrmüll')];
		vergessen('');
		const a = await abhaken('2027-02-07', '2027-02-08');
		await spaeter();
		um('2027-02-08');
		expect((await abhaken('2027-02-07')).id).toBe(a.id);
		expect(await lesen()).toEqual(['woche', '2027-02-08', 'Sperrmüll am Dienstag']);
	});
	it('auch Wochen später nicht', async () => {
		w.kalender[K] = [roh('2027-02-08', 'Schadstoffe'), roh('2027-03-08', 'Schadstoffe')];
		vergessen('');
		const a = await abhaken('2027-02-07', '2027-02-08');
		await spaeter();
		um('2027-02-17');
		expect((await abhaken('2027-02-07')).id).toBe(a.id);
		// Vom Blatt aus, das schon den im März zeigt, ist es ein eigener Eintrag. Der im März bleibt offen.
		expect((await abhaken('2027-02-09', '2027-03-08')).naechste.faellig_am).toBe('2027-03-07');
	});
	it('von so lange her, dass Pleje den Kalender noch nicht kannte: Auch das zählt nicht für die nächste', async () => {
		await abhaken('2027-01-25', '2027-02-08');
		await abhaken('2027-02-05', '2027-02-08');
		expect([await eintraege(), (await lesen())[0]]).toEqual([[null, null], 'woche']);
	});
});

describe('Home Assistant schweigt', () => {
	it('nach einem Neustart von Pleje gilt noch, was zuletzt im Kalender stand', async () => {
		await lesen();
		expect(await db.select({ s: einstellung.schluessel }).from(einstellung)).toContainEqual({ s: `kalender:${K}` });
		kalender_vergessen();
		w.aus.add(HA);
		um('2027-02-11', '19:00');
		await abend_pruefen(am('2027-02-11', '19:00'));
		expect(hinaus()).toEqual(['Müll rausbringen (Restmüll)']);
	});
	it('weiß Pleje um 19 Uhr noch gar nichts, wartet die Abendmitteilung, aber nicht den ganzen Abend', async () => {
		w.aus.add(HA);
		um('2027-02-07', '19:00');
		await abend_pruefen(am('2027-02-07', '19:00'));
		w.aus.clear();
		um('2027-02-07', '19:10');
		await abend_pruefen(am('2027-02-07', '19:10'));
		expect(hinaus()).toEqual(['Müll rausbringen (Altpapier)']);
		// Am nächsten Abend bleibt es weg. Um 21 Uhr zählt, was da ist.
		await db.delete(einstellung).where(eq(einstellung.schluessel, `kalender:${K}`));
		kalender_vergessen();
		w.aus.add(HA);
		await aufgabe_neu((await geraet_neu('Garten', 'Außen')).id, { titel: 'Blumen gießen', art: 'intervall', intervallWert: 1, intervallEinheit: 'tage', angelegtAm: am('2027-01-11') });
		for (const uhr of ['19:00', '20:55', '21:00', '21:05']) {
			um('2027-02-11', uhr);
			await abend_pruefen(am('2027-02-11', uhr));
			expect([uhr, hinaus()]).toEqual([uhr, uhr === '21:00' ? ['Blumen gießen (Garten)'] : []]);
		}
	});
	it('gibt es den Kalender nicht mehr, wartet abends niemand auf ihn', async () => {
		delete w.states[K];
		delete w.kalender[K];
		await aufgabe_neu((await geraet_neu('Garten', 'Außen')).id, { titel: 'Blumen gießen', art: 'intervall', intervallWert: 1, intervallEinheit: 'tage', angelegtAm: am('2027-01-11') });
		um('2027-02-07', '19:00');
		await abend_pruefen(am('2027-02-07', '19:00'));
		expect(hinaus()).toEqual(['Blumen gießen (Garten)']);
	});
	it('nennt es kurz nach seinem Start gar keine Termine, gilt das Alte noch drei Stunden', async () => {
		await lesen();
		w.kalender[K] = [];
		um('2027-02-07', '18:50');
		expect((await lesen())[0]).toBe('woche');
		kalender_vergessen();
		um('2027-02-07', '21:40');
		expect((await lesen())[0]).toBe('woche');
		um('2027-02-07', '21:51');
		expect((await aufgabe_lesen(id)).faellig.rechts).toBe('kein Termin');
	});
	it('hängt es, geht das Abhaken trotzdem schnell', async () => {
		await lesen();
		vergessen('');
		const echt = fetch;
		vi.stubGlobal('fetch', (z: string, i: RequestInit = {}) => (String(z).startsWith(HA) ? new Promise((_, nein) => i.signal?.addEventListener('abort', () => nein(new Error('Zeit um')))) : echt(z, i)));
		const t = performance.now();
		await abhaken('2027-02-07', '2027-02-08');
		expect(performance.now() - t).toBeLessThan(3000);
	});
	it('ein Alarm endet, wenn es den Kalender nicht mehr gibt', async () => {
		await vink.verbinden({ url: VINK, schluessel: VINK_KEY });
		vink_vergessen(0);
		await setzen({ wichtig: true });
		um('2027-02-08', '08:00');
		expect(await alarme_melden()).toHaveLength(1);
		delete w.states[K];
		delete w.kalender[K];
		um('2027-02-25', '08:00');
		expect(await alarme_melden()).toHaveLength(0);
	});
	it('umbenannt oder entfernt: Samstags steht es in der Mitteilung, bis es jemand richtet', async () => {
		delete w.states[K];
		delete w.kalender[K];
		um('2027-02-12', '09:00');
		const m = wochentext([await aufgabe_lesen(id)], ohne_batterien);
		expect([m?.text, m?.pfad]).toEqual(['Den Kalender für „Müll rausbringen“ gibt es in Home Assistant nicht mehr.', '/faellig']);
		w.states[K] = 'off';
		w.kalender[K] = ROH;
		um('2027-02-12', '09:10');
		expect(wochentext([await aufgabe_lesen(id)], ohne_batterien)?.text).toBe('Müll rausbringen (Restmüll).');
		// Schweigt Home Assistant nur, steht dort nichts.
		await db.delete(einstellung).where(eq(einstellung.schluessel, `kalender:${K}`));
		kalender_vergessen();
		w.aus.add(HA);
		expect(wochentext([await aufgabe_lesen(id)], ohne_batterien)).toBeNull();
	});
	it('eine alte Antwort, die nach der neuen eintrifft, zählt nicht', async () => {
		const echt = fetch;
		let halt: () => void = () => {};
		const stau = new Promise<void>((r) => (halt = r));
		let erste = true;
		vi.stubGlobal('fetch', async (z: string, i: RequestInit = {}) => {
			const antwort = await echt(z, i);
			if (!String(z).includes('/api/calendars/') || !erste) return antwort;
			erste = false;
			await stau;
			return antwort;
		});
		const alt = kalender_aus_ha([K]);
		await vi.waitFor(() => expect(erste).toBe(false));
		w.kalender[K] = [roh('2027-02-09', 'Altpapier')];
		vergessen('ha:');
		expect((await kalender_aus_ha([K])).get(K)?.termine[0].tag).toBe('2027-02-09');
		halt();
		expect((await alt).get(K)?.termine[0].tag).toBe('2027-02-09');
	});
	it('was im Kalender eines anderen Haushalts stand, gilt nach dem Umzug nicht', async () => {
		const gemerkt = eq(einstellung.schluessel, `kalender:${K}`);
		await lesen();
		const [{ wert }] = await db.select().from(einstellung).where(gemerkt);
		await db.update(einstellung).set({ wert: wert.replace(HA, 'http://anderswo.test:8123') }).where(gemerkt);
		kalender_vergessen();
		w.aus.add(HA);
		vergessen('');
		expect((await lesen())[0]).toBe('unbekannt');
		w.aus.clear();
		vergessen('');
		expect((await lesen())[0]).toBe('woche');
		// Getrennt vergisst Pleje es ganz, auch bei gleicher Adresse.
		await db.transaction((tx) => ha.trennen(tx));
		ha.geschrieben();
		expect([(await lesen())[0], await db.select().from(einstellung).where(gemerkt)]).toEqual(['unbekannt', []]);
	});
	it('scheitert das Merken, holt es der nächste Blick nach', async () => {
		const schreiben = vi.spyOn(db, 'insert').mockImplementationOnce(() => {
			throw new Error('voll');
		});
		await lesen();
		expect(await db.select().from(einstellung).where(eq(einstellung.schluessel, `kalender:${K}`))).toEqual([]);
		schreiben.mockRestore();
		um('2027-02-07', '18:31');
		await lesen();
		expect(await db.select().from(einstellung).where(eq(einstellung.schluessel, `kalender:${K}`))).toHaveLength(1);
	});
	it('gemerkt wird Vergangenes ein Jahr lang, und nur, was schon vorbei war', () => {
		const t = (tag: string, was = 'Bio') => ({ tag, was, bis: '12:00' });
		const alt = { ab: '2025-11-03', termine: [t('2026-01-12'), t('2027-01-30'), t('2027-02-07', 'heute verlegt'), t('2027-02-12', 'fällt aus')] };
		expect(zusammenfuehren([t('2027-02-08')], alt, '2027-02-07')).toEqual({ ab: '2025-11-03', termine: [t('2027-01-30'), t('2027-02-08')] });
		expect(zusammenfuehren([], undefined, '2027-02-07')).toEqual({ ab: '2027-02-06', termine: [] });
	});
});

describe('Erinnern', () => {
	it('am Morgen der Abholung steht es noch im Überblick, ab mittags nicht mehr', async () => {
		um('2027-02-08', '06:30');
		expect(morgenzeile([await aufgabe_lesen(id)])).toBe('Heute dran: Müll rausbringen (Altpapier)');
		um('2027-02-08', '12:00');
		expect(morgenzeile([await aufgabe_lesen(id)])).toBe('keine');
	});
	it('samstags steht die Tonne in der Mitteilung, nicht das Gerät, und im Alarm auch', async () => {
		await setzen({ wichtig: true });
		um('2027-02-12', '09:00');
		const a = await aufgabe_lesen(id);
		expect(wochentext([a], ohne_batterien)?.text).toBe('Müll rausbringen (Restmüll).');
		expect(pflege_alarme([a], null)[0].annotations.description).toContain('Müll rausbringen (Restmüll), seit gestern.');
	});
	it('bei zwei Wochen Vorlauf am ersten Abend und am letzten, nicht jeden Tag', async () => {
		w.kalender[K] = [roh('2027-02-25', 'Schornsteinfeger')];
		await setzen({ vorlaufTage: 14, titel: 'Dachluke freiräumen' });
		const abende: string[] = [];
		for (let i = 0; i < 16; i++) {
			const tag = new Date(Date.UTC(2027, 1, 10 + i)).toISOString().slice(0, 10);
			um(tag, '19:00');
			await abend_pruefen(am(tag, '19:00'));
			if (hinaus().length) abende.push(tag);
		}
		expect(abende).toEqual(['2027-02-11', '2027-02-24']);
	});
	it('zwei Abholungen hintereinander, die erste vergessen: Home Assistant erfährt auch von der zweiten', async () => {
		w.kalender[K] = [roh('2027-02-08', 'Gelber Sack'), roh('2027-02-09', 'Sperrmüll')];
		const e: Ereignis[] = [];
		const weg = zuhoeren((x) => e.push(x));
		for (const [tag, uhr] of [['2027-02-06', '18:00'], ['2027-02-07', '00:05'], ['2027-02-08', '00:05'], ['2027-02-08', '12:05'], ['2027-02-08', '12:10'], ['2027-02-09', '00:05']]) {
			um(tag, uhr);
			await faellige_melden();
		}
		weg();
		expect(e.flatMap((x) => (x.art === 'aufgabe_faellig' ? [`${x.daten.faellig_am} ${x.daten.stand}`] : []))).toEqual(['2027-02-07 woche', '2027-02-07 ueberfaellig', '2027-02-08 woche', '2027-02-08 ueberfaellig']);
	});
	it('Wichtiges ohne Vorlauf ist am Tag danach überfällig, sonst käme sein Alarm nie', async () => {
		await setzen({ vorlaufTage: 0, wichtig: true });
		um('2027-02-08', '23:55');
		expect((await lesen())[0]).toBe('woche');
		um('2027-02-09', '08:00');
		expect(pflege_alarme([await aufgabe_lesen(id)], null)).toHaveLength(1);
		um('2027-02-11', '08:00');
		expect((await lesen())[2]).toBe('Restmüll am Freitag');
		// Was vor dem Anlegen war, hat niemand versäumt.
		await setzen({ angelegtAm: am('2027-02-09') });
		um('2027-02-09', '08:00');
		expect((await lesen())[2]).toBe('Restmüll am Freitag');
	});
	it('„Tonnen waschen“ vor dem Müll kommt wieder, auch wenn den Müll selbst niemand abhakt', async () => {
		w.kalender[K] = [roh('2027-02-08', 'Altpapier'), roh('2027-02-24', 'Altpapier'), roh('2027-03-10', 'Altpapier')];
		const v = (await aufgabe_neu((await geraet_neu('Haus', 'Haus')).id, { titel: 'Tonnen waschen', art: 'vorlauf', bezugAufgabeId: id, vorlaufTage: 1, intervallWert: null, intervallEinheit: null })).id;
		um('2027-02-06');
		await erledigen({ aufgabe_id: v, am: '2027-02-06', notiz: null, kosten_cent: null, benutzer_id: null });
		um('2027-02-08', '08:00');
		expect((await aufgabe_lesen(v)).faellig.rechts).toBe('erledigt');
		// Der Kalender nennt nur, was noch kommt.
		w.kalender[K] = w.kalender[K].slice(1);
		um('2027-02-22');
		expect((await lesen(v)).slice(0, 2)).toEqual(['woche', '2027-02-22']);
		// Leere Tonnen wäscht man am Tag der Abholung: Das zählt schon für die nächste.
		um('2027-02-24', '15:00');
		await erledigen({ aufgabe_id: v, am: '2027-02-24', notiz: null, kosten_cent: null, benutzer_id: null });
		um('2027-03-08');
		expect((await aufgabe_lesen(v)).faellig.rechts).toBe('erledigt');
	});
});
