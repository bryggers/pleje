/** Nachladen in Pleje (lib/nachlesen.ts). Dass dabei nie die Seite verloren geht, prüft still.test.ts. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const kit = vi.hoisted(() => ({ gelungen: 0, was: [] as unknown[], page: { state: {}, data: {} as object, url: new URL('https://pleje.example.org/geraete') } }));
/** Wie SvelteKit: holt die Daten der Seite mit `window.fetch` und zeigt sie. Ohne Antwort wartet es. */
const holen = async (was: unknown) => {
	await window.fetch(new URL(`${kit.page.url.pathname}/__data.json`, kit.page.url), {});
	kit.gelungen++;
	kit.was.push(was);
	kit.page.data = {};
};
vi.mock('$app/state', () => ({ navigating: { to: null }, page: kit.page }));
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
	[da, antwort, kit.gelungen, kit.was, kit.page.url] = [true, gut, 0, [], new URL('https://pleje.example.org/geraete')];
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});
const vor = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** Eine andere Seite ist da. */
function wechseln() {
	Object.assign(kit.page, { url: new URL('https://pleje.example.org/material'), data: {} });
	m.seite_gewechselt();
}
const haengt = () => new Promise<Response>(() => {});

describe('Laden', () => {
	it('lässt ein offenes Einstellungsblatt offen; Herunterziehen holt alles', async () => {
		expect([await m.laden(), await m.alles_laden()]).toEqual([true, true]);
		expect(kit.was).toEqual([['app:pflege', true], 'alles']);
	});

	it('tippt jemand weiter, lädt es dort noch einmal: Der Rahmen kennt die neuen Zahlen noch nicht', async () => {
		antwort = haengt;
		const geladen = m.laden();
		await vor(50);
		antwort = gut;
		wechseln();
		expect([await geladen, kit.gelungen]).toEqual([true, 1]);
	});

	it('wer nach dem Abhaken kurz in einer anderen App war: Fertig ist es erst mit den neuen Daten, sonst stünde die Zeile wieder da', async () => {
		antwort = haengt;
		const geladen = m.laden();
		await vor(50);
		antwort = () => new Promise((ja) => setTimeout(() => void gut().then(ja), 3000));
		void m.aufgewacht();
		let fertig: boolean | undefined;
		void geladen.then((x) => (fertig = x));
		await vor(2900);
		expect([fertig, kit.gelungen]).toEqual([undefined, 0]);
		await vor(200);
		expect([fertig, kit.gelungen]).toEqual([true, 1]);
	});

	it('kam nach dem Ja des Servers das Frische nicht, holt es Pleje nach: Sonst stünde weiter „noch 8 da“, und jemand füllte ein zweites Mal auf', async () => {
		antwort = async () => new Response('', { status: 502 });
		expect(await m.laden()).toBe(false);
		await vor(10);
		expect(kit.gelungen).toBe(0);
		antwort = gut;
		await vor(10_100);
		expect(kit.gelungen).toBe(1);
		await vor(200_000);
		expect(kit.gelungen).toBe(1);
	});

	it('wer herunterzieht und dann weitertippt, liest nicht „Keine Verbindung“', async () => {
		antwort = haengt;
		const gezogen = m.alles_laden();
		await vor(50);
		wechseln();
		expect([await gezogen, kit.gelungen]).toEqual([true, 0]);
		// Ist wirklich keine da, schon.
		antwort = async () => new Response('', { status: 502 });
		expect(await m.alles_laden()).toBe(false);
	});

	it('wer beim Herunterziehen kurz in einer anderen App war, auch nicht, wenn das Netz danach da ist', async () => {
		antwort = haengt;
		const ziehen = async () => {
			const gezogen = m.alles_laden();
			await vor(50);
			void m.aufgewacht();
			return gezogen;
		};
		const erstes = ziehen();
		await vor(60);
		antwort = gut;
		// Noch einmal weg und wieder da: Der Abruf von eben hängt auch.
		void m.aufgewacht();
		expect(await erstes).toBe(true);
		da = false;
		antwort = haengt;
		expect(await ziehen()).toBe(false);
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

	it('zeigt die nächste Seite nur den Stand von vorhin, liest es dort weiter', async () => {
		antwort = haengt;
		void m.nachlesen();
		await vor(50);
		wechseln();
		// So sagt es das Layout, sobald sie dasteht. Es wartet mit, statt sich mit dem alten Stand zufriedenzugeben.
		const danach = m.nachlesen();
		await vor(50);
		expect(kit.gelungen).toBe(0);
		antwort = gut;
		await vor(25_000);
		expect([await danach, kit.gelungen]).toEqual([true, 1]);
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
