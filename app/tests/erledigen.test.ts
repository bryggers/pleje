/**
 * Erledigen aus der Liste (lib/erledigen.ts, lib/auftrag.ts, lib/aktion.ts):
 * Der Auftrag geht beim Loslassen hinaus und überlebt, was danach auf dem
 * Schirm geschieht. Der Server ist nachgebaut, die Uhr gestellt.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Hinweis } from '../src/lib/hinweis.svelte';

/** Was die Seite gerade zeigt; ein Seitenwechsel tauscht es aus. */
const page = vi.hoisted(() => ({ data: {} as Record<string, unknown>, url: new URL('https://pleje.example.org/faellig') }));
const post = vi.hoisted(() => ({ hinweise: [] as Hinweis[] }));
const kit = vi.hoisted(() => ({ geladen: 0, laden: (): unknown => undefined, /** Was eine Seite frisch vom Server zeigt, ohne dass jemand dort ist. */ dort: (_seite: string): unknown => ({ type: 'loaded', data: {} }) }));
vi.mock('$app/state', () => ({ page, navigating: { to: null } }));
vi.mock('$app/forms', () => ({ deserialize: JSON.parse }));
vi.mock('$app/navigation', () => ({ invalidate: async () => (kit.geladen++, await kit.laden(), (page.data = { ...page.data })), refreshAll: async () => undefined, preloadData: async (seite: string) => kit.dort(seite) }));
vi.mock('../src/lib/pfad', () => ({ pfad: (p: string) => p }));
vi.mock('../src/lib/hinweis.svelte', () => ({ hinweis_zeigen: (h: Hinweis) => void post.hinweise.push(h) }));

type Modul = typeof import('../src/lib/erledigen');
let { schnell_erledigen, verschieben, aufgabe_stand } = {} as Modul;
let aktion: (typeof import('../src/lib/aktion'))['aktion'];
let seite_gewechselt: (typeof import('../src/lib/nachlesen'))['seite_gewechselt'];

const sieb = { id: 7, titel: 'Sieb reinigen' };
const filter = { id: 8, titel: 'Filter wechseln' };
const faellig = (a: { id: number }, am: string, stand = 'ueberfaellig') => ({ id: a.id, faellig: { stand, faellig_am: am, rechts: '' } });
const vor = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const texte = () => post.hinweise.map((h) => h.text);

let aufrufe: { weg: string; felder: Record<string, unknown> }[];
/** Was der Server antwortet und nach wie vielen Millisekunden; `null`: gar nicht. */
let antwortet: { nach: number; mit: object | 'kein Netz' } | null;
let da: boolean;
const JA = { type: 'success', data: { erledigt_id: 41, naechste: '2027-01-05' } };

