import { describe, expect, it } from 'vitest';
import { adresse_feld, datum_feld, kosten_feld, text_feld } from '#lib/server/formular';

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
	it('nimmt einen Betrag, wie er auf der Rechnung steht', () => {
		for (const k of ['1.234,50 €', '1 234,50', '€ 1.234,50', '1234,5', 'EUR 1234.50']) expect(kosten_feld(f({ k }), 'k'), k).toBe(123450);
		expect(kosten_feld(f({ k: '1.500' }), 'k')).toBe(150000);
		// Ein Punkt und drei Ziffern ohne volle Tausendergruppe ist nicht eindeutig, sieben Stellen sind ein Tippfehler.
		for (const k of ['0.500', '12.3456', '1.234.5', '9999999', '9.999.999']) expect(kosten_feld(f({ k }), 'k'), k).toBeUndefined();
	});
});

describe('Text', () => {
	it('zählt eine neue Zeile als ein Zeichen, auch wenn der Browser zwei schickt', () => {
		const zeilen = Array.from({ length: 100 }, () => 'neunzehn Zeichen ..').join('\n');
		expect(zeilen).toHaveLength(1999);
		expect(text_feld(f({ t: zeilen.replaceAll('\n', '\r\n') }), 't')).toBe(zeilen);
	});
});

describe('Adresse', () => {
	it('setzt https davor, wenn es fehlt', () => {
		expect(adresse_feld(f({ a: 'www.example.org/handbuch.pdf' }), 'a')).toBe('https://www.example.org/handbuch.pdf');
		expect(adresse_feld(f({ a: 'example.org' }), 'a')).toBe('https://example.org');
		expect(adresse_feld(f({ a: 'http://10.0.0.5/x' }), 'a')).toBe('http://10.0.0.5/x');
		expect(adresse_feld(f({}), 'a')).toBeNull();
	});
	it('macht aus nichts anderem eine Adresse', () => {
		for (const a of ['javascript:alert(1)', 'steht im Ordner', 'example.org und mehr', 'ftp://example.org', 'data:text/html,x']) expect(adresse_feld(f({ a }), 'a'), a).toBeUndefined();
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
