/**
 * Was im Browser läuft und ohne Seite prüfbar ist: Mitteilungen auf diesem
 * Gerät, der Service Worker, das Aufwachen und was nach einer Aktion geschieht.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const page = vi.hoisted(() => ({ state: {}, data: {}, url: new URL('https://pleje.example.org/faellig') }));
const invalidate = vi.fn(async (_was: string, _behalten?: boolean) => void (page.data = {}));
/** Leer, außer in der Seitenleiste von Home Assistant. */
let basis = '';
const hinweis_zeigen = vi.fn((_h: { text: string; rueckgaengig?: () => Promise<void> }) => undefined);
vi.mock('$app/state', () => ({ navigating: { to: null }, page }));
vi.mock('$app/navigation', () => ({ invalidate }));
vi.mock('$app/forms', () => ({ deserialize: JSON.parse }));
vi.mock('../src/lib/pfad', () => ({ pfad: (p: string) => p, basis: () => basis }));
vi.mock('../src/lib/hinweis.svelte', () => ({ hinweis_zeigen }));

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	invalidate.mockClear();
	hinweis_zeigen.mockClear();
});

describe('Mitteilungen auf diesem Gerät', () => {
	type Anmeldung = { endpoint: string; toJSON: () => unknown; unsubscribe: () => Promise<boolean> };
	let hier: Anmeldung | null;
	let geschickt: { weg: string; koerper: { anmeldung?: { endpoint: string } } }[];
	let gefragt: number;
	let notification: { permission: string; requestPermission: () => Promise<string> };
	let dienst: { ready: Promise<unknown>; getRegistration: () => Promise<unknown>; register: ReturnType<typeof vi.fn> };
	const anmeldung = (endpoint: string): Anmeldung => ({ endpoint, toJSON: () => ({ endpoint }), unsubscribe: async () => ((hier = null), true) });
	const beide = { woche: true, abend: true };

	beforeEach(() => {
		[hier, geschickt, gefragt] = [null, [], 0];
		const registrierung = { pushManager: { getSubscription: async () => (gefragt++, hier), subscribe: async () => (hier = anmeldung('https://push.example.org/neu')) } };
		dienst = { ready: Promise.resolve(registrierung), getRegistration: async () => registrierung, register: vi.fn(async () => registrierung) };
		notification = { permission: 'granted', requestPermission: async () => 'granted' };
		vi.stubGlobal('navigator', { userAgent: 'iPhone', maxTouchPoints: 5, serviceWorker: dienst });
		vi.stubGlobal('window', { PushManager: {}, Notification: notification });
		vi.stubGlobal('Notification', notification);
		vi.stubGlobal('fetch', async (weg: string, o: { body: string }) => (geschickt.push({ weg, koerper: JSON.parse(o.body) }), { ok: true, status: 200 }));
	});

	it('melden den Service Worker als Modul an, sonst lehnt ihn jeder Browser ab', async () => {
		const { worker_anmelden } = await import('../src/lib/push');
		await worker_anmelden();
		expect(dienst.register).toHaveBeenCalledWith('/service-worker.js', { type: 'module' });
	});

	it('sind aus, wenn der Server das Gerät nicht mehr kennt, auch wenn der Browser noch eine Anmeldung hat', async () => {
		const { zustand_lesen } = await import('../src/lib/push');
		hier = anmeldung('https://push.example.org/alt');
		expect(await zustand_lesen(true, [])).toBe('aus');
		expect(await zustand_lesen(true, ['https://push.example.org/alt'])).toBe('an');
	});

	it('zeigen sofort, was vermutlich gilt: Sonst rückten die Einstellungen, sobald der Browser geantwortet hat', async () => {
		const { vom_konto_abmelden, zustand_lesen, zustand_vermutet } = await import('../src/lib/push');
		const speicher = new Map<string, string>();
		vi.stubGlobal('localStorage', { getItem: (k: string) => speicher.get(k) ?? null, setItem: (k: string, w: string) => void speicher.set(k, w), removeItem: (k: string) => void speicher.delete(k) });
		const HIER = 'https://push.example.org/hier';
		const geraete = [{ endpunkt: HIER, woche: false, abend: true }];
		const AUS = { zustand: 'aus', arten: { woche: false, abend: false } };
		hier = anmeldung(HIER);
		// Beim allerersten Mal weiß es noch niemand.
		expect(zustand_vermutet(true, geraete)).toEqual(AUS);
		await zustand_lesen(true, [HIER]);
		expect(zustand_vermutet(true, geraete)).toEqual({ zustand: 'an', arten: { woche: false, abend: true } });
		// Hat der Push-Dienst das Gerät abgemeldet, gilt das Gemerkte nicht mehr.
		expect(zustand_vermutet(true, [])).toEqual(AUS);
		notification.permission = 'denied';
		expect(zustand_vermutet(true, geraete)).toEqual({ zustand: 'verweigert', arten: AUS.arten });
		notification.permission = 'granted';
		vi.stubGlobal('fetch', async () => ({ ok: true, status: 200 }));
		await vom_konto_abmelden();
		expect(speicher.size).toBe(0);
		vi.stubGlobal('localStorage', { getItem: () => { throw new Error('gesperrt'); } });
		expect(zustand_vermutet(true, geraete)).toEqual(AUS);
	});

	it('warten nicht für immer auf eine Antwort: Sonst bliebe der Schalter gesperrt', async () => {
		const { abmelden, anmelden, probe_senden } = await import('../src/lib/push');
		const { am_netz } = await import('../src/lib/netz');
		const fristen: number[] = [];
		const uhr = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => (fristen.push(ms), AbortSignal.abort(new DOMException('signal timed out', 'TimeoutError'))));
		vi.stubGlobal('fetch', async (_: string, { signal }: { signal: AbortSignal }) => Promise.reject(signal.reason));
		for (const tun of [() => anmelden('AAAA', beide, []), () => abmelden(), () => probe_senden()]) {
			hier = anmeldung('https://push.example.org/hier');
			expect(am_netz(await tun().then(() => null, (f: unknown) => f))).toBe(true);
		}
		expect(fristen).toHaveLength(3);
		uhr.mockRestore();
	});

	it('holen beim Einschalten eine frische Anmeldung statt der toten, und behalten eine, die der Server kennt', async () => {
		const { anmelden } = await import('../src/lib/push');
		hier = anmeldung('https://push.example.org/tot');
		expect(await anmelden('AAAA', beide, [])).toBe('an');
		await anmelden('AAAA', beide, ['https://push.example.org/neu']);
		expect(geschickt.map((g) => g.koerper.anmeldung?.endpoint)).toEqual(['https://push.example.org/neu', 'https://push.example.org/neu']);
	});

	it('fragen ohne Erlaubnis nicht nach der Anmeldung, daran blieb WebKit hängen', async () => {
		const { arten_lesen, zustand_lesen } = await import('../src/lib/push');
		notification.permission = 'default';
		expect(await arten_lesen([])).toEqual({ woche: false, abend: false });
		expect(await zustand_lesen(true, [])).toBe('aus');
		expect(gefragt).toBe(0);
	});

	it('lassen in der Seitenleiste in Ruhe, was Home Assistant gehört: Der Service Worker dort ist seiner', async () => {
		const { abmelden, anmelden, arten_lesen, mitteilung_schliessen, vom_konto_abmelden, zustand_lesen } = await import('../src/lib/push');
		const seine = 'https://push.example.org/home-assistant';
		hier = anmeldung(seine);
		const zu = vi.fn();
		Object.assign((await dienst.getRegistration()) as object, { getNotifications: async () => [{ close: zu }] });
		const kam: string[] = [];
		vi.stubGlobal('fetch', async (weg: string, o: { body: string | URLSearchParams }) => (kam.push(`${weg} ${o.body}`), { ok: true, status: 200 }));
		basis = '/api/hassio_ingress/abc123';
		try {
			expect([await zustand_lesen(true, [seine]), await arten_lesen([]), await anmelden('AAAA', beide, []), await abmelden()]).toEqual(['unmoeglich', { woche: false, abend: false }, 'unmoeglich', 'aus']);
			expect(await vom_konto_abmelden()).toBe(true);
			await mitteilung_schliessen('abend');
		} finally {
			basis = '';
		}
		expect(kam).toEqual(['/abmelden endpunkt=']);
		expect([hier?.endpoint, gefragt]).toEqual([seine, 0]);
		expect(zu).not.toHaveBeenCalled();
	});

	it('warten nicht für immer auf einen Service Worker, der nie kam', async () => {
		vi.useFakeTimers();
		const { anmelden } = await import('../src/lib/push');
		dienst.ready = new Promise(() => {});
		dienst.getRegistration = async () => undefined;
		let ende: string | null = null;
		void anmelden('AAAA', beide, []).then(() => (ende = 'an'), (f: Error) => (ende = f.message));
		await vi.advanceTimersByTimeAsync(11_000);
		expect(ende).toMatch(/Keine Verbindung/);
		expect(dienst.register).toHaveBeenCalledWith('/service-worker.js', { type: 'module' });
	});

	describe('beim Abmelden vom Konto', () => {
		let kam: string[];
		let status: number;
		let satz: string | undefined;
		beforeEach(() => {
			[kam, status, satz] = [[], 200, undefined];
			vi.stubGlobal('fetch', async (weg: string, o: { body: URLSearchParams }) => {
				if (!status) throw new TypeError('Load failed');
				kam.push(`${weg} ${o.body.get('endpunkt')}`);
				return { ok: status < 400, status, json: async () => (satz ? { fehler: satz } : Promise.reject(new SyntaxError('kein JSON'))) };
			});
			hier = anmeldung('https://push.example.org/alt');
		});

		it('gehen mit: Der Server erfährt das Gerät, danach endet die Anmeldung auch im Browser', async () => {
			const { vom_konto_abmelden } = await import('../src/lib/push');
			expect(await vom_konto_abmelden()).toBe(true);
			expect(kam).toEqual(['/abmelden https://push.example.org/alt']);
			expect(hier).toBeNull();
		});

		it('bleiben an, wenn das Abmelden nicht ankam', async () => {
			const { vom_konto_abmelden } = await import('../src/lib/push');
			for (status of [0, 502]) {
				expect(await vom_konto_abmelden()).toBeNull();
				expect(hier?.endpoint).toBe('https://push.example.org/alt');
			}
			// Unter der alten Adresse nimmt der Server nichts an und sagt, warum (server/ingress.ts).
			[status, satz] = [403, 'Unter dieser Adresse nimmt Pleje nichts an.'];
			expect([await vom_konto_abmelden(), hier?.endpoint]).toEqual([satz, 'https://push.example.org/alt']);
		});

		it('halten es nicht auf, wenn der Browser nichts dazu sagt', async () => {
			vi.useFakeTimers();
			const { vom_konto_abmelden } = await import('../src/lib/push');
			dienst.getRegistration = () => new Promise(() => {});
			const p = vom_konto_abmelden();
			await vi.advanceTimersByTimeAsync(2100);
			expect(await p).toBe(true);
			expect(kam).toEqual(['/abmelden ']);
		});
	});
});

