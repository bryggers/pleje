/** Home Assistant, Styr und Vink als Attrappen hinter `fetch`, für die Tests. Geräte und Räume nennt Home Assistant nur über Websocket. */
import { vi } from 'vitest';
import type { Register } from '#lib/ha_zusammen';

export const HA = 'http://ha.test:8123';
export const STYR = 'http://styr.test:3000';
export const TOKEN = 'eyJ.gut.token';
export const STYR_KEY = 'styr_' + 'a'.repeat(32);

export const VINK = 'http://vink.test:3000';
export const VINK_KEY = 'vink_' + 'a'.repeat(32);

export type Ruf = { method: string; url: string; auth: string | null; /** Kennung des Absenders beim Trennen. */ instanz: string | null; body: any };

/**
 * `styr.verbund` entscheidet, was Styr auf `POST /api/v1/verbund` antwortet;
 * ohne ist es eine alte Fassung (404).
 */
export function welt(o: { states?: Record<string, string>; /** Termine je Kalender, wie Home Assistant sie schickt. */ kalender?: Record<string, object[]>; mehr?: object[]; /** Was in den Listen der Geräte, Entities und Räume steht. */ register?: Partial<Register>; verlauf?: string | null; styr?: { verbund?: (b: any) => [number, object]; vorrat?: object[]; /** Womit Styr auf eine Buchung antwortet, wenn nicht mit 200. */ buchen?: number; instanz?: string; /** Was Styr zu `pleje` sagt, wenn man es nach dem Verbund fragt. */ sicht?: string; /** Dieselbe Attrappe unter einer zweiten Adresse. */ auch?: string; /** Läuft einmal, bevor sie auf die Prüfung antwortet. */ bei_info?: () => Promise<unknown>; /** Was statt Styr auf das Trennen antwortet, etwa ein Proxy davor. */ statt_trennen?: [number, object]; auch_instanz?: string; liste?: { id: string; name: string }[] }; vink?: { stoerung?: number; /** Was Vink zu `pleje` sagt, wenn man es nach dem Verbund fragt. */ sicht?: string }; nach_dienst?: (dienst: string, daten: any) => Promise<void> | void } = {}) {
	const rufe: Ruf[] = [];
	const j = (status: number, d: unknown) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } });
	const states = { ...o.states };
	const kalender = { ...o.kalender };
	const styr_keys = new Set([STYR_KEY]);
	/** Was in Styr offen auf der Einkaufsliste steht. */
	const liste = o.styr?.liste ?? [];
	const vink_keys = new Set([VINK_KEY]);
	/** Wer hier drinsteht, antwortet gerade nicht. */
	const aus = new Set<string>();
	/** `STARTING`, solange Home Assistant noch hochfährt. */
	const ha = { state: 'RUNNING' };
	vi.stubGlobal('fetch', async (ziel: string | URL, init: RequestInit = {}) => {
		const url = new URL(String(ziel));
		const auth = new Headers(init.headers).get('authorization');
		const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
		const method = init.method ?? 'GET';
		if (aus.has(url.origin)) throw new TypeError('fetch failed');
		rufe.push({ method, url: url.href, auth, instanz: new Headers(init.headers).get('x-instanz'), body });
		if (url.origin === HA) {
			if (auth !== `Bearer ${TOKEN}`) return j(401, {});
			if (url.pathname === '/api/config') return j(200, { version: '2026.12.2', location_name: 'Zuhause', components: [], state: ha.state });
			if (url.pathname === '/api/states') {
				return j(200, [...Object.entries(states).map(([entity_id, state]) => ({ entity_id, state, attributes: {}, last_changed: '2026-12-01T10:00:00Z' })), ...(o.mehr ?? [])]);
			}
			if (url.pathname.startsWith('/api/calendars/')) {
				const termine = kalender[decodeURIComponent(url.pathname.split('/').at(-1)!)];
				return termine ? j(200, termine) : j(404, {});
			}
			if (url.pathname.startsWith('/api/history/')) return j(200, o.verlauf == null ? [] : [[{ state: o.verlauf }]]);
			if (method === 'POST') {
				// Home Assistant hat es schon getan, die Antwort ist noch unterwegs.
				await o.nach_dienst?.(url.pathname.replace('/api/services/', ''), body);
				return j(200, {});
			}
			return j(404, {});
		}
		if (url.origin === STYR || (o.styr?.auch && url.origin === o.styr.auch)) {
			if (!styr_keys.has(auth?.slice(7) ?? '')) return j(401, { fehler: 'nein' });
			if (url.pathname === '/api/v1/info') {
				const f = o.styr?.bei_info;
				if (o.styr) delete o.styr.bei_info;
				await f?.();
			}
			if (url.pathname === '/api/v1/info') return j(200, { app: 'styr', version: '0.2.0', instanz_id: (url.origin === STYR ? null : o.styr?.auch_instanz) ?? o.styr?.instanz ?? 'styr-1', haushalt_name: 'Test', link: STYR });
			if (url.pathname === '/api/v1/vorrat/buchen') return o.styr?.buchen ? j(o.styr.buchen, { fehler: 'ging nicht' }) : j(200, { buchung_id: 'b-1' });
			if (url.pathname === '/api/v1/vorrat') return j(200, { bestand: o.styr?.vorrat ?? [] });
			if (url.pathname === '/api/v1/verbund/pleje' && method === 'DELETE' && o.styr?.statt_trennen) return j(...o.styr.statt_trennen);
			if (url.pathname === '/api/v1/liste' && method === 'POST') {
				const da = body.doppelt === false ? liste.find((p) => p.name.toLowerCase() === body.name.toLowerCase()) : undefined;
				const posten = da ?? { id: `p-${liste.length + 1}`, name: body.name };
				if (!da) liste.push(posten);
				return j(da ? 200 : 201, { posten, schon_drauf: !!da });
			}
			if (url.pathname === '/api/v1/liste') return j(200, { offen: liste });
			if (url.pathname.startsWith('/api/v1/liste/') && method === 'DELETE') {
				const i = liste.findIndex((p) => p.id === url.pathname.split('/').at(-1));
				return i < 0 ? j(404, { fehler: 'gibt es nicht' }) : (liste.splice(i, 1), j(200, { geloescht: true }));
			}
			if (url.pathname === '/api/v1/verbund' && method === 'GET' && o.styr?.sicht) return j(200, { pleje: { stand: o.styr.sicht, url: null, gegenseitig: true } });
			if (url.pathname === '/api/v1/verbund' && method === 'POST' && o.styr?.verbund) {
				const [status, d] = o.styr.verbund(body);
				if ('schluessel' in d) styr_keys.add((d as { schluessel: string }).schluessel);
				return j(status, d);
			}
			if (url.pathname === '/api/v1/verbund/pleje' && method === 'DELETE') return j(200, { app: 'pleje', getrennt: true });
			return j(404, { fehler: 'gibt es nicht' });
		}
		if (url.origin === VINK && o.vink) {
			if (!vink_keys.has(auth?.slice(7) ?? '')) return j(401, { fehler: 'nein' });
			if (o.vink.stoerung) return j(o.vink.stoerung, { fehler: 'gestört' });
			if (url.pathname === '/api/v1/info') return j(200, { app: 'vink', version: '0.2.0', instanz_id: 'vink-1', haushalt_name: null, link: VINK });
			if (url.pathname === '/api/v1/alarme' && method === 'PUT') return j(200, { feuernd: body.alarme.length, neu: 0, behoben: 0 });
			if (url.pathname === '/api/v1/verbund' && method === 'GET') return j(200, { pleje: { stand: o.vink.sicht } });
			if (url.pathname === '/api/v1/verbund' && method === 'POST') {
				const eigener = 'vink_' + 'b'.repeat(32);
				if (body.brauche_schluessel) vink_keys.add(eigener);
				return j(200, { app: 'vink', instanz_id: 'vink-1', version: '0.2.0', link: VINK, gegenseitig: true, ...(body.brauche_schluessel ? { schluessel: eigener } : {}) });
			}
			if (url.pathname === '/api/v1/verbund/pleje' && method === 'DELETE') return j(200, { app: 'pleje', getrennt: true });
			return j(404, { fehler: 'gibt es nicht' });
		}
		throw new TypeError('fetch failed');
	});
	const register: Register = { geraete: [], entities: [], raeume: [], ...o.register };
	/** Was Pleje über Websocket gefragt hat. `stumm`: Die Verbindung steht, aber es kommt nichts. `ablehnen`: So heißt der Fehler. `unsinn`: Das schickt die Gegenseite statt einer Begrüßung. */
	const ws = { fragen: [] as string[], verbindungen: 0, stumm: false, ablehnen: null as string | null, unsinn: null as string | null };
	const antworten: Record<string, (() => unknown) | undefined> = {
		'config/device_registry/list': () => register.geraete,
		'config/entity_registry/list_for_display': () => ({ entity_categories: { '0': 'config', '1': 'diagnostic' }, entities: register.entities }),
		'config/area_registry/list': () => register.raeume
	};
	vi.stubGlobal('WebSocket', class {
		onmessage: ((e: { data: string }) => void) | null = null;
		onerror: (() => void) | null = null;
		onclose: (() => void) | null = null;
		constructor(ziel: string) {
			const url = new URL(ziel);
			ws.verbindungen++;
			const da = url.href === `${HA.replace('http', 'ws')}/api/websocket` && !aus.has(HA);
			setTimeout(() => {
				if (ws.unsinn !== null) return this.onmessage?.({ data: ws.unsinn });
				if (da) this.#sagen({ type: 'auth_required', ha_version: '2026.12.2' });
				else this.onerror?.();
			});
		}
		#sagen(m: object) {
			if (!ws.stumm) this.onmessage?.({ data: JSON.stringify(m) });
		}
		send(text: string) {
			const m = JSON.parse(text);
			setTimeout(() => {
				if (m.type === 'auth') return this.#sagen(m.access_token === TOKEN ? { type: 'auth_ok' } : { type: 'auth_invalid', message: 'nein' });
				ws.fragen.push(m.type);
				if (m.type === 'weather/subscribe_forecast' && !ws.ablehnen) {
					this.#sagen({ id: m.id, type: 'result', success: true });
					this.#sagen({ id: m.id, type: 'event', event: { type: 'daily', forecast: [{ datetime: '2027-01-03T11:00:00Z', templow: -2 }] } });
					return;
				}
				const f = antworten[m.type];
				this.#sagen(f && !ws.ablehnen ? { id: m.id, type: 'result', success: true, result: f() } : { id: m.id, type: 'result', success: false, error: { code: ws.ablehnen ?? 'unknown_command' } });
			});
		}
		close() {
			setTimeout(() => this.onclose?.());
		}
	});
	return { rufe, states, kalender, aus, ha, liste, styr_keys, register, ws };
}
