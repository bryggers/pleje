/**
 * Still nachladen (`lib/still.ts`): Scheitert es, bekommt SvelteKit gar keine
 * Antwort. Mit einer schlechten ersetzte es die ganze Seite, samt dem, was in
 * einem Blatt gerade getippt war.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('$app/navigation', () => ({ goto: async () => undefined }));
vi.mock('$app/state', () => ({ navigating: { to: null }, page: { state: {} } }));

/** Wie SvelteKit: holt die Daten der Seite mit `window.fetch` und merkt sich, was es davon zu sehen bekam. */
let sah: unknown[];
let holt: string;
const invalidate = async () => {
	await Promise.resolve();
	const a = await window.fetch(new URL(holt, location.href), {}).catch((f: Error) => f.name);
	sah.push(typeof a === 'string' ? a : [a.status, await a.text()]);
};

let antwort: (signal?: AbortSignal | null) => Promise<Response>;
let still: (typeof import('#lib/still'))['still'];
const json = (status: number, inhalt = '{"type":"data"}') => async () => new Response(inhalt, { status, headers: { 'content-type': 'text/sveltekit-data', 'x-sveltekit-version': '7' } });
const vor = (ms: number) => vi.advanceTimersByTimeAsync(ms);
beforeEach(async () => {
	vi.useFakeTimers();
	vi.resetModules();
	vi.stubGlobal('location', new URL('https://app.example.org/zettel/97?von=/liste'));
	vi.stubGlobal('document', new EventTarget());
	vi.stubGlobal('window', { fetch: (_was: unknown, wie?: RequestInit) => antwort(wie?.signal) });
	({ still } = await import('#lib/still'));
	[antwort, sah, holt] = [json(200), [], '/zettel/97/__data.json?von=%2Fliste&x-sveltekit-invalidated=01'];
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

test('gelingt es, bekommt SvelteKit die Antwort wie sonst', async () => {
	expect(await still(invalidate)).toBe(true);
	expect(sah).toEqual([[200, '{"type":"data"}']]);
});

describe('Die Seite erfährt es nicht:', () => {
	test.each([
		['der Server ist kaputt', json(502)],
		['eine Anmeldeseite davor', async () => new Response('<h1>Anmelden</h1>', { headers: { 'content-type': 'text/html' } })],
		['kein Netz', async () => Promise.reject(new TypeError('Load failed'))]
	] as [string, () => Promise<Response>][])('%s', async (_was, a) => {
		antwort = a;
		expect(await still(invalidate)).toBe(false);
		await vor(60_000);
		expect(sah).toEqual([]);
		// Beim nächsten Mal geht es wieder.
		antwort = json(200);
		expect(await still(invalidate)).toBe(true);
	});

	/** Eine Antwort in Stücken, nach dem letzten reißt sie ab. */
	const gerissen = (...stuecke: string[]) => {
		let nr = 0;
		const strom = new ReadableStream({ pull: (c) => (nr < stuecke.length ? c.enqueue(new TextEncoder().encode(stuecke[nr++])) : c.error(new TypeError('Load failed'))) });
		return async () => new Response(strom, { headers: { 'content-type': 'text/sveltekit-data', 'x-sveltekit-version': '7' } });
	};
	test('die Antwort reißt in der ersten Zeile ab', async () => {
		antwort = gerissen('{"type":"da', 'ta","nodes":[');
		expect(await still(invalidate)).toBe(false);
		await vor(60_000);
		expect(sah).toEqual([]);
	});

	test('sie reißt danach ab: Was ganz ankam, gilt, die halbe Zeile fehlt einfach', async () => {
		antwort = gerissen('{"type":"data"}\n{"type":"ch', 'unk"');
		expect(await still(invalidate)).toBe(true);
		expect(sah).toEqual([[200, '{"type":"data"}\n']]);
	});

	test('sie bleibt mitten in der ersten Zeile stehen', async () => {
		antwort = async (signal) => new Response(new ReadableStream({ start: (c) => (c.enqueue(new TextEncoder().encode('{"halb')), signal!.addEventListener('abort', () => c.error(signal!.reason))) }), { headers: { 'content-type': 'text/sveltekit-data', 'x-sveltekit-version': '7' } });
		let fertig: boolean | undefined;
		void still(invalidate).then((x) => (fertig = x));
		await vor(10_100);
		expect([fertig, sah]).toEqual([false, []]);
	});

	test('sie hängt: Nach zehn Sekunden wartet niemand mehr, und der Abruf ist abgebrochen', async () => {
		let abgebrochen = false;
		antwort = (signal) => new Promise((_ja, nein) => signal!.addEventListener('abort', () => ((abgebrochen = true), nein(signal!.reason))));
		let fertig: boolean | undefined;
		void still(invalidate).then((x) => (fertig = x));
		await vor(9900);
		expect(fertig).toBeUndefined();
		await vor(200);
		expect([fertig, abgebrochen, sah]).toEqual([false, true, []]);
	});

	test('jemand bricht es ab', async () => {
		antwort = () => new Promise(() => {});
		const halt = new AbortController();
		let fertig: boolean | undefined;
		void still(invalidate, halt.signal).then((x) => (fertig = x));
		await vor(50);
		halt.abort();
		await vor(1);
		expect([fertig, vi.getTimerCount()]).toEqual([false, 0]);
	});
});

test('ein klares Nein geht durch: Das Gezeigte gibt es dann nicht mehr', async () => {
	antwort = json(404, '{"message":"weg"}');
	await still(invalidate);
	expect(sah).toEqual([[404, '{"message":"weg"}']]);
});

test('was eine Seite nachreicht, hält den Rest nicht auf', async () => {
	let spaet!: ReadableStreamDefaultController<Uint8Array>;
	let abruf: AbortSignal | null | undefined;
	antwort = async (signal) => ((abruf = signal), new Response(new ReadableStream({ start: (c) => ((spaet = c), c.enqueue(new TextEncoder().encode('{"erst":1}\n'))) }), { headers: { 'content-type': 'text/sveltekit-data', 'x-sveltekit-version': '7' } }));
	const gelesen: string[] = [];
	const wie_kit = async () => {
		const leser = (await window.fetch(new URL(holt, location.href), {})).body!.getReader();
		gelesen.push(new TextDecoder().decode((await leser.read()).value));
		void leser.read().then((x) => gelesen.push(new TextDecoder().decode(x.value)));
	};
	const halt = new AbortController();
	expect(await still(wie_kit, halt.signal)).toBe(true);
	expect(gelesen).toEqual(['{"erst":1}\n']);
	// Was danach abgebrochen wird, gilt dem nächsten. Hier risse es die Antwort mitten durch.
	halt.abort();
	expect(abruf?.aborted).toBe(false);
	spaet.enqueue(new TextEncoder().encode('da'));
	spaet.enqueue(new TextEncoder().encode('nn\n'));
	await vor(1);
	expect(gelesen).toEqual(['{"erst":1}\n', 'dann\n']);
});

test('rührt andere Abrufe nicht an', async () => {
	holt = '/anderes/__data.json';
	antwort = json(502);
	await still(invalidate);
	expect(sah).toEqual([[502, '{"type":"data"}']]);
});
