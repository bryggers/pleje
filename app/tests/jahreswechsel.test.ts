/** Pleje über den Jahreswechsel, mit gestellter Uhr. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { datum_lesbar, faelligkeit, heute, monat_lesbar, naechster_wochentag, plus, type AufgabeRegel } from '../src/lib/faellig';
import { jahresplan } from '../src/lib/jahr';
import { jahressummen } from '../src/lib/jahressumme';
import { versandfenster } from '../src/lib/server/woche';
import { tag_name } from '../src/lib/zeit';
import { load as monat_laden } from '../src/routes/faellig/jahr/[monat]/+page.server';

const um = (zeit: string) => void vi.setSystemTime(zeit);
beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => void vi.useRealTimers());

const regel = (mehr: Partial<AufgabeRegel>): AufgabeRegel => ({ art: 'intervall', intervallWert: null, intervallEinheit: null, startAm: null, wochentag: null, monate: null, pvMinKwh: null, schwelle: null, richtung: null, vorwarnung: null, einheit: null, wichtig: false, angelegtAm: '2026-06-01', ...mehr }) as AufgabeRegel;
/** Was rechts in der Zeile steht, je Zeitpunkt. */
const rechts = (r: AufgabeRegel, letzte: string | null, ...zeiten: string[]) => zeiten.map((z) => (um(z), faelligkeit(r, letzte).rechts.replaceAll('\u00a0', ' ')));
const SILVESTER = ['2026-12-28T09:00:00+01:00', '2026-12-31T23:59:30+01:00', '2027-01-01T00:00:30+01:00', '2027-01-04T09:00:00+01:00'];

describe('Fällig über Silvester', () => {
	it('Abstände landen im neuen Jahr und zählen ohne Sprung weiter', () => {
		const abstand = (wert: number, einheit: string, mehr = {}) => regel({ intervallWert: wert, intervallEinheit: einheit, ...mehr } as Partial<AufgabeRegel>);
		expect(rechts(abstand(6, 'monate'), '2026-07-02', ...SILVESTER)).toEqual(['Sa', 'Sa', 'morgen', 'seit 2 Tagen']);
		expect(rechts(abstand(3, 'monate'), '2026-10-01', ...SILVESTER)).toEqual(['Fr', 'morgen', 'heute', 'seit 3 Tagen']);
		expect(rechts(abstand(2, 'monate'), '2026-10-31', ...SILVESTER)).toEqual(['Do', 'heute', 'seit gestern', 'seit 4 Tagen']);
		expect(rechts(abstand(4, 'monate'), '2026-10-31', ...SILVESTER)).toEqual(['28. Februar 2027', '28. Februar 2027', '28. Februar', '28. Februar']);
		expect(rechts(abstand(1, 'wochen', { wochentag: 5 }), '2026-12-25', ...SILVESTER)).toEqual(['Fr', 'morgen', 'heute', 'seit 3 Tagen']);
		expect(rechts(regel({ art: 'saison', monate: [12] }), '2025-12-10', ...SILVESTER)).toEqual(['diesen Monat', 'diesen Monat', 'seit gestern', 'seit 4 Tagen']);
		expect(rechts(regel({ art: 'saison', monate: [6] }), '2026-06-10', ...SILVESTER)).toEqual(['Juni 2027', 'Juni 2027', 'Juni', 'Juni']);
	});
	it('zwei Wochen zählen durch die 53. Kalenderwoche', () => {
		expect(naechster_wochentag('2026-12-21', 2, 1)).toBe('2027-01-04');
		expect(naechster_wochentag('2026-12-28', 1, 1)).toBe('2027-01-04');
	});
	it('das Jahr steht nur dabei, wenn es ein anderes ist', () => {
		expect([datum_lesbar('2026-12-31', '2027-01-01'), datum_lesbar('2027-01-01', '2027-01-01'), monat_lesbar('2026-12-31', '2027-01-01')].map((t) => t.replaceAll('\u00a0', ' '))).toEqual(['31. Dezember 2026', '1. Januar', 'Dezember 2026']);
	});
});

