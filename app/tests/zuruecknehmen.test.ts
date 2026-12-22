/** Was zurückgenommen ist, kommt nicht wieder: Erkanntes mit VictoriaMetrics und Batteriewechsel aus Home Assistant. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let reihe: [number, number][] = [];
vi.mock('../src/lib/server/vm.ts', () => ({
	vm_bereit: () => true,
	vmalert_bereit: () => false,
	reihe: async (o: string) => `{entity_id="${o}"}`,
	vm_verlauf: async () => reihe,
	vm_wert: async () => null,
	zaehler_am: async () => null,
	stumme_geraete: async () => new Map()
}));

import { db } from '#lib/server/db';
import { batteriewechsel, erledigt, material, zugang } from '#lib/server/db/schema';
import { vergessen } from '#lib/server/abruf';
import { einstellung_setzen } from '#lib/server/einstellung';
import { erkennen } from '#lib/server/erkennen';
import { batterien_uebernehmen, batteriewechsel_loeschen, erledigt_loeschen } from '#lib/server/pflege';
import { heute, plus } from '#lib/faellig';
import { aufgabe_neu, geraet_neu, leeren } from './hilfe';
import { HA, TOKEN, welt } from './falsche_welt';

beforeEach(async () => {
	await leeren();
	await db.insert(zugang).values({ dienst: 'ha', url: HA, schluessel: TOKEN });
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

it('ein erkanntes Entkalken: Der stündliche Lauf trägt es nicht wieder ein und zieht kein Material ab', async () => {
	welt({ states: { 'sensor.kaffee': '200' } });
	const [m] = await db.insert(material).values({ name: 'Entkalker', bestand: 5 }).returning();
	await aufgabe_neu((await geraet_neu()).id, { art: 'zaehler', entity: 'sensor.kaffee', schwelle: 0, vorwarnung: 20, richtung: 'ab', materialId: m.id, materialMenge: 1 });
	const jetzt = Date.now() / 1000;
	reihe = [[jetzt - 7200, 3], [jetzt - 3600, 200], [jetzt, 200]];
	const bestand = async () => (await db.select().from(material))[0].bestand;
	expect([await erkennen(), await bestand()]).toEqual([1, 4]);
	await erledigt_loeschen((await db.select().from(erledigt))[0].id);
	expect([await erkennen(), await bestand()]).toEqual([0, 5]);
});

describe('Batteriewechsel aus Home Assistant', () => {
	const am = plus(heute(), -1, 'tage');
	const mehr = [{ entity_id: 'sensor.tuer_battery_plus', state: '100', attributes: { device_id: 'd1', device_name: 'Tür', battery_type: 'CR2032', battery_quantity: 1, battery_last_replaced: `${am}T10:00:00Z` }, last_changed: `${am}T10:00:00Z` }];
	const geschrieben = (w: ReturnType<typeof welt>) => w.rufe.filter((r) => r.method === 'POST').map((r) => r.body.datetime_replaced);
	const sichtbar = async () => (await db.select().from(batteriewechsel)).filter((b) => !b.verworfen).map((b) => b.am);
	async function uebernommen() {
		const w = welt({ mehr });
		await db.insert(batteriewechsel).values({ haGeraetId: 'd1', name: 'Tür', am: '2025-01-01' });
		await batterien_uebernehmen();
		return { w, id: (await db.select().from(batteriewechsel)).find((x) => x.quelle === 'ha')!.id };
	}
	it('Zurückmelden ist aus: nichts nach Home Assistant, trotzdem weg', async () => {
		const { w, id } = await uebernommen();
		expect(await batteriewechsel_loeschen(id)).toBe(true);
		expect(geschrieben(w)).toEqual([]);
		vergessen('');
		expect([await batterien_uebernehmen(), await sichtbar()]).toEqual([0, ['2025-01-01']]);
		expect(await batteriewechsel_loeschen(id)).toBe(false);
	});
	it('Zurückmelden ist an: das alte Datum steht wieder in Battery Notes', async () => {
		await einstellung_setzen('batterien_melden', 'an');
		const { w, id } = await uebernommen();
		await batteriewechsel_loeschen(id);
		expect(geschrieben(w)).toEqual(['2025-01-01T12:00:00']);
		expect((await db.select().from(batteriewechsel)).length).toBe(1);
	});
	it('Home Assistant ist gerade weg: Der Wechsel kommt danach nicht wieder', async () => {
		await einstellung_setzen('batterien_melden', 'an');
		const { w, id } = await uebernommen();
		w.aus.add(HA);
		await batteriewechsel_loeschen(id);
		w.aus.clear();
		vergessen('');
		expect([await batterien_uebernehmen(), await sichtbar()]).toEqual([0, ['2025-01-01']]);
	});
});
