import { describe, expect, it } from 'vitest';
import { aufgabe_aus_form, verschieben_fehler } from '../src/lib/aufgabe_form';
import { faelligkeit } from '../src/lib/faellig';

const form = (f: Record<string, string>) => {
	const d = new FormData();
	for (const [k, v] of Object.entries(f)) d.set(k, v);
	return d;
};
const H = '2026-12-21';

describe('aufgabe_aus_form', () => {
	it('Abstand', () => {
		expect(aufgabe_aus_form(form({ art: 'intervall', wert: '3', einheit: 'monate' }), H)).toMatchObject({ intervallWert: 3, startAm: null, monate: null });
		expect(aufgabe_aus_form(form({ art: 'intervall', wert: '0', einheit: 'monate' }), H)).toBeTypeOf('string');
		expect(aufgabe_aus_form(form({ art: 'intervall', wert: '1', einheit: 'jahre', zuletzt: '2027-01-01' }), H)).toBeTypeOf('string');
	});
	it('Wochentag nur bei Wochen, alles andere als 1 bis 7 heißt egal', () => {
		const w = (f: Record<string, string>) => aufgabe_aus_form(form({ art: 'intervall', wert: '1', einheit: 'wochen', ...f }), H);
		expect(w({ wochentag: '6' })).toMatchObject({ intervallEinheit: 'wochen', wochentag: 6 });
		for (const wochentag of ['', '0', '8', 'Samstag']) expect(w({ wochentag })).toMatchObject({ wochentag: null });
		expect(w({ einheit: 'monate', wochentag: '6' })).toMatchObject({ wochentag: null });
	});
	it('Monate und Sonne', () => {
		expect(aufgabe_aus_form(form({ art: 'saison', monate: '10,4,4' }), H)).toMatchObject({ monate: [4, 10], pvMinKwh: null });
		expect(aufgabe_aus_form(form({ art: 'saison', monate: '6', sonne: '1', pv: '20' }), H)).toMatchObject({ pvMinKwh: 20 });
		expect(aufgabe_aus_form(form({ art: 'saison', monate: '10', sonne: '1', pv: '20' }), H)).toBeTypeOf('string');
		expect(aufgabe_aus_form(form({ art: 'saison', monate: '' }), H)).toBeTypeOf('string');
		expect(aufgabe_aus_form(form({ art: 'zaehler' }), H)).toBeTypeOf('string');
	});
});

describe('Später', () => {
	it('wichtig höchstens einen Monat', () => {
		expect(verschieben_fehler('2027-01-21', H, true)).toBeNull();
		expect(verschieben_fehler('2027-01-22', H, true)).toBeTypeOf('string');
		expect(verschieben_fehler('2027-06-01', H, false)).toBeNull();
		expect(verschieben_fehler(H, H, false)).toBeTypeOf('string');
	});
	it('verschoben ist bis zum Tag nicht fällig', () => {
		const a = { art: 'intervall', intervallWert: 1, intervallEinheit: 'monate', angelegtAm: '2026-01-01', verschobenBis: '2026-12-28' };
		const vorher = faelligkeit(a, null, null, new Date('2026-12-21T12:00:00Z'));
		expect(vorher).toMatchObject({ stand: 'spaeter', faellig_am: '2026-12-28', verschoben: true });
		expect(faelligkeit(a, null, null, new Date('2026-12-28T12:00:00Z')).stand).toBe('ueberfaellig');
	});
});
