/** Nachladen in Pleje (lib/nachlesen.ts). Dass dabei nie die Seite verloren geht, prüft still.test.ts. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const kit = vi.hoisted(() => ({ gelungen: 0, was: [] as unknown[] }));
/** Wie SvelteKit: holt die Daten der Seite mit `window.fetch` und zeigt sie. Ohne Antwort wartet es. */
const holen = async (was: unknown) => {
	await window.fetch(new URL('/geraete/__data.json', location.href), {});
	kit.gelungen++;
	kit.was.push(was);
};
vi.mock('$app/state', () => ({ navigating: { to: null }, page: { state: {}, data: {} } }));
vi.mock('$app/navigation', () => ({ invalidate: (was: string, behalten: boolean) => holen([was, behalten]), refreshAll: () => holen('alles') }));
vi.mock('../src/lib/wecken', () => ({ server_abwarten: async () => da }));

let da = true;
let antwort: () => Promise<Response>;
let m: typeof import('../src/lib/nachlesen');
const gut = async () => new Response('{"type":"data"}', { headers: { 'content-type': 'application/json', 'x-sveltekit-version': '7' } });
beforeEach(async () => {
	vi.useFakeTimers();
	vi.resetModules();
	vi.stubGlobal('location', new URL('https://pleje.example.org/geraete'));
	vi.stubGlobal('window', { fetch: () => antwort() });
	vi.stubGlobal('document', new EventTarget());
	m = await import('../src/lib/nachlesen');
	[da, antwort, kit.gelungen, kit.was] = [true, gut, 0, []];
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});
const vor = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('Laden', () => {
	it('lässt ein offenes Einstellungsblatt offen; Herunterziehen holt alles', async () => {
		expect([await m.laden(), await m.alles_laden()]).toEqual([true, true]);
		expect(kit.was).toEqual([['app:pflege', true], 'alles']);
	});

	it('nach einem Seitenwechsel wartet niemand mehr auf die Seite davor, auf die neue schon', async () => {
		antwort = () => new Promise(() => {});
		const fertig: boolean[] = [];
		void m.laden().then((x) => fertig.push(x));
		await vor(50);
		m.seite_gewechselt();
		await vor(1);
		expect(fertig).toEqual([false]);
		antwort = gut;
		expect(await m.laden()).toBe(true);
	});
});

describe('Nachlesen', () => {
	it('versucht es weiter, bis es wirklich gelang, und dann nicht noch einmal', async () => {
		antwort = async () => new Response('', { status: 502 });
		let erstes: boolean | undefined;
		void m.nachlesen().then((x) => (erstes = x));
		await vor(10);
		expect(erstes).toBe(false);
		antwort = gut;
		await vor(10_100);
		expect(kit.gelungen).toBe(1);
		await vor(200_000);
		expect(kit.gelungen).toBe(1);
	});

	it('eben aufgewacht fängt es neu an: Der Abruf von davor hängt in einer Leitung, die es nicht mehr gibt', async () => {
		antwort = () => new Promise(() => {});
		void m.nachlesen();
		await vor(1000);
		antwort = gut;
		expect(await m.aufgewacht()).toBe(true);
		expect(kit.gelungen).toBe(1);
		// Und der alte versucht es nicht später noch einmal.
		await vor(60_000);
		expect(kit.gelungen).toBe(1);
	});

	it('ohne etwas davor lädt es beim Aufwachen genau einmal', async () => {
		expect(await m.aufgewacht()).toBe(true);
		await vor(60_000);
		expect(kit.gelungen).toBe(1);
	});

	it('ist der Server weg, fragt es ihn erst gar nicht nach Daten', async () => {
		da = false;
		antwort = vi.fn(gut);
		void m.nachlesen();
		await vor(35_000);
		expect(antwort).not.toHaveBeenCalled();
		da = true;
		await vor(10_100);
		expect(kit.gelungen).toBe(1);
	});
});
