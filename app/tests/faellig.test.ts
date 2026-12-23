import { describe, expect, it } from 'vitest';
import { faelligkeit, heute, naechster_wochentag, plus, rhythmus_intervall, rhythmus_saison, tage_zwischen } from '../src/lib/faellig';

/** Mittag in Berlin, damit die Zeitzone nichts verschiebt. */
const am = (d: string) => new Date(`${d}T12:00:00+01:00`);
const basis = { angelegtAm: '2026-01-01' };

describe('Hilfen', () => {
	it('heute in Berlin, auch kurz nach Mitternacht', () => {
		expect(heute(new Date('2026-12-20T23:30:00Z'))).toBe('2026-12-21');
	});
	it('plus Monate klemmt auf den Monatsletzten', () => {
		expect(plus('2026-01-31', 1, 'monate')).toBe('2026-02-28');
		expect(plus('2026-08-31', 6, 'monate')).toBe('2027-02-28');
		expect(plus('2016-03-01', 10, 'jahre')).toBe('2026-03-01');
		expect(plus('2026-12-20', 2, 'wochen')).toBe('2027-01-03');
	});
	it('tage_zwischen', () => {
		expect(tage_zwischen('2026-12-20', '2026-12-27')).toBe(7);
		expect(tage_zwischen('2026-12-20', '2026-12-14')).toBe(-6);
	});
	it('Rhythmus in Worten', () => {
		expect(rhythmus_intervall(6, 'monate')).toBe('halbjährlich');
		expect(rhythmus_intervall(1, 'jahre')).toBe('jährlich');
		expect(rhythmus_intervall(2, 'jahre')).toBe('alle 2 Jahre');
		expect(rhythmus_intervall(1, 'wochen', 6)).toBe('samstags');
		expect(rhythmus_intervall(2, 'wochen', 1)).toBe('alle 2 Wochen montags');
		expect(rhythmus_intervall(1, 'monate', 6)).toBe('monatlich');
		expect(rhythmus_saison([10])).toBe('im Oktober');
		expect(rhythmus_saison([3, 10])).toBe('im März und Oktober');
	});
});

