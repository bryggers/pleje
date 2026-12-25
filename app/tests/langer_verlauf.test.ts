/** Der Verlauf nach Jahren: Er kommt stückweise, und trotzdem fehlt nichts, und jede Summe stimmt. */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { aufgabe, batteriewechsel, erledigt } from '#lib/server/db/schema';
import { VERLAUF_ZEILEN, erledigen, erledigt_loeschen, geraet_lesen, jahreszahlen, verlauf_lesen, verlauf_stueck, type VerlaufEintrag } from '#lib/server/pflege';
import { heute, plus } from '#lib/faellig';
import { GET } from '../src/routes/faellig/verlauf/mehr/+server';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { aufgabe_neu, geraet_neu, leeren, rufen } from './hilfe';

beforeEach(leeren);

/** Drei Jahre: zwei Geräte, eines mit täglicher Aufgabe, dazu Batterien, Ausgelassenes und Monate ohne alles. */
async function drei_jahre() {
	const heizung = await geraet_neu('Heizung', 'Keller');
	const blumen = await geraet_neu('Blumen', 'Wohnzimmer');
	const filter = await aufgabe_neu(heizung.id, { titel: 'Filter tauschen', intervallWert: 1, intervallEinheit: 'wochen' });
	const giessen = await aufgabe_neu(blumen.id, { titel: 'Blumen gießen', intervallWert: 1, intervallEinheit: 'tage' });
	const woche = Array.from({ length: 160 }, (_, i) => plus('2024-01-01', i * 7, 'tage')).filter((am) => !am.startsWith('2025-04'));
	await db.insert(erledigt).values([
		...woche.map((am, i) => ({ aufgabeId: filter.id, am, kostenCent: i % 3 ? null : 100 + i, quelle: i % 10 === 9 ? 'uebersprungen' : 'hand' })),
		// Dreimal am selben Tag, genau dort, wo ein Stück aufhören könnte.
		...[1, 2, 3].map((n) => ({ aufgabeId: filter.id, am: '2025-11-01', kostenCent: n })),
		...Array.from({ length: 400 }, (_, i) => ({ aufgabeId: giessen.id, am: plus('2025-06-01', i, 'tage') }))
	]);
	await db.insert(batteriewechsel).values([
		...Array.from({ length: 30 }, (_, i) => ({ haGeraetId: `melder-${i}`, name: `Melder ${i}`, am: plus('2024-02-10', i * 30, 'tage') })),
		{ haGeraetId: 'irrtum', name: 'Irrtum', am: '2026-01-05', verworfen: true }
	]);
	return { heizung, blumen };
}

/** So oft holen, bis nichts mehr kommt, wie die Seite beim Rollen. */
async function alle(geraet_id?: number) {
	const stuecke: { zeilen: VerlaufEintrag[]; weiter: string | null }[] = [await verlauf_stueck({ geraet_id })];
	while (stuecke.at(-1)!.weiter) stuecke.push(await verlauf_stueck({ geraet_id, vor: stuecke.at(-1)!.weiter! }));
	return stuecke;
}

describe('Der Verlauf kommt in ganzen Monaten', () => {
	it('zusammen ist es derselbe wie auf einmal, ganz und in derselben Reihe', async () => {
		const { heizung } = await drei_jahre();
		for (const id of [undefined, heizung.id]) {
			const stuecke = await alle(id);
			expect(stuecke.length).toBeGreaterThan(2);
			const ganz = await verlauf_lesen({ geraet_id: id, grenze: 10_000, buendeln: true });
			expect(stuecke.flatMap((s) => s.zeilen).map((e) => e.schluessel)).toEqual(ganz.map((e) => e.schluessel));
		}
	});
	it('kein Monat steht halb da, sonst stimmten die Kosten daneben nicht', async () => {
		await drei_jahre();
		const stuecke = await alle();
		const monate = stuecke.map((s) => new Set(s.zeilen.map((e) => e.am.slice(0, 7))));
		for (const [i, m] of monate.entries()) for (const n of monate.slice(i + 1)) expect([...m].filter((x) => n.has(x))).toEqual([]);
		for (const s of stuecke.slice(0, -1)) {
			expect(s.weiter).toMatch(/-01$/);
			expect(s.zeilen.length).toBeGreaterThanOrEqual(VERLAUF_ZEILEN);
		}
	});
	it('holt noch einmal genau so weit, wie es schon da war', async () => {
		await drei_jahre();
		const [erstes, zweites, drittes] = await alle();
		expect(await verlauf_stueck({ vor: erstes.weiter!, bis: drittes.weiter })).toEqual({ zeilen: [...zweites.zeilen, ...drittes.zeilen], weiter: drittes.weiter });
		const rest = await verlauf_stueck({ vor: erstes.weiter!, bis: null });
		expect(rest.weiter).toBeNull();
		expect(rest.zeilen).toEqual((await alle()).slice(1).flatMap((s) => s.zeilen));
	});
	it('wenig kommt auf einmal, gar nichts auch', async () => {
		expect(await verlauf_stueck()).toEqual({ zeilen: [], weiter: null });
		const g = await geraet_neu();
		const a = await aufgabe_neu(g.id);
		await db.insert(erledigt).values([{ aufgabeId: a.id, am: '2024-05-01' }]);
		expect(await verlauf_stueck()).toMatchObject({ zeilen: [{ am: '2024-05-01' }], weiter: null });
	});
	it('unterwegs geht es nur mit gültigen Tagen weiter', async () => {
		const { heizung } = await drei_jahre();
		const holen = async (suche: string) => GET({ url: new URL(`http://pleje.test/faellig/verlauf/mehr${suche}`) } as never) as Promise<Response>;
		const { weiter } = await verlauf_stueck();
		expect(await (await holen(`?vor=${weiter}`)).json()).toEqual(await verlauf_stueck({ vor: weiter! }));
		expect(await (await holen(`?vor=${weiter}&bis=`)).json()).toEqual(await verlauf_stueck({ vor: weiter!, bis: null }));
		expect(await (await holen(`?vor=${weiter}&geraet=${heizung.id}`)).json()).toEqual(await verlauf_stueck({ vor: weiter!, geraet_id: heizung.id }));
		for (const falsch of ['', '?vor=gestern', '?vor=2026-02-31', `?vor=${weiter}&bis=x`, `?vor=${weiter}&geraet=1%20or%201`]) await expect(holen(falsch), falsch).rejects.toMatchObject({ status: 400 });
	});
});

