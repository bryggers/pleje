/** Fälligkeit, Jahresplan und Kalender sagen dasselbe, und ein vertipptes Datum legt nichts lahm. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '#lib/server/db';
import { erledigt } from '#lib/server/db/schema';
import { erledigen_aktion } from '#lib/server/aktionen';
import { load as rahmen_laden } from '../src/routes/+layout.server';
import { aufgaben_mit_stand } from '#lib/server/pflege';
import { faelligkeit, heute, plus, type AufgabeRegel, type Faelligkeit } from '#lib/faellig';
import { jahresplan, termine, type JahrAufgabe } from '#lib/jahr';
import { kalender } from '#lib/kalender';
import { aufgabe_neu, geraet_neu, leeren } from './hilfe';

const um = (d: string) => new Date(`${d}T10:00:00Z`);
let n = 0;
/** Wie `aufgaben_mit_stand()` sie dem Jahresplan gibt. */
const als = (r: Partial<AufgabeRegel> & { art: string }, letzte: string | null, h: string, mehr: { bezugId?: number } = {}): JahrAufgabe & { faellig: Faelligkeit; raum: null; wichtig: false; notiz: null } => ({
	id: ++n,
	titel: `T${n}`,
	art: r.art,
	raum: null,
	wichtig: false,
	notiz: null,
	geraet: { id: 1, name: 'G', art: 'sonstiges' },
	faellig: faelligkeit({ angelegtAm: '2025-01-01', ...r }, letzte, null, um(h)),
	felder: { intervallWert: r.intervallWert ?? null, intervallEinheit: r.intervallEinheit ?? null, monate: r.monate ?? null, pvMinKwh: r.pvMinKwh ?? null, schwelle: r.art === 'vorlauf' ? (r.vorlaufTage ?? null) : null, bezugId: mehr.bezugId ?? null, ...{ wochentag: r.wochentag ?? null } }
});
/** Die wahren Termine: immer am Tag der Fälligkeit erledigt, der nächste kommt aus `faelligkeit()`. */
function nach_faellig(r: Partial<AufgabeRegel> & { art: string }, letzte: string | null, h: string, bis: string): string[] {
	const liste: string[] = [];
	let tag = h;
	let zuletzt = letzte;
	for (let i = 0; i < 2000; i++) {
		const f = faelligkeit({ angelegtAm: '2025-01-01', ...r }, zuletzt, null, um(tag));
		if (!f.faellig_am) break;
		tag = f.faellig_am < tag ? tag : f.faellig_am;
		if (tag > bis) break;
		liste.push(tag);
		zuletzt = tag;
		// Vorgezogenes und Verschobenes gilt für dieses eine Mal.
		r = { ...r, vorhersage: [], verschobenBis: null };
	}
	return liste;
}
const plan = (a: JahrAufgabe, h: string, bis: string, alle: JahrAufgabe[] = [a]) => termine(a, new Map(alle.map((x) => [x.id, x])), h, bis);

