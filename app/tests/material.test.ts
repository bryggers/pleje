import { describe, expect, it } from 'vitest';
import { bestand_text, erinnern_text, fehlmenge, genug, geraet_zum_wert, gleicher_name, geht_zur_neige, menge_text, materialliste, mit_material, neue_laeufe, ohne_material, zaehler_von, zu_bestellen, type Lager, type Material } from '../src/lib/material';
import type { Faelligkeit, Stand } from '../src/lib/faellig';

const m = (bestand: number | null, unterwegs = 0, menge = 1): Material => ({ id: 1, name: 'Filter', menge, bestand, unterwegs });
const f: Faelligkeit = { stand: 'ueberfaellig', faellig_am: '2026-12-01', tage: -20, rechts: 'seit 20 Tagen', rhythmus: '' };

describe('Material einer Aufgabe', () => {
	it('ungezählt ist nicht genug, Unterwegs senkt die Fehlmenge', () => {
		expect([genug(m(null)), genug(m(0)), genug(m(1))]).toEqual([false, false, true]);
		expect([fehlmenge(m(null)), fehlmenge(m(1, 1, 4)), fehlmenge(m(9))]).toEqual([1, 2, 0]);
	});
	it('Kauf-Aufgabe ruht, solange genug da oder bestellt ist', () => {
		expect(mit_material('vorlauf', f, m(1))).toMatchObject({ stand: 'spaeter', rechts: 'liegt bereit' });
		expect(mit_material('vorlauf', f, m(0, 1))).toMatchObject({ stand: 'spaeter', rechts: 'bestellt' });
		expect(mit_material('vorlauf', f, m(1, 0, 2))).toBe(f);
		expect(mit_material('intervall', f, m(1))).toBe(f);
	});
	it('gleicher Name ohne Groß/Klein und doppelte Leerzeichen', () => {
		expect(gleicher_name('Lüftungsfilter  G4 ', 'lüftungsfilter g4')).toBe(true);
		expect(gleicher_name('Filter G4', 'Filter F7')).toBe(false);
	});
});

describe('ohne_material', () => {
	it('nach Gerät sortiert, ohne Kauf-Aufgaben und ohne schon versorgte', () => {
		const a = (id: number, titel: string, geraet: number, mehr = {}) => ({ id, titel, art: 'intervall', material: null, geraet: { id: geraet, name: ['', 'Lüftung', 'Dusche'][geraet] }, ...mehr });
		const wahl = ohne_material([a(1, 'Reinigen', 1), a(2, 'Kaufen', 1, { art: 'vorlauf' }), a(3, 'Tauschen', 1, { material: m(1) }), a(4, 'Abfluss', 2), a(5, 'Ansehen', 1)]);
		expect(wahl).toEqual([
			{ id: 2, geraet: 'Dusche', aufgaben: [{ id: 4, titel: 'Abfluss' }] },
			{ id: 1, geraet: 'Lüftung', aufgaben: [{ id: 5, titel: 'Ansehen' }, { id: 1, titel: 'Reinigen' }] }
		]);
	});
});

