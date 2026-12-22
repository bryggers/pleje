import { describe, expect, it } from 'vitest';
import { morgenzeile } from '../src/lib/server/ueberblick';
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