describe('Summen zählen auch, was die Seite noch nicht geladen hat', () => {
	it('im Jahr: jedes Mal einzeln, Batterien mit, Ausgelassenes nicht', async () => {
		await drei_jahre();
		const jedes = (await verlauf_lesen({ grenze: 10_000 })).filter((e) => e.quelle !== 'uebersprungen');
		const jahre = [...new Set(jedes.map((e) => e.am.slice(0, 4)))].map((jahr) => {
			const darin = jedes.filter((e) => e.am.startsWith(jahr));
			return { jahr, zahl: darin.length, kosten: darin.reduce((n, e) => n + (e.kosten_cent ?? 0), 0) };
		});
		const nach_jahr = (x: { jahr: string }, y: { jahr: string }) => x.jahr.localeCompare(y.jahr);
		expect((await jahreszahlen()).sort(nach_jahr)).toEqual(jahre.sort(nach_jahr));
		expect(jahre.length).toBeGreaterThanOrEqual(3);
	});
	it('beim Gerät: alles, was es je gekostet hat, und nach „Rückgängig“ wieder weniger', async () => {
		const { heizung, blumen } = await drei_jahre();
		const zeilen = (await verlauf_lesen({ geraet_id: heizung.id, grenze: 10_000 })).reduce((n, e) => n + (e.kosten_cent ?? 0), 0);
		const g = (await geraet_lesen(heizung.id))!;
		expect(g.kosten).toBe(zeilen);
		// Die erste Seite allein kennt davon nur einen Teil.
		expect(g.verlauf.reduce((n, e) => n + (e.kosten_cent ?? 0), 0)).toBeLessThan(zeilen);
		expect((await geraet_lesen(blumen.id))!.kosten).toBe(0);
		const [a] = await db.select().from(aufgabe).where(eq(aufgabe.geraetId, blumen.id));
		const e = (await erledigen({ aufgabe_id: a.id, am: heute(), notiz: null, kosten_cent: 1250, benutzer_id: null }))!;
		expect((await geraet_lesen(blumen.id))!.kosten).toBe(1250);
		await erledigt_loeschen(e.id);
		expect((await geraet_lesen(blumen.id))!.kosten).toBe(0);
	});
});

describe('Programme bekommen, wonach sie fragen, auch wenn es lange her ist', () => {
	it('der Kalender eines Monats vor sieben Jahren, und alles seitdem', async () => {
		const g = await geraet_neu('Blumen', 'Wohnzimmer');
		const giessen = await aufgabe_neu(g.id, { titel: 'Blumen gießen', intervallWert: 1, intervallEinheit: 'tage' });
		await db.insert(erledigt).values(Array.from({ length: 2600 }, (_, i) => ({ aufgabeId: giessen.id, am: plus(heute(), -i, 'tage') })));
		const token = (await schluessel_anlegen({ name: 'Home Assistant' })).klartext;
		const [von, bis] = [plus(heute(), -2590, 'tage'), plus(heute(), -2561, 'tage')];
		const k = (await rufen('GET', `/api/v1/kalender?von=${von}&bis=${bis}`, { token })).daten.eintraege as { datum: string; art: string }[];
		expect(k.map((e) => e.datum).sort()).toEqual(Array.from({ length: 30 }, (_, i) => plus(von, i, 'tage')));
		expect((await rufen('GET', '/api/v1/erledigt?tage=2600', { token })).daten.eintraege).toHaveLength(2600);
	});
});
