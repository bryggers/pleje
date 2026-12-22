/** Einmal verbinden, beide kennen sich (lib/server/verbund.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { benutzer, zugang } from '#lib/server/db/schema';
import { schluessel_anlegen, schluessel_liste, schluessel_widerrufen } from '#lib/server/api_schluessel';
import { direkte_origin_setzen } from '#lib/server/ingress';
import { person_entfernen } from '#lib/server/personen';
import { styr } from '#lib/server/styr';
import { actions as einstellungen } from '../src/routes/einstellungen/+page.server';
import { anmelden_bei, eigene_adressen, trennen, verbund_nachholen } from '#lib/server/verbund';
import { vergessen } from '#lib/server/abruf';
import { styr_deuten } from '#lib/zugang';
import { leeren, rufen } from './hilfe';
import { HA, STYR, STYR_KEY, TOKEN, welt } from './falsche_welt';

const PLEJE = 'https://pleje.example.net';
const EIGENER = 'styr_' + 'b'.repeat(32);
const ja = (b: any): [number, object] => [200, { app: 'styr', instanz_id: 'styr-1', version: '0.2.0', link: STYR, gegenseitig: true, ...(b.brauche_schluessel ? { schluessel: EIGENER } : {}) }];

beforeEach(async () => {
	await leeren();
	direkte_origin_setzen(PLEJE);
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
	direkte_origin_setzen(undefined);
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const zeile = async (dienst: 'ha' | 'styr') => (await db.select().from(zugang)).find((z) => z.dienst === dienst);
const fuer_styr = async () => (await schluessel_liste()).filter((s) => s.fuer === 'styr');

describe('Pleje trägt Styr ein', () => {
	it('stellt Styr einen eigenen Schlüssel aus, der hier auch gilt', async () => {
		const { rufe } = welt({ styr: { verbund: ja } });
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		expect(await anmelden_bei('styr')).toEqual({ gegenseitig: true });
		const b = rufe.find((r) => r.url.endsWith('/api/v1/verbund'))!.body;
		expect(b).toMatchObject({ app: 'pleje', url: PLEJE, link: PLEJE, brauche_schluessel: false });
		expect((await rufen('GET', '/api/v1/info', { token: b.schluessel })).daten.app).toBe('pleje');
		expect(await zeile('styr')).toMatchObject({ gegenseitig: true, schluessel: STYR_KEY, instanzId: 'styr-1' });
	});
	it('noch einmal verbinden lässt nur den neuesten Schlüssel gelten', async () => {
		welt({ styr: { verbund: ja } });
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		await anmelden_bei('styr');
		await anmelden_bei('styr');
		expect((await fuer_styr()).length).toBe(1);
	});
	it('altes Styr: Die Verbindung bleibt in einer Richtung, kein Schlüssel bleibt liegen', async () => {
		welt();
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		expect(await anmelden_bei('styr')).toEqual({ gegenseitig: false, grund: 'Dieses Styr ist dafür zu alt.' });
		expect(await fuer_styr()).toEqual([]);
		expect(await zeile('styr')).toMatchObject({ gegenseitig: false, url: STYR });
	});
	it('erreicht Styr die erste Adresse nicht, probiert es die nächste', async () => {
		const { rufe } = welt({ styr: { verbund: (b) => (b.url === PLEJE ? ja(b) : [422, { fehler: 'Unter dieser Adresse antwortet kein Pleje.' }]) } });
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		expect(await anmelden_bei('styr', { vorschlag: 'http://innen:3000' })).toEqual({ gegenseitig: true });
		expect(rufe.filter((r) => r.url.endsWith('/verbund')).map((r) => r.body.url)).toEqual(['http://innen:3000', PLEJE]);
	});
	it('ohne eigene Adresse sagt es das', async () => {
		direkte_origin_setzen(null);
		welt({ styr: { verbund: ja } });
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		expect(eigene_adressen()).toEqual([]);
		expect((await anmelden_bei('styr')) as object).toMatchObject({ gegenseitig: false, grund: expect.stringContaining('eigene Adresse') });
	});
	it('holt es nach, wenn Styr später kann', async () => {
		welt();
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		await verbund_nachholen();
		expect((await zeile('styr'))!.gegenseitig).toBe(false);
		const { rufe } = welt({ styr: { verbund: ja } });
		await verbund_nachholen();
		expect((await zeile('styr'))!.gegenseitig).toBe(true);
		await verbund_nachholen();
		expect(rufe.filter((r) => r.method === 'POST').length).toBe(1);
	});
});

describe('POST /api/v1/verbund', () => {
	const melden = async (body: object, token?: string) => rufen('POST', '/api/v1/verbund', { token: token ?? (await schluessel_anlegen({ name: 'X' })).klartext, body });
	it('Styr meldet sich selbst: gespeichert, ohne Rückruf an Styr', async () => {
		const { rufe } = welt({ styr: { verbund: ja } });
		const r = await melden({ app: 'styr', url: STYR, schluessel: STYR_KEY, link: 'https://styr.example.net' });
		expect(r.daten).toMatchObject({ app: 'pleje', gegenseitig: true });
		expect(await zeile('styr')).toMatchObject({ gegenseitig: true, link: 'https://styr.example.net' });
		expect(rufe.some((x) => x.method === 'POST')).toBe(false);
	});
	it('Home Assistant vermittelt: Pleje bekommt von Styr einen eigenen Schlüssel statt des geliehenen', async () => {
		const { rufe } = welt({ styr: { verbund: ja } });
		const r = await melden({ app: 'styr', url: STYR, schluessel: STYR_KEY, leihweise: true, deine_url: 'http://pleje:3000' });
		expect(r.daten.gegenseitig).toBe(true);
		expect((await zeile('styr'))!.schluessel).toBe(EIGENER);
		expect(rufe.find((x) => x.method === 'POST')!.body).toMatchObject({ url: 'http://pleje:3000', brauche_schluessel: true });
	});
	it('Vermitteln scheitert zuerst: Beim Nachholen tauscht Pleje den geliehenen Schlüssel', async () => {
		welt({ styr: { verbund: () => [500, { fehler: 'kaputt' }] } });
		expect((await melden({ app: 'styr', url: STYR, schluessel: STYR_KEY, leihweise: true })).daten.gegenseitig).toBe(false);
		expect(await zeile('styr')).toMatchObject({ schluessel: STYR_KEY, geliehen: true });
		welt({ styr: { verbund: ja } });
		await verbund_nachholen();
		expect(await zeile('styr')).toMatchObject({ schluessel: EIGENER, geliehen: false, gegenseitig: true });
	});
	it('ein Link, der keiner ist, wird nicht gespeichert; in Home Assistant hat er einen Pfad', async () => {
		welt({ styr: { verbund: ja } });
		await melden({ app: 'styr', url: STYR, schluessel: STYR_KEY, link: 'javascript:alert(1)' });
		expect((await zeile('styr'))!.link).toBeNull();
		await melden({ app: 'styr', url: STYR, schluessel: STYR_KEY, link: 'https://ha.example.net/app/abc_styr' });
		expect((await zeile('styr'))!.link).toBe('https://ha.example.net/app/abc_styr');
	});
	it('Vink ist kein Styr, ein älteres Styr ohne „app“ schon', () => {
		expect([{ app: 'vink' }, { app: 'pleje' }, { app: 'styr' }, {}].map((d) => styr_deuten(200, { instanz_id: 'x', ...d }).stand)).toEqual(['fehler', 'fehler', 'verbunden', 'verbunden']);
	});
	it('Home Assistant gibt Pleje einen Zugang', async () => {
		welt();
		expect((await melden({ app: 'home_assistant', url: `${HA}/`, schluessel: TOKEN })).status).toBe(200);
		expect(await zeile('ha')).toMatchObject({ url: HA, schluessel: TOKEN });
	});
	it('falscher Schlüssel oder niemand da: 422, nichts gespeichert', async () => {
		welt();
		expect((await melden({ app: 'home_assistant', url: HA, schluessel: 'falsch' })).status).toBe(422);
		expect((await melden({ app: 'styr', url: 'http://nirgends.test', schluessel: STYR_KEY })).status).toBe(422);
		expect((await melden({ app: 'nextcloud', url: HA, schluessel: 'x' })).status).toBe(400);
		expect((await melden({ app: 'styr' })).status).toBe(400);
		expect(await db.select().from(zugang)).toEqual([]);
	});
	it('ein anderes Styr verdrängt das eingetragene nicht, nur ausdrücklich', async () => {
		welt();
		await db.insert(zugang).values({ dienst: 'styr', url: 'http://alt.test', schluessel: 'alt', instanzId: 'anderes' });
		vergessen('styr:');
		expect((await melden({ app: 'styr', url: STYR, schluessel: STYR_KEY })).status).toBe(409);
		expect((await zeile('styr'))!.url).toBe('http://alt.test');
		expect((await melden({ app: 'styr', url: STYR, schluessel: STYR_KEY, ersetzen: true })).status).toBe(200);
	});
	it('dasselbe Styr unter neuer Adresse geht ohne Nachfrage', async () => {
		welt();
		await db.insert(zugang).values({ dienst: 'styr', url: 'http://alt.test', schluessel: 'alt', instanzId: 'styr-1' });
		expect((await melden({ app: 'styr', url: STYR, schluessel: STYR_KEY })).status).toBe(200);
	});
	it('Schlüssel stehen in keiner Antwort', async () => {
		welt();
		const { klartext } = await schluessel_anlegen({ name: 'X' });
		await melden({ app: 'home_assistant', url: HA, schluessel: TOKEN }, klartext);
		const g = await rufen('GET', '/api/v1/verbund', { token: klartext });
		expect(g.daten).toMatchObject({ home_assistant: { stand: 'verbunden', url: HA }, styr: { stand: 'aus', url: null } });
		expect(JSON.stringify(g.daten)).not.toContain(TOKEN);
	});
});

describe('Was ein Schlüssel im Verbund darf', () => {
	const verbunden = async () => {
		await db.insert(zugang).values([
			{ dienst: 'ha', url: 'http://echtes-ha.test:8123', schluessel: 'echt' },
			{ dienst: 'vink', url: 'http://vink.test:3000', schluessel: 'echt', gegenseitig: true }
		]);
		return welt({ styr: { verbund: ja } });
	};
	it('der von Styr nur für Styr', async () => {
		await verbunden();
		const { klartext } = await schluessel_anlegen({ name: 'Styr', fuer: 'styr' });
		expect((await rufen('DELETE', '/api/v1/verbund/vink', { token: klartext })).status).toBe(403);
		expect((await rufen('POST', '/api/v1/verbund', { token: klartext, body: { app: 'home_assistant', url: HA, schluessel: TOKEN, ersetzen: true } })).status).toBe(403);
		expect((await rufen('POST', '/api/v1/verbund', { token: klartext, body: { app: 'styr', url: STYR, schluessel: STYR_KEY } })).status).toBe(200);
		expect((await db.select().from(zugang)).map((z) => z.url)).toContain('http://echtes-ha.test:8123');
	});
	it('ein eingetauschter endet mit dem, über den er kam, und Pleje meldet sich nicht von selbst neu an', async () => {
		const { rufe } = welt({ styr: { verbund: ja } });
		const { id, klartext } = await schluessel_anlegen({ name: 'Home Assistant' });
		const r = await rufen('POST', '/api/v1/verbund', { token: klartext, body: { app: 'styr', url: STYR, schluessel: STYR_KEY, brauche_schluessel: true } });
		expect((await rufen('GET', '/api/v1/info', { token: r.daten.schluessel })).status).toBe(200);
		// Styr tauscht selbst noch einmal: Der neue hängt weiter am ersten.
		const r2 = await rufen('POST', '/api/v1/verbund', { token: r.daten.schluessel, body: { app: 'styr', url: STYR, schluessel: STYR_KEY, brauche_schluessel: true } });
		expect((await rufen('GET', '/api/v1/info', { token: r2.daten.schluessel })).status).toBe(200);
		await schluessel_widerrufen(id);
		expect((await rufen('GET', '/api/v1/info', { token: r2.daten.schluessel })).status).toBe(401);
		expect(await zeile('styr')).toMatchObject({ gegenseitig: false, nachholen: false });
		const vorher = rufe.length;
		await verbund_nachholen();
		expect(rufe.length).toBe(vorher);
		// Auch nicht, wenn das Anmelden schon in der Reihe stand. Wer ausdrücklich neu verbindet, bekommt es wieder.
		expect(await anmelden_bei('styr')).toMatchObject({ gegenseitig: false, grund: expect.stringContaining('widerrufen') });
		expect(await fuer_styr()).toEqual([]);
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		expect(await anmelden_bei('styr')).toEqual({ gegenseitig: true });
		expect(await zeile('styr')).toMatchObject({ gegenseitig: true, nachholen: true });
	});
});

describe('Woran ein ausgestellter Schlüssel hängt', () => {
	const leute = () =>
		db
			.insert(benutzer)
			.values(['Anna', 'Ben'].map((n) => ({ benutzername: n.toLowerCase(), anzeigename: n, passwortHash: 'x' })))
			.returning();
	const gilt = async (token: string) => (await rufen('GET', '/api/v1/info', { token })).status === 200;
	/** Den Schlüssel, den Pleje dabei mitgibt, liest hier die Attrappe von Styr mit. */
	const mitgegeben = (rufe: { method: string; body: any }[]) => rufe.filter((r) => r.method === 'POST').at(-1)!.body.schluessel as string;
	it('in den Einstellungen verbunden: an der Person', async () => {
		const [anna, ben] = await leute();
		const { rufe } = welt({ styr: { verbund: ja } });
		const form = new FormData();
		form.set('url', STYR);
		form.set('schluessel', STYR_KEY);
		await einstellungen.styr_verbinden({ request: new Request('http://pleje.test/', { method: 'POST', body: form }), locals: { benutzer: ben }, url: new URL(PLEJE) } as never);
		const schluessel = mitgegeben(rufe);
		expect(await gilt(schluessel)).toBe(true);
		await person_entfernen(ben.id, anna.id);
		expect(await gilt(schluessel)).toBe(false);
		expect(await zeile('styr')).toMatchObject({ gegenseitig: false, nachholen: false });
	});
	it('vermittelt: am Schlüssel und an der Person, der er gehört', async () => {
		const [anna, ben] = await leute();
		for (const beenden of [(id: string) => schluessel_widerrufen(id), () => person_entfernen(ben.id, anna.id)]) {
			const s = await schluessel_anlegen({ name: 'Home Assistant', von: ben.id });
			const { rufe } = welt({ styr: { verbund: ja } });
			await rufen('POST', '/api/v1/verbund', { token: s.klartext, body: { app: 'styr', url: STYR, schluessel: STYR_KEY, leihweise: true, deine_url: PLEJE, ersetzen: true } });
			const schluessel = mitgegeben(rufe);
			expect(await gilt(schluessel)).toBe(true);
			await beenden(s.id);
			expect(await gilt(schluessel)).toBe(false);
		}
	});
	it('auch wenn Pleje sich erst später dort anmeldet', async () => {
		const [anna, ben] = await leute();
		welt();
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY }, { von: ben.id });
		await verbund_nachholen();
		const { rufe } = welt({ styr: { verbund: ja } });
		await verbund_nachholen();
		const schluessel = mitgegeben(rufe);
		await person_entfernen(ben.id, anna.id);
		expect(await gilt(schluessel)).toBe(false);
	});
	it('eine Person, die gerade entfernt wird, stellt keinen gültigen mehr aus', async () => {
		const [anna, ben] = await leute();
		const [, s] = await Promise.all([person_entfernen(ben.id, anna.id), schluessel_anlegen({ name: 'X', von: ben.id })]);
		expect(await gilt(s.klartext)).toBe(false);
	});
});

