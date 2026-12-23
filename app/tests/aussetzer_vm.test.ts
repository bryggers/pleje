/** Dasselbe mit VictoriaMetrics (erkennen.ts › erkennen). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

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
import { erledigt, geraet, material, zugang } from '#lib/server/db/schema';
import { erkennen } from '#lib/server/erkennen';
import { aufgabe_neu, geraet_neu, leeren } from './hilfe';
import { HA, TOKEN, welt } from './falsche_welt';

const jetzt = Math.floor(Date.now() / 1000);
const stunden = (...werte: number[]) => werte.map((w, i): [number, number] => [jetzt - (werte.length - 1 - i) * 3600, w]);
beforeEach(async () => {
	await leeren();
	await db.insert(zugang).values({ dienst: 'ha', url: HA, schluessel: TOKEN });
	vi.spyOn(console, 'log').mockImplementation(() => {});
	welt();
	const [m] = await db.insert(material).values({ name: 'Tabs', bestand: 10 }).returning();
	await aufgabe_neu((await geraet_neu()).id, { titel: 'Entkalken', art: 'zaehler', intervallWert: null, intervallEinheit: null, entity: 'sensor.kaffee', schwelle: 0, vorwarnung: 20, richtung: 'ab', materialId: m.id, materialMenge: 1 });
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});
const stand = async () => ({ eintraege: (await db.select().from(erledigt)).length, tabs: (await db.select().from(material))[0].bestand });

it('der Zähler steht kurz auf 0 und kommt zurück: kein Entkalken', async () => {
	reihe = stunden(152, 151, 0, 150, 149);
	await erkennen();
	expect(await stand()).toEqual({ eintraege: 0, tabs: 10 });
});
it('an einem entfernten Gerät wird nichts mehr eingetragen', async () => {
	await db.update(geraet).set({ aktiv: false });
	reihe = stunden(4, 3, 200, 199);
	await erkennen();
	expect(await stand()).toEqual({ eintraege: 0, tabs: 10 });
});
it('ein echtes Entkalken steht nach drei Läufen einmal da', async () => {
	reihe = stunden(5, 3, 200, 199);
	for (let i = 0; i < 3; i++) await erkennen();
	expect(await stand()).toEqual({ eintraege: 1, tabs: 9 });
});
