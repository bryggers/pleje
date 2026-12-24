import { describe, expect, it, vi } from 'vitest';
vi.mock('$app/env/private', () => ({}));
vi.mock('$app/env/public', () => ({}));
vi.mock('#lib/server/db', () => ({ db: {} }));
const { wochentext, versandfenster } = await import('#lib/server/woche');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const aufgabe = (titel: string, stand: string, geraet = 'Gerät'): any => ({ titel, faellig: { stand }, geraet: { name: geraet }, wichtig: false });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const batt = (name: string, zelltyp: string, o: Partial<{ leer: boolean; still: boolean }> = {}): any => ({
	name,
	zelltyp,
	anzahl: 1,
	leer: false,
	still: false,
	...o
});
const ohne = { ok: true, styr: true, liste: [], zettel: [] };

describe('Wochentext', () => {
	it('nichts fällig, nichts leer: keine Mitteilung', () => {
		expect(wochentext([aufgabe('Später', 'spaeter'), aufgabe('Bald', 'bald')], ohne)).toBeNull();
	});
	it('Überfälliges zuerst, höchstens vier, Rest gezählt', () => {
		const a = ['A', 'B', 'C', 'D', 'E'].map((t) => aufgabe(t, 'woche')).concat(aufgabe('Ü', 'ueberfaellig', 'USV'));
		expect(wochentext(a, ohne)!.text).toBe('Ü (USV), A (Gerät), B (Gerät), C (Gerät) und 2 weitere.');
	});
	it('Tägliches und Wöchentliches nur, wenn es überfällig ist', () => {
		const kurz = (titel: string, stand: string) => ({ ...aufgabe(titel, stand), faellig: { stand, kurz: true } });
		expect(wochentext([kurz('Blumen gießen', 'woche')], ohne)).toBeNull();
		expect(wochentext([kurz('Blumen gießen', 'woche'), aufgabe('Entkalken', 'woche')], ohne)!.text).toBe('Entkalken (Gerät).');
		expect(wochentext([kurz('Blumen gießen', 'ueberfaellig')], ohne)!.text).toBe('Blumen gießen (Gerät).');
	});
	it('leere Batterie ohne Ersatz nennt den Zelltyp', () => {
		const m = wochentext([], { ...ohne, liste: [batt('Flur', 'AAA', { leer: true }), batt('Bad', 'AAA', { leer: true })] });
		expect(m!.text).toBe('2 Batterien leer, AAA fehlt noch.');
		expect(m!.pfad).toBe('/batterien');
	});
	it('Ersatz auf der Liste', () => {
		const m = wochentext([], { ...ohne, liste: [batt('Flur', 'CR2032', { leer: true })], zettel: [{ typ: 'CR2032', n: 1, vorrat: 0, fehlt: 1, auf_der_liste: true }] });
		expect(m!.text).toBe('1 Batterie leer (Flur), Ersatz steht auf der Liste.');
	});
	it('Ersatz liegt bereit, ohne Lebenszeichen extra', () => {
		const m = wochentext([aufgabe('Entkalken', 'woche', 'Kaffeemaschine')], {
			...ohne,
			liste: [batt('Flur', 'AA', { leer: true }), batt('Keller', 'AA', { still: true })],
			zettel: [{ typ: 'AA', n: 1, vorrat: 6, fehlt: 0, auf_der_liste: false }]
		});
		expect(m!.text).toBe('Entkalken (Kaffeemaschine). 1 Batterie leer (Flur), Ersatz liegt bereit. 1 Batterie ohne Lebenszeichen.');
		expect(m!.pfad).toBe('/faellig');
	});
	it('was zur Neige geht, steht zwischen Aufgaben und Batterien', () => {
		const tabs = [{ name: 'Spülmaschinentabs', bestand: 8, knapp: true, auf_der_liste: null }];
		expect(wochentext([], ohne, tabs)).toMatchObject({ text: 'Geht zur Neige: Spülmaschinentabs (noch 8).', pfad: '/faellig' });
		expect(wochentext([aufgabe('Entkalken', 'woche', 'Kaffeemaschine')], { ...ohne, liste: [batt('Keller', 'AA', { still: true })] }, tabs)!.text).toBe(
			'Entkalken (Kaffeemaschine). Geht zur Neige: Spülmaschinentabs (noch 8). 1 Batterie ohne Lebenszeichen.'
		);
	});
	it('ohne Styr keine Aussage zum Ersatz', () => {
		expect(wochentext([], { ...ohne, styr: false, liste: [batt('Flur', 'AAA', { leer: true })] })!.text).toBe('1 Batterie leer (Flur).');
	});
});

describe('Versandfenster', () => {
	it('Samstag 9 Uhr Berlin (Winter, 8 Uhr UTC)', () => {
		expect(versandfenster(new Date('2026-12-26T08:00:00Z'))).toBe('2026-12-26');
	});
	it('Samstag 8:59 Berlin noch nicht', () => {
		expect(versandfenster(new Date('2026-12-26T07:59:00Z'))).toBeNull();
	});
	it('bis 11:59 nachholen, ab 12 nicht mehr', () => {
		expect(versandfenster(new Date('2026-12-26T10:59:00Z'))).toBe('2026-12-26');
		expect(versandfenster(new Date('2026-12-26T11:00:00Z'))).toBeNull();
	});
	it('Sommerzeit: 9 Uhr Berlin ist 7 Uhr UTC', () => {
		expect(versandfenster(new Date('2027-06-05T07:00:00Z'))).toBe('2027-06-05');
	});
	it('Freitag nie', () => {
		expect(versandfenster(new Date('2026-12-25T09:00:00Z'))).toBeNull();
	});
});
