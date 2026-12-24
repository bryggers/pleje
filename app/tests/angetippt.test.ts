/**
 * Mitteilungen antippen: was der Service Worker der Mitteilung mitgibt, was
 * der Server sich merkt, und was die Seite anbietet, wenn iOS den Tipp
 * verschluckt.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Gemeldet } from '#lib/angetippt';
import type { Hinweis } from '#lib/hinweis.svelte';
import { db } from '#lib/server/db';
import { benutzer, pushAnmeldung } from '#lib/server/db/schema';
import { erledigen } from '#lib/server/pflege';
import { heute } from '#lib/faellig';
import { aufgabe_neu, geraet_neu, leeren } from './hilfe';

const { schluessel, sendNotification } = vi.hoisted(() => ({
	schluessel: { VAPID_PUBLIC_KEY: 'oeffentlich', VAPID_PRIVATE_KEY: 'privat', VAPID_SUBJECT: 'mailto:anna@example.net' },
	sendNotification: vi.fn(async (_g: { endpoint: string }, _inhalt: string) => ({ statusCode: 201 }))
}));
vi.mock('$app/env/private', async (echt) => ({ ...(await echt<object>()), ...schluessel }));
vi.mock('$app/env/public', async (echt) => ({ ...(await echt<object>()), ...schluessel }));
vi.mock('web-push', () => ({ sendNotification, setVapidDetails: () => {}, WebPushError: class extends Error {} }));
vi.mock('../src/lib/pfad', () => ({ pfad: (p: string) => p }));
const hinweis_zeigen = vi.hoisted(() => vi.fn((_h: Hinweis) => undefined));
vi.mock('../src/lib/hinweis.svelte', () => ({ hinweis_zeigen }));

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	hinweis_zeigen.mockClear();
});

describe('Der Service Worker', () => {
	type Angaben = { tag: string; data: { pfad: string } };
	const zeigen = vi.fn(async (_titel: string, _a: Angaben): Promise<void> => undefined);
	let hoert: (e: unknown) => void;
	/** Was in der Mitteilungszentrale liegt, wie auf iOS: Gleiche Marke ersetzt dort nichts. */
	let zentrale: { tag: string; titel: string }[];
	let nachsehen: () => Promise<{ tag: string; close: () => void }[]>;
	beforeEach(async () => {
		zentrale = [];
		nachsehen = async () => zentrale.map((z) => ({ tag: z.tag, close: () => (zentrale = zentrale.filter((x) => x !== z)) }));
		zeigen.mockReset().mockImplementation(async (titel, a) => void zentrale.push({ tag: a.tag, titel }));
		vi.stubGlobal('self', { addEventListener: (n: string, h: (e: unknown) => void) => n === 'push' && (hoert = h), location: { origin: 'https://pleje.example.net' }, registration: { showNotification: zeigen, getNotifications: async (nur?: { tag: string }) => (await nachsehen()).filter((n) => !nur || n.tag === nur.tag) }, navigator: {} });
		vi.resetModules();
		await import('../src/service-worker');
	});
	const push = async (daten: unknown) => {
		let p: Promise<unknown> = Promise.resolve();
		hoert({ data: { json: () => daten }, waitUntil: (x: Promise<unknown>) => (p = x) });
		await p;
	};

	it('nennt der Mitteilung ihr Ziel, damit iOS die Seite selbst öffnet', async () => {
		await push({ titel: 'A', text: 'b', pfad: '/faellig?x=1', marke: 'm', nr: 'n1' });
		expect(zeigen).toHaveBeenCalledTimes(1);
		expect(zeigen.mock.calls[0]).toMatchObject(['A', { body: 'b', tag: 'm', navigate: 'https://pleje.example.net/faellig?x=1', data: { pfad: '/faellig?x=1', nr: 'n1' } }]);
	});

	it('zeigt sie auch, wenn der Browser das Ziel ablehnt oder das Aufräumen hängt', async () => {
		zeigen.mockRejectedValueOnce(new TypeError('navigate'));
		await push({ titel: 'A', pfad: '/faellig', marke: 'm' });
		expect(zeigen).toHaveBeenCalledTimes(2);
		expect(zeigen.mock.calls[1][1]).not.toHaveProperty('navigate');
		nachsehen = () => new Promise(() => {});
		await push({ titel: 'B', pfad: '/faellig', marke: 'm' });
		expect(zeigen).toHaveBeenCalledTimes(3);
	});

	it('nimmt die vorige derselben Marke weg, iOS ließe beide liegen', async () => {
		await push({ titel: 'Bleibt', marke: 'a' });
		await push({ titel: 'Alt', marke: 'b' });
		await push({ titel: 'Neu', marke: 'b' });
		expect(zentrale.map((z) => z.titel)).toEqual(['Bleibt', 'Neu']);
	});
});

