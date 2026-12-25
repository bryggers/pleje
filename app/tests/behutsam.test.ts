/** Eine Antwort an SvelteKit weitergeben, ohne dass es je an ihr scheitert (lib/behutsam.ts). */
import { describe, expect, it, vi } from 'vitest';
import { behutsam_holen } from '#lib/behutsam';

const text = (s: string) => new TextEncoder().encode(s);
/** Eine Antwort in Stücken. `abriss`: Danach ist die Verbindung weg, sonst ist sie zu Ende. */
const in_stuecken = (stuecke: string[], abriss: boolean, art = 'text/sveltekit-data') => {
	let nr = 0;
	const strom = new ReadableStream<Uint8Array>({
		pull: (c) => (nr < stuecke.length ? c.enqueue(text(stuecke[nr++])) : abriss ? c.error(new TypeError('Load failed')) : c.close())
	});
	return new Response(strom, { status: 200, headers: { 'content-type': art, 'x-sveltekit-version': '7' } });
};
/** Was SvelteKit davon zu sehen bekommt. `null`: nichts, es wartet. */
async function gesehen(antwort: Response | Error) {
	const gescheitert = vi.fn();
	const p = behutsam_holen(async () => (antwort instanceof Error ? Promise.reject(antwort) : antwort), { signal: new AbortController().signal, gescheitert });
	const a = await Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), 20))]);
	return { text: a && (await a.text()), kopf: a?.headers.get('x-sveltekit-version'), gescheitert: gescheitert.mock.calls.length };
}

describe('Eine Antwort für SvelteKit', () => {
	it('geht ganz durch, mit ihren Kopfzeilen, auch in krummen Stücken und ohne Umbruch am Ende', async () => {
		expect(await gesehen(in_stuecken(['{"a"', ':1}\n{"b":', '2}\n', '{"c":3}'], false))).toEqual({ text: '{"a":1}\n{"b":2}\n{"c":3}', kopf: '7', gescheitert: 0 });
	});
	it('reißt sie in der ersten Zeile ab, erfährt es davon nichts', async () => {
		expect(await gesehen(in_stuecken(['{"a"', ':'], true))).toMatchObject({ text: null, gescheitert: 1 });
		expect(await gesehen(in_stuecken([], false))).toMatchObject({ text: null, gescheitert: 1 });
	});
	it('reißt sie später ab, fehlt nur der Rest, nie eine halbe Zeile', async () => {
		expect(await gesehen(in_stuecken(['{"a":1}\n{"b"', ':2'], true))).toMatchObject({ text: '{"a":1}\n' });
	});
	it('ein Fehler des Servers, eine fremde Seite oder kein Netz kommt nicht an, ein klares Nein schon', async () => {
		for (const a of [new Response('x', { status: 502 }), in_stuecken(['<h1>Anmelden</h1>'], false, 'text/html'), new TypeError('Load failed')]) expect(await gesehen(a)).toMatchObject({ text: null, gescheitert: 1 });
		expect(await gesehen(new Response('{"message":"weg"}', { status: 404 }))).toMatchObject({ text: '{"message":"weg"}', gescheitert: 0 });
	});
});
