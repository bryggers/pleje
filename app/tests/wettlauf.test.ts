/**
 * Wettläufe im Verbund: Beide Apps melden sich im selben Moment, oder jemand
 * trennt, während eine sich anmeldet. Die Gegenseite ist hier von der
 * ungeduldigen Sorte und löscht einen abgelösten Schlüssel sofort. Am Ende
 * kommen beide mit dem hinein, was sie gespeichert haben, oder keiner weiß
 * mehr vom anderen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { apiSchluessel, zugang } from '#lib/server/db/schema';
import { schluessel_anlegen, schluessel_liste, schluessel_widerrufen } from '#lib/server/api_schluessel';
import { EingabeFehler } from '#lib/server/fehler';
import { direkte_origin_setzen } from '#lib/server/ingress';
import { styr } from '#lib/server/styr';
import { anmelden_bei, trennen } from '#lib/server/verbund';
import { geraet_neu, aufgabe_neu, leeren, rufen } from './hilfe';
import { HA, TOKEN, VINK, VINK_KEY, welt } from './falsche_welt';

const PLEJE = 'https://pleje.example.net', STYR = 'http://styr.test:3000';
/** Styrs Seite: Schlüssel (von Hand oder für Pleje ausgestellt) und die eine Verbindung. */
let S: { keys: Map<string, 'hand' | 'pleje'>; verb: { schluessel: string; id: string | null; gegenseitig: boolean } | null; n: number };
/** Haken: läuft in Styr, nachdem es Pleje zugesagt hat und bevor die Antwort ankommt. */
let unterwegs: (() => Promise<unknown>) | null = null;
/** Haken: läuft in Styr, bevor es ein Trennen von Pleje bearbeitet. */
let vor_dem_trennen: (() => Promise<unknown>) | null = null;
/** Was Pleje bei Styr aufrief, in der Reihenfolge, in der es fertig war. */
let rufe: string[];
const einmal = async (f: (() => Promise<unknown>) | null) => void (await f?.());
const neu = (art: 'hand' | 'pleje' = 'hand') => { const k = 'styr_' + String(++S.n).padStart(32, '0'); S.keys.set(k, art); return k; };
const pleje = (method: string, pfad: string, token: string, body?: unknown) => rufen(method, pfad, { token, body });
async function styr_annehmen(auth: string, b: any): Promise<[number, object]> {
	if (!S.keys.has(auth)) return [401, { fehler: 'nein' }];
	if ((await pleje('GET', '/api/v1/info', b.schluessel)).status !== 200) return [422, { fehler: 'Unter dieser Adresse antwortet kein Pleje.' }];
	if (!S.keys.has(auth)) return [409, { fehler: 'Die Verbindung wurde inzwischen getrennt.' }];
	const alt = S.verb;
	const eigener = b.brauche_schluessel ? neu('pleje') : null;
	const behalten = eigener ?? (alt?.id === auth ? alt.id : null);
	S.verb = { schluessel: b.schluessel, id: behalten, gegenseitig: true };
	if (alt?.id && alt.id !== behalten) S.keys.delete(alt.id);
	return [200, { app: 'styr', instanz_id: 'styr-1', gegenseitig: true, ...(eigener ? { schluessel: eigener } : {}) }];
}
/** Styr meldet sich mit einem Schlüssel aus Pleje an. `leihweise`: Er gehört Home Assistant, Styr tauscht ihn. */
async function styr_verbinden(schluessel: string, leihweise = false) {
	S.verb = { ...(S.verb ?? { id: null }), schluessel, gegenseitig: false };
	const id = neu('pleje');
	const r = await pleje('POST', '/api/v1/verbund', schluessel, { app: 'styr', url: STYR, schluessel: id, link: null, brauche_schluessel: leihweise });
	const eigener = r.daten?.schluessel ?? schluessel;
	if (r.status !== 200 || !S.verb || !S.keys.has(id)) {
		S.keys.delete(id);
		// Wie das echte: Pleje hat zugesagt, hier ist aber inzwischen getrennt.
		if (r.status === 200) await pleje('DELETE', '/api/v1/verbund/styr', eigener);
		return false;
	}
	const alt = S.verb.id;
	S.verb = { schluessel: S.verb.schluessel === schluessel ? eigener : S.verb.schluessel, gegenseitig: true, id };
	if (alt && alt !== id) S.keys.delete(alt);
	return true;
}
beforeEach(async () => {
	await leeren();
	S = { keys: new Map(), verb: null, n: 0 };
	unterwegs = vor_dem_trennen = null;
	rufe = [];
	direkte_origin_setzen(PLEJE);
	vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {});
	vi.stubGlobal('fetch', async (ziel: string, init: RequestInit = {}) => {
		const u = new URL(ziel), auth = new Headers(init.headers).get('authorization')!.slice(7), m = init.method ?? 'GET';
		const j = (s: number, d: unknown) => (m !== 'GET' && rufe.push(`${m} ${s}`), new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json' } }));
		if (u.pathname === '/api/v1/info') return S.keys.has(auth) ? j(200, { app: 'styr', instanz_id: 'styr-1' }) : j(401, {});
		if (u.pathname === '/api/v1/verbund') { const a = await styr_annehmen(auth, JSON.parse(String(init.body))); const f = unterwegs; unterwegs = null; await einmal(f); return j(...a); }
		if (m === 'DELETE') {
			const f = vor_dem_trennen; vor_dem_trennen = null; await einmal(f);
			if (!S.keys.has(auth)) return j(401, {});
			for (const [k, art] of S.keys) if (art === 'pleje') S.keys.delete(k);
			S.verb = null;
			return j(200, {});
		}
		return j(404, {});
	});
});
afterEach(() => { direkte_origin_setzen(undefined); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const zeile = async () => (await db.select().from(zugang)).find((z) => z.dienst === 'styr');
const ausgestellt = async () => (await schluessel_liste()).filter((s) => s.fuer === 'styr').length;
/** Kommt am Ende jeder mit dem Schlüssel hinein, den er gespeichert hat? */
async function beide() {
	const z = await zeile();
	return {
		pleje_zu_styr: z?.schluessel ? S.keys.has(z.schluessel) : 'getrennt',
		styr_zu_pleje: S.verb ? (await pleje('GET', '/api/v1/info', S.verb.schluessel)).status === 200 : 'getrennt',
		pleje_glaubt: z?.gegenseitig ?? false
	};
}
const VERBUNDEN = { pleje_zu_styr: true, styr_zu_pleje: true, pleje_glaubt: true };
const GETRENNT = { pleje_zu_styr: 'getrennt', styr_zu_pleje: 'getrennt', pleje_glaubt: false };

describe('HA vermittelt, und im selben Moment verbindet jemand in Styr', () => {
	it('Styr ist fertig, bevor Pleje die Antwort bekommt', async () => {
		const H = neu();
		const kp = (await schluessel_anlegen({ name: 'Styr' })).klartext;
		const ha = (await schluessel_anlegen({ name: 'Home Assistant' })).klartext;
		unterwegs = () => styr_verbinden(kp);
		await pleje('POST', '/api/v1/verbund', ha, { app: 'styr', url: STYR, schluessel: H, leihweise: true, deine_url: PLEJE });
		expect(await beide()).toEqual(VERBUNDEN);
	});
	it('Styr hat sich gerade gemeldet, dann nimmt es Plejes Tausch an (gleicher Stand, andere Reihenfolge)', async () => {
		const H = neu();
		const kp = (await schluessel_anlegen({ name: 'Styr' })).klartext;
		await db.insert(zugang).values({ dienst: 'styr', url: STYR, schluessel: H, geliehen: true });
		// Pleje holt nach: Es hat H gelesen, da meldet sich Styr mit S1; erst danach kommt Plejes Anfrage dort an.
		const echt = globalThis.fetch;
		let einmal = true;
		vi.stubGlobal('fetch', async (z: string, i: RequestInit = {}) => {
			if (einmal && z.endsWith('/api/v1/verbund')) { einmal = false; await styr_verbinden(kp); }
			return echt(z, i);
		});
		await anmelden_bei('styr');
		expect(await beide()).toEqual(VERBUNDEN);
	});
});

describe('Trennen, während sich eine Seite anmeldet: am Ende beide oder keiner', () => {
	/** Schlüssel, die jemand von Hand angelegt hat: einen in Styr, einen für Styr und einen für Home Assistant in Pleje. */
	type Hand = { in_styr: string; fuer_styr: string; ha: string };
	const verbinden = async (k: Hand) => (await styr.verbinden({ url: STYR, schluessel: k.in_styr }), await anmelden_bei('styr'));
	const erneut = async () => (await styr.verbinden({ url: STYR, schluessel: null }), await anmelden_bei('styr'));
	const vermitteln = (k: Hand) => pleje('POST', '/api/v1/verbund', k.ha, { app: 'styr', url: STYR, schluessel: k.in_styr, leihweise: true, deine_url: PLEJE });
	it.each<[string, ((k: Hand) => Promise<unknown>) | null, (k: Hand) => Promise<unknown>]>([
		['Styr meldet sich', null, (k) => styr_verbinden(k.fuer_styr)],
		['Styr meldet sich mit geliehenem Schlüssel', null, (k) => styr_verbinden(k.ha, true)],
		['Pleje meldet sich', null, verbinden],
		['Home Assistant vermittelt', null, vermitteln],
		['schon verbunden, Pleje prüft neu', verbinden, erneut],
		['schon von Styr aus verbunden, Pleje prüft neu', (k) => styr_verbinden(k.fuer_styr), erneut]
	])('%s', async (_, vorher, anmelden) => {
		const falsch: unknown[] = [];
		// Eine Abfrage später, zwei später …: So liegt das Trennen einmal in jeder Lücke.
		for (let spaeter = 0; spaeter < 34; spaeter += 1) {
			await leeren();
			S = { keys: new Map(), verb: null, n: 0 };
			const k = { in_styr: neu(), fuer_styr: (await schluessel_anlegen({ name: 'Styr' })).klartext, ha: (await schluessel_anlegen({ name: 'Home Assistant' })).klartext };
			await vorher?.(k);
			// Ist schon getrennt, fehlt beim erneuten Prüfen der Schlüssel; das sagt Pleje der Person.
			const lauf = anmelden(k).catch((e) => { if (!(e instanceof EingabeFehler)) throw e; });
			for (let i = 0; i < spaeter; i++) await db.execute(sql`select 1`);
			await Promise.all([lauf, trennen('styr')]);
			const ende = await beide();
			const gut = JSON.stringify(ende) === JSON.stringify(VERBUNDEN) || (JSON.stringify(ende) === JSON.stringify(GETRENNT) && (await ausgestellt()) === 0);
			if (!gut) falsch.push({ spaeter, ...ende, ausgestellt: await ausgestellt() });
		}
		expect(falsch).toEqual([]);
	});

	it('Pleje trennt, Styr hatte gerade zugesagt: Styr behält keinen toten Schlüssel', async () => {
		await styr.verbinden({ url: STYR, schluessel: neu() });
		unterwegs = () => trennen('styr');
		await anmelden_bei('styr');
		expect(await beide()).toEqual(GETRENNT);
	});
	it('danach meldet sich Styr sofort neu: Pleje klopft noch einmal an, mit einem Schlüssel, den es gibt', async () => {
		const kp = (await schluessel_anlegen({ name: 'Styr' })).klartext;
		await styr.verbinden({ url: STYR, schluessel: neu() });
		unterwegs = async () => { await trennen('styr'); await styr_verbinden(kp); S.verb!.schluessel = 'pleje_' + 'x'.repeat(32); };
		expect(await anmelden_bei('styr')).toEqual({ gegenseitig: true });
		expect(await beide()).toEqual(VERBUNDEN);
	});
	it('widerruft währenddessen jemand, wovon die Verbindung abhängt, klopft Pleje nicht noch einmal an', async () => {
		const ha = await schluessel_anlegen({ name: 'Home Assistant' });
		unterwegs = () => schluessel_widerrufen(ha.id);
		await pleje('POST', '/api/v1/verbund', ha.klartext, { app: 'styr', url: STYR, schluessel: neu(), leihweise: true, deine_url: PLEJE });
		expect(rufe).toEqual(['POST 200']);
		expect(await zeile()).toMatchObject({ gegenseitig: false, nachholen: false });
		expect(await ausgestellt()).toBe(0);
	});
});

describe('Trennen trifft nur, was gemeint war', () => {
	it('Styr meldet sich neu, bevor es vom Trennen weiß: Das nimmt die neue Verbindung mit, also endet sie auch hier', async () => {
		const [hand, kp] = [neu(), (await schluessel_anlegen({ name: 'Styr' })).klartext];
		await styr.verbinden({ url: STYR, schluessel: hand });
		await anmelden_bei('styr');
		vor_dem_trennen = () => styr_verbinden(kp);
		await trennen('styr');
		expect(await beide()).toEqual(GETRENNT);
		expect(await ausgestellt()).toBe(0);
	});
	it('kommt das Trennen mit einem Schlüssel, der schon abgelöst ist, bleibt die neue Verbindung', async () => {
		await styr.verbinden({ url: STYR, schluessel: neu() });
		await anmelden_bei('styr');
		const alt = { id: '00000000-0000-4000-8000-000000000000', name: 'Styr', bereich: 'haushalt' as const, fuer: 'styr', ueber: null, von: null };
		await trennen('styr', alt);
		expect(await beide()).toEqual(VERBUNDEN);
	});
	it('wer sich danach neu anmeldet, wartet, bis Styr vom Trennen weiß', async () => {
		const hand = neu();
		await styr.verbinden({ url: STYR, schluessel: hand });
		await anmelden_bei('styr');
		rufe = [];
		let weiter = () => {};
		vor_dem_trennen = () => new Promise<void>((f) => (weiter = f));
		const weg = trennen('styr');
		await vi.waitFor(async () => expect(await styr.bereit()).toBe(false));
		await styr.verbinden({ url: STYR, schluessel: hand });
		const wieder = anmelden_bei('styr');
		setTimeout(() => weiter(), 30);
		await Promise.all([weg, wieder]);
		expect(rufe).toEqual(['DELETE 200', 'POST 200']);
		expect(await beide()).toEqual(VERBUNDEN);
	});
	it('auch wer Styr noch nicht kennt, sagt ihm Bescheid: Mitten in einer Anmeldung ist das nicht sicher', async () => {
		await styr.verbinden({ url: STYR, schluessel: neu() });
		await trennen('styr');
		expect(rufe).toEqual(['DELETE 200']);
	});
});

it('ein Schlüssel ist so alt, wie er wirklich ist, auch wenn die Transaktion schon länger wartet', async () => {
	const nach_beginn = await db.transaction(async (tx) => {
		await tx.execute(sql`select pg_sleep(0.05)`);
		const { id } = await schluessel_anlegen({ name: 'Styr', fuer: 'styr' }, tx);
		const [z] = await tx.select({ ms: sql<string>`extract(epoch from ${apiSchluessel.angelegtAm} - now()) * 1000` }).from(apiSchluessel).where(eq(apiSchluessel.id, id));
		return Number(z.ms);
	});
	expect(nach_beginn).toBeGreaterThan(30);
});

it('sammelt Pleje noch Alarme, während jemand Vink trennt, kommen sie nicht hinterher', async () => {
	const g = await geraet_neu();
	await aufgabe_neu(g.id, { wichtig: true, startAm: '2020-01-01' } as never);
	const w = welt({ vink: {}, states: { 'sensor.x_battery': '80' } });
	const { alarme_melden, vink } = await import('#lib/server/vink');
	await db.insert(zugang).values({ dienst: 'ha', url: HA, schluessel: TOKEN });
	await vink.verbinden({ url: VINK, schluessel: VINK_KEY });
	await anmelden_bei('vink');
	await alarme_melden();
	const { vergessen } = await import('#lib/server/abruf');
	vergessen('');
	const echt = globalThis.fetch;
	let dabei = true;
	vi.stubGlobal('fetch', async (ziel: string | URL, init?: RequestInit) => {
		if (dabei && String(ziel).startsWith(HA)) { dabei = false; await trennen('vink'); }
		return echt(ziel, init);
	});
	await alarme_melden();
	expect(dabei).toBe(false);
	expect(w.rufe.filter((r) => r.url.startsWith(VINK) && r.method !== 'GET').at(-1)).toMatchObject({ method: 'DELETE' });
});
