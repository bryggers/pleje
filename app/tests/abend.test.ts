/** Die Abendmitteilung (lib/server/abend.ts): wann, an wen, und dass sie wartet, bis jemand zu Hause ist. */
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
import { benutzer, pushAnmeldung, versand, zugang } from '#lib/server/db/schema';
import { vergessen } from '#lib/server/abruf';
import { abend_pruefen, abendtext, unterwegs } from '#lib/server/abend';
import type { HaZustand } from '#lib/server/ha';
import { aufgaben_mit_stand, erledigen } from '#lib/server/pflege';
import { woche_pruefen } from '#lib/server/woche';
import { heute } from '#lib/faellig';
import { POST as anmelden } from '../src/routes/push/anmelden/+server';
import { aufgabe_neu, geraet_neu, leeren } from './hilfe';
import { HA, TOKEN, welt } from './falsche_welt';

const winter = (uhr: string, tag = '2026-12-24') => new Date(`${tag}T${uhr}:00+01:00`);
let anna: string;
let giessen: number;

const geraet = (endpunkt: string, o: Partial<typeof pushAnmeldung.$inferInsert> = {}) =>
	db.insert(pushAnmeldung).values({ benutzerId: anna, endpunkt, p256dh: 'p', auth: 'a', ...o });
/** Was seit dem letzten Blick hinausging: Gerät, Nutzlast, Stunden bis zum Verfall. */
const hinaus = () => sendNotification.mock.calls.splice(0).map(([z, n, o]) => ({ an: (z as { endpoint: string }).endpoint, ...JSON.parse(n as string), stunden: (o as { TTL: number }).TTL / 3600 }));
const abhaken = (id: number) => erledigen({ aufgabe_id: id, am: heute(), notiz: null, kosten_cent: null, benutzer_id: anna });