beforeEach(async () => {
	vi.resetModules();
	({ schnell_erledigen, verschieben, aufgabe_stand } = await import('../src/lib/erledigen'));
	({ aktion } = await import('../src/lib/aktion'));
	({ seite_gewechselt } = await import('../src/lib/nachlesen'));
	vi.useFakeTimers({ now: new Date('2026-12-25T10:00:00+01:00') });
	[aufrufe, antwortet, da] = [[], { nach: 300, mit: JA }, true];
	post.hinweise.length = 0;
	Object.assign(kit, { geladen: 0, laden: () => undefined, dort: (seite: string) => ({ type: 'loaded', data: seite === page.url.href ? page.data : {} }) });
	page.url = new URL('https://pleje.example.org/faellig');
	vi.stubGlobal('location', { pathname: '/faellig', href: 'https://pleje.example.org/faellig', origin: 'https://pleje.example.org' });
	vi.stubGlobal('window', { fetch: () => Promise.reject(new Error('Hier holt niemand etwas.')) });
	page.data = { ueberfaellig: [faellig(sieb, '2026-12-20'), faellig(filter, '2026-12-21')], woche: [], bald: [] };
	vi.stubGlobal('fetch', (weg: string, { body, signal }: { body?: FormData; signal: AbortSignal }) => {
		if (weg === '/gesundheit') return da ? Promise.resolve({ ok: true }) : Promise.reject(new TypeError('Load failed'));
		aufrufe.push({ weg, felder: Object.fromEntries(body!.entries()) });
		const a = antwortet;
		return new Promise((ja, nein) => {
			signal.addEventListener('abort', () => nein(signal.reason));
			if (a) setTimeout(() => (a.mit === 'kein Netz' ? nein(new TypeError('Load failed')) : ja({ status: 200, text: async () => JSON.stringify(a.mit) })), a.nach);
		});
	});
});
afterEach(async () => {
	await vor(200_000);
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('Erledigen durch Wischen', () => {
	it('geht beim Loslassen hinaus, und die Zeile zeigt es, bis der Server zustimmt; auf das Nachladen wartet sie nicht', async () => {
		kit.laden = () => new Promise((r) => setTimeout(r, 300));
		void schnell_erledigen(sieb);
		expect(aufrufe).toEqual([{ weg: '/faellig?/erledigen', felder: { aufgabe: '7' } }]);
		expect([aufgabe_stand(7), aufgabe_stand(8)]).toEqual(['unterwegs', undefined]);
		await vor(299);
		expect([aufgabe_stand(7), texte()]).toEqual(['unterwegs', []]);
		await vor(2);
		expect([aufgabe_stand(7), kit.geladen]).toEqual(['weg', 1]);
		expect(texte()).toEqual(['„Sieb reinigen“ erledigt. Wieder am 5.\u00a0Januar 2027.']);
		await vor(400);
		expect(aufgabe_stand(7)).toBeUndefined();
	});

	it('gilt auch, wenn man gleich weitergeht, und „Rückgängig“ meint denselben Eintrag', async () => {
		void schnell_erledigen(sieb);
		await vor(20);
		page.data = { liste: [] };
		await vor(1000);
		expect(texte()).toHaveLength(1);
		antwortet = { nach: 10, mit: { type: 'success' } };
		void post.hinweise[0].rueckgaengig!();
		expect(aufrufe[1]).toEqual({ weg: '/faellig?/zuruecknehmen', felder: { id: '41' } });
		await vor(100);
	});

	it('sagt auch auf einer anderen Seite, was nicht ging, und wobei', async () => {
		antwortet = { nach: 300, mit: { type: 'failure', data: { fehler: 'Diese Aufgabe gibt es nicht mehr.' } } };
		void schnell_erledigen(sieb);
		page.data = {};
		await vor(301);
		expect(texte()).toEqual(['„Sieb reinigen“: Diese Aufgabe gibt es nicht mehr.']);
		// Ein klares Nein: Die Zeile ist gleich wieder frei, geladen wird trotzdem.
		expect([aufgabe_stand(7), kit.geladen]).toEqual([undefined, 1]);
	});

	it('sendet für dieselbe Aufgabe nicht zweimal, bis alles fertig ist; andere stört das nicht', async () => {
		kit.laden = () => new Promise((r) => setTimeout(r, 300));
		void schnell_erledigen(sieb);
		await vor(100);
		void schnell_erledigen(sieb);
		void schnell_erledigen(filter);
		await vor(350);
		void schnell_erledigen(sieb);
		await vor(2000);
		expect(aufrufe.map((a) => a.felder.aufgabe)).toEqual(['7', '8']);
	});

	it('hängt nur das Nachladen, ist die Zeile trotzdem wieder frei: nach zehn Sekunden, nach einem Seitenwechsel sofort', async () => {
		kit.laden = () => new Promise(() => {});
		void schnell_erledigen(sieb);
		void schnell_erledigen(filter);
		await vor(5000);
		expect([aufgabe_stand(7), aufgabe_stand(8)]).toEqual(['weg', 'weg']);
		seite_gewechselt();
		await vor(1);
		expect([aufgabe_stand(7), aufgabe_stand(8)]).toEqual([undefined, undefined]);
		void schnell_erledigen(sieb);
		await vor(10_200);
		expect(aufgabe_stand(7)).toBe('weg');
		await vor(200);
		expect(aufgabe_stand(7)).toBeUndefined();
	});
});

describe('Es kommt keine Antwort', () => {
	const UNKLAR = '„Sieb reinigen“: Pleje antwortet nicht. Ob es ankam, ist noch unklar.';
	beforeEach(() => (antwortet = null));

	it('steht nach zehn Sekunden da, was los ist; Pleje liest nach und schickt nichts ein zweites Mal', async () => {
		void schnell_erledigen(sieb);
		await vor(9900);
		expect([aufgabe_stand(7), texte()]).toEqual(['unterwegs', []]);
		await vor(200);
		expect(texte()).toEqual([UNKLAR, '„Sieb reinigen“ ist noch nicht eingetragen.']);
		expect([aufgabe_stand(7), aufrufe.length, kit.geladen]).toEqual([undefined, 1, 1]);
	});

	it('zeigt das Nachlesen einen neuen Termin, kam es an', async () => {
		kit.laden = () => (page.data = { ueberfaellig: [faellig(filter, '2026-12-21')], woche: [], bald: [faellig(sieb, '2027-01-05', 'bald')] });
		void schnell_erledigen(sieb);
		await vor(10_100);
		expect(texte()).toEqual([UNKLAR, '„Sieb reinigen“ erledigt.']);
	});

	it('fragt die Seite, von der getippt wurde: Dass die Aufgabe auf einer anderen fehlt, heißt nichts', async () => {
		const faellige = page.data;
		const fragen: string[] = [];
		kit.dort = (seite) => (fragen.push(seite), { type: 'loaded', data: faellige });
		void schnell_erledigen(sieb);
		// Auf der Seite eines anderen Geräts steht auch eine Liste, nur ohne diese Aufgabe.
		page.data = { aufgaben: [faellig(filter, '2026-12-21')] };
		page.url = new URL('https://pleje.example.org/geraete/3');
		await vor(10_100);
		expect(texte()).toEqual([UNKLAR, '„Sieb reinigen“ ist noch nicht eingetragen.']);
		expect(fragen).toEqual(['https://pleje.example.org/faellig']);
	});

	it('ist auch dort nichts zu erfahren, behauptet Pleje nichts', async () => {
		kit.dort = () => ({ type: 'error', status: 502 });
		void schnell_erledigen(sieb);
		await vor(10_100);
		expect(texte()).toEqual([UNKLAR]);
	});

	it('ist der Server länger weg, bleibt die Seite stehen, und Pleje liest nach, sobald er wieder da ist', async () => {
		da = false;
		void schnell_erledigen(sieb);
		await vor(40_000);
		expect([aufgabe_stand(7), kit.geladen, texte()]).toEqual([undefined, 0, [UNKLAR]]);
		da = true;
		await vor(20_000);
		expect([kit.geladen, aufrufe.length]).toEqual([1, 1]);
		await vor(200_000);
		expect(kit.geladen).toBe(1);
	});

	it('auch was ein Blatt schickt, wird nachgelesen: Sonst stünde dort der alte Bestand, und jemand bestellte ein zweites Mal', async () => {
		const r = aktion('/material?/bestellen', { material: '3', menge: '1' });
		await vor(10_100);
		expect(await r).toEqual({ ok: false, fehler: 'Pleje antwortet nicht. Ob es ankam, ist noch unklar.', netz: true });
		expect([kit.geladen, aufrufe.length]).toEqual([1, 1]);
	});

	it('was über andere Apps geht oder ein Foto trägt, darf länger dauern', async () => {
		const dauer = async (ziel: string, felder: Record<string, string | Blob> = {}) => {
			const ab = Date.now();
			let nach = 0;
			void aktion(ziel, felder).then(() => (nach = Date.now() - ab));
			await vor(70_000);
			return nach / 1000;
		};
		expect(await dauer('/faellig?/erledigen')).toBe(10);
		for (const z of ['/batterien?/gewechselt', '/batterien?/liste', '/material?/liste_zurueck', '/batterien?/zuruecknehmen', '/einstellungen?/ha_verbinden']) expect(await dauer(z), z).toBe(25);
		expect(await dauer('/faellig?/zuruecknehmen')).toBe(10);
		expect(await dauer('/faellig?/foto', { foto: new Blob(['x']) })).toBe(60);
	});
});

describe('Aus dem Blatt „Später“', () => {
	it('ist es fertig, sobald die Antwort da ist, nicht erst nach dem Nachladen; die Zeile dahinter wartet noch', async () => {
		kit.laden = () => new Promise((r) => setTimeout(r, 300));
		let ergebnis: string | null | undefined;
		void verschieben(sieb, '2027-01-08').then((x) => (ergebnis = x));
		await vor(301);
		expect([ergebnis, aufgabe_stand(7)]).toEqual([null, 'unterwegs']);
		expect(texte()).toEqual(['„Sieb reinigen“ verschoben auf den 8.\u00a0Januar 2027.']);
		await vor(400);
		expect(aufgabe_stand(7)).toBeUndefined();
	});

	it('bleibt es bei einem Nein offen und sagt, warum', async () => {
		antwortet = { nach: 10, mit: { type: 'failure', data: { fehler: 'Höchstens um einen Monat.' } } };
		let ergebnis: string | null | undefined;
		void verschieben(sieb, '2027-06-08').then((x) => (ergebnis = x));
		await vor(20);
		expect([ergebnis, texte()]).toEqual(['Höchstens um einen Monat.', []]);
	});

	it('läuft zu der Aufgabe schon etwas, geht nichts hinaus, und das Blatt sagt es', async () => {
		void schnell_erledigen(sieb);
		let ergebnis: string | null | undefined;
		void verschieben(sieb, '2027-01-08').then((x) => (ergebnis = x));
		await vor(10);
		expect(ergebnis).toBe('Einen Moment, dazu läuft noch etwas.');
		await vor(1000);
		expect(aufrufe).toHaveLength(1);
	});
});