describe('Der Tag beginnt um Mitternacht in Berlin', () => {
	it('auch wenn es in UTC noch das alte Jahr ist', () => {
		um('2027-01-01T00:05:00+01:00');
		expect(heute()).toBe('2027-01-01');
		expect(jahresplan([], heute()).monate.map((m) => m.monat)).toEqual(['2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06', '2027-07', '2027-08', '2027-09', '2027-10', '2027-11', '2027-12']);
	});
	it('gestern ist der Kalendertag davor, auch wenn er 23 oder 25 Stunden hatte', () => {
		const n = (d: string, jetzt: string) => tag_name(d, new Date(jetzt));
		expect([n('2026-12-31T23:59:00+01:00', '2027-01-01T00:05:00+01:00'), n('2027-03-28T12:00:00+02:00', '2027-03-29T00:30:00+02:00'), n('2027-10-30T12:00:00+02:00', '2027-10-31T23:30:00+01:00')]).toEqual(['Gestern', 'Gestern', 'Gestern']);
	});
	it('die Wochenmitteilung hat jeden Samstag ein Fenster und einen eigenen Schlüssel', () => {
		const fenster = new Set<string>();
		for (let t = Date.parse('2026-12-20T00:00:00+01:00'); t < Date.parse('2027-01-11T00:00:00+01:00'); t += 1800_000) if (versandfenster(new Date(t))) fenster.add(versandfenster(new Date(t))!);
		expect([...fenster]).toEqual(['2026-12-26', '2027-01-02', '2027-01-09']);
	});
});

describe('Die Zeile über dem Verlauf', () => {
	const [j2025, j2026, j2027] = [
		{ jahr: '2025', zahl: 1, kosten: 9900 },
		{ jahr: '2026', zahl: 13, kosten: 1000 },
		{ jahr: '2027', zahl: 1, kosten: 250 }
	];
	it('zählt das laufende Jahr und an Neujahr noch das alte, bis etwas darin steht', () => {
		expect(jahressummen([j2025, j2026], '2026-12-31')).toEqual([j2026]);
		expect(jahressummen([j2026, j2025], '2027-01-01')).toEqual([j2026]);
	});
	it('steht etwas darin, bleibt das alte bis Ende Januar darunter', () => {
		const alle = [j2025, j2027, j2026];
		expect(jahressummen(alle, '2027-01-01')).toEqual([j2027, j2026]);
		expect(jahressummen(alle, '2027-01-31')).toEqual([j2027, j2026]);
		expect(jahressummen(alle, '2027-02-01')).toEqual([j2027]);
		// Gab es im alten nichts, steht dort nicht ein noch älteres.
		expect(jahressummen([j2025, j2027], '2027-01-15')).toEqual([j2027]);
		// Die Reihenfolge der Datenbank bleibt, wie sie war.
		expect(alle).toEqual([j2025, j2027, j2026]);
	});
	it('was schon für nächstes Jahr dasteht, zählt erst dann', () => {
		expect(jahressummen([j2026, j2027], '2026-12-31')).toEqual([j2026]);
		expect(jahressummen([j2027], '2026-12-31')).toEqual([]);
		expect(jahressummen([], '2027-01-01')).toEqual([]);
	});
});

describe('„Dezember 2026“ bleibt über Mitternacht offen', () => {
	const laden = (monat: string) => Promise.resolve(monat_laden({ params: { monat }, depends: () => {} } as never)).then((d) => (d as { monat: string }).monat, (f) => f.location ?? f.status);
	it('danach führt er in den Jahresplan statt auf eine Fehlerseite', async () => {
		um('2026-12-31T23:59:30+01:00');
		expect(await laden('2026-12')).toBe('2026-12');
		um('2027-01-01T00:00:30+01:00');
		expect([await laden('2026-12'), await laden('2027-01'), await laden('2027-12')]).toEqual(['/faellig/jahr', '2027-01', '2027-12']);
		// Was es nie gab oder erst später gibt, bleibt ein Fehler.
		expect([await laden('2028-01'), await laden('0'), await laden('quatsch')]).toEqual([404, 404, 404]);
	});
});