describe('intervall', () => {
	const filter = { ...basis, art: 'intervall', intervallWert: 6, intervallEinheit: 'monate' };

	it('ab dem letzten Erledigen, nicht ab dem Plan', () => {
		const f = faelligkeit(filter, '2026-06-24', null, am('2026-12-20'));
		expect(f.faellig_am).toBe('2026-12-24');
		expect(f.stand).toBe('woche');
		expect(f.rechts).toBe('Do');
	});
	it('überfällig mit Tagen', () => {
		const f = faelligkeit(filter, '2026-06-14', null, am('2026-12-20'));
		expect(f.stand).toBe('ueberfaellig');
		expect(f.rechts).toBe('seit 6 Tagen');
	});
	it('ohne Erledigen zählt startAm (Herstelljahr)', () => {
		const melder = { ...basis, art: 'intervall', intervallWert: 10, intervallEinheit: 'jahre', startAm: '2019-01-01' };
		const f = faelligkeit(melder, null, null, am('2026-12-20'));
		expect(f.faellig_am).toBe('2029-01-01');
		expect(f.stand).toBe('spaeter');
		expect(f.rechts).toBe('1. Januar 2029');
	});
	it('ohne Erledigen und Start zählt das Anlegen', () => {
		const f = faelligkeit({ ...filter, angelegtAm: '2026-12-20' }, null, null, am('2026-12-20'));
		expect(f.faellig_am).toBe('2027-06-20');
	});
	it('bald innerhalb von 30 Tagen', () => {
		const f = faelligkeit(filter, '2026-07-10', null, am('2026-12-20'));
		expect(f.stand).toBe('bald');
		expect(f.rechts).toBe('in 21 Tagen');
	});

	const alle = (intervallWert: number, intervallEinheit: string) => ({ ...basis, art: 'intervall', intervallWert, intervallEinheit });
	const stand = (a: ReturnType<typeof alle>, letzte: string, tag: string) => {
		const { stand, rechts } = faelligkeit(a, letzte, null, am(tag));
		return [stand, rechts];
	};

	it('täglich: frisch erledigt erst morgen wieder fällig', () => {
		const futter = alle(1, 'tage');
		expect(stand(futter, '2026-12-23', '2026-12-23')).toEqual(['bald', 'morgen']);
		expect(stand(futter, '2026-12-23', '2026-12-24')).toEqual(['woche', 'heute']);
	});
	it('täglich verpasst: am nächsten Tag wieder „heute“, nie überfällig', () => {
		for (const d of ['2026-12-25', '2026-12-31', '2027-02-10']) {
			expect(stand(alle(1, 'tage'), '2026-12-23', d)).toEqual(['woche', 'heute']);
			expect(faelligkeit(alle(1, 'tage'), '2026-12-23', null, am(d))).toMatchObject({ faellig_am: d, tage: 0 });
		}
		expect(stand(alle(2, 'tage'), '2026-12-23', '2026-12-26')).toEqual(['ueberfaellig', 'seit gestern']);
	});
	it('als wichtig markiert wird auch Tägliches überfällig, sonst käme der Alarm nie', () => {
		expect(faelligkeit({ ...alle(1, 'tage'), wichtig: true }, '2026-12-23', null, am('2026-12-25')).stand).toBe('ueberfaellig');
	});
	it('wöchentlich: erst am Tag selbst fällig, egal wie es eingetragen ist', () => {
		for (const brunnen of [alle(1, 'wochen'), alle(7, 'tage')]) {
			expect(stand(brunnen, '2026-12-23', '2026-12-23')).toEqual(['bald', 'in 7 Tagen']);
			expect(stand(brunnen, '2026-12-23', '2026-12-29')).toEqual(['bald', 'morgen']);
			expect(stand(brunnen, '2026-12-23', '2026-12-30')).toEqual(['woche', 'heute']);
			expect(stand(brunnen, '2026-12-23', '2027-01-02')).toEqual(['ueberfaellig', 'seit 3 Tagen']);
		}
	});
	it('ab acht Tagen Abstand wie bisher eine Woche vorher', () => {
		expect(stand(alle(8, 'tage'), '2026-12-23', '2026-12-23')).toEqual(['bald', 'in 8 Tagen']);
		expect(stand(alle(8, 'tage'), '2026-12-23', '2026-12-24')).toEqual(['woche', 'in 7 Tagen']);
		expect(stand(alle(1, 'monate'), '2027-02-01', '2027-02-22')).toEqual(['woche', 'in 7 Tagen']);
	});
	describe('fester Wochentag', () => {
		const samstags = { ...alle(1, 'wochen'), wochentag: 6 };

		it('bis zu drei Tage daneben zählt für denselben Samstag', () => {
			for (const l of ['2026-12-23', '2026-12-26', '2026-12-29']) expect([l, naechster_wochentag(l, 1, 6)]).toEqual([l, '2027-01-02']);
			expect(naechster_wochentag('2026-12-22', 1, 6)).toBe('2026-12-26');
			expect(naechster_wochentag('2026-12-30', 1, 6)).toBe('2027-01-09');
			expect(naechster_wochentag('2026-12-27', 2, 6)).toBe('2027-01-09');
		});
		it('ein Jahr mit Verspätungen: Der Termin bleibt auf dem Samstag', () => {
			let zuletzt = '2026-12-26';
			for (let i = 0; i < 52; i++) {
				const naechster = naechster_wochentag(zuletzt, 1, 6);
				expect(new Date(`${naechster}T00:00:00Z`).getUTCDay()).toBe(6);
				expect(tage_zwischen('2026-12-26', naechster)).toBe((i + 1) * 7);
				zuletzt = plus(naechster, [0, 1, -2, 3, 0, 2, -3][i % 7], 'tage');
			}
		});
		it('noch nie gemacht: am nächsten Samstag, auch wenn der heute ist', () => {
			const am_tag = (angelegtAm: string) => faelligkeit({ ...samstags, angelegtAm }, null, null, am('2026-12-23')).faellig_am;
			expect(am_tag('2026-12-23')).toBe('2026-12-26');
			expect(am_tag('2026-12-26')).toBe('2026-12-26');
			expect(am_tag('2026-12-27')).toBe('2027-01-02');
		});
		it('„Zuletzt gemacht“ zählt wie ein Erledigen', () => {
			expect(faelligkeit({ ...samstags, startAm: '2026-12-23' }, null, null, am('2026-12-23')).faellig_am).toBe('2027-01-02');
		});
		it('am Tag selbst fällig, danach überfällig', () => {
			expect(stand(samstags, '2026-12-27', '2027-01-01')).toEqual(['bald', 'morgen']);
			expect(stand(samstags, '2026-12-27', '2027-01-02')).toEqual(['woche', 'heute']);
			expect(stand(samstags, '2026-12-27', '2027-01-04')).toEqual(['ueberfaellig', 'seit 2 Tagen']);
		});
		it('sagt im Erledigen-Blatt nichts von „ab diesem Tag“, und gilt nur bei Wochen', () => {
			expect(faelligkeit(samstags, '2026-12-26', null, am('2026-12-26'))).toMatchObject({ rhythmus: 'samstags', danach: 'Danach wieder samstags.' });
			expect(faelligkeit({ ...alle(10, 'tage'), wochentag: 6 }, '2026-12-23', null, am('2026-12-23'))).toMatchObject({ faellig_am: '2027-01-02', rhythmus: 'alle 10 Tage' });
			expect(faelligkeit({ ...alle(1, 'monate'), wochentag: 6 }, '2026-12-23', null, am('2026-12-23')).faellig_am).toBe('2027-01-23');
		});
	});
	it('„Später“ geht auch bei täglichen vor', () => {
		const f = faelligkeit({ ...alle(1, 'tage'), verschobenBis: '2026-12-27' }, '2026-12-23', null, am('2026-12-24'));
		expect([f.stand, f.rechts]).toEqual(['spaeter', 'ab 27. Dezember']);
	});
});

