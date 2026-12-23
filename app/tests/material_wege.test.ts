/** Material über mehrere Wege zugleich, Verbrauch je Lauf, Rückgängig (lib/server/material.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { bestellung, material, zugang } from '#lib/server/db/schema';
import { vergessen } from '#lib/server/abruf';
import { angekommen, angekommen_zurueck_aktion, auffuellen, auffuellen_zurueck_aktion, bestand_setzen, bestellen, material_entfernen_aktion, material_neu_aktion, verbrauch_nachziehen } from '#lib/server/material';
import { geraet_entfernen_aktion } from '#lib/server/bearbeiten';
import { erledigen, erledigt_loeschen, material_mit_stand } from '#lib/server/pflege';
import { heute } from '#lib/faellig';
import { aufgabe_neu, geraet_neu, leeren } from './hilfe';
import { HA, TOKEN, welt } from './falsche_welt';

const ZYKLEN = 'sensor.spuelmaschine_zyklen';
const MINUTE = 60_000;
let w: ReturnType<typeof welt>;
let jetzt: number;
beforeEach(async () => {
	await leeren();
	await db.insert(zugang).values({ dienst: 'ha', url: HA, schluessel: TOKEN });
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	jetzt = Date.now();
	w = welt({ states: { [ZYKLEN]: '487' } });
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});
const setzen = (wert: string) => ((w.states[ZYKLEN] = wert), vergessen('ha:'));
const blick = (minuten = 5) => verbrauch_nachziehen(new Date((jetzt += minuten * MINUTE)));
const tabs = async (werte: Partial<typeof material.$inferInsert> = {}) => (await db.insert(material).values({ name: 'Spülmaschinentabs', bestand: 20, entity: ZYKLEN, erinnernAb: 5, ...werte }).returning())[0];
const bestand = async (id?: number) => (await db.select().from(material).where(id ? eq(material.id, id) : undefined))[0]?.bestand;
const senden = (aktion: (e: never) => Promise<unknown>, felder: Record<string, string>) => {
	const f = new FormData();
	for (const [k, v] of Object.entries(felder)) f.set(k, v);
	return aktion({ request: new Request('http://pleje.test/', { method: 'POST', body: f }), locals: {} } as never);
};
const abhaken = (aufgabe_id: number) => erledigen({ aufgabe_id, am: heute(), notiz: null, kosten_cent: null, benutzer_id: null, ausbuchen: true });

describe('Der Zähler fällt kurz und kommt zurück', () => {
	it('auf 0, dann schweigt die Maschine über Nacht, dann stimmt er wieder: ein Lauf, nicht der ganze Vorrat', async () => {
		await tabs();
		await blick();
		setzen('0');
		await blick();
		setzen('unavailable');
		await blick();
		setzen('488');
		await blick(10 * 60);
		expect(await bestand()).toBeGreaterThanOrEqual(19);
	});
});

describe('Rückgängig', () => {
	it('„Angekommen“ bei etwas Ungezähltem: danach wieder „nicht gezählt“, nicht „keins da“', async () => {
		const m = await tabs({ name: 'Filter', entity: null, bestand: null, erinnernAb: 1 });
		const id = await bestellen(m.id, 3, null);
		await angekommen(id);
		expect(await bestand()).toBe(3);
		// So sagt es die Oberfläche bei „Auffüllen“ schon (MaterialListe.svelte).
		await senden(angekommen_zurueck_aktion, { bestellung: String(id), ungezaehlt: '1' });
		expect(await bestand()).toBeNull();
	});
	it('dazwischen auf „nicht gezählt“ gestellt: dabei bleibt es', async () => {
		const m = await tabs({ entity: null, bestand: 4 });
		const r = await auffuellen(m.id, 60, null);
		await bestand_setzen(m.id, null);
		await senden(auffuellen_zurueck_aktion, { bestellung: String(r.bestellung_id), ungezaehlt: '' });
		expect(await bestand()).toBeNull();
	});
});

describe('Entferntes Gerät', () => {
	it('sein Material lässt sich entfernen', async () => {
		const g = await geraet_neu();
		const m = await tabs({ name: 'Filter G4', entity: null });
		await aufgabe_neu(g.id, { materialId: m.id, materialMenge: 1 });
		await senden(geraet_entfernen_aktion, { id: String(g.id) });
		// Das Blatt bietet „Material entfernen“ an, weil keine Aufgabe mehr dabeisteht.
		expect((await material_mit_stand())[0].aufgaben).toEqual([]);
		expect(await senden(material_entfernen_aktion, { id: String(m.id) })).toEqual({ ok: true });
	});
});

describe('mehrere Wege zugleich', () => {
	it('Lauf, Abhaken, Auffüllen und Rückgängig nebeneinander ergeben genau die Summe', async () => {
		const g = await geraet_neu();
		for (let runde = 0; runde < 8; runde++) {
			await db.delete(material);
			const m = await tabs({ bestand: 100 });
			const [a, b, c] = [await aufgabe_neu(g.id, { materialId: m.id, materialMenge: 2 }), await aufgabe_neu(g.id, { materialId: m.id, materialMenge: 3 }), await aufgabe_neu(g.id, { materialId: m.id, materialMenge: 5 })];
			setzen('487');
			await blick();
			const vorher = (await abhaken(c.id))!;
			setzen('490');
			await Promise.all([blick(), abhaken(a.id), abhaken(b.id), auffuellen(m.id, 60, null), erledigt_loeschen(vorher.id)]);
			expect(await bestand()).toBe(100 - 3 - 2 - 3 + 60);
		}
	});
	it('zwei Aufgaben um die letzte Packung: eine bekommt sie, nie unter null', async () => {
		const g = await geraet_neu();
		const m = await tabs({ bestand: 1, entity: null });
		const [a, b] = [await aufgabe_neu(g.id, { materialId: m.id, materialMenge: 1 }), await aufgabe_neu(g.id, { materialId: m.id, materialMenge: 1 })];
		const r = await Promise.all([abhaken(a.id), abhaken(b.id)]);
		expect(await bestand()).toBe(0);
		expect(r.map((x) => x!.material!.startsWith('Zu wenig')).sort()).toEqual([false, true]);
	});
	it('zweimal „Angekommen“ und zweimal „Rückgängig“ zählen je einmal', async () => {
		const m = await tabs({ entity: null, bestand: 2 });
		const id = await bestellen(m.id, 3, null);
		const r = await Promise.allSettled([angekommen(id), angekommen(id), angekommen(id)]);
		expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
		expect(await bestand()).toBe(5);
		await Promise.all([1, 2].map(() => senden(angekommen_zurueck_aktion, { bestellung: String(id) })));
		expect([await bestand(), (await db.select().from(bestellung))[0].angekommenAm]).toEqual([2, null]);
	});
	it('zwei Materialien am selben Zähler zählen beide', async () => {
		const [m, n] = [await tabs(), await tabs({ name: 'Klarspüler', bestand: 40 })];
		await blick();
		setzen('489');
		await blick();
		expect([await bestand(m.id), await bestand(n.id)]).toEqual([18, 38]);
	});
	it('Neues Material zweimal schnell gesichert: einmal da', async () => {
		await Promise.allSettled([1, 2].map(() => senden(material_neu_aktion, { name: 'Tabs', bestand: '40', wann: '', menge: '1' })));
		expect((await db.select().from(material)).length).toBe(1);
	});
});
