/** `/api/v1/` mit Unsinn im Körper: Nichts darf 500 geben. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '#lib/server/db';
import { bestellung, erledigt, material, zugang } from '#lib/server/db/schema';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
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

const UNSINN: unknown[] = [null, true, false, 0, -1, 1.5, 1e9, 1e21, 2147483648, '', ' ', 'abc', 'null', '0', '-1', '1e3', '\u0000', 'a\u0000b', '\ud800', '💥'.repeat(300), 'x'.repeat(100_000), "'; drop table aufgabe; --", [], [1], ['2026-12-01'], {}, { a: 1 }, { toString: 1 }, '__proto__', 'toString', '0000-01-01', '0026-12-20', '9999-12-31', '2026-02-30', '2026-13-01', '2026-12-1', '+010000-01-01'];

describe('Unsinn im Körper', () => {
	const felder: [string, string, () => string, string[]][] = [
		['POST', 'erledigen', () => `/api/v1/aufgaben/${ids.aufgabe}/erledigen`, ['am', 'notiz', 'kosten', 'ausbuchen']],
		['POST', 'verschieben', () => `/api/v1/aufgaben/${ids.aufgabe}/verschieben`, ['bis']],
		['POST', 'gewechselt', () => '/api/v1/batterien/gewechselt', ['id', 'am']],
		['PATCH', 'bestand', () => `/api/v1/material/${ids.material}`, ['bestand']],
		['POST', 'bestellen', () => `/api/v1/material/${ids.material}/bestellen`, ['menge']],
		['POST', 'verbund', () => '/api/v1/verbund', ['app', 'url', 'schluessel', 'link', 'deine_url', 'leihweise', 'brauche_schluessel', 'melden', 'ersetzen']]
	];
	const gut: Record<string, object> = { gewechselt: { id: 'd1' }, verbund: { app: 'styr', url: STYR, schluessel: STYR_KEY }, verschieben: { bis: plus(heute(), 3, 'tage') } };
	it.each(felder)('%s %s: jedes Feld mit jedem Unsinn', async (methode, name, weg, namen) => {
		const fehler: string[] = [];
		for (const feld of namen) {
			for (const u of UNSINN) {
				const r = await rufen(methode, weg(), { token, body: { ...gut[name], [feld]: u } });
				if (r.status >= 500) fehler.push(`${feld}=${JSON.stringify(u).slice(0, 40)} → ${r.status}`);
			}
		}
		expect(fehler).toEqual([]);
	});
	it('kein JSON, ein nacktes null, eine Liste, ein Text', async () => {
		const fehler: string[] = [];
		for (const [methode, , weg] of felder) {
			for (const body of [null, [], 'x', 7, true]) {
				const r = await rufen(methode, weg(), { token, body });
				if (r.status !== 400) fehler.push(`${methode} ${weg()} ${JSON.stringify(body)} → ${r.status}`);
			}
		}
		expect(fehler).toEqual([]);
	});
});
