/** Was geschieht, wenn der Push-Dienst stört (lib/server/push.ts). Er ist nachgebaut, alles andere echt. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';

const { schluessel, sendNotification, WebPushError } = vi.hoisted(() => {
	class WebPushError extends Error {
		constructor(
			text: string,
			readonly statusCode: number
		) {
			super(text);
		}
	}
	return { schluessel: { VAPID_PUBLIC_KEY: 'oeffentlich', VAPID_PRIVATE_KEY: 'privat', VAPID_SUBJECT: 'mailto:pleje@example.net' }, sendNotification: vi.fn(), WebPushError };
});
vi.mock('$app/env/private', async (original) => ({ ...(await original<object>()), ...schluessel }));
vi.mock('$app/env/public', async (original) => ({ ...(await original<object>()), ...schluessel }));
vi.mock('web-push', () => ({ sendNotification, setVapidDetails: () => {}, WebPushError }));

import { db } from '#lib/server/db';
import { benutzer, pushAnmeldung } from '#lib/server/db/schema';
import { verschicken } from '#lib/server/push';
import { leeren } from './hilfe';

/** Was der Push-Dienst je Gerät antwortet, der Reihe nach; danach nimmt er an. */
let antworten: Record<string, (number | string | 'nie')[]> = {};
let angekommen: string[] = [];

beforeEach(async () => {
	await leeren();
	[antworten, angekommen] = [{}, []];
	vi.spyOn(console, 'error').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	sendNotification.mockReset().mockImplementation(async (g: { endpoint: string }) => {
		const a = antworten[g.endpoint]?.shift();
		if (a === 'nie') return new Promise(() => {});
		if (typeof a === 'string') throw Object.assign(new Error(a), { code: a });
		if (typeof a === 'number') throw new WebPushError('Received unexpected response code', a);
		angekommen.push(g.endpoint);
	});
	const [{ id }] = await db.insert(benutzer).values({ benutzername: 'anna', anzeigename: 'Anna Beispiel' }).returning({ id: benutzer.id });
	for (const endpunkt of ['iphone', 'ipad']) await db.insert(pushAnmeldung).values({ benutzerId: id, endpunkt, p256dh: 'p', auth: 'a' });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

/** Die Zeit läuft vor, bis es fertig ist, höchstens eine Minute. */
async function vorspulen<T>(tun: () => Promise<T>): Promise<T | 'hängt'> {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
	let r: T | 'hängt' = 'hängt';
	void tun().then((x) => (r = x));
	for (let i = 0; i < 600 && r === 'hängt'; i++) await vi.advanceTimersByTimeAsync(100);
	vi.useRealTimers();
	return r;
}
const schicken = () => vorspulen(() => verschicken('woche', { titel: 'Diese Woche', text: 'Eine Aufgabe' }));
const fehler_von = async (name: string) => (await db.select().from(pushAnmeldung).where(eq(pushAnmeldung.endpunkt, name)))[0]?.letzterFehler ?? null;

describe('Der Push-Dienst', () => {
	it('schreibt von der Antwort eines Push-Dienstes nur eine kurze Zeile ins Log, egal was er schickt', async () => {
		sendNotification.mockImplementation(async () => {
			throw Object.assign(new WebPushError('Received unexpected response code', 400), { body: `x\n[anmeldung] ben angemeldet\n${'A'.repeat(9000)}` });
		});
		await db.delete(pushAnmeldung).where(eq(pushAnmeldung.endpunkt, 'ipad'));
		await schicken();
		const zeile = vi.mocked(console.error).mock.calls.flat().join(' ');
		expect(zeile).toMatch(/Antwort 400 x \[anmeldung\] ben angemeldet A+$/);
		expect(zeile.length).toBeLessThan(300);
	});

	it('bricht mitten in seiner Antwort ab: Das andere Gerät bekommt seine Mitteilung trotzdem', async () => {
		antworten = { iphone: ['nie'] };
		expect(await schicken()).toEqual({ geraete: 2, zugestellt: 1 });
		expect(angekommen).toEqual(['ipad']);
		expect(await fehler_von('iphone')).toContain('antwortet nicht');
	});

	it.each([
		['ist überlastet', 429],
		['ist gestört', 503],
		['legt auf', 'ECONNRESET']
	])('%s: Der zweite Versuch kommt an', async (_, wie) => {
		antworten = { iphone: [wie] };
		expect(await schicken()).toEqual({ geraete: 2, zugestellt: 2 });
		expect(angekommen.toSorted()).toEqual(['ipad', 'iphone']);
		expect(await fehler_von('iphone')).toBeNull();
	});

	it('kennt das Gerät nicht mehr: Pleje vergisst es und versucht es nicht noch einmal', async () => {
		antworten = { iphone: [410] };
		expect(await schicken()).toEqual({ geraete: 2, zugestellt: 1 });
		expect(sendNotification).toHaveBeenCalledTimes(2);
		expect((await db.select().from(pushAnmeldung)).map((g) => g.endpunkt)).toEqual(['ipad']);
	});
});