describe('materialliste', () => {
	const a = (id: number, stand: Stand, material: Material, mehr: Partial<{ art: string; bezugId: number; url: string }> = {}) => ({
		id,
		titel: `A${id}`,
		art: mehr.art ?? 'intervall',
		faellig: { stand },
		material,
		anleitung: { teilenummer: null, url: mehr.url ?? null },
		felder: { bezugId: mehr.bezugId ?? null },
		geraet: { name: 'Lüftung' }
	});
	const lager = (bestand: number | null) => [{ id: 1, name: 'Filter', bestand }];

	it('zählt Anstehendes zusammen, Späteres nicht', () => {
		const [p] = materialliste(lager(1), [], [a(1, 'bald', m(1, 0, 2)), a(2, 'woche', m(1)), a(3, 'spaeter', m(1, 0, 5))]);
		expect(p.fehlt).toBe(2);
	});
	it('Kauf- und Bezugsaufgabe brauchen dasselbe Stück', () => {
		const [p] = materialliste(lager(0), [], [a(1, 'bald', m(0)), a(2, 'woche', m(0), { art: 'vorlauf', bezugId: 1, url: 'https://x.test' })]);
		expect([p.fehlt, p.url, p.aufgaben.map((x) => x.titel)]).toEqual([1, 'https://x.test', ['A1']]);
	});
	it('auf die Einkaufsliste kommt, was man auf Vorrat hält, nicht, was nur eine Aufgabe braucht', () => {
		const liste = (mehr: Partial<Lager>, einkauf: string[] | null = ['filter']) => materialliste([{ ...lager(1)[0], ...mehr }], [], [], einkauf)[0].auf_der_liste;
		expect([liste({}), liste({ erinnern_ab: 0 }), liste({ zaehler: { entity: 'sensor.a', schweigt: null } })]).toEqual([null, true, true]);
		expect([liste({ erinnern_ab: 1 }, []), liste({ erinnern_ab: 1 }, null)]).toEqual([false, null]);
	});
	it('nennt die Einheit, wenn es eine hat', () => {
		expect([null, 0, 1, 45].map((n) => bestand_text(n, 'Tassen'))).toEqual(['Bestand nicht gezählt', '0\u00a0Tassen', '1\u00a0Tasse', '45\u00a0Tassen']);
		expect([null, 0, 1, 45].map((n) => bestand_text(n))).toEqual(['Bestand nicht gezählt', 'keins da', '1\u00a0da', '45\u00a0da']);
		expect([menge_text(45, { name: 'Kaffee', einheit: 'Tassen' }), menge_text(2, { name: 'Filter G4', einheit: null })]).toEqual(['45\u00a0Tassen Kaffee', '2\u00a0× Filter G4']);
		expect(['0', '1', '40'].map((n) => erinnern_text(n, 'Tassen'))).toEqual([
			'Ist nichts mehr da, erinnert Pleje ans Nachkaufen.',
			'Ist nur noch 1\u00a0Tasse da, erinnert Pleje ans Nachkaufen.',
			'Sind nur noch 40\u00a0Tassen da, erinnert Pleje ans Nachkaufen.'
		]);
		const kaffee = (bestand: number) => geht_zur_neige([{ name: 'Kaffee', bestand, einheit: 'Tassen', knapp: true, auf_der_liste: false }]);
		expect([kaffee(38), kaffee(1), kaffee(0)]).toEqual(['Geht zur Neige: Kaffee (noch 38 Tassen)', 'Geht zur Neige: Kaffee (noch 1 Tasse)', 'Geht zur Neige: Kaffee (nichts mehr)']);
	});
	it('schlägt zu einem Zähler das Gerät vor, das in Home Assistant vorn im Namen steht', () => {
		const geraete = [{ id: 1, name: 'Kaffee' }, { id: 2, name: 'Kaffeemaschine' }, { id: 3, name: 'Waschmaschine' }];
		expect(['Kaffeemaschine BeverageCounterCoffee', 'waschmaschine  Zyklusanzahl', 'Zyklen Waschmaschine', ''].map((n) => geraet_zum_wert(n, geraete)?.id ?? null)).toEqual([2, 3, null, null]);
	});
	it('sagt in den Blättern, was „Erinnern ab“ heißt', () => {
		expect(['', 'bald', '0', '1', ' 10 '].map((n) => erinnern_text(n))).toEqual([
			'',
			'',
			'Ist keins mehr da, erinnert Pleje ans Nachkaufen.',
			'Ist nur noch 1 da, erinnert Pleje ans Nachkaufen.',
			'Sind nur noch 10 da, erinnert Pleje ans Nachkaufen.'
		]);
	});
	it('die Kauf-Aufgabe zählt auch, wenn die andere noch weit weg ist, aber erst, wenn sie dran ist', () => {
		const mit = (stand: Stand) => materialliste(lager(0), [], [a(1, 'spaeter', m(0)), a(2, stand, m(0), { art: 'vorlauf', bezugId: 1 })])[0].fehlt;
		expect([mit('woche'), mit('bald')]).toEqual([1, 0]);
	});
	it('eine bereits bestellte Anschaffung zählt bis zur Lieferung als fehlend, ein Vorratskauf nicht', () => {
		const offen = [{ id: 7, material_id: 1, menge: 1, bestellt_am: '2026-12-22' }];
		const kauf = { ...a(2, 'spaeter', m(0, 1), { art: 'vorlauf', bezugId: 1 }), faellig: mit_material('vorlauf', f, m(0, 1)) };
		expect(materialliste(lager(0), offen, [kauf])[0]).toMatchObject({ fehlt: 0, fehlt_insgesamt: 1 });
		expect(materialliste(lager(0), offen, [])[0]).toMatchObject({ fehlt: 0, fehlt_insgesamt: 0 });
		expect(materialliste(lager(1), offen, [a(1, 'woche', m(1, 1, 4))])[0]).toMatchObject({ fehlt: 2, fehlt_insgesamt: 3 });
	});
	it('Bestelltes fehlt nicht mehr, bleibt aber stehen', () => {
		const [p] = materialliste(lager(0), [{ id: 7, material_id: 1, menge: 1, bestellt_am: '2026-12-22' }], [a(1, 'woche', m(0, 1))]);
		expect([p.fehlt, p.unterwegs.length, zu_bestellen(p)]).toEqual([0, 1, true]);
	});
	it('ungezählt fehlt ganz, Fehlendes steht vor Vorhandenem', () => {
		const alle = [{ id: 2, name: 'Aaa', bestand: 3 }, ...lager(null)];
		expect(materialliste(alle, [], [a(1, 'woche', m(null))]).map((p) => [p.name, p.fehlt])).toEqual([['Filter', 1], ['Aaa', 0]]);
	});
	it('knapp ist es ab der Schwelle, Bestelltes zählt mit, Ungezähltes nie', () => {
		const lies = (bestand: number | null, unterwegs = 0, erinnern_ab: number | null = 10) => {
			const offen = unterwegs ? [{ id: 7, material_id: 1, menge: unterwegs, bestellt_am: '2026-12-22' }] : [];
			const [p] = materialliste([{ id: 1, name: 'Tabs', bestand, erinnern_ab }], offen, []);
			return [p.knapp, p.fehlt, zu_bestellen(p)];
		};
		expect([lies(11), lies(10), lies(0)]).toEqual([[false, 0, false], [true, 1, true], [true, 11, true]]);
		expect([lies(8, 60), lies(8, 1), lies(null), lies(0, 0, null)]).toEqual([[false, 0, true], [true, 2, true], [false, 0, false], [false, 0, false]]);
	});
	it('eine Aufgabe, die mehr braucht, geht vor', () => {
		const [p] = materialliste([{ id: 1, name: 'Tabs', bestand: 2, erinnern_ab: 2 }], [], [a(1, 'woche', m(2, 0, 8))]);
		expect([p.knapp, p.fehlt]).toEqual([true, 6]);
	});
});