describe('Wann ein abgelöster Schlüssel endet', () => {
	const altern = (id: string, wie: string) => db.execute(sql`update api_schluessel set angelegt_am = angelegt_am - ${wie}::interval, zuletzt_benutzt_am = zuletzt_benutzt_am - ${wie}::interval where id = ${id}`);
	const tausch = async (token: string) =>
		(await rufen('POST', '/api/v1/verbund', { token, body: { app: 'styr', url: STYR, schluessel: STYR_KEY, brauche_schluessel: true } })).daten.schluessel as string;
	const uebrig = async () => (await fuer_styr()).length;
	it('erst wenn Styr den neuen wirklich benutzt, eine Nachfrage genügt nicht', async () => {
		welt({ styr: {} });
		const alt = await schluessel_anlegen({ name: 'Styr', fuer: 'styr' });
		await altern(alt.id, '1 hour');
		const neu = await tausch(alt.klartext);
		await rufen('GET', '/api/v1/info', { token: neu });
		expect(await uebrig()).toBe(2);
		await db.execute(sql`update api_schluessel set zuletzt_benutzt_am = null`);
		await rufen('GET', '/api/v1/heute', { token: neu });
		expect([await uebrig(), (await rufen('GET', '/api/v1/info', { token: alt.klartext })).status]).toEqual([1, 401]);
	});
	it('was liegen bleibt, räumt Pleje nach einem Tag weg, aber nie den, der benutzt wird', async () => {
		welt({ styr: {} });
		const [a, b] = [await schluessel_anlegen({ name: 'Styr', fuer: 'styr' }), await schluessel_anlegen({ name: 'Styr', fuer: 'styr' })];
		await verbund_nachholen();
		expect(await uebrig()).toBe(2);
		await altern(b.id, '2 days');
		await rufen('GET', '/api/v1/heute', { token: a.klartext });
		await verbund_nachholen();
		expect((await fuer_styr()).map((s) => s.id)).toEqual([a.id]);
	});
});