describe('Service Worker', () => {
	type Ereignis = { request?: { mode: string; method: string; url: string }; respondWith?: (r: Promise<Response>) => void; notification?: unknown; waitUntil?: (p: Promise<unknown>) => void };
	const hoert: Record<string, (e: Ereignis) => void> = {};
	let clients: { url: string; focus: () => Promise<void>; postMessage: ReturnType<typeof vi.fn> }[];
	beforeEach(async () => {
		clients = [];
		vi.stubGlobal('self', { addEventListener: (n: string, h: (e: Ereignis) => void) => (hoert[n] = h), location: { origin: 'https://pleje.example.org' }, clients: { matchAll: async () => clients, openWindow: async () => undefined }, registration: {}, navigator: {} });
		vi.resetModules();
		await import('../src/service-worker');
	});
	const oeffnen = async (antwort: () => Promise<Response>) => {
		vi.stubGlobal('fetch', antwort);
		let r: Promise<Response> | undefined;
		hoert.fetch({ request: { mode: 'navigate', method: 'GET', url: 'https://pleje.example.org/faellig' }, respondWith: (x) => (r = x) });
		return (await r)!;
	};
	const kein_netz = () => Promise.reject(new TypeError('offline'));

	it('zeigt statt der leeren Seite des Proxys die eigene, lässt aber Plejes Fehlerseiten durch', async () => {
		for (const status of [502, 503, 504]) expect(await (await oeffnen(async () => new Response('Bad Gateway', { status }))).text()).toContain('Keine Verbindung');
		expect(await (await oeffnen(async () => new Response('Gestört', { status: 503, headers: { 'x-sveltekit-page': 'true' } }))).text()).toBe('Gestört');
		expect(await (await oeffnen(async () => new Response('Fällig'))).text()).toBe('Fällig');
	});

	/** Führt das Skript der Seite „Keine Verbindung“ aus. */
	async function seite_ohne_netz(antwortet: () => boolean) {
		vi.useFakeTimers();
		const skript = /<script>(.*)<\/script>/s.exec(await (await oeffnen(kein_netz)).text())![1];
		const hoerer: ((e: { data: unknown }) => void)[] = [];
		const location = { href: '', reload: vi.fn() };
		const nav = { serviceWorker: { addEventListener: (_: string, h: (e: { data: unknown }) => void) => hoerer.push(h) }, onLine: true };
		new Function('navigator', 'location', 'addEventListener', 'fetch', skript)(nav, location, () => {}, async () => ({ ok: antwortet() }));
		return { hoerer, location };
	}

	it('hört auf der Seite „Keine Verbindung“ auf den Tipp auf eine Mitteilung', async () => {
		const { hoerer, location } = await seite_ohne_netz(() => false);
		for (const h of hoerer) h({ data: { art: 'oeffnen', pfad: '/faellig?offen' } });
		expect(location.href).toBe('/faellig?offen');
	});

	it('merkt dort nach wenigen Sekunden, dass das Netz aufgewacht ist', async () => {
		let da = false;
		const { location } = await seite_ohne_netz(() => da);
		await vi.advanceTimersByTimeAsync(2000);
		expect(location.reload).not.toHaveBeenCalled();
		da = true;
		await vi.advanceTimersByTimeAsync(1500);
		expect(location.reload).toHaveBeenCalled();
	});

	it('bringt ein Tipp auf die Mitteilung auch dann hin, wenn sich das Fenster nicht nach vorn holen lässt', async () => {
		const f = { url: 'https://pleje.example.org/geraete', focus: async () => Promise.reject(new Error('nicht erlaubt')), postMessage: vi.fn() };
		clients = [f];
		let p: Promise<unknown> = Promise.resolve();
		hoert.notificationclick({ notification: { close: () => {}, data: { pfad: '/faellig?offen' } }, waitUntil: (x) => (p = x) });
		await p;
		expect(f.postMessage).toHaveBeenCalledWith({ art: 'oeffnen', pfad: '/faellig?offen' });
	});
});