describe('Der Server', () => {
	const HIER = 'https://push.example.org/anna';
	let anna: typeof benutzer.$inferSelect;
	beforeEach(async () => {
		await leeren();
		[anna] = await db.insert(benutzer).values({ benutzername: 'anna', anzeigename: 'Anna' }).returning();
		await db.insert(pushAnmeldung).values({ benutzerId: anna.id, endpunkt: HIER, p256dh: 'p', auth: 'a' });
	});
	const fragen = async (koerper: unknown, wer: unknown = anna) => {
		const { POST } = await import('../src/routes/push/zuletzt/+server');
		try {
			const r = (await POST({ request: new Request('http://x', { method: 'POST', body: JSON.stringify(koerper) }), locals: { benutzer: wer } } as never)) as Response;
			return (await r.json()) as Gemeldet[];
		} catch (f) {
			return (f as { status?: number }).status ?? f;
		}
	};

	it('weiß, was zuletzt an das Gerät ging, mit derselben Nummer wie in der Mitteilung', async () => {
		sendNotification.mockClear();
		const { verschicken } = await import('#lib/server/push');
		await verschicken('abend', { titel: 'Erste', marke: 'a' }, anna.id);
		await verschicken('abend', { titel: 'Zweite', pfad: '/faellig?2', marke: 'b' }, anna.id);
		const alle = (await fragen({ endpunkt: HIER, seit_ms: 60_000 })) as Gemeldet[];
		expect(alle.slice(0, 2).map((m) => [m.titel, m.pfad, m.marke])).toEqual([['Zweite', '/faellig?2', 'b'], ['Erste', '/faellig', 'a']]);
		expect(JSON.parse(sendNotification.mock.calls[1][1]).nr).toBe(alle[0].nr);
	});

	it('nennt nichts, was vor dem Weggehen kam, ersetzt wurde oder älter als zwölf Stunden ist', async () => {
		vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T08:00:00Z') });
		const { fertig, gemeldet, zuletzt_gemeldet } = await import('#lib/server/zuletzt');
		const kam = (titel: string, marke: string) => gemeldet('g', fertig({ titel, marke }));
		const seit = (min: number) => zuletzt_gemeldet('g', min * 60_000).map((m) => m.titel);
		kam('Früh', 'a');
		vi.setSystemTime(new Date('2027-01-10T08:10:00Z'));
		kam('Alt', 'b');
		kam('Neu', 'b');
		expect(seit(5)).toEqual(['Neu']);
		expect(seit(60)).toEqual(['Neu', 'Früh']);
		vi.setSystemTime(new Date('2027-01-10T20:05:00Z'));
		expect(seit(99 * 60)).toEqual(['Neu']);
		expect(zuletzt_gemeldet('anderes', 60_000)).toEqual([]);
	});

	it('nennt die Abendmitteilung nicht mehr, wenn inzwischen alles abgehakt ist', async () => {
		const { fertig, gemeldet } = await import('#lib/server/zuletzt');
		const titel = async () => ((await fragen({ endpunkt: HIER, seit_ms: 60_000 })) as Gemeldet[]).map((m) => m.titel);
		gemeldet(HIER, fertig({ titel: 'Diese Woche in Pleje', marke: 'woche' }));
		gemeldet(HIER, fertig({ titel: 'Heute noch offen', marke: 'abend' }));
		const g = await geraet_neu('Blumen', 'Wohnzimmer');
		const { id } = await aufgabe_neu(g.id, { titel: 'Blumen gießen', intervallWert: 1, intervallEinheit: 'tage', angelegtAm: new Date(Date.now() - 2 * 86400e3) });
		expect((await titel()).slice(0, 2)).toEqual(['Heute noch offen', 'Diese Woche in Pleje']);
		await erledigen({ aufgabe_id: id, am: heute(), notiz: null, kosten_cent: null, benutzer_id: anna.id });
		expect((await titel())[0]).toBe('Diese Woche in Pleje');
	});

	it('sagt es nur dem, dem das Gerät gehört', async () => {
		const [ben] = await db.insert(benutzer).values({ benutzername: 'ben', anzeigename: 'Ben' }).returning();
		expect(await fragen({ endpunkt: HIER, seit_ms: 1 }, ben)).toBe(404);
		expect(await fragen({ endpunkt: HIER, seit_ms: 1 }, null)).toBe(401);
		for (const k of [null, {}, { endpunkt: HIER }, { endpunkt: HIER, seit_ms: -1 }, { endpunkt: 7, seit_ms: 1 }]) expect(await fragen(k)).toBe(400);
	});
});