describe('saison', () => {
	const einwintern = { ...basis, art: 'saison', monate: [10] };

	it('nie erledigt, im Dezember angelegt: nächster Oktober', () => {
		const f = faelligkeit({ ...einwintern, angelegtAm: '2026-12-15' }, null, null, am('2026-12-20'));
		expect(f.faellig_am).toBe('2027-10-01');
		expect(f.stand).toBe('spaeter');
		expect(f.rechts).toBe('Oktober 2027');
	});
	it('im Monat selbst: diesen Monat', () => {
		const f = faelligkeit(einwintern, null, null, am('2026-10-12'));
		expect(f.stand).toBe('woche');
		expect(f.rechts).toBe('diesen Monat');
	});
	it('nach dem Monat nicht erledigt: überfällig', () => {
		const f = faelligkeit(einwintern, '2025-10-05', null, am('2026-11-04'));
		expect(f.faellig_am).toBe('2026-10-01');
		expect(f.stand).toBe('ueberfaellig');
		expect(f.rechts).toBe('seit 4 Tagen');
	});
	it('erledigt im Oktober: nächstes Jahr', () => {
		const f = faelligkeit(einwintern, '2026-10-15', null, am('2026-12-20'));
		expect(f.faellig_am).toBe('2027-10-01');
	});
	it('kurz vorher erledigt zählt für den Monat', () => {
		const f = faelligkeit(einwintern, '2026-09-25', null, am('2026-10-10'));
		expect(f.faellig_am).toBe('2027-10-01');
	});
});

describe('zaehler', () => {
	const kaffee = { ...basis, art: 'zaehler', schwelle: 0, richtung: 'ab', vorwarnung: 20, einheit: 'Getränke' };
	const messer = { ...basis, art: 'zaehler', schwelle: 100, richtung: 'auf', vorwarnung: 80, einheit: '%' };

	it('Countdown: noch N', () => {
		const f = faelligkeit(kaffee, null, 34);
		expect(f.stand).toBe('spaeter');
		expect(f.rechts).toBe('noch 34 Getränke');
	});
	it('Countdown: Vorwarnung', () => {
		expect(faelligkeit(kaffee, null, 12).stand).toBe('woche');
	});
	it('Countdown: erreicht', () => {
		const f = faelligkeit(kaffee, null, 0);
		expect(f.stand).toBe('ueberfaellig');
		expect(f.rechts).toBe('jetzt');
	});
	it('Verschleiß: Wert mit Einheit', () => {
		const f = faelligkeit(messer, null, 86);
		expect(f.stand).toBe('woche');
		expect(f.rechts).toBe('86 %');
	});
	it('ohne Wert: unbekannt', () => {
		expect(faelligkeit(kaffee, null, null).stand).toBe('unbekannt');
	});
});

describe('laeufe', () => {
	const sieb = { ...basis, art: 'laeufe', schwelle: 30 };

	it('noch N Läufe', () => {
		const f = faelligkeit(sieb, null, 10);
		expect(f.stand).toBe('spaeter');
		expect(f.rechts).toBe('noch 20 Läufe');
		expect(f.rhythmus).toBe('alle 30 Läufe');
	});
	it('die letzten 20 %: diese Woche', () => {
		expect(faelligkeit(sieb, null, 25).stand).toBe('woche');
	});
	it('drüber: überfällig', () => {
		const f = faelligkeit(sieb, null, 33);
		expect(f.stand).toBe('ueberfaellig');
		expect(f.rechts).toBe('3 Läufe drüber');
	});
});

describe('Zähler nach Erledigen', () => {
	const kaffee = { art: 'zaehler' as const, schwelle: 0, richtung: 'ab', vorwarnung: 20, einheit: 'Getränke', angelegtAm: '2026-01-01' };
	const jetzt = new Date('2026-12-20T12:00:00+01:00');
	it('alter Stand gilt nicht, solange das Erledigen frisch ist', () => {
		const f = faelligkeit(kaffee as never, '2026-12-19', 0, jetzt);
		expect(f.stand).toBe('spaeter');
		expect(f.rechts).toBe('erledigt');
	});
	it('nach zwei Tagen zählt wieder HA', () => {
		expect(faelligkeit(kaffee as never, '2026-12-17', 0, jetzt).stand).toBe('ueberfaellig');
	});
});

