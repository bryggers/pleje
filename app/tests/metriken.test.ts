import { describe, expect, it, vi } from 'vitest';
vi.mock('$app/env/private', () => ({}));
vi.mock('#lib/server/db', () => ({ db: {} }));
const { als_text, ohne_ersatz, zeilen } = await import('#lib/server/metriken');
const { json_holen, mit_zugang } = await import('#lib/server/abruf');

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

describe('Text für Prometheus', () => {
	it('je Metrik einmal Beschreibung und Art, direkt vor ihren Werten', () => {
		const b = {
			ok: true,
			styr: true,
			liste: [leer('AAA', 2), leer('CR2032')],
			zettel: [],
			lager: [],
			zahl: { alle: 5, leer: 2, bald: 1, still: 0 },
			alter_mittel_monate: null
		};
		const a = (id: number) => ({ id, titel: `Aufgabe ${id}`, wichtig: true, faellig: { stand: 'ueberfaellig' }, geraet: { name: 'USV' } });
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const text = als_text(zeilen([a(1), a(2)] as any, b as any, 100));
		expect(text.endsWith('pleje_metriken_zeitstempel 100\n')).toBe(true);
		expect(text).not.toContain('undefined');
		let gerade = '';
		const gesehen: string[] = [];
		for (const z of text.trimEnd().split('\n')) {
			const kopf = z.match(/^# (HELP|TYPE) (\w+) (.+)$/);
			if (kopf?.[1] === 'HELP') {
				gerade = kopf[2];
				gesehen.push(gerade);
			} else if (kopf) expect([kopf[2], kopf[3]]).toEqual([gerade, 'gauge']);
			else expect(z).toMatch(new RegExp(`^${gerade}(\\{(\\w+="[^"]*",?)+\\})? \\d+$`));
		}
		// Jede genau einmal: Zerrissene Gruppen nimmt Prometheus nicht an.
		expect(gesehen).toEqual(['pleje_aufgaben', 'pleje_aufgabe_ueberfaellig', 'pleje_quelle_ok', 'pleje_batterien', 'pleje_batterie_ohne_ersatz', 'pleje_metriken_zeitstempel']);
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

it('METRIK_URL und VM_URL mit Zugangsdaten: Sie gehen als Kopfzeile mit und stehen in keiner Adresse', async () => {
	expect(mit_zugang('http://schreiber:ge%20heim@vm:8428/api/v1/import/prometheus')).toEqual({ url: 'http://vm:8428/api/v1/import/prometheus', kopf: { authorization: `Basic ${Buffer.from('schreiber:ge heim').toString('base64')}` } });
	expect(mit_zugang('http://vm:8428/x')).toEqual({ url: 'http://vm:8428/x', kopf: {} });
	const geholt = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}'));
	await json_holen('http://leser:geheim@vm:8428/api/v1/query?query=up', { headers: { accept: 'application/json' } });
	expect(geholt.mock.calls[0]).toMatchObject(['http://vm:8428/api/v1/query?query=up', { headers: { accept: 'application/json', authorization: `Basic ${Buffer.from('leser:geheim').toString('base64')}` } }]);
	geholt.mockRestore();
});
