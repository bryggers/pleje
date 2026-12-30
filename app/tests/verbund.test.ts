/** Einmal verbinden, beide kennen sich (lib/server/verbund.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { benutzer, zugang } from '#lib/server/db/schema';
import { schluessel_anlegen, schluessel_liste, schluessel_widerrufen } from '#lib/server/api_schluessel';
import { direkte_origin_setzen } from '#lib/server/ingress';
import { person_entfernen } from '#lib/server/personen';
import { styr } from '#lib/server/styr';
import { vink } from '#lib/server/vink';
import { actions as einstellungen, load as einstellungen_laden } from '../src/routes/einstellungen/+page.server';
import { anmelden_bei, eigene_adressen, trennen, verbund_nachholen } from '#lib/server/verbund';
import { vergessen } from '#lib/server/abruf';
import { styr_deuten } from '#lib/zugang';
import { leeren, rufen } from './hilfe';
import { HA, STYR, STYR_KEY, TOKEN, VINK, VINK_KEY, welt } from './falsche_welt';

const umgebung = vi.hoisted(() => ({ eigene: undefined as string | undefined, supervisor: false, slug: true, styr: undefined as { url: string; schluessel: string } | undefined }));
vi.mock('$app/env/private', async (echt) => ({
	...((await echt()) as object),
	get EIGENE_ADRESSE() {
		return umgebung.eigene;
	},
	get HA_APP_SLUG() {
		return umgebung.supervisor && umgebung.slug ? '58ade7f9_pleje' : undefined;
	},
	get HA_URL() {
		return umgebung.supervisor ? 'http://supervisor/core' : undefined;
	},
	get HA_TOKEN() {
		return umgebung.supervisor ? TOKEN : undefined;
	},
	get STYR_URL() {
		return umgebung.styr?.url;
	},
	get STYR_SCHLUESSEL() {
		return umgebung.styr?.schluessel;
	}
}));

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
	umgebung.eigene = undefined;
	umgebung.supervisor = false;
	umgebung.slug = true;
	umgebung.styr = undefined;
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const zeile = async (dienst: 'ha' | 'styr') => (await db.select().from(zugang)).find((z) => z.dienst === dienst);
const fuer_styr = async () => (await schluessel_liste()).filter((s) => s.fuer === 'styr');

describe('Direkte Adresse und Seitenleiste', () => {
	const laden = () => einstellungen_laden({ locals: { ingressPfad: '/api/hassio_ingress/test' }, url: new URL(HA) } as never);
	it('zeigt für Docker die direkte Adresse neben dem internen Supervisor-Namen', async () => {
		umgebung.eigene = 'http://58ade7f9-pleje:3000';
		expect(await laden()).toMatchObject({ adresse: PLEJE, interne_adresse: umgebung.eigene });
		// In der App selbst bleibt die interne Adresse für den Rückweg zuerst dran.
		expect(eigene_adressen()).toEqual([umgebung.eigene, PLEJE]);
	});
	it('bietet die Adresse von Home Assistant nicht zum Kopieren als Pleje-Adresse an', async () => {
		umgebung.eigene = 'http://58ade7f9-pleje:3000';
		direkte_origin_setzen(null);
		expect(await laden()).toMatchObject({ adresse: null, interne_adresse: umgebung.eigene });
	});
	it.each([true, false])('erkennt den Supervisor bei einem HA-Ausfall (App-Slug vorhanden: %s)', async (slug) => {
		umgebung.slug = slug;
		umgebung.supervisor = true;
		welt();
		const { klartext } = await schluessel_anlegen({ name: 'Home Assistant' });
		const r = await rufen('GET', '/api/v1/verbund', { token: klartext });
		expect(r.daten.home_assistant).toMatchObject({ stand: 'fehler', url: 'http://supervisor/core', fest: true });
		expect(JSON.stringify(r.daten)).not.toContain(TOKEN);
	});
	it('lehnt einen Seitenleisten-Link vor der ersten Anfrage ab', async () => {
		const { rufe } = welt();
		const link = HA + '/app/abc_styr';
		await expect(styr.verbinden({ url: link, schluessel: STYR_KEY })).rejects.toThrow('Seitenleiste');
		await expect(styr.pruefen_noetig({ url: link, schluessel: STYR_KEY })).rejects.toThrow('Seitenleiste');
		expect(rufe).toHaveLength(0);
		expect(await zeile('styr')).toBeUndefined();
	});
});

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
	it.each([{}, { app: 'vink', gegenseitig: true }, { app: 'styr', gegenseitig: false }, { app: 'styr', gegenseitig: true, instanz_id: 'anderes' }])('HTTP 200 allein bestätigt den Rückweg nicht (%j)', async (antwort) => {
		welt({ styr: { verbund: () => [200, antwort] } });
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		expect(await anmelden_bei('styr')).toMatchObject({ gegenseitig: false });
		expect(await zeile('styr')).toMatchObject({ gegenseitig: false, schluessel: STYR_KEY });
		expect(await fuer_styr()).toEqual([]);
		welt({ styr: { verbund: ja } });
		await verbund_nachholen();
		expect(await zeile('styr')).toMatchObject({ gegenseitig: true });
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
		expect(r.daten).not.toHaveProperty('grund');
		expect((await zeile('styr'))!.schluessel).toBe(EIGENER);
		expect(rufe.find((x) => x.method === 'POST')!.body).toMatchObject({ url: 'http://pleje:3000', brauche_schluessel: true });
	});
	it.each([undefined, '', '  ', 'mit Leerzeichen', STYR_KEY])('die Vermittlung braucht einen eigenen verwendbaren Schlüssel (%#)', async (schluessel) => {
		welt({ styr: { verbund: () => [200, { app: 'styr', gegenseitig: true, schluessel }] } });
		const r = await melden({ app: 'styr', url: STYR, schluessel: STYR_KEY, leihweise: true });
		// Home Assistant zeigt den Grund an, es selbst sieht nur Pleje.
		expect(r.daten).toMatchObject({ gegenseitig: false, grund: 'Styr hat Pleje keinen eigenen Schlüssel gegeben.' });
		expect(await zeile('styr')).toMatchObject({ schluessel: STYR_KEY, geliehen: true, gegenseitig: false });
		expect(await fuer_styr()).toEqual([]);
	});
	it('ein erneuter Versuch im Blatt tauscht den von HA geliehenen Schlüssel noch ein', async () => {
		welt();
		const vermittler = await schluessel_anlegen({ name: 'Home Assistant' });
		await melden({ app: 'styr', url: STYR, schluessel: STYR_KEY, leihweise: true }, vermittler.klartext);
		const { rufe } = welt({ styr: { verbund: ja } });
		await styr.verbinden({ url: STYR, schluessel: null });
		expect(await anmelden_bei('styr')).toEqual({ gegenseitig: true });
		expect(rufe.find((r) => r.method === 'POST')!.body.brauche_schluessel).toBe(true);
		expect(await zeile('styr')).toMatchObject({ schluessel: EIGENER, geliehen: false, gegenseitig: true, ueberId: vermittler.id });
	});
	it('scheitert das Vermitteln, bleibt der eigene Schlüssel statt des geliehenen', async () => {
		const VON_HA = 'styr_' + 'h'.repeat(32);
		const nein = (): [number, object] => [422, { fehler: 'Unter dieser Adresse antwortet kein Pleje.' }];
		const vermitteln = () => melden({ app: 'styr', url: STYR, schluessel: VON_HA, leihweise: true });
		const { styr_keys } = welt({ styr: { verbund: nein } });
		styr_keys.add(VON_HA);
		// Erst einseitig verbunden, dann beidseitig: Beide Male kommt Styr beim Vermitteln nicht zurück.
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		expect((await vermitteln()).daten.gegenseitig).toBe(false);
		expect(await zeile('styr')).toMatchObject({ schluessel: STYR_KEY, geliehen: false, gegenseitig: false });
		await db.update(zugang).set({ gegenseitig: true });
		expect((await vermitteln()).daten.gegenseitig).toBe(false);
		expect(await zeile('styr')).toMatchObject({ schluessel: STYR_KEY, geliehen: false, gegenseitig: true });
		// Gilt der eigene nicht mehr, ist der geliehene besser als keiner.
		styr_keys.delete(STYR_KEY);
		expect((await vermitteln()).daten.gegenseitig).toBe(false);
		expect(await zeile('styr')).toMatchObject({ schluessel: VON_HA, geliehen: true });
	});
	it('kam beim Vermitteln ein anderes Styr dran, kommt das alte danach nicht zurück', async () => {
		welt();
		await db.insert(zugang).values({ dienst: 'styr', url: 'http://alt.test', schluessel: 'alt', instanzId: 'anderes' });
		expect((await melden({ app: 'styr', url: STYR, schluessel: STYR_KEY, leihweise: true, ersetzen: true })).daten.gegenseitig).toBe(false);
		expect(await zeile('styr')).toMatchObject({ url: STYR, schluessel: STYR_KEY, geliehen: true });
	});
	it('Styr steht nur in der Umgebung, Home Assistant kennt es unter einer anderen Adresse: Es ist dasselbe', async () => {
		umgebung.styr = { url: 'http://styr.innen:3000', schluessel: STYR_KEY };
		welt({ styr: { verbund: ja, auch: 'http://styr.innen:3000' } });
		const r = await melden({ app: 'styr', url: STYR, schluessel: STYR_KEY, leihweise: true });
		expect([r.status, r.daten.gegenseitig]).toEqual([200, true]);
		expect(await zeile('styr')).toMatchObject({ url: STYR, schluessel: EIGENER, gegenseitig: true });
	});
	it('scheitert dann das Vermitteln, gilt wieder die Umgebung', async () => {
		umgebung.styr = { url: 'http://styr.innen:3000', schluessel: STYR_KEY };
		welt({ styr: { auch: 'http://styr.innen:3000' } });
		expect((await melden({ app: 'styr', url: STYR, schluessel: STYR_KEY, leihweise: true })).daten.gegenseitig).toBe(false);
		expect(await zeile('styr')).toBeUndefined();
		expect(await styr.lesen()).toEqual(umgebung.styr);
	});
	it('meldet sich Home Assistant unter einer neuen Adresse, fragt Pleje mit dem alten Token nirgends nach', async () => {
		const { rufe } = welt();
		await db.insert(zugang).values({ dienst: 'ha', url: 'http://ha.alt:8123', schluessel: 'alter Token' });
		expect((await melden({ app: 'home_assistant', url: HA, schluessel: TOKEN })).status).toBe(409);
		expect(rufe.map((r) => r.auth)).toEqual([`Bearer ${TOKEN}`]);
	});
	it('steht in der Umgebung ein anderes Styr oder antwortet es nicht, bleibt es beim Konflikt', async () => {
		umgebung.styr = { url: 'http://styr.innen:3000', schluessel: STYR_KEY };
		const { aus } = welt({ styr: { verbund: ja, auch: 'http://styr.innen:3000', auch_instanz: 'anderes' } });
		expect((await melden({ app: 'styr', url: STYR, schluessel: STYR_KEY, leihweise: true })).status).toBe(409);
		aus.add('http://styr.innen:3000');
		expect((await melden({ app: 'styr', url: STYR, schluessel: STYR_KEY, leihweise: true })).status).toBe(409);
		expect(await zeile('styr')).toBeUndefined();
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
		const r = await melden({ app: 'home_assistant', url: `${HA}/`, schluessel: TOKEN });
		expect(r.status).toBe(200);
		expect(r.daten).toMatchObject({ app: 'pleje', gegenseitig: true });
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
	it('ersetzt ein anderes Styr das eingetragene, endet der Schlüssel des alten, nicht der des neuen', async () => {
		const { rufe } = welt({ styr: { verbund: ja, auch: 'http://styr2.test:3000', auch_instanz: 'styr-2' } });
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		await anmelden_bei('styr');
		const seiner = rufe.find((r) => r.url.endsWith('/verbund'))!.body.schluessel;
		const neu = (await schluessel_anlegen({ name: 'Styr', fuer: 'styr' })).klartext;
		expect((await melden({ app: 'styr', url: 'http://styr2.test:3000', schluessel: STYR_KEY, ersetzen: true }, neu)).status).toBe(200);
		expect([(await rufen('GET', '/api/v1/info', { token: seiner })).status, (await rufen('GET', '/api/v1/info', { token: neu })).status]).toEqual([401, 200]);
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
		expect(g.daten).toMatchObject({ home_assistant: { stand: 'verbunden', url: HA, fest: false }, styr: { stand: 'aus', url: null } });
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

describe('Wie Styr die Verbindung sieht', () => {
	const verbunden = async (sicht?: string) => {
		const w = welt({ styr: { verbund: ja, sicht } });
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		await anmelden_bei('styr');
		w.rufe.length = 0;
		return w;
	};
	it.each([['verbunden', true], ['aus', false], ['fehler', false], [undefined, true]])('sagt Styr „%s“, steht in den Einstellungen gegenseitig: %s', async (sicht, gegenseitig) => {
		await verbunden(sicht);
		expect(await einstellungen_laden({ locals: {}, url: new URL(PLEJE) } as never)).toMatchObject({ styr: { stand: 'verbunden', gegenseitig } });
		expect(await zeile('styr')).toMatchObject({ gegenseitig: true });
	});
	it('wer Styr wieder startet oder dort verbindet und neu lädt, sieht es gleich. Nur was geht, merkt sich Pleje einen Moment', async () => {
		const o: NonNullable<Parameters<typeof welt>[0]>['styr'] = { verbund: ja, sicht: 'aus' };
		const { aus, rufe } = welt({ styr: o });
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		await anmelden_bei('styr');
		const steht = async () => (({ stand, gegenseitig }) => ({ stand, gegenseitig }))(((await einstellungen_laden({ locals: {}, url: new URL(PLEJE) } as never)) as { styr: { stand: string; gegenseitig: boolean } }).styr);
		vergessen('styr:');
		aus.add(STYR);
		expect(await steht()).toEqual({ stand: 'fehler', gegenseitig: true });
		aus.delete(STYR);
		expect(await steht()).toEqual({ stand: 'verbunden', gegenseitig: false });
		o.sicht = 'verbunden';
		expect(await steht()).toEqual({ stand: 'verbunden', gegenseitig: true });
		rufe.length = 0;
		await steht();
		expect(rufe.filter((r) => r.url.startsWith(STYR))).toEqual([]);
	});
	it('die Schnittstelle fragt dafür nirgends weiter, sonst fragten sich beide im Kreis', async () => {
		const { rufe } = await verbunden('aus');
		const { klartext } = await schluessel_anlegen({ name: 'Styr' });
		expect((await rufen('GET', '/api/v1/verbund', { token: klartext })).daten.styr).toMatchObject({ stand: 'verbunden', gegenseitig: true });
		expect(rufe.filter((r) => r.url.endsWith('/api/v1/verbund'))).toEqual([]);
	});
	it('erreicht Styr Pleje nach einem Umzug nicht mehr, meldet sich Pleje mit der neuen Adresse an', async () => {
		const { rufe } = await verbunden('fehler');
		direkte_origin_setzen('https://pleje.neu.example.net');
		await verbund_nachholen();
		expect(rufe.find((r) => r.method === 'POST')!.body).toMatchObject({ app: 'pleje', url: 'https://pleje.neu.example.net' });
		expect(await zeile('styr')).toMatchObject({ gegenseitig: true });
	});
	it('auch bei Vink', async () => {
		const { rufe } = welt({ vink: { sicht: 'fehler' } });
		await vink.verbinden({ url: VINK, schluessel: VINK_KEY });
		await anmelden_bei('vink');
		rufe.length = 0;
		direkte_origin_setzen('https://pleje.neu.example.net');
		await verbund_nachholen();
		expect(rufe.find((r) => r.method === 'POST')!.body).toMatchObject({ app: 'pleje', url: 'https://pleje.neu.example.net' });
	});
	it('meldet sich dasselbe Styr, während jemand hier „Verbinden“ tippt, ist das kein Konflikt, und sein neuer Schlüssel gilt', async () => {
		const o: NonNullable<Parameters<typeof welt>[0]>['styr'] = { verbund: ja };
		const { styr_keys } = welt({ styr: o });
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		await anmelden_bei('styr');
		styr_keys.add('styr_neu').add(EIGENER);
		const { klartext } = await schluessel_anlegen({ name: 'Styr', fuer: 'styr' });
		o.bei_info = () => rufen('POST', '/api/v1/verbund', { token: klartext, body: { app: 'styr', url: STYR, schluessel: 'styr_neu' } });
		await styr.verbinden({ url: STYR, schluessel: null });
		expect(await styr.lesen()).toEqual({ url: STYR, schluessel: 'styr_neu' });
		// Steht dort inzwischen ein anderes, bleibt es beim Nein.
		o.bei_info = () => db.update(zugang).set({ url: 'http://anderes.test', schluessel: 'x', instanzId: 'styr-2' });
		await expect(styr.verbinden({ url: STYR, schluessel: null })).rejects.toMatchObject({ status: 409 });
	});
	it.each(['aus', 'verbunden', undefined])('sagt Styr „%s“, bleibt es dabei', async (sicht) => {
		const { rufe } = await verbunden(sicht);
		await verbund_nachholen();
		expect(rufe.filter((r) => r.method !== 'GET')).toEqual([]);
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
	it('meldet sich ein anderes Styr ab, das Pleje nie angenommen hat, bleibt die Verbindung', async () => {
		const { rufe } = welt({ styr: { verbund: ja } });
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		await anmelden_bei('styr');
		const { klartext } = await schluessel_anlegen({ name: 'Zweites Styr' });
		const abmelden = (instanz: string) => rufen('DELETE', '/api/v1/verbund/styr', { token: klartext, kopf: { 'x-instanz': instanz } });
		await abmelden('styr-2');
		expect(rufe.some((r) => r.method === 'DELETE')).toBe(false);
		expect(await zeile('styr')).toMatchObject({ url: STYR, gegenseitig: true });
		expect(await fuer_styr()).toHaveLength(1);
		await abmelden('styr-1');
		expect(await styr.bereit()).toBe(false);
		// Auch Pleje sagt dazu, wer sich abmeldet.
		expect(rufe.at(-1)).toMatchObject({ method: 'DELETE', instanz: (await rufen('GET', '/api/v1/info', { token: klartext })).daten.instanz_id });
	});
	it('ein anderes Styr eingetragen: Was das alte bekommen hat, gilt nicht mehr, auch wenn der Rückweg fehlt', async () => {
		const alt = welt({ styr: { verbund: ja } });
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		await anmelden_bei('styr');
		const seiner = alt.rufe.find((r) => r.url.endsWith('/verbund'))!.body.schluessel;
		welt({ styr: { auch: 'http://styr2.test:3000', auch_instanz: 'styr-2' } });
		await styr.verbinden({ url: 'http://styr2.test:3000', schluessel: STYR_KEY });
		expect((await rufen('GET', '/api/v1/heute', { token: seiner })).status).toBe(401);
		expect(await zeile('styr')).toMatchObject({ url: 'http://styr2.test:3000', gegenseitig: false });
	});
	it('dasselbe Styr nach einem Umzug behält seinen Schlüssel', async () => {
		const alt = welt({ styr: { verbund: ja } });
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		await anmelden_bei('styr');
		const seiner = alt.rufe.find((r) => r.url.endsWith('/verbund'))!.body.schluessel;
		welt({ styr: { auch: 'http://styr.neu:3000' } });
		await styr.verbinden({ url: 'http://styr.neu:3000', schluessel: STYR_KEY });
		expect((await rufen('GET', '/api/v1/info', { token: seiner })).status).toBe(200);
	});
	it('ist Styr gerade aus, sagt Pleje, dass es dort noch steht', async () => {
		const { aus } = welt({ styr: { verbund: ja } });
		const weg = async () => (await einstellungen.styr_trennen({ request: new Request(PLEJE, { method: 'POST' }), locals: {}, url: new URL(PLEJE) } as never)) as { ok: boolean; grund: string | null };
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		await anmelden_bei('styr');
		expect(await weg()).toEqual({ ok: true, grund: null });
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		aus.add(STYR);
		expect((await weg()).grund).toContain('Trenne dort auch');
		expect(await styr.bereit()).toBe(false);
	});
	it.each([
		['ein Proxy leitet um', [301, {}]],
		['der Proxy findet Styr nicht', [404, { fehler: '404' }]],
		['es antwortet eine Anmeldeseite', [200, {}]],
		['davor steht ein Kennwort', [401, {}]]
	] as [string, [number, object]][])('auch wenn etwas antwortet, zählt nur eine Bestätigung: %s', async (_, statt_trennen) => {
		welt({ styr: { verbund: ja, statt_trennen } });
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		await anmelden_bei('styr');
		expect(await trennen('styr')).toBe(false);
		expect(await styr.bereit()).toBe(false);
	});
	it.each([
		['dort ist schon getrennt', 401, undefined, true],
		['der Schlüssel durfte nur lesen, und Styr kannte Pleje nie', 403, 'aus', true],
		['der Schlüssel durfte nur lesen, und Styr sagt nicht, ob es Pleje kennt', 403, undefined, true],
		['der Schlüssel durfte nur lesen, und in Styr steht Pleje von Hand', 403, 'verbunden', false],
		['ebenso, und Styr kommt damit gerade nicht herein', 403, 'fehler', false]
	])('ein Nein von Styr selbst genügt, solange Pleje dort nicht mehr steht: %s', async (_, status, sicht, weiss_es) => {
		welt({ styr: { verbund: ja, sicht, statt_trennen: [status, { fehler: 'Dieser Schlüssel gilt nicht (mehr).' }] } });
		await styr.verbinden({ url: STYR, schluessel: STYR_KEY });
		await anmelden_bei('styr');
		expect(await trennen('styr')).toBe(weiss_es);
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
