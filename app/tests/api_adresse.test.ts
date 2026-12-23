/** `/api/v1/` mit Unsinn in der Adresse, falschen Antworten der Gegenseite und falschen Schlüsseln. */
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '#lib/server/db';
import { bestellung, erledigt, material, zugang } from '#lib/server/db/schema';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { geraet_sichern_aktion } from '#lib/server/bearbeiten';
import { plus, heute } from '#lib/faellig';
import { aufgabe_neu, geraet_neu, leeren, rufen } from './hilfe';
import { HA, STYR, STYR_KEY, TOKEN, welt } from './falsche_welt';

let token: string;
let ids: { aufgabe: number; material: number; bestellung: number };
const tuer = { entity_id: 'sensor.tuer_battery_plus', state: '5', last_changed: '2026-12-01T10:00:00Z', attributes: { device_id: 'd1', device_name: 'Haustür', battery_type: 'AAA', battery_quantity: 2 } };
beforeEach(async () => {
	await leeren();
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	vi.spyOn(console, 'error').mockImplementation(() => {});
	welt({ mehr: [tuer], styr: {} });
	await db.insert(zugang).values([{ dienst: 'ha', url: HA, schluessel: TOKEN }, { dienst: 'styr', url: STYR, schluessel: STYR_KEY }]);
	token = (await schluessel_anlegen({ name: 'Probe' })).klartext;
	const g = await geraet_neu();
	const [m] = await db.insert(material).values({ name: 'Filter', bestand: 5 }).returning();
	const a = await aufgabe_neu(g.id, { materialId: m.id, materialMenge: 1 });
	await aufgabe_neu(g.id, { titel: 'Hahn', art: 'saison', intervallWert: null, intervallEinheit: null, monate: [4, 10] });
	const [b] = await db.insert(bestellung).values({ materialId: m.id, menge: 1, bestelltAm: heute() }).returning();
	await db.insert(erledigt).values({ aufgabeId: a.id, am: plus(heute(), -3, 'tage') });
	ids = { aufgabe: a.id, material: m.id, bestellung: b.id };
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('Unsinn in der Adresse', () => {
	it('ein Zeitraum bis zum Dezember 9999 endet, statt den ganzen Server anzuhalten', async () => {
		// In einem eigenen Prozess mit Frist: Die Schleife läuft synchron, eine Testfrist griffe nicht.
		const jahr = fileURLToPath(new URL('../src/lib/jahr.ts', import.meta.url));
		const code = `const { termine } = await import(${JSON.stringify(jahr)});
			const a = { id: 1, titel: 'Hahn', art: 'saison', geraet: { id: 1, name: 'G', art: 'x' }, faellig: { faellig_am: '2027-04-01', rechts: '' }, felder: { monate: [4, 10] } };
			console.log(termine(a, new Map([[1, a]]), '2026-12-23', '9999-12-31').length);`;
		const r = await new Promise<string>((f) => execFile(process.execPath, ['--experimental-strip-types', '--no-warnings', '--input-type=module', '-e', code], { timeout: 4000, killSignal: 'SIGKILL' }, (e, aus) => f(e?.killed ? 'nach 4 Sekunden abgebrochen' : aus.trim())));
		expect(r).toMatch(/^\d+$/);
	});
	it('Kennungen', async () => {
		const wege: [string, string][] = [['GET', 'aufgaben/#'], ['POST', 'aufgaben/#/erledigen'], ['POST', 'aufgaben/#/auslassen'], ['POST', 'aufgaben/#/verschieben'], ['DELETE', 'erledigt/#'], ['DELETE', 'batteriewechsel/#'], ['PATCH', 'material/#'], ['POST', 'material/#/bestellen'], ['POST', 'bestellungen/#/angekommen'], ['DELETE', 'verbund/#']];
		const fehler: string[] = [];
		for (const [m, w] of wege) {
			for (const id of ['0', '-1', '1.5', 'abc', '99999999', '999999999', '2147483648', '99999999999999999999', '1e3', '%00', '__proto__', 'constructor', '%F0%9F%92%A5']) {
				const r = await rufen(m, `/api/v1/${w.replace('#', id)}`, { token, body: m === 'GET' || m === 'DELETE' ? undefined : { bis: null, bestand: 1 } });
				if (r.status >= 500 || r.status < 400) fehler.push(`${m} ${w} ${id} → ${r.status}`);
			}
		}
		expect(fehler).toEqual([]);
	});
	it('Tage und Zeiträume', async () => {
		const tage = ['0000-01-01', '0001-01-01', '0026-12-20', '9998-12-31', '2026-02-30', 'abc', '%00', '-1', '+010000-01-01', ''];
		const fehler: string[] = [];
		for (const von of tage) for (const bis of [...tage, null]) {
			const r = await rufen('GET', `/api/v1/kalender?von=${von}${bis === null ? '' : `&bis=${bis}`}`, { token });
			if (r.status >= 500) fehler.push(`von=${von} bis=${bis} → ${r.status}`);
		}
		for (const t of ['0', '-1', '1.5', '3651', '1e3', '99999999999999999999', 'x', '', '%00']) {
			const r = await rufen('GET', `/api/v1/erledigt?tage=${t}`, { token });
			if (r.status !== 400) fehler.push(`tage=${t} → ${r.status}`);
		}
		expect(fehler).toEqual([]);
	});
	it('ein Stand, den es nicht gibt, ist ein Fehler, auch „toString“', async () => {
		const angenommen: string[] = [];
		for (const s of ['bald,quatsch', 'toString', 'constructor', '__proto__', 'hasOwnProperty']) if ((await rufen('GET', `/api/v1/aufgaben?stand=${s}`, { token })).status !== 400) angenommen.push(s);
		expect(angenommen).toEqual([]);
	});
	it('ebenso das Symbol eines Geräts', async () => {
		const f = new FormData();
		f.set('name', 'X');
		f.set('art', 'toString');
		expect(await geraet_sichern_aktion({ request: { formData: async () => f } } as never)).toMatchObject({ status: 400 });
	});
});

describe('Die Gegenseite antwortet falsch', () => {
	it('Styr nimmt den Eintrag nicht an: 409 mit Grund, nicht 500', async () => {
		const echt = globalThis.fetch;
		vi.stubGlobal('fetch', async (ziel: string, init: RequestInit = {}) => (String(ziel).endsWith('/api/v1/liste') && init.method === 'POST' ? new Response('{"fehler":"nein"}', { status: 500 }) : echt(ziel, init)));
		const r = await rufen('POST', '/api/v1/batterien/auf-die-liste', { token });
		expect([r.status, r.daten.fehler]).toEqual([409, expect.stringContaining('Styr')]);
	});
	it('Home Assistant und Styr antworten mit Unsinn: jede Abfrage geht trotzdem', async () => {
		const fehler: string[] = [];
		for (const text of ['null', '[]', '{}', '"x"', '<html>', '', '[null]', '[{}]', '{"bestand":null,"offen":null}', '[{"entity_id":"sensor.a_battery_plus"}]']) {
			vi.stubGlobal('fetch', async () => new Response(text, { status: 200, headers: { 'content-type': 'application/json' } }));
			const { vergessen } = await import('#lib/server/abruf');
			vergessen('');
			for (const w of ['heute', 'aufgaben', 'batterien', 'material', 'geraete', 'verbund', 'info', 'kalender', 'erledigt']) {
				const r = await rufen('GET', `/api/v1/${w}`, { token });
				if (r.status !== 200) fehler.push(`${text}: ${w} → ${r.status}`);
			}
		}
		expect(fehler).toEqual([]);
	});
});

describe('Wer darf was', () => {
	it('ohne, mit falschem und mit Lese-Schlüssel', async () => {
		const lesen = (await schluessel_anlegen({ name: 'Lesen', bereich: 'lesen' })).klartext;
		const wege = ['heute', 'aufgaben', 'batterien', 'material', 'geraete', 'verbund', 'info', 'kalender', 'erledigt', 'ereignisse', `aufgaben/${ids.aufgabe}`];
		for (const w of wege) {
			expect((await rufen('GET', `/api/v1/${w}`)).status, w).toBe(401);
			expect((await rufen('GET', `/api/v1/${w}`, { token: `pleje_${'x'.repeat(32)}` })).status, w).toBe(401);
			// `Bearer` ohne gültige Form darf nicht in die Sitzungsprüfung durchfallen.
			expect((await rufen('GET', `/api/v1/${w}`, { kopf: { authorization: 'Bearer' } })).status, w).toBe(401);
		}
		for (const [m, w] of [['POST', `aufgaben/${ids.aufgabe}/erledigen`], ['PATCH', `material/${ids.material}`], ['DELETE', 'erledigt/1'], ['PUT', 'aufgaben'], ['OPTIONS', 'aufgaben']]) {
			expect((await rufen(m, `/api/v1/${w}`, { token: lesen, body: m === 'DELETE' || m === 'OPTIONS' ? undefined : {} })).status, `${m} ${w}`).toBe(403);
		}
		for (const p of ['/faellig', '/einstellungen', '/%61pi/v1/heute', '/api', '/apix/v1/heute', '//api/v1/heute', '/anmelden/%2e%2e%2ffaellig', '/geraete/1', '/foto/1', '/benutzerbild/x']) {
			const r = await rufen('GET', p, { token });
			expect([p, r.status === 303 || r.status === 401 || p.startsWith('/anmelden')]).toEqual([p, true]);
		}
	});
});
