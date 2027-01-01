import type { Zugang } from './zugang';

const ZEITLIMIT_MS = 8000;

type Frage = string | { type: 'weather/subscribe_forecast'; entity_id: string; forecast_type: 'daily' };

/** Der Supervisor hat seinen eigenen Weg, sonst liegt sie neben der REST-Schnittstelle. */
export const websocket_adresse = (url: string) => `${url.replace(/\/+$/, '').replace(/^http/, 'ws')}${/^https?:\/\/supervisor\/core\/?$/.test(url) ? '/websocket' : '/api/websocket'}`;

/** Stellt alle Fragen in einer Verbindung. Wirft, wenn eine davon scheitert. */
export function fragen(z: Zugang, was: readonly Frage[]): Promise<unknown[]> {
	return new Promise((fertig, scheitern) => {
		const ws = new WebSocket(websocket_adresse(z.url));
		const antworten: unknown[] = [];
		let offen = was.length;
		const ende = (fehler?: string) => {
			clearTimeout(uhr);
			ws.onmessage = ws.onerror = ws.onclose = null;
			ws.close();
			if (fehler) scheitern(new Error(fehler));
			else fertig(antworten);
		};
		const uhr = setTimeout(() => ende('Home Assistant antwortet nicht über Websocket.'), ZEITLIMIT_MS);
		// Der Browser-Baustein nennt keinen Grund, auch Node nicht.
		ws.onerror = () => ende('Die Websocket-Verbindung zu Home Assistant kam nicht zustande.');
		ws.onclose = () => ende('Home Assistant hat die Websocket-Verbindung geschlossen.');
		ws.onmessage = (e) => {
			let m: { type?: string; id?: number; success?: boolean; result?: unknown; event?: { forecast?: unknown }; error?: { code?: string } };
			try {
				m = JSON.parse(String(e.data));
			} catch {
				return ende('Home Assistant schickt über Websocket etwas anderes als JSON.');
			}
			// `null` ist auch JSON. Hier geworfen, beendete es den ganzen Server.
			if (typeof m !== 'object' || m === null) return ende('Home Assistant schickt über Websocket etwas anderes als erwartet.');
			if (m.type === 'auth_required') ws.send(JSON.stringify({ type: 'auth', access_token: z.schluessel }));
			else if (m.type === 'auth_invalid') ende('Home Assistant lehnt den Token über Websocket ab.');
			else if (m.type === 'auth_ok') was.forEach((frage, i) => {
				const daten = typeof frage === 'string' ? { type: frage } : frage;
				ws.send(JSON.stringify({ id: i + 1, ...daten }));
			});
			else if (m.id && m.id > 0 && m.id <= was.length && !(m.id - 1 in antworten)) {
				const frage = was[m.id - 1];
				if (m.type === 'result' && !m.success) {
					const art = typeof frage === 'string' ? frage : frage.type;
					return ende(`Home Assistant lehnt „${art}“ ab: ${m.error?.code ?? 'ohne Grund'}.`);
				}
				// Ein Abo bestätigt zuerst den Auftrag. Erst danach kommt die Tagesvorhersage.
				if (typeof frage === 'string' && m.type === 'result') antworten[m.id - 1] = m.result;
				else if (typeof frage !== 'string' && m.type === 'event') antworten[m.id - 1] = m.event?.forecast;
				else return;
				if (--offen === 0) ende();
			}
		};
	});
}
