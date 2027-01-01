/**
 * Server-Sent Events für Home Assistant und andere (docs/api.md,
 * „Ereignisse“). Alle 25 Sekunden ein Kommentar, damit keine Zwischenstelle
 * die stille Leitung für tot hält.
 */
import type { RequestHandler } from './$types';
import { strom_registrieren, zuhoeren } from '#lib/server/ereignisse';

const HERZSCHLAG_MS = 25_000;

export const GET: RequestHandler = ({ request, locals }) => {
	const freigabe = locals.schluessel?.haFreigaben;
	const kodierer = new TextEncoder();
	let aufraeumen = () => {};
	const strom = new ReadableStream<Uint8Array>({
		start(steuerung) {
			const schreiben = (text: string) => {
				try {
					steuerung.enqueue(kodierer.encode(text));
				} catch {
					aufraeumen();
				}
			};
			schreiben('retry: 3000\n: verbunden\n\n');
			const abmelden = zuhoeren((e) => {
				const daten = e.art === 'aufgabe_erledigt' && freigabe && !freigabe.namen ? { ...e.daten, wer: null } : e.daten;
				schreiben(`event: ${e.art}\ndata: ${JSON.stringify(daten)}\n\n`);
			});
			const herz = setInterval(() => schreiben(': herzschlag\n\n'), HERZSCHLAG_MS);
			herz.unref?.();
			let austragen = () => {};
			aufraeumen = () => {
				aufraeumen = () => {};
				clearInterval(herz);
				abmelden();
				austragen();
				try {
					steuerung.close();
				} catch {
					// schon zu
				}
			};
			austragen = strom_registrieren(() => aufraeumen(), locals.schluessel?.id);
			request.signal.addEventListener('abort', () => aufraeumen());
		},
		cancel: () => aufraeumen()
	});
	return new Response(strom, {
		headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' }
	});
};
