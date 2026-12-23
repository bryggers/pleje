import { describe, expect, it } from 'vitest';
import { faelligkeit, type AufgabeRegel } from '../src/lib/faellig';

const am = (d: string) => new Date(`${d}T10:00:00Z`);
const tag = (tag: string, min = 8, regen = 0) => ({ tag, min, regen });
const regel = (wetter: string, monate: number[], vorhersage: ReturnType<typeof tag>[]): AufgabeRegel => ({
	art: 'saison',
	monate,
	wetter,
	vorhersage,
	angelegtAm: '2027-01-01'
});

describe('Wetterregeln', () => {
	it('Frost zieht die Oktoberaufgabe in den September', () => {
		const f = faelligkeit(regel('frost', [10], [tag('2027-09-20'), tag('2027-09-23', -1)]), null, null, am('2027-09-20'));
		expect(f).toMatchObject({ stand: 'woche', faellig_am: '2027-09-22', rechts: 'bis Mi', rhythmus: 'Frost ab Donnerstag' });
	});
	it('erledigt oder im Frühjahr: kein Frostalarm', () => {
		const v = [tag('2027-09-23', -1)];
		expect(faelligkeit(regel('frost', [10], v), '2027-09-20', null, am('2027-09-21')).frost).toBeUndefined();
		expect(faelligkeit(regel('frost', [10], [tag('2027-03-02', -3)]), null, null, am('2027-03-01')).frost).toBeUndefined();
	});
	it('ohne Frost zählt der Monat', () => {
		expect(faelligkeit(regel('frost', [10], []), null, null, am('2027-09-01')).stand).not.toBe('woche');
	});
	it('trocken nennt den nächsten Tag ohne Regen', () => {
		const v = [tag('2027-10-04', 8, 5), tag('2027-10-06')];
		expect(faelligkeit(regel('trocken', [10], v), null, null, am('2027-10-04')).rechts).toBe('Mi trocken');
	});
	it('frostfrei wartet im Frühjahr', () => {
		const f = faelligkeit(regel('frostfrei', [4], [tag('2027-04-06', 0)]), null, null, am('2027-04-05'));
		expect(f).toMatchObject({ stand: 'bald', rechts: 'wartet, noch Frost' });
	});
	it('frostfrei wartet nur, solange Frost angesagt ist, die Aufgabe dran ist und es Frühjahr ist', () => {
		const stand = (monat: number, h: string, min: number) => faelligkeit(regel('frostfrei', [monat], [tag(h, min)]), null, null, am(h)).rechts;
		expect(stand(4, '2027-04-05', 3)).toBe('diesen Monat');
		expect(stand(6, '2027-06-05', 0)).toBe('wartet, noch Frost');
		expect(stand(10, '2027-10-05', 0)).toBe('diesen Monat');
		expect(stand(4, '2027-03-31', 0)).toBe('morgen');
	});
	it('Frost gilt ab September und für die nächsten fünf Tage, auch bei einer Septemberaufgabe', () => {
		const frost = (monat: number, h: string, nacht: string) => !!faelligkeit(regel('frost', [monat], [tag(nacht, 0)]), null, null, am(h)).frost;
		expect([frost(9, '2027-09-10', '2027-09-15'), frost(9, '2027-09-10', '2027-09-16')]).toEqual([true, false]);
		expect([frost(10, '2027-08-31', '2027-09-01'), frost(10, '2027-09-01', '2027-09-01')]).toEqual([false, true]);
	});
	it('eine Aufgabe ohne Wetterregel lässt sich vom Wetter nichts sagen', () => {
		const ohne = { ...regel('', [10], [tag('2027-10-05', -5), tag('2027-10-06')]), wetter: null };
		expect(faelligkeit(ohne, null, null, am('2027-10-05'))).toEqual(faelligkeit({ ...ohne, vorhersage: [] }, null, null, am('2027-10-05')));
		expect(faelligkeit({ ...ohne, wetter: 'frost', monate: [] }, null, null, am('2027-10-05')).stand).toBe('unbekannt');
	});
});