beforeEach(async () => {
	await leeren();
	sendNotification.mockClear();
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	[{ id: anna }] = await db.insert(benutzer).values({ benutzername: 'anna', anzeigename: 'Anna Beispiel' }).returning({ id: benutzer.id });
	const g = await geraet_neu('Blumen', 'Wohnzimmer');
	({ id: giessen } = await aufgabe_neu(g.id, { titel: 'Blumen gießen', intervallWert: 1, intervallEinheit: 'tage', angelegtAm: new Date(Date.now() - 2 * 86400e3) }));
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('Text', () => {
	it('nennt, was offen ist, und führt zum Abhaken', async () => {
		expect(abendtext(await aufgaben_mit_stand())).toEqual({ titel: 'Heute noch offen', text: 'Blumen gießen', pfad: '/faellig?offen', marke: 'abend' });
		await abhaken(giessen);
		expect(abendtext(await aufgaben_mit_stand())).toBeNull();
	});
});

describe('Wann', () => {
	it('von 19 bis 22 Uhr Berliner Zeit, im Winter wie im Sommer', async () => {
		await geraet('iphone');
		for (const jetzt of [winter('18:59'), winter('22:00'), new Date('2027-07-01T18:59:00+02:00')]) await abend_pruefen(jetzt);
		expect(hinaus()).toEqual([]);
		await abend_pruefen(new Date('2027-07-01T19:00:00+02:00'));
		expect(hinaus()).toHaveLength(1);
	});
	it('einmal am Abend, am nächsten wieder', async () => {
		await geraet('iphone');
		await abend_pruefen(winter('19:00'));
		expect(hinaus()).toEqual([{ an: 'iphone', titel: 'Heute noch offen', text: 'Blumen gießen', pfad: '/faellig?offen', marke: 'abend', nr: expect.any(String), stunden: 5 }]);
		await abend_pruefen(winter('19:05'));
		await abend_pruefen(winter('21:55'));
		expect(hinaus()).toEqual([]);
		await abend_pruefen(winter('19:00', '2026-12-25'));
		expect(hinaus()).toHaveLength(1);
	});
	it('alles abgehakt: nichts, auch nicht später am selben Abend', async () => {
		await geraet('iphone');
		await abhaken(giessen);
		await abend_pruefen(winter('19:00'));
		const g = await geraet_neu('Aquarium', 'Büro');
		await aufgabe_neu(g.id, { titel: 'Füttern', intervallWert: 1, intervallEinheit: 'tage', angelegtAm: new Date(Date.now() - 2 * 86400e3) });
		await abend_pruefen(winter('19:05'));
		expect(hinaus()).toEqual([]);
		expect((await db.select().from(versand)).map((v) => v.ergebnis)).toEqual(['alles abgehakt']);
	});
});

describe('Wer', () => {
	it('nur Geräte, die abends etwas wollen; samstags genauso', async () => {
		await geraet('beides');
		await geraet('nur-abends', { woche: false });
		await geraet('nur-samstags', { abend: false });
		await abend_pruefen(winter('19:00'));
		expect(hinaus().map((x) => x.an).sort()).toEqual(['beides', 'nur-abends']);
		const g = await geraet_neu('Heizung', 'Keller');
		await aufgabe_neu(g.id, { titel: 'Druck prüfen', intervallWert: 1, intervallEinheit: 'monate', startAm: '2026-01-01' });
		await woche_pruefen(winter('09:00', '2026-12-26'));
		expect(hinaus().map((x) => [x.an, x.titel]).sort()).toEqual([['beides', 'Diese Woche in Pleje'], ['nur-samstags', 'Diese Woche in Pleje']]);
	});
	it('nur an einen Push-Dienst im Netz, nie an eine Adresse im Haus', async () => {
		const senden = (endpoint: unknown) =>
			Promise.resolve(anmelden({ request: new Request('http://pleje.test/push/anmelden', { method: 'POST', body: JSON.stringify({ anmeldung: { endpoint, keys: { p256dh: 'p', auth: 'a' } } }) }), locals: { benutzer: { id: anna } } } as never)).then((r) => r.status, (e: { status: number }) => e.status);
		for (const e of ['http://192.0.2.1/x', 'https://192.0.2.1/', 'https://3221225985/', 'https://[::1]/', 'https://localhost:8006/', 'https://a.localhost/', 'https://nas/', 'https://drucker.local/', 'https://nas.fritz.box/', 'https://pleje.example.ts.net/', 'https://a:b@example.net/', 'https://example.net:8443/', 'file:///etc/passwd', 'unsinn', '', 7]) expect(await senden(e), String(e)).toBe(400);
		for (const e of ['https://web.push.apple.com/x', 'https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-db5p.notify.windows.com/w/?token=x', 'https://ntfy.example.net/up?x=1']) expect(await senden(e), e).toBe(200);
	});
	it('ein neues Gerät bekommt beides, danach zählt der Schalter', async () => {
		const senden = (mehr: object) =>
			anmelden({ request: new Request('http://pleje.test/push/anmelden', { method: 'POST', body: JSON.stringify({ anmeldung: { endpoint: 'https://push.example.net/iphone', keys: { p256dh: 'p', auth: 'a' } }, ...mehr }) }), locals: { benutzer: { id: anna } } } as never);
		const arten = async () => (await db.select({ woche: pushAnmeldung.woche, abend: pushAnmeldung.abend }).from(pushAnmeldung).where(eq(pushAnmeldung.endpunkt, 'https://push.example.net/iphone')))[0];
		await senden({});
		expect(await arten()).toEqual({ woche: true, abend: true });
		await senden({ woche: false, abend: true });
		expect(await arten()).toEqual({ woche: false, abend: true });
		await senden({});
		expect(await arten()).toEqual({ woche: false, abend: true });
	});
});

describe('Unterwegs laut Home Assistant', () => {
	const person = (state: string, attributes: object = { friendly_name: 'Anna Beispiel' }, entity_id = 'person.irgendwer') => ({ entity_id, state, attributes, last_changed: '' }) as HaZustand;
	const p = { id: 'x', benutzername: 'anna', anzeigename: 'Anna Beispiel', haBenutzerId: null };

	it('findet die Person über Konto oder Namen, im Zweifel ist sie da', () => {
		expect(unterwegs(p, [person('not_home')])).toBe(true);
		expect(unterwegs(p, [person('Arbeit')])).toBe(true);
		expect(unterwegs(p, [person('home')])).toBe(false);
		expect(unterwegs(p, [person('unavailable')])).toBe(false);
		expect(unterwegs(p, [person('not_home', { friendly_name: 'Ben' })])).toBe(false);
		expect(unterwegs(p, [person('not_home', {}, 'person.anna')])).toBe(true);
		expect(unterwegs({ ...p, haBenutzerId: 'ha-1' }, [person('home'), person('not_home', { friendly_name: 'Mama', user_id: 'ha-1' })])).toBe(true);
	});
	it('wartet, bis sie kommt, längstens bis 22 Uhr', async () => {
		await geraet('iphone');
		await db.insert(zugang).values({ dienst: 'ha', url: HA, schluessel: TOKEN });
		const sie = person('not_home');
		const w = welt({ mehr: [sie] });
		const um = async (uhr: string, tag?: string) => (vergessen('ha:'), await abend_pruefen(winter(uhr, tag)), hinaus());
		expect(await um('19:00')).toEqual([]);
		expect(await um('20:25')).toEqual([]);
		sie.state = 'home';
		expect(await um('20:30')).toMatchObject([{ text: 'Blumen gießen', stunden: 4 }]);
		sie.state = 'not_home';
		expect(await um('21:00')).toEqual([]);
		// Am nächsten Tag im Urlaub: gar nichts, und es bleibt nichts hängen.
		expect([await um('19:00', '2026-12-25'), await um('21:55', '2026-12-25'), await um('22:00', '2026-12-25')].flat()).toEqual([]);
		expect(await db.select().from(versand)).toHaveLength(1);
		// Antwortet Home Assistant nicht, kommt sie trotzdem.
		w.aus.add(HA);
		expect(await um('19:00', '2026-12-26')).toHaveLength(1);
	});
});