describe('Jahresplan und Kalender gegen die Fälligkeit', () => {
	it('vor dem Frost vorgezogen: einmal, nicht noch einmal am Ersten des Monats', () => {
		const h = '2026-10-20';
		const r = { art: 'saison', monate: [11], wetter: 'frost', vorhersage: [{ tag: '2026-10-22', min: -3, regen: 0 }] };
		expect(plan(als(r, '2025-11-05', h), h, '2027-12-31')).toEqual(nach_faellig(r, '2025-11-05', h, '2027-12-31'));
	});
	it('samstags, seit Samstag überfällig: nach heute wieder samstags', () => {
		const h = '2026-12-22'; // Dienstag
		const r = { art: 'intervall', intervallWert: 1, intervallEinheit: 'wochen', wochentag: 6 };
		expect(plan(als(r, '2026-12-12', h), h, '2027-01-20')).toEqual(nach_faellig(r, '2026-12-12', h, '2027-01-20'));
	});
	it('„Filter kaufen“ für dieses Mal abgehakt: Der nächste Kauf steht trotzdem im Plan', () => {
		const h = '2026-12-22';
		const tausch = als({ art: 'intervall', intervallWert: 4, intervallEinheit: 'monate' }, '2026-09-01', h);
		const bezug = { titel: 'Tauschen', faellig_am: tausch.faellig.faellig_am, seit: '2026-09-01' };
		const kauf = als({ art: 'vorlauf', vorlaufTage: 14, bezug }, '2026-12-20', h, { bezugId: tausch.id });
		expect(kauf.faellig.rechts).toBe('erledigt');
		// Tauschen am 1. Januar, dann am 1. Mai und am 1. September: gekauft wird je 14 Tage davor.
		expect(plan(kauf, h, '2027-11-30', [tausch, kauf])).toEqual(['2027-04-17', '2027-08-18']);
		expect(jahresplan([tausch, kauf], h).monate.filter((m) => m.eintraege.some((e) => e.id === kauf.id)).map((m) => m.monat)).toEqual(['2027-04', '2027-08']);
	});
	it('„Filter kaufen“ auf später gelegt: Der Kalender zeigt den neuen Tag, nicht heute', () => {
		const h = '2026-12-22';
		const tausch = als({ art: 'intervall', intervallWert: 4, intervallEinheit: 'monate' }, '2026-09-01', h);
		const kauf = als({ art: 'vorlauf', vorlaufTage: 14, bezug: { titel: 'Tauschen', faellig_am: tausch.faellig.faellig_am, seit: '2026-09-01' }, verschobenBis: '2026-12-29' }, null, h, { bezugId: tausch.id });
		expect(kauf.faellig).toMatchObject({ faellig_am: '2026-12-29', verschoben: true });
		expect(kalender([tausch, kauf], [], h, '2027-01-05', h).filter((e) => e.aufgabe_id === kauf.id).map((e) => e.datum)).toEqual(['2026-12-29']);
	});
	it('Saison in mehreren Monaten, eine verpasst: Der Plan nennt keinen Termin, den das Nachholen schon erledigt', () => {
		const h = '2026-05-25';
		const r = { art: 'saison', monate: [4, 6, 8] };
		expect(plan(als(r, '2025-08-10', h), h, '2027-04-30')).toEqual(nach_faellig(r, '2025-08-10', h, '2027-04-30'));
	});
	it('pünktlich, überfällig und verschoben, Abstände und einzelne Monate', () => {
		const h = '2026-12-22';
		const faelle: [Partial<AufgabeRegel> & { art: string }, string | null][] = [
			[{ art: 'intervall', intervallWert: 6, intervallEinheit: 'monate' }, '2026-08-01'],
			[{ art: 'intervall', intervallWert: 6, intervallEinheit: 'monate' }, '2026-01-31'],
			[{ art: 'intervall', intervallWert: 3, intervallEinheit: 'tage' }, '2026-12-20'],
			[{ art: 'intervall', intervallWert: 2, intervallEinheit: 'wochen', wochentag: 6 }, '2026-12-19'],
			[{ art: 'intervall', intervallWert: 1, intervallEinheit: 'jahre', verschobenBis: '2027-02-02' }, '2025-06-01'],
			[{ art: 'saison', monate: [4] }, '2026-04-11'],
			[{ art: 'saison', monate: [4, 10] }, '2026-10-30'],
			[{ art: 'saison', monate: [12] }, null],
			[{ art: 'saison', monate: [6], pvMinKwh: 20 }, '2026-07-01']
		];
		for (const [r, letzte] of faelle) expect(plan(als(r, letzte, h), h, '2028-01-31'), JSON.stringify(r)).toEqual(nach_faellig(r, letzte, h, '2028-01-31'));
	});
});

describe('Frost und Vorlauf', () => {
	it('im Oktober vor dem ersten Frost gemacht, dran wäre es im Dezember: Es ist gemacht', () => {
		const r = { art: 'saison', monate: [12], wetter: 'frost', angelegtAm: '2025-01-01', vorhersage: [{ tag: '2026-10-12', min: -2, regen: 0 }] };
		expect(faelligkeit(r, '2025-12-05', null, um('2026-10-10'))).toMatchObject({ stand: 'woche' });
		expect(faelligkeit(r, '2026-10-10', null, um('2026-10-11')).stand).toBe('spaeter');
	});
});

describe('Vertipptes Datum', () => {
	beforeEach(async () => {
		await leeren();
		vi.spyOn(console, 'log').mockImplementation(() => {});
	});
	afterEach(() => void vi.restoreAllMocks());
	const abhaken = (id: number, am: string) => {
		const f = new FormData();
		f.set('aufgabe', String(id));
		f.set('am', am);
		return erledigen_aktion({ request: { formData: async () => f }, locals: {} } as never) as Promise<{ status?: number }>;
	};
	it('„20.12.26“ am Rechner getippt ist das Jahr 26: Danach zeigt Pleje noch etwas an', async () => {
		const a = await aufgabe_neu((await geraet_neu()).id, { art: 'saison', intervallWert: null, intervallEinheit: null, monate: [4, 10] });
		await abhaken(a.id, '0026-12-20').catch(() => undefined);
		await expect(aufgaben_mit_stand()).resolves.toHaveLength(1);
		// Der Rahmen jeder Seite rechnet die Zahl am Tab.
		await expect(rahmen_laden({ locals: { benutzer: { id: '00000000-0000-4000-8000-000000000000' } }, depends: () => {}, cookies: { get: () => undefined } } as never)).resolves.toBeDefined();
	});
	it('das Jahr 0 ist eine Meldung im Blatt, kein Absturz', async () => {
		const a = await aufgabe_neu((await geraet_neu()).id);
		expect(await abhaken(a.id, '0000-12-20')).toMatchObject({ status: 400 });
	});
	it('jede Art rechnet mit jedem Jahr ab 1900 ohne Absturz', async () => {
		const g = await geraet_neu();
		for (const werte of [{ art: 'saison', monate: [4, 10] }, { art: 'saison', monate: [6], pvMinKwh: 20 }, { art: 'intervall', intervallWert: 6, intervallEinheit: 'monate' }]) {
			const a = await aufgabe_neu(g.id, { intervallWert: null, intervallEinheit: null, ...werte });
			await db.insert(erledigt).values({ aufgabeId: a.id, am: '1900-02-28' });
		}
		expect(await aufgaben_mit_stand()).toHaveLength(3);
		expect(plus('1900-02-28', 1, 'jahre')).toBe('1901-02-28');
		expect(heute().length).toBe(10);
	});
});
