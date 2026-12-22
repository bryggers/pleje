import { describe, expect, it, vi } from 'vitest';
vi.mock('$app/env/private', () => ({}));
vi.mock('#lib/server/db', () => ({ db: {} }));
const { ohne_ersatz, zeilen } = await import('#lib/server/metriken');

const leer = (zelltyp: string, anzahl = 1) => ({ leer: true, zelltyp, anzahl });

describe('Batterie ohne Ersatz', () => {
	it('fehlt, wenn weder Vorrat noch Liste', () => {
		expect(ohne_ersatz([leer('AAA', 2)], new Map())).toEqual(new Map([['AAA', 2]]));
	});
	it('Vorrat deckt ab', () => {
		expect(ohne_ersatz([leer('AAA', 2)], new Map([['AAA', { menge: 4, auf_der_liste: false }]]))).toEqual(new Map());
	});
	it('auf der Liste zählt als versorgt', () => {
		expect(ohne_ersatz([leer('LR44', 2)], new Map([['LR44', { menge: 0, auf_der_liste: true }]]))).toEqual(new Map());
	});
	it('nur leere, nicht bald leere', () => {
		expect(ohne_ersatz([{ leer: false, zelltyp: 'CR2032', anzahl: 1 }], new Map())).toEqual(new Map());
	});
	it('ohne Styr keine Aussage', () => {
		expect(ohne_ersatz([leer('AAA')], null)).toBeNull();
	});
});

describe('Zeilen für VictoriaMetrics', () => {
	it('wichtige überfällige Aufgabe mit Namen, Anführungszeichen maskiert', () => {
		const a = {
			id: 7,
			titel: 'Akku "USV" tauschen',
			art: 'intervall',
			wichtig: true,
			notiz: null,
			letzte: null,
			faellig: { stand: 'ueberfaellig' },
			geraet: { id: 1, name: 'USV', art: 'server' },
			raum: null
		};
		const b = { ok: false, styr: false, liste: [], zettel: [], lager: [], zahl: { alle: 0, leer: 0, bald: 0, still: 0 }, alter_mittel_monate: null };
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const z = zeilen([a as any, { ...a, id: 8, wichtig: false } as any], b as any, 100);
		expect(z).toContain('pleje_aufgabe_ueberfaellig{aufgabe_id="7",aufgabe="Akku \\"USV\\" tauschen",geraet="USV"} 1');
		expect(z.filter((x) => x.startsWith('pleje_aufgabe_ueberfaellig'))).toHaveLength(1);
		expect(z).toContain('pleje_aufgaben{stand="ueberfaellig"} 2');
		expect(z).toContain('pleje_quelle_ok{quelle="ha"} 0');
		expect(z.at(-1)).toBe('pleje_metriken_zeitstempel 100');
	});
});
