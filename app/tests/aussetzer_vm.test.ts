/** Dasselbe mit VictoriaMetrics (erkennen.ts › erkennen). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

let reihe: [number, number][] = [];
/** Der Stand am Ende eines Tages, wie VictoriaMetrics ihn gerade nennt. */
let tagesende: number | null = null;
vi.mock('../src/lib/server/vm.ts', () => ({
	vm_bereit: () => true,
	vmalert_bereit: () => false,
	reihe: async (o: string) => `{entity_id="${o}"}`,
	vm_verlauf: async () => reihe,
	vm_wert: async () => null,
	zaehler_am: async () => tagesende,
	stumme_geraete: async () => new Map()
}));

import { db } from '#lib/server/db';
import { aufgabe, erledigt, geraet, material, zugang } from '#lib/server/db/schema';
import { vergessen } from '#lib/server/abruf';
import { erkennen } from '#lib/server/erkennen';
import { aufgaben_mit_stand } from '#lib/server/pflege';
import { staende_nachziehen } from '#lib/server/staende';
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
it('auch bei einem Zähler, der nur bis 14 geht: Der Aussetzer ist kein Entkalken, das Entkalken schon', async () => {
	await db.update(aufgabe).set({ vorwarnung: null });
	reihe = stunden(14, 13, 0, 13, 12);
	await erkennen();
	expect(await stand()).toEqual({ eintraege: 0, tabs: 10 });
	reihe = stunden(14, 13, 0, 13, 4, 2, 0, 14, 13);
	await erkennen();
	expect(await stand()).toEqual({ eintraege: 1, tabs: 9 });
});
it('Läufe am Tag des Anlegens: Steht der Zähler kurz auf 0, ist nicht auf einmal alles überfällig', async () => {
	const w = welt({ states: { 'sensor.zyklen': '531' } });
	const [{ geraetId }] = await db.select().from(aufgabe);
	const a = await aufgabe_neu(geraetId, { titel: 'Sieb', art: 'laeufe', intervallWert: null, intervallEinheit: null, entity: 'sensor.zyklen', schwelle: 30, zaehlerBasis: 531 });
	vergessen('');
	tagesende = 531;
	await staende_nachziehen();
	[w.states['sensor.zyklen'], tagesende] = ['0', 0];
	vergessen('');
	const sieb = (await aufgaben_mit_stand()).find((x) => x.id === a.id)!;
	tagesende = null;
	expect(sieb.faellig.rechts).toBe('noch 30\u00a0Läufe');
});
it('ein echtes Entkalken steht nach drei Läufen einmal da', async () => {
	reihe = stunden(5, 3, 200, 199);
	for (let i = 0; i < 3; i++) await erkennen();
	expect(await stand()).toEqual({ eintraege: 1, tabs: 9 });
});
