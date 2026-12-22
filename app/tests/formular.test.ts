import { describe, expect, it } from 'vitest';
import { kosten_feld, datum_feld } from '#lib/server/formular';

const f = (o: Record<string, string>) => {
	const d = new FormData();
	for (const [k, v] of Object.entries(o)) d.set(k, v);
	return d;
};

describe('Kosten', () => {
	it('liest Komma und Punkt', () => {
		expect(kosten_feld(f({ k: '38,90' }), 'k')).toBe(3890);
		expect(kosten_feld(f({ k: '38.9' }), 'k')).toBe(3890);
		expect(kosten_feld(f({ k: '12 €' }), 'k')).toBe(1200);
	});
	it('leer ist null, Unsinn undefined', () => {
		expect(kosten_feld(f({ k: ' ' }), 'k')).toBeNull();
		expect(kosten_feld(f({ k: 'viel' }), 'k')).toBeUndefined();
		expect(kosten_feld(f({ k: '-3' }), 'k')).toBeUndefined();
	});
});

describe('Datum', () => {
	it('nimmt JJJJ-MM-TT, sonst null', () => {
		expect(datum_feld(f({ d: '2026-06-24' }), 'd')).toBe('2026-06-24');
		expect(datum_feld(f({ d: '24.06.2026' }), 'd')).toBeNull();
		expect(datum_feld(f({}), 'd')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
	});
});

import { vi } from 'vitest';
vi.mock('$app/env/private', () => ({}));
const { passt_zum_typ } = await import('#lib/server/styr');

describe('Zelltyp im Styr-Namen', () => {
	it('AA und AAA bleiben auseinander', () => {
		expect(passt_zum_typ('Batterien AA', 'AA')).toBe(true);
		expect(passt_zum_typ('Batterien AAA', 'AA')).toBe(false);
		expect(passt_zum_typ('Batterien AAA', 'AAA')).toBe(true);
	});
	it('Knopfzellen auch ohne das Wort Batterie', () => {
		expect(passt_zum_typ('CR2032', 'CR2032')).toBe(true);
		expect(passt_zum_typ('Knopfzelle CR 2032', 'CR2032')).toBe(false);
		expect(passt_zum_typ('Milch', 'AA')).toBe(false);
	});
});
