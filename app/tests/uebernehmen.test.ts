import { describe, expect, it, vi } from 'vitest';
vi.mock('$app/env/private', () => ({}));
vi.mock('#lib/server/db', () => ({ db: {} }));
const { zu_uebernehmen } = await import('#lib/server/pflege');

const b = (id: string, gewechselt_am: string | null) => ({
	id,
	name: id,
	bereich: null,
	stand: 100,
	zelltyp: 'AAA',
	anzahl: 2,
	gewechselt_am,
	still_seit: null,
	entity: null,
	stand_seit: null
});

describe('Batteriewechsel aus Battery Notes übernehmen', () => {
	const h = '2026-12-20';
	it('neuer Wechsel von heute', () => {
		expect(zu_uebernehmen([b('a', '2026-12-20')], new Map(), h).map((x) => x.id)).toEqual(['a']);
	});
	it('schon bekannt (gewischt oder verworfen) zählt nicht', () => {
		expect(zu_uebernehmen([b('a', '2026-12-20')], new Map([['a', '2026-12-20']]), h)).toEqual([]);
	});
	it('neuer als der bekannte Wechsel zählt', () => {
		expect(zu_uebernehmen([b('a', '2026-12-19')], new Map([['a', '2026-06-01']]), h).length).toBe(1);
	});
	it('alte Geschichte und Zukunft nicht', () => {
		expect(zu_uebernehmen([b('a', '2024-12-31'), b('c', '2026-12-05'), b('d', '2026-12-21'), b('e', null)], new Map(), h)).toEqual([]);
	});
	it('genau 14 Tage zählen noch', () => {
		expect(zu_uebernehmen([b('a', '2026-12-06')], new Map(), h).length).toBe(1);
	});
});
