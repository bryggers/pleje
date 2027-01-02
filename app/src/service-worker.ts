/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />

/**
 * Service Worker von Pleje, aus Vink: Mitteilungen (ab Phase 4), kein
 * Zwischenspeicher. Ein alter Stand ohne Netz sähe aus wie „Alles
 * gepflegt“, obwohl Pleje gerade nichts weiß.
 *
 * Genau das sagt sie seit 2026-12-18 auch: Scheitert das Öffnen einer
 * Seite am Netz, kommt statt Safaris Fehlerseite eine eigene, im Stil
 * der App, ohne alten Stand. Sie versucht es von selbst wieder, sobald
 * das Netz zurück ist: in den ersten Sekunden öfter, dann wacht es meist
 * gerade auf. Dasselbe, wenn der Proxy davor mit 502 bis 504 antwortet,
 * weil Pleje gerade neu startet: Die App vom Home-Bildschirm hat keinen
 * Neu-laden-Knopf, seine leere Seite bliebe für immer stehen.
 *
 * Angemeldet wird er in routes/+layout.svelte; der Weg `/service-worker.js`
 * ist in hooks.server.ts offen.
 */
const sw = self as unknown as ServiceWorkerGlobalScope;

type Nutzlast = {
	titel: string;
	text?: string;
	pfad?: string;
	marke?: string;
	/** Daran erkennt die Seite sie in der Mitteilungszentrale wieder (lib/angetippt.ts). */
	nr?: string;
	aktiv?: number;
	schwere?: string;
};

sw.addEventListener('install', () => {
	void sw.skipWaiting();
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(sw.clients.claim());
});

const OHNE_NETZ = `<!doctype html>
<html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f2f2f7">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#000000">
<title>Keine Verbindung – Pleje</title>
<style>
:root{color-scheme:light dark;--grund:#f2f2f7;--text:#000;--zweit:#6c6c70;--akzent-voll:#6e3b7e;--text-auf-voll:#fff}
@media (prefers-color-scheme:dark){:root{--grund:#000;--text:#fff;--zweit:#98989f;--akzent-voll:#7d4a8e}}
@media (prefers-contrast:more){:root{--akzent-voll:#4f2a5c}}
@media (prefers-contrast:more) and (prefers-color-scheme:dark){:root{--akzent-voll:#e3cdec;--text-auf-voll:#1c1c1e}}
html,body{margin:0;height:100%;background:var(--grund);color:var(--text);font:-apple-system-body;font-family:-apple-system,BlinkMacSystemFont,system-ui,sans-serif}
main{min-height:100%;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:12px;padding:max(24px,env(safe-area-inset-top)) 32px max(24px,env(safe-area-inset-bottom))}
svg{width:56px;height:56px;color:var(--zweit)}
h1{font-size:1.4em;margin:8px 0 0}
p{margin:0;color:var(--zweit);max-width:22rem;line-height:1.4}
button{margin-top:12px;min-height:44px;padding:0 24px;border:0;border-radius:999px;background:var(--akzent-voll);color:var(--text-auf-voll);font:inherit;font-weight:600}
button:active{opacity:.6}
</style></head>
<body><main>
<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0"/><circle cx="12" cy="19" r="1" fill="currentColor"/><path d="M3 3l18 18"/></svg>
<h1>Keine Verbindung</h1>
<p>Pleje erreicht den Server gerade nicht, deshalb steht hier kein alter Stand.</p>
<button onclick="location.reload()">Erneut versuchen</button>
</main>
<script>navigator.serviceWorker.addEventListener('message',e=>{if(e.data&&e.data.art==='oeffnen')location.href=e.data.pfad});addEventListener('online',()=>location.reload());const nachsehen=()=>navigator.onLine&&fetch('/gesundheit',{cache:'no-store'}).then(a=>a.ok&&location.reload()).catch(()=>{});for(const s of [1,3,6])setTimeout(nachsehen,s*1000);setInterval(nachsehen,15000)</script>
</body></html>`;