describe('Aufwachen', () => {
	it('wartet, bis der Server antwortet, und fragt für zwei nur einmal', async () => {
		vi.useFakeTimers();
		const { server_abwarten } = await import('../src/lib/wecken');
		let rufe = 0;
		vi.stubGlobal('fetch', async () => {
			if (++rufe < 3) throw new TypeError('noch nicht wach');
			return { ok: true };
		});
		const beide = Promise.all([server_abwarten(), server_abwarten()]);
		await vi.advanceTimersByTimeAsync(3000);
		expect(await beide).toEqual([true, true]);
		expect(rufe).toBe(3);
	});

	it('gibt nach ein paar Sekunden auf, auch bei 502, und fragt danach neu', async () => {
		vi.useFakeTimers();
		const { server_abwarten } = await import('../src/lib/wecken');
		let ok = false;
		vi.stubGlobal('fetch', async () => ({ ok }));
		let ende: boolean | null = null;
		void server_abwarten().then((da) => (ende = da));
		await vi.advanceTimersByTimeAsync(4000);
		expect(ende).toBeNull();
		await vi.advanceTimersByTimeAsync(3000);
		expect(ende).toBe(false);
		ok = true;
		expect(await server_abwarten()).toBe(true);
	});
});

describe('Nach einer Aktion', () => {
	const antworten = (...a: ('weg' | { status: number; text: object })[]) => {
		const rufe: string[] = [];
		vi.stubGlobal('fetch', async (ziel: string) => {
			if (ziel === '/gesundheit') return { ok: true };
			rufe.push(ziel);
			const x = a.shift();
			if (!x || x === 'weg') throw new TypeError('Failed to fetch');
			return { status: x.status, text: async () => JSON.stringify(x.text) };
		});
		vi.stubGlobal('location', new URL('https://pleje.example.org/faellig'));
		vi.stubGlobal('window', { fetch });
		return rufe;
	};
	const gut = { status: 200, text: { type: 'success', data: {} } };
	const nein = { status: 400, text: { type: 'failure', data: { fehler: 'Das war schon weg.' } } };

	it('unterscheidet „kam nicht durch“ von „nein“, und sagt, wenn die Anmeldung vorbei ist', async () => {
		const { aktion, kam_an } = await import('../src/lib/aktion');
		// Zuletzt ein Proxy davor, der auch mit JSON antwortet: Ob es ankam, weiß er nicht. Und Pleje selbst mit einem Fehler.
		antworten('weg', nein, { status: 401, text: { fehler: 'Nicht angemeldet.' } }, { status: 504, text: { type: 'about:blank', title: 'Gateway Timeout' } }, { status: 500, text: { type: 'error', error: {} } });
		const [a, b, c, d, f] = [await aktion('/x', {}), await aktion('/x', {}), await aktion('/x', {}), await aktion('/x', {}), await aktion('/x', {})];
		expect([a, b, c, d, f].map(kam_an)).toEqual([false, true, true, false, true]);
		expect([a, b, c, d, f].map((r) => !r.ok && r.fehler)).toEqual(['Keine Verbindung zu Pleje.', 'Das war schon weg.', 'Nicht angemeldet.', 'Keine Verbindung zu Pleje.', 'Das ging nicht.']);
	});

	it('wartet beim Verbinden und Trennen auf die andere App, die Pleje dafür fragt', async () => {
		vi.useFakeTimers();
		const { aktion } = await import('../src/lib/aktion');
		const geduld = async (ziel: string) => {
			antworten();
			const von = Date.now();
			vi.stubGlobal('fetch', (_: string, o?: RequestInit) => new Promise((_, nein) => o?.signal?.addEventListener('abort', () => nein(new Error('zu lang')))));
			const r = aktion(ziel, {}).then(() => Date.now() - von);
			await vi.advanceTimersByTimeAsync(60_000);
			return r;
		};
		// Bei einem stummen Vink nimmt Pleje erst die Alarme zurück und sagt dann ab, zusammen 13 Sekunden.
		for (const was of ['vink_verbinden', 'vink_trennen', 'styr_trennen']) expect([was, await geduld(`/einstellungen?/${was}`)]).toEqual([was, 25_000]);
		expect(await geduld('/faellig?/erledigen')).toBe(10_000);
		// Sonst läse es im nächsten Test noch nach.
		vi.resetModules();
	});

	it('lässt „Rückgängig“ stehen, wenn die Verbindung abriss, und nimmt dann nur den Rest zurück', async () => {
		vi.useFakeTimers();
		const { rueckgaengig } = await import('../src/lib/rueckgaengig');
		const rufe = antworten(gut, 'weg', gut, gut);
		await rueckgaengig({ ziel: '/a', felder: {} }, { ziel: '/b', felder: {} }, { ziel: '/c', felder: {} })();
		const h = hinweis_zeigen.mock.calls.at(-1)![0];
		expect(h.text).toBe('Keine Verbindung zu Pleje.');
		// Ohne Verbindung nicht laden: SvelteKit ersetzte sonst die Seite. Erst, wenn der Server wieder antwortet.
		await vi.advanceTimersByTimeAsync(0);
		expect(invalidate).toHaveBeenCalledTimes(1);
		await h.rueckgaengig!();
		expect(rufe).toEqual(['/a', '/b', '/b', '/c']);
		expect(invalidate).toHaveBeenCalledWith('app:pflege', true);
	});

	it('bietet „Rückgängig“ nicht noch einmal an, wenn der Server nein sagt', async () => {
		const { rueckgaengig } = await import('../src/lib/rueckgaengig');
		antworten(nein);
		await rueckgaengig({ ziel: '/a', felder: {} })();
		expect(hinweis_zeigen).toHaveBeenCalledWith({ text: 'Das war schon weg.', rueckgaengig: undefined });
		expect(invalidate).toHaveBeenCalledTimes(1);
	});
});

