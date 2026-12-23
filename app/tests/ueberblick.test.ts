import { describe, expect, it } from 'vitest';
import { abends_offen, morgenzeile } from '../src/lib/server/ueberblick';
import { faelligkeit } from '../src/lib/faellig';
import type { AufgabeMitStand } from '../src/lib/server/pflege';

const a = (geraet: string, stand: string, pv: number | null) =>
	({ titel: 'Pyrolyse', pv, faellig: { stand }, geraet: { name: geraet } }) as unknown as AufgabeMitStand;

describe('morgenzeile', () => {
	it('fasst nach Titel zusammen', () => {
		expect(morgenzeile([a('Dampfgarer', 'woche', 24.4), a('Backofen', 'woche', 24.4)])).toBe(
			'Genug Sonne (24 kWh): heute Pyrolyse (Backofen und Dampfgarer)'
		);
	});
	it('ohne Sonne oder ohne Sonnen-Aufgabe nichts', () => {
		expect(morgenzeile([a('Backofen', 'bald', 8), a('Filter', 'woche', null)])).toBe('keine');
	});
	it('was zur Neige geht, kommt dazu', () => {
		const tabs = [{ name: 'Spülmaschinentabs', bestand: 8, knapp: true, auf_der_liste: null }];
		expect(morgenzeile([], tabs)).toBe('Geht zur Neige: Spülmaschinentabs (noch 8)');
		expect(morgenzeile([a('Backofen', 'woche', 24.4)], tabs)).toBe('Genug Sonne (24 kWh): heute Pyrolyse (Backofen) · Geht zur Neige: Spülmaschinentabs (noch 8)');
	});
});

describe('Tägliches und Wöchentliches', () => {
	const am = (d: string) => new Date(`${d}T12:00:00+01:00`);
	/** Eine Aufgabe, wie sie am `tag` dasteht. */
	const k = (id: number, titel: string, wert: number, einheit: string, letzte: string, tag: string, o: { geraet?: string; wochentag?: number; verschobenBis?: string } = {}) => {
		const regel = { art: 'intervall', intervallWert: wert, intervallEinheit: einheit, angelegtAm: '2026-01-01', wochentag: o.wochentag, verschobenBis: o.verschobenBis };
		return { id, titel, pv: null, faellig: faelligkeit(regel, letzte, null, am(tag)), geraet: { name: o.geraet ?? 'Blumen' }, felder: regel } as unknown as AufgabeMitStand;
	};
	const giessen = (tag: string, letzte = '2027-01-01') => k(1, 'Blumen gießen', 1, 'tage', letzte, tag);
	const becken = (tag: string, o = {}) => k(2, 'Reinigen', 1, 'wochen', '2026-12-26', tag, { geraet: 'Aquarium', wochentag: 6, ...o });

	it('morgens Wöchentliches am Tag selbst, Tägliches nie', () => {
		expect(morgenzeile([giessen('2027-01-01'), becken('2027-01-01')])).toBe('keine');
		expect(morgenzeile([giessen('2027-01-02'), becken('2027-01-02')])).toBe('Heute dran: Reinigen (Aquarium)');
		expect(morgenzeile([giessen('2027-01-03'), becken('2027-01-03')])).toBe('keine');
	});
	it('mehreres am selben Tag in einer Zeile', () => {
		expect(morgenzeile([becken('2027-01-02'), k(3, 'Bettwäsche', 1, 'wochen', '2026-12-26', '2027-01-02', { geraet: 'Schlafzimmer' })])).toBe('Heute dran: Reinigen (Aquarium) und Bettwäsche (Schlafzimmer)');
	});
	it('abends, was noch offen ist: heute dran oder schon länger', () => {
		expect(abends_offen([giessen('2027-01-02'), becken('2027-01-02')])).toEqual([
			{ id: 1, titel: 'Blumen gießen' },
			{ id: 2, titel: 'Reinigen (Aquarium)' }
		]);
		expect(abends_offen([becken('2027-01-05')])).toEqual([{ id: 2, titel: 'Reinigen (Aquarium)' }]);
	});
	it('abgehakt, verschoben oder seltener: abends nichts', () => {
		expect(abends_offen([giessen('2027-01-02', '2027-01-02'), becken('2027-01-02', { verschobenBis: '2027-01-04' })])).toEqual([]);
		expect(abends_offen([k(4, 'Abfluss', 1, 'monate', '2026-11-01', '2027-01-02'), a('Filter', 'ueberfaellig', null)])).toEqual([]);
	});
});
