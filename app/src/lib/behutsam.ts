/**
 * SvelteKit nur Antworten geben, an denen es nicht scheitert. Bekommt es eine schlechte, lädt es die ganze Seite neu
 * oder zeigt die Fehlerseite, und weg ist, was dastand und was in einem Blatt gerade getippt war.
 */

/**
 * SvelteKit liest die Antwort zeilenweise. Reißt sie unterwegs ab, fehlt der Rest
 * eben: Eine halbe Zeile hielte es für einen Fehler. Ganz abwarten geht auch
 * nicht, was eine Seite nachreicht, steht erst in den späteren.
 */
async function* ganze_zeilen(strom: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array<ArrayBuffer>, void> {
	const leser = strom.getReader();
	let rest = new Uint8Array();
	try {
		for (;;) {
			const teil = await leser.read().catch(() => null);
			if (!teil) return;
			if (teil.done) {
				if (rest.length) yield rest;
				return;
			}
			const da = new Uint8Array(rest.length + teil.value.length);
			da.set(rest);
			da.set(teil.value, rest.length);
			const ende = da.lastIndexOf(10) + 1;
			if (ende) yield da.slice(0, ende);
			rest = da.slice(ende);
		}
	} finally {
		void leser.cancel().catch(() => undefined);
	}
}

/**
 * Holt die Antwort auf `__data.json` für SvelteKit. Taugt sie nichts, bekommt es gar keine und wartet, bis das
 * nächste Nachladen dieses ablöst. `gescheitert` sagt es dem, der darauf wartet.
 */
export async function behutsam_holen(holen: (signal: AbortSignal) => Promise<Response>, { signal, gescheitert }: { signal: AbortSignal; gescheitert: () => void }): Promise<Response> {
	// Der Abbruch gilt nur, bis die erste Zeile da ist. Danach risse er die Antwort mitten durch.
	const halt = new AbortController();
	const abbrechen = () => halt.abort();
	signal.addEventListener('abort', abbrechen, { once: true });
	const a = await holen(halt.signal).catch(() => null);
	// Ein 4xx geht durch, das Gezeigte gibt es dann nicht mehr. HTML schickt hier nur jemand anders, etwa eine Anmeldeseite davor.
	const brauchbar = a?.body && a.status < 500 && !a.headers.get('content-type')?.includes('html');
	const zeilen = brauchbar ? ganze_zeilen(a.body!) : null;
	const erste = (await zeilen?.next())?.value || null;
	signal.removeEventListener('abort', abbrechen);
	if (!a || !zeilen || !erste) {
		if (!brauchbar) void a?.body?.cancel();
		gescheitert();
		return new Promise(() => {});
	}
	const antwort = new ReadableStream<Uint8Array>({
		start: (c) => c.enqueue(erste),
		async pull(c) {
			const { value } = await zeilen.next();
			if (value) c.enqueue(value);
			else c.close();
		},
		cancel: () => void zeilen.return()
	});
	return new Response(antwort, a);
}