describe('Tippen', () => {
	it('ein ungeduldiger zweiter Tipp trifft nicht den nächsten Knopf, der nachgerückt ist', async () => {
		vi.useFakeTimers();
		const { einzeln } = await import('../src/lib/tippen');
		const abhaken = einzeln();
		const getan: string[] = [];
		const NAMEN = ['', 'Sieb', 'Salz', 'Filter'];
		const tippen = (id: number) => void abhaken(id, async () => (await new Promise((r) => setTimeout(r, 300)), getan.push(NAMEN[id])));
		tippen(1);
		await vi.advanceTimersByTimeAsync(200);
		tippen(1);
		await vi.advanceTimersByTimeAsync(300);
		// „Sieb“ ist weg, „Salz“ steht jetzt unter dem Finger.
		tippen(2);
		await vi.advanceTimersByTimeAsync(700);
		expect(getan).toEqual(['Sieb']);
		tippen(2);
		// Noch ist nichts verrutscht: Wer bei langsamem Netz gleich die nächste antippt, meint sie.
		await vi.advanceTimersByTimeAsync(100);
		tippen(3);
		await vi.advanceTimersByTimeAsync(400);
		expect(getan).toEqual(['Sieb', 'Salz', 'Filter']);
	});

	it('nach einem Fehler geht der nächste Tipp wieder', async () => {
		vi.useFakeTimers();
		const { einzeln } = await import('../src/lib/tippen');
		const tun = einzeln();
		await expect(tun(1, async () => Promise.reject(new Error('x')))).rejects.toThrow('x');
		await vi.advanceTimersByTimeAsync(700);
		const f = vi.fn(async () => undefined);
		await tun(1, f);
		expect(f).toHaveBeenCalled();
	});

	it('wer doppelt tippt, hat „Wirklich entfernen?“ nicht gelesen', async () => {
		vi.useFakeTimers();
		const { gelesen, nachfragen } = await import('../src/lib/tippen');
		expect(nachfragen()).toBe(true);
		await vi.advanceTimersByTimeAsync(300);
		expect(gelesen()).toBe(false);
		await vi.advanceTimersByTimeAsync(400);
		expect(gelesen()).toBe(true);
	});

	it('und so fragt jeder Knopf, der erst nachfragt', () => {
		const quellen = (readdirSync('src', { recursive: true }) as string[]).filter((x) => x.endsWith('.svelte')).map((x) => ({ x, text: readFileSync(`src/${x}`, 'utf8') }));
		const zweistufig = quellen.filter(({ text }) => /'Wirklich[^']*\?'/.test(text));
		expect(zweistufig.length).toBeGreaterThan(6);
		expect(zweistufig.filter(({ text }) => !/nachfragen\(\)/.test(text) || !/gelesen\(\)/.test(text)).map(({ x }) => x)).toEqual([]);
	});
});