describe('Die Seite', () => {
	const IPHONE = { standalone: true, maxTouchPoints: 5 };
	/** Was der Server nennt, und die Nummern, die noch in der Mitteilungszentrale liegen. */
	let kam: Gemeldet[], liegt: string[], sicht: () => void;
	const gefragt = vi.fn();
	const oeffnen = vi.fn();
	const dokument = { visibilityState: 'visible', addEventListener: (_: string, h: () => void) => (sicht = h), removeEventListener: () => {} };
	const M = (nr: string, titel: string): Gemeldet => ({ nr, titel, pfad: `/alarm/${nr}` });
	async function seite(geraet: object = IPHONE, pfad = '/regeln') {
		vi.useFakeTimers({ now: new Date('2026-12-24T10:00:00Z') });
		[kam, liegt, sicht] = [[], [], () => {}];
		gefragt.mockClear();
		oeffnen.mockClear();
		dokument.visibilityState = 'visible';
		const dienst = { pushManager: { getSubscription: async () => ({ endpoint: 'https://push.example.org/anna' }) }, getNotifications: async () => liegt.map((nr) => ({ data: { nr } })) };
		vi.stubGlobal('navigator', { ...geraet, serviceWorker: { getRegistration: async () => dienst } });
		vi.stubGlobal('document', dokument);
		vi.stubGlobal('location', { pathname: pfad, search: '' });
		vi.stubGlobal('fetch', async (_: string, o: { body: string }) => (gefragt(JSON.parse(o.body)), Response.json(kam)));
		const { nach_tipp_sehen } = await import('#lib/angetippt');
		return nach_tipp_sehen(oeffnen);
	}
	const weg_und_zurueck = async (minuten = 10) => {
		dokument.visibilityState = 'hidden';
		sicht();
		vi.setSystemTime(Date.now() + minuten * 60_000);
		dokument.visibilityState = 'visible';
		sicht();
		await vi.advanceTimersByTimeAsync(1500);
	};
	const angebot = () => hinweis_zeigen.mock.calls.map((c) => c[0].text);

	it('bietet an, was nicht mehr in der Mitteilungszentrale liegt, und der Knopf führt hin', async () => {
		await seite();
		[kam, liegt] = [[M('8', 'Batterien schwach'), M('7', 'Platte fast voll')], ['8']];
		await weg_und_zurueck();
		expect(gefragt).toHaveBeenCalledWith({ endpunkt: 'https://push.example.org/anna', seit_ms: 10 * 60_000 + 900 });
		expect(angebot()).toEqual(['Zuletzt gemeldet: Platte fast voll']);
		await hinweis_zeigen.mock.calls[0][0].ansehen!();
		expect(oeffnen).toHaveBeenCalledWith('/alarm/7');
	});

	it('schweigt, wenn noch alles daliegt, nichts kam oder man schon dort ist', async () => {
		await seite();
		await weg_und_zurueck();
		[kam, liegt] = [[M('7', 'Platte fast voll')], ['7']];
		await weg_und_zurueck();
		await seite(IPHONE, '/alarm/7');
		kam = [M('7', 'Platte fast voll')];
		await weg_und_zurueck();
		expect(angebot()).toEqual([]);
	});

	it('kommt iOS ihr zuvor oder geht man gleich wieder, fragt sie nicht', async () => {
		const ende = await seite();
		kam = [M('7', 'Platte fast voll')];
		dokument.visibilityState = 'hidden';
		sicht();
		dokument.visibilityState = 'visible';
		sicht();
		await vi.advanceTimersByTimeAsync(300);
		ende();
		await vi.advanceTimersByTimeAsync(3000);
		expect(gefragt).not.toHaveBeenCalled();
	});

	it('hält still ohne Netz und überall, wo der Tipp ankommt', async () => {
		await seite();
		vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('offline')));
		await weg_und_zurueck();
		for (const geraet of [{ standalone: false, maxTouchPoints: 5 }, { maxTouchPoints: 5 }, { standalone: true, maxTouchPoints: 0 }]) {
			await seite(geraet);
			kam = [M('7', 'Platte fast voll')];
			await weg_und_zurueck();
			expect(gefragt).not.toHaveBeenCalled();
		}
		expect(angebot()).toEqual([]);
	});
});