describe('Verbrauch je Lauf', () => {
	const am = new Date('2026-12-22T10:00:00Z');
	const nach = (minuten: number) => new Date(am.getTime() + minuten * 60_000);
	it('zählt ganze Schritte, auch bei Zählern mit Nachkommastellen', () => {
		expect(neue_laeufe({ wert: 487, am }, 488, nach(5))).toBe(1);
		expect(neue_laeufe({ wert: 487, am }, 487, nach(5))).toBe(0);
		expect([neue_laeufe({ wert: 212.4, am }, 212.9, nach(5)), neue_laeufe({ wert: 212.9, am }, 213.1, nach(5))]).toEqual([0, 1]);
	});
	it('kurz nach dem vorigen Blick, etwa nach einem Neustart, geht kein Lauf verloren', () => {
		expect([neue_laeufe({ wert: 487, am }, 488, nach(0.2)), neue_laeufe({ wert: 487, am }, 489, nach(1))]).toEqual([1, 2]);
	});
	it('mehr als einer je Minute ist ein Sprung, nach langer Pause sind es Läufe', () => {
		expect([neue_laeufe({ wert: 0, am }, 487, nach(5)), neue_laeufe({ wert: 487, am }, 5, nach(5)), neue_laeufe({ wert: 487, am }, 494, nach(5))]).toEqual([0, 0, 0]);
		expect(neue_laeufe({ wert: 487, am }, 501, nach(7 * 24 * 60))).toBe(14);
	});
	it('schweigt der Zähler drei Tage, steht es da', () => {
		const z = (minuten: number) => zaehler_von({ entity: 'sensor.zyklen', letzterWertAm: am }, nach(minuten))?.schweigt;
		expect([z(5), z(71 * 60), z(73 * 60)]).toEqual([null, null, 3]);
		expect(zaehler_von({ entity: null, letzterWertAm: null })).toBeNull();
	});
	it('Text für die Mitteilungen', () => {
		const p = (name: string, bestand: number, knapp = true, auf_der_liste: boolean | null = null) => ({ name, bestand, knapp, auf_der_liste });
		expect(geht_zur_neige([p('Spülmaschinentabs', 8), p('Filter', 1, false), p('Waschmittel', 0, true, false)])).toBe(
			'Geht zur Neige: Spülmaschinentabs (noch 8), Waschmittel (keine mehr)'
		);
		expect(geht_zur_neige([p('Filter', 1, false), p('Klarspüler', 1, true, true)])).toBe('');
	});
});