describe('Gleichzeitig', () => {
	it('zweimal anmelden: Der Schlüssel, den Styr zuletzt bekam, gilt', async () => {
		let bekommen = '';
		welt({ styr: { verbund: (b) => ((bekommen = b.schluessel), ja(b)) } });
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		expect(await Promise.all([anmelden_bei('styr'), anmelden_bei('styr'), anmelden_bei('styr')])).toEqual(Array(3).fill({ gegenseitig: true }));
		expect((await fuer_styr()).length).toBe(1);
		expect((await rufen('GET', '/api/v1/info', { token: bekommen })).status).toBe(200);
	});
	it('Styr meldet sich, während Pleje bei ihm anklopft: Beide halten am Ende gültige Schlüssel', async () => {
		let bekommen = '';
		const { klartext } = await schluessel_anlegen({ name: 'Home Assistant' });
		let zwischendurch: Promise<{ daten: any }> | null = null;
		const w = welt({
			styr: {
				verbund: (b) => {
					bekommen = b.schluessel;
					return ja(b);
				}
			}
		});
		const echt = globalThis.fetch;
		vi.stubGlobal('fetch', async (ziel: string | URL, init?: RequestInit) => {
			if (String(ziel).endsWith('/api/v1/verbund') && !zwischendurch) {
				zwischendurch = rufen('POST', '/api/v1/verbund', { token: klartext, body: { app: 'styr', url: STYR, schluessel: STYR_KEY, brauche_schluessel: true } });
				await zwischendurch;
			}
			return echt(ziel, init);
		});
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		expect(await anmelden_bei('styr')).toEqual({ gegenseitig: true });
		expect((await rufen('GET', '/api/v1/info', { token: bekommen })).status).toBe(200);
		expect(w.rufe.filter((r) => r.url.endsWith('/verbund')).length).toBe(1);
	});
	it('inzwischen getrennt: Die Anmeldung stellt die Verbindung nicht wieder her', async () => {
		const { rufe } = welt({ styr: { verbund: ja } });
		const echt = globalThis.fetch;
		vi.stubGlobal('fetch', async (ziel: string | URL, init?: RequestInit) => {
			if (String(ziel).endsWith('/api/v1/verbund')) await trennen('styr');
			return echt(ziel, init);
		});
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		expect(await anmelden_bei('styr')).toMatchObject({ gegenseitig: false, grund: expect.stringContaining('getrennt') });
		expect([await styr.bereit(), await fuer_styr()]).toEqual([false, []]);
		// Styr hatte schon zugesagt und muss es wieder vergessen.
		expect(rufe.at(-1)).toMatchObject({ method: 'DELETE', url: `${STYR}/api/v1/verbund/pleje` });
	});
	it('getrennt, während jemand mit dem Schlüssel anklopft: Die Verbindung kommt nicht wieder', async () => {
		welt({ styr: {} });
		const { klartext } = await schluessel_anlegen({ name: 'Styr', fuer: 'styr' });
		const echt = globalThis.fetch;
		vi.stubGlobal('fetch', async (ziel: string | URL, init?: RequestInit) => {
			await trennen('styr');
			return echt(ziel, init);
		});
		expect((await rufen('POST', '/api/v1/verbund', { token: klartext, body: { app: 'styr', url: STYR, schluessel: STYR_KEY } })).status).toBe(409);
		expect(await styr.bereit()).toBe(false);
	});
});

