import { describe, expect, it } from 'vitest';
import { fehlmenge, genug, gleicher_name, materialliste, mit_material, ohne_material, zu_bestellen, type Material } from '../src/lib/material';
import type { Faelligkeit, Stand } from '../src/lib/faellig';

const m = (bestand: number | null, unterwegs = 0, menge = 1): Material => ({ id: 1, name: 'Filter', menge, bestand, unterwegs });
const f: Faelligkeit = { stand: 'ueberfaellig', faellig_am: '2026-12-01', tage: -20, rechts: 'seit 20 Tagen', rhythmus: '' };

describe('Material einer Aufgabe', () => {
	it('ungezählt ist nicht genug, Unterwegs senkt die Fehlmenge', () => {
		expect([genug(m(null)), genug(m(0)), genug(m(1))]).toEqual([false, false, true]);
		expect([fehlmenge(m(null)), fehlmenge(m(1, 1, 4)), fehlmenge(m(9))]).toEqual([1, 2, 0]);
	});
	it('Kauf-Aufgabe ruht, solange genug da oder bestellt ist', () => {
		expect(mit_material('vorlauf', f, m(1))).toMatchObject({ stand: 'spaeter', rechts: 'liegt bereit' });
		expect(mit_material('vorlauf', f, m(0, 1))).toMatchObject({ stand: 'spaeter', rechts: 'bestellt' });
		expect(mit_material('vorlauf', f, m(1, 0, 2))).toBe(f);
		expect(mit_material('intervall', f, m(1))).toBe(f);
	});
	it('gleicher Name ohne Groß/Klein und doppelte Leerzeichen', () => {
		expect(gleicher_name('Lüftungsfilter  G4 ', 'lüftungsfilter g4')).toBe(true);
		expect(gleicher_name('Filter G4', 'Filter F7')).toBe(false);
	});
});

describe('ohne_material', () => {
	it('nach Gerät sortiert, ohne Kauf-Aufgaben und ohne schon versorgte', () => {
		const a = (id: number, titel: string, geraet: number, mehr = {}) => ({ id, titel, art: 'intervall', material: null, geraet: { id: geraet, name: ['', 'Lüftung', 'Dusche'][geraet] }, ...mehr });
		const wahl = ohne_material([a(1, 'Reinigen', 1), a(2, 'Kaufen', 1, { art: 'vorlauf' }), a(3, 'Tauschen', 1, { material: m(1) }), a(4, 'Abfluss', 2), a(5, 'Ansehen', 1)]);
		expect(wahl).toEqual([
			{ id: 2, geraet: 'Dusche', aufgaben: [{ id: 4, titel: 'Abfluss' }] },
			{ id: 1, geraet: 'Lüftung', aufgaben: [{ id: 5, titel: 'Ansehen' }, { id: 1, titel: 'Reinigen' }] }
		]);
	});
});

describe('materialliste', () => {
	const a = (id: number, stand: Stand, material: Material, mehr: Partial<{ art: string; bezugId: number; url: string }> = {}) => ({
		id,
		titel: `A${id}`,
		art: mehr.art ?? 'intervall',
		faellig: { stand },
		material,
		anleitung: { teilenummer: null, url: mehr.url ?? null },
		felder: { bezugId: mehr.bezugId ?? null },
		geraet: { name: 'Lüftung' }
	});
	const lager = (bestand: number | null) => [{ id: 1, name: 'Filter', bestand }];

	it('zählt Anstehendes zusammen, Späteres nicht', () => {
		const [p] = materialliste(lager(1), [], [a(1, 'bald', m(1, 0, 2)), a(2, 'woche', m(1)), a(3, 'spaeter', m(1, 0, 5))]);
		expect(p.fehlt).toBe(2);
	});
	it('Kauf- und Bezugsaufgabe brauchen dasselbe Stück', () => {
		const [p] = materialliste(lager(0), [], [a(1, 'bald', m(0)), a(2, 'woche', m(0), { art: 'vorlauf', bezugId: 1, url: 'https://x.test' })]);
		expect([p.fehlt, p.url, p.aufgaben.map((x) => x.titel)]).toEqual([1, 'https://x.test', ['A1']]);
	});
	it('die Kauf-Aufgabe zählt auch, wenn die andere noch weit weg ist, aber erst, wenn sie dran ist', () => {
		const mit = (stand: Stand) => materialliste(lager(0), [], [a(1, 'spaeter', m(0)), a(2, stand, m(0), { art: 'vorlauf', bezugId: 1 })])[0].fehlt;
		expect([mit('woche'), mit('bald')]).toEqual([1, 0]);
	});
	it('Bestelltes fehlt nicht mehr, bleibt aber stehen', () => {
		const [p] = materialliste(lager(0), [{ id: 7, material_id: 1, menge: 1, bestellt_am: '2026-12-22' }], [a(1, 'woche', m(0, 1))]);
		expect([p.fehlt, p.unterwegs.length, zu_bestellen(p)]).toEqual([0, 1, true]);
	});
	it('ungezählt fehlt ganz, Fehlendes steht vor Vorhandenem', () => {
		const alle = [{ id: 2, name: 'Aaa', bestand: 3 }, ...lager(null)];
		expect(materialliste(alle, [], [a(1, 'woche', m(null))]).map((p) => [p.name, p.fehlt])).toEqual([['Filter', 1], ['Aaa', 0]]);
	});
});