describe('vorlauf', () => {
	const tausch = { titel: 'Filter tauschen', faellig_am: '2027-04-25', seit: '2026-10-25' };
	const kauf = { ...basis, art: 'vorlauf', vorlaufTage: 14, bezug: tausch };

	it('14 Tage vor der Bezugsaufgabe fällig', () => {
		const f = faelligkeit(kauf, null, null, am('2026-12-21'));
		expect(f.faellig_am).toBe('2027-04-11');
		expect(f.tage).toBe(111);
		expect(f.stand).toBe('spaeter');
		expect(f.rhythmus).toBe('14 Tage vor „Filter tauschen“');
		expect(f.danach).toBe('Danach wieder 14 Tage vor dem nächsten „Filter tauschen“.');
	});
	it('Stände wie beim Intervall, auch überfällig vor dem Tausch', () => {
		expect(faelligkeit(kauf, null, null, am('2027-04-05')).stand).toBe('woche');
		expect(faelligkeit(kauf, null, null, am('2027-03-20')).stand).toBe('bald');
		const f = faelligkeit(kauf, null, null, am('2027-04-20'));
		expect(f.stand).toBe('ueberfaellig');
		expect(f.rechts).toBe('seit 9 Tagen');
	});
	it('erledigt im laufenden Durchgang zählt bis zum nächsten Tausch', () => {
		const f = faelligkeit(kauf, '2027-03-01', null, am('2027-04-20'));
		expect(f.stand).toBe('spaeter');
		expect(f.rechts).toBe('erledigt');
		expect(f.faellig_am).toBeNull();
	});
	it('nach dem Tausch wieder fällig für den nächsten Termin', () => {
		const neu = { ...kauf, bezug: { ...tausch, seit: '2027-04-25', faellig_am: '2027-10-25' } };
		const f = faelligkeit(neu, '2027-03-01', null, am('2027-04-26'));
		expect(f.faellig_am).toBe('2027-10-11');
		expect(f.stand).toBe('spaeter');
	});
	it('am Tag des Tauschs gekauft gilt für den alten Durchgang', () => {
		const neu = { ...kauf, bezug: { ...tausch, seit: '2027-04-25', faellig_am: '2027-10-25' } };
		expect(faelligkeit(neu, '2027-04-25', null, am('2027-04-26')).faellig_am).toBe('2027-10-11');
	});
	it('ohne Vorlauf 14 Tage, ein Tag in Einzahl', () => {
		expect(faelligkeit({ ...kauf, vorlaufTage: null }, null, null, am('2026-12-21')).faellig_am).toBe('2027-04-11');
		expect(faelligkeit({ ...kauf, vorlaufTage: 1 }, null, null, am('2026-12-21')).rhythmus).toBe('1 Tag vor „Filter tauschen“');
	});
	it('ohne Bezug oder ohne Termin der Bezugsaufgabe unbekannt', () => {
		expect(faelligkeit({ ...kauf, bezug: null }, null, null, am('2026-12-21')).stand).toBe('unbekannt');
		expect(faelligkeit({ ...kauf, bezug: { ...tausch, faellig_am: null } }, null, null, am('2026-12-21')).stand).toBe('unbekannt');
	});
});

describe('Saison mit Sonne', () => {
	const pyro = { art: 'saison', monate: [6], pvMinKwh: 20, angelegtAm: '2026-12-21' };
	const bei = (pv: number | null, tag: string, letzte: string | null = null) => faelligkeit({ ...pyro, pvHeute: pv }, letzte, null, am(tag));
	it('vor dem Sommer nie fällig', () => {
		expect(bei(30, '2026-12-21').stand).toBe('spaeter');
		expect(bei(30, '2027-05-30').stand).toBe('bald');
	});
	it('im Sommer nur mit genug Sonne fällig', () => {
		expect(bei(20, '2027-06-01').stand).toBe('woche');
		expect(bei(19.9, '2027-06-01').rechts).toBe('wartet auf Sonne');
		expect(bei(null, '2027-07-01').stand).toBe('bald');
		expect(bei(25, '2027-08-31').stand).toBe('woche');
	});
	it('ab September und nach dem Erledigen erst wieder im nächsten Sommer', () => {
		expect(bei(30, '2027-09-01').faellig_am).toBe('2028-06-01');
		expect(bei(30, '2027-07-02', '2027-07-01').faellig_am).toBe('2028-06-01');
		expect(bei(30, '2028-06-02', '2027-07-01').stand).toBe('woche');
	});
});

describe('Saison ohne Erledigtes', () => {
	it('wird nach dem Monat überfällig', () => {
		const f = faelligkeit({ art: 'saison', monate: [6], angelegtAm: '2026-12-21' }, null, null, am('2027-07-03'));
		expect(f.stand).toBe('ueberfaellig');
		expect(f.faellig_am).toBe('2027-06-01');
	});
});
