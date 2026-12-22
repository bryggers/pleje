import { describe, expect, it } from 'vitest';
import { jahresplan, type JahrAufgabe } from '../src/lib/jahr';

const H = '2026-12-21';
let n = 0;
const a = (art: string, faellig_am: string | null, felder: Partial<JahrAufgabe['felder']> = {}, rechts = ''): JahrAufgabe => ({
	id: ++n,
	titel: `T${n}`,
	art,
	geraet: { id: 1, name: 'G', art: 'sonstiges' },
	faellig: { stand: 'spaeter', faellig_am, tage: null, rechts, rhythmus: '' },
	felder: { intervallWert: null, intervallEinheit: null, monate: null, pvMinKwh: null, schwelle: null, bezugId: null, ...felder }
});
const wo = (liste: JahrAufgabe[], id: number) => jahresplan(liste, H).monate.filter((m) => m.eintraege.some((e) => e.id === id)).map((m) => m.monat);

describe('jahresplan', () => {
	it('zwölf Monate ab dem laufenden', () => {
		const p = jahresplan([], H);
		expect(p.monate).toHaveLength(12);
		expect([p.monate[0].monat, p.monate[11].monat]).toEqual(['2026-12', '2027-11']);
	});
	it('Abstand wird fortgeschrieben, Überfälliges steht im laufenden Monat', () => {
		const x = a('intervall', '2026-10-01', { intervallWert: 6, intervallEinheit: 'monate' });
		expect(wo([x], x.id)).toEqual(['2026-12', '2027-06']);
	});
	it('Monatliches nur einmal, Zähler ohne Monat', () => {
		const m = a('intervall', '2027-01-21', { intervallWert: 1, intervallEinheit: 'monate' });
		const z = a('zaehler', null);
		const p = jahresplan([m, z], H);
		expect(p.monatlich).toHaveLength(1);
		expect(p.nutzung).toHaveLength(1);
		expect(p.monate.every((x) => !x.eintraege.length)).toBe(true);
	});
	it('Saison in ihren Monaten, erledigte Runde fehlt', () => {
		const x = a('saison', '2027-10-01', { monate: [4, 10] });
		expect(wo([x], x.id)).toEqual(['2027-10']);
		const y = a('saison', '2027-04-01', { monate: [4, 10] });
		expect(wo([y], y.id)).toEqual(['2027-04', '2027-10']);
	});
	it('Vorlauf vor den Terminen der Bezugsaufgabe', () => {
		const t = a('intervall', '2027-04-25', { intervallWert: 6, intervallEinheit: 'monate' });
		const k = a('vorlauf', '2027-04-11', { schwelle: 14, bezugId: t.id });
		expect(wo([t, k], k.id)).toEqual(['2027-04', '2027-10']);
	});
});
