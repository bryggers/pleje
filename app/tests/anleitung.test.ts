import { describe, expect, it } from 'vitest';
import { adresse_gueltig, hat_anleitung, ist_jpeg, schritte } from '../src/lib/anleitung';

describe('anleitung', () => {
	it('eine Zeile je Schritt, ohne doppelte Nummern', () => {
		expect(schritte('1. Aus\r\n\n- Klappe auf\n2 Filter ziehen')).toEqual(['Aus', 'Klappe auf', '2 Filter ziehen']);
		expect(schritte(null)).toEqual([]);
	});
	it('leer ist keine Anleitung, ein Foto schon', () => {
		const leer = { schritte: null, teilenummer: null, url: null, fotos: [] };
		expect(hat_anleitung(leer)).toBe(false);
		expect(hat_anleitung({ ...leer, fotos: [1] })).toBe(true);
	});
	it('nur http-Adressen und echtes JPEG', () => {
		expect(adresse_gueltig('https://example.org/x')).toBe(true);
		expect(adresse_gueltig('javascript:alert(1)')).toBe(false);
		expect(ist_jpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
		expect(ist_jpeg(new TextEncoder().encode('<svg/>'))).toBe(false);
	});
});