describe('Formulare vor der Anmeldung', () => {
	it('erkennen eine abgerissene Verbindung und den Proxy, aber nicht die Fehler von Pleje', async () => {
		vi.stubGlobal('navigator', { onLine: true });
		const { handleError } = await import('../src/hooks.client');
		const { am_netz } = await import('../src/lib/netz');
		const nach = (eingang: object) => ({ message: 'Internal Error', ...(handleError(eingang as never) ?? {}) });
		expect(am_netz(nach({ kind: 'unknown', error: new TypeError('Load failed') }))).toBe(true);
		expect(am_netz(nach({ kind: 'framework', error: { status: 502 } }))).toBe(true);
		expect(am_netz(nach({ kind: 'framework', error: { status: 404 } }))).toBe(false);
		expect(am_netz(nach({ kind: 'unknown', error: new Error('kaputt') }))).toBe(false);
	});
});

describe('Kopieren', () => {
	it('nennt, was kopiert ist, und sagt es auch, wenn es nicht ging', async () => {
		const { kopieren } = await import('../src/lib/kopieren');
		const writeText = vi.fn(async (_text: string) => undefined);
		vi.stubGlobal('navigator', { clipboard: { writeText } });
		await kopieren('https://pleje.example.net/einladung/abc', 'Link');
		expect([writeText.mock.calls, hinweis_zeigen.mock.calls]).toEqual([[['https://pleje.example.net/einladung/abc']], [[{ text: 'Link kopiert' }]]]);
		// Über http gibt es keine Zwischenablage.
		vi.stubGlobal('navigator', {});
		await kopieren('pleje_abc', 'Schlüssel');
		expect(hinweis_zeigen).toHaveBeenLastCalledWith({ text: 'Kopieren ging nicht. Zum Markieren lange drücken.' });
	});
});