const ohne_netz = () => new Response(OHNE_NETZ, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
/** SvelteKit kennzeichnet seine Seiten, auch die Fehlerseiten. Ohne das Zeichen antwortet der Proxy davor. */
const vom_proxy = (a: Response) => [502, 503, 504].includes(a.status) && !a.headers.has('x-sveltekit-page');

sw.addEventListener('fetch', (event) => {
	const anfrage = event.request;
	if (anfrage.mode !== 'navigate' || anfrage.method !== 'GET') return;
	if (new URL(anfrage.url).origin !== sw.location.origin) return;
	event.respondWith(fetch(anfrage).then((a) => (vom_proxy(a) ? ohne_netz() : a), ohne_netz));
});

/**
 * Nimmt weg, was dieselbe Marke trägt. iOS ersetzt das nicht von selbst,
 * und in den ersten 30 Sekunden lässt es sich auch nicht wegnehmen.
 * Vor dem Zeigen: Danach träfe es in anderen Browsern die neue. Und nie
 * länger als eine halbe Sekunde, die Mitteilung geht vor.
 */
function vorige_weg(marke: string): Promise<unknown> {
	const weg = async () => {
		for (const n of await sw.registration.getNotifications({ tag: marke })) if (n.tag === marke) n.close();
	};
	return Promise.race([weg().catch(() => undefined), new Promise((fertig) => setTimeout(fertig, 500))]);
}

sw.addEventListener('push', (event) => {
	// Ohne lesbare Nutzlast lieber eine schlichte Meldung als gar keine:
	// `userVisibleOnly` ist Pflicht, ein stiller Push kostet die Erlaubnis.
	let daten: Nutzlast = { titel: 'Pleje' };
	try {
		if (event.data) daten = { ...daten, ...(event.data.json() as Nutzlast) };
	} catch {
		daten = { titel: 'Pleje', text: event.data?.text() };
	}

	const nav = sw.navigator as WorkerNavigator & {
		setAppBadge?: (n: number) => Promise<void>;
		clearAppBadge?: () => Promise<void>;
	};

	const pfad = daten.pfad ?? '/faellig';
	// Gleiche Marke ersetzt die vorige Meldung: Die Wochenmitteilung von
	// letzter Woche verschwindet, statt sich zu stapeln.
	const marke = daten.marke ?? 'pleje';
	// `renotify` und `navigate` kennen die Typen nicht überall.
	const angaben = { body: daten.text, icon: '/symbol-192.png', badge: '/symbol-192.png', data: { pfad, nr: daten.nr }, tag: marke, renotify: true } as NotificationOptions;
	// Mit `navigate` öffnet iOS die Seite selbst. Ohne fragt es den Service
	// Worker, und läuft Pleje schon, geht der Tipp dabei verloren (WebKit 268797).
	const mit_ziel = { ...angaben, navigate: new URL(pfad, sw.location.origin).href } as NotificationOptions;

	event.waitUntil(
		Promise.all([
			vorige_weg(marke)
				.then(() => sw.registration.showNotification(daten.titel, mit_ziel))
				// Lieber eine Mitteilung ohne Ziel als gar keine.
				.catch(() => sw.registration.showNotification(daten.titel, angaben)),
			typeof daten.aktiv === 'number'
				? daten.aktiv > 0
					? nav.setAppBadge?.(daten.aktiv).catch(() => undefined)
					: nav.clearAppBadge?.().catch(() => undefined)
				: undefined
		])
	);
});

sw.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const pfad = (event.notification.data?.pfad as string | undefined) ?? '/faellig';

	event.waitUntil(
		(async () => {
			const fenster = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
			// Läuft Pleje schon, wird dieses Fenster nach vorn geholt und
			// wechselt selbst zur Seite (routes/+layout.svelte): ohne neues
			// Laden der ganzen Seite, mit dem Einschieben wie beim Tippen.
			for (const f of fenster) {
				if (new URL(f.url).origin === sw.location.origin) {
					// Lässt es sich nicht nach vorn holen, soll es trotzdem dort stehen, wenn man es öffnet.
					await f.focus().catch(() => undefined);
					f.postMessage({ art: 'oeffnen', pfad });
					return;
				}
			}
			await sw.clients.openWindow(pfad);
		})()
	);
});