describe('Trennen', () => {
	it('mit einem anderen Schlüssel erfährt es Styr trotzdem', async () => {
		const { rufe } = welt({ styr: { verbund: ja } });
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		await anmelden_bei('styr');
		const { klartext } = await schluessel_anlegen({ name: 'Home Assistant' });
		await rufen('DELETE', '/api/v1/verbund/styr', { token: klartext });
		expect(rufe.at(-1)).toMatchObject({ method: 'DELETE', url: `${STYR}/api/v1/verbund/pleje` });
	});
	it('sagt Styr Bescheid und zieht dessen Schlüssel ein', async () => {
		const { rufe } = welt({ styr: { verbund: ja } });
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		await anmelden_bei('styr');
		await trennen('styr');
		expect(rufe.at(-1)).toMatchObject({ method: 'DELETE', url: `${STYR}/api/v1/verbund/pleje` });
		expect(await fuer_styr()).toEqual([]);
		expect(await styr.bereit()).toBe(false);
	});
	it('kommt es von Styr, gibt es keinen Rückruf', async () => {
		const { rufe } = welt({ styr: { verbund: ja } });
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		await anmelden_bei('styr');
		const sein = rufe.find((r) => r.url.endsWith('/verbund'))!.body.schluessel;
		expect((await rufen('DELETE', '/api/v1/verbund/styr', { token: sein })).daten).toEqual({ app: 'styr', getrennt: true });
		expect(rufe.some((r) => r.method === 'DELETE')).toBe(false);
		expect((await rufen('GET', '/api/v1/info', { token: sein })).status).toBe(401);
	});
});
