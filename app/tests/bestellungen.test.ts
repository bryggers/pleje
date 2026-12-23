/** Kaufen, bestellen, zählen: was unterwegs ist, was beim Zurücknehmen bleibt, welche Zahlen gelten. */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { bestellung, erledigt, material } from '#lib/server/db/schema';
import { angekommen, auffuellen, bestand_setzen, bestellen } from '#lib/server/material';
import { erledigen, erledigt_loeschen, geraet_lesen } from '#lib/server/pflege';
import { heute } from '#lib/faellig';
import { aufgabe_neu, geraet_neu, leeren } from './hilfe';

beforeEach(leeren);

const abhaken = async (aufgabe_id: number) => (await erledigen({ aufgabe_id, am: heute(), notiz: null, kosten_cent: null, benutzer_id: null, ausbuchen: true }))!;
const bestellt = () => db.select().from(bestellung);
const neu = async (name: string, bestand: number | null = 0) => (await db.insert(material).values({ name, bestand }).returning())[0];

/** Filter tauschen (braucht zwei) mit der Kauf-Aufgabe davor. */
async function mit_kauf() {
	const g = await geraet_neu();
	const filter = await neu('Filter G4');
	const tauschen = await aufgabe_neu(g.id, { startAm: '2020-01-01', materialId: filter.id, materialMenge: 2 });
	const kaufen = await aufgabe_neu(g.id, { titel: 'Filter kaufen', art: 'vorlauf', bezugAufgabeId: tauschen.id, vorlaufTage: 14 });
	return { g, filter, tauschen, kaufen };
}

describe('Eine Kauf-Aufgabe', () => {
	it('bestellt, was fehlt; was von etwas anderem unterwegs ist, zählt nicht mit', async () => {
		const { filter, kaufen } = await mit_kauf();
		await bestellen((await neu('Entkalker')).id, 9, null);
		await abhaken(kaufen.id);
		expect((await bestellt()).filter((b) => b.materialId === filter.id).map((b) => b.menge)).toEqual([2]);
	});
	it('zieht ab, was schon unterwegs ist, und bestellt nichts, wenn es reicht', async () => {
		const { filter, kaufen } = await mit_kauf();
		await bestellen(filter.id, 1, null);
		const e = await abhaken(kaufen.id);
		expect((await bestellt()).map((b) => b.menge)).toEqual([1, 1]);
		await erledigt_loeschen(e.id);
		await bestellen(filter.id, 1, null);
		await abhaken(kaufen.id);
		expect((await bestellt()).map((b) => [b.menge, b.erledigtId])).toEqual([[1, null], [1, null]]);
	});
	it('zurückgenommen ist auch die Bestellung weg, eine schon angekommene bleibt samt Bestand', async () => {
		const { g, filter, kaufen } = await mit_kauf();
		const erstes = await abhaken(kaufen.id);
		expect(await bestellt()).toHaveLength(1);
		await erledigt_loeschen(erstes.id);
		expect(await bestellt()).toEqual([]);

		const zweites = await abhaken(kaufen.id);
		await angekommen((await bestellt())[0].id);
		await erledigt_loeschen(zweites.id);
		expect((await bestellt()).map((b) => [b.menge, b.angekommenAm])).toEqual([[2, heute()]]);
		expect((await db.select().from(material).where(eq(material.id, filter.id)))[0].bestand).toBe(2);
		expect((await geraet_lesen(g.id))!.aufgaben.find((a) => a.id === kaufen.id)!.faellig.rechts).toBe('liegt bereit');
	});
	it('zweimal „angekommen“ zählt einmal', async () => {
		const { filter, kaufen } = await mit_kauf();
		await abhaken(kaufen.id);
		const [b] = await bestellt();
		const r = await Promise.allSettled([1, 2, 3].map(() => angekommen(b.id)));
		expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected', 'rejected']);
		expect((await db.select().from(material).where(eq(material.id, filter.id)))[0].bestand).toBe(2);
	});
});

describe('Mengen', () => {
	it('bestellen und auffüllen: eins bis 999, sonst passiert nichts', async () => {
		const m = await neu('Filter G4');
		for (const menge of [null, 0, 1000]) {
			await expect(bestellen(m.id, menge, null)).rejects.toThrow('Wie viel');
			await expect(auffuellen(m.id, menge, null)).rejects.toThrow('Wie viel');
		}
		await expect(bestellen(null, 1, null)).rejects.toMatchObject({ status: 404 });
		expect(await bestellt()).toEqual([]);
		await bestellen(m.id, 1, null);
		await bestellen(m.id, 999, null);
		expect((await bestellt()).map((b) => b.menge)).toEqual([1, 999]);
	});
	it('der gezählte Bestand: null bis 999 oder „nicht gezählt“', async () => {
		const m = await neu('Filter G4', 3);
		for (const n of [-1, 1000, 1.5, NaN, Infinity]) await expect(bestand_setzen(m.id, n)).rejects.toThrow('ganze Zahl');
		expect((await db.select().from(material))[0].bestand).toBe(3);
		for (const n of [0, 999, null]) expect((await bestand_setzen(m.id, n)).bestand).toBe(n);
	});
	it('ein Rücknehmen gibt genau das zurück, was abging, auch wenn die Aufgabe inzwischen anderes braucht', async () => {
		const { filter, tauschen } = await mit_kauf();
		await bestand_setzen(filter.id, 5);
		const e = await abhaken(tauschen.id);
		expect((await db.select().from(erledigt))[0]).toMatchObject({ materialId: filter.id, materialMenge: 2 });
		await bestand_setzen(filter.id, 0);
		await erledigt_loeschen(e.id);
		expect((await db.select().from(material))[0].bestand).toBe(2);
	});
});
