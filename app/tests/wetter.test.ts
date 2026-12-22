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
});
