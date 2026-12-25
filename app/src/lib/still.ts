/**
 * Nachladen, ohne dass die Seite dabei verloren gehen kann. Scheitert ein
 * `invalidate`, lädt SvelteKit die ganze Seite neu oder zeigt die Fehlerseite,
 * und weg sind „Rückgängig“ und was in einem Blatt gerade getippt war. Hier
 * erfährt es davon nichts: Es bekommt keine Antwort und wartet, bis das
 * nächste Nachladen dieses ablöst.
 *
 * Weiß nichts von der App darum herum, damit jede sie so nehmen kann.
 */
import { behutsam_holen } from './behutsam';
import { adresse, nachgeladen, seite_holen, vergessen } from './seitenwechsel';

/** Länger wartet niemand darauf. Vielleicht hängt es. */
const HOECHSTENS_MS = 10_000;

type Abruf = { pfad: string; signal: AbortSignal; gescheitert: () => void };
/** Der Abruf, den SvelteKit gleich für uns macht. */
let unser: Abruf | null = null;

let eigentlich: typeof fetch | null = null;
/**
 * SvelteKit holt Daten mit `window.fetch` und lässt ausdrücklich zu, dass jemand es ersetzt. Gleich nach
 * dem Start aufrufen: Auch die erste Seite, die jemand öffnet, soll sicher sein (lib/seitenwechsel.ts).
 * Gibt das `fetch` von davor zurück.
 */
export function begleiten(): typeof fetch {
	if (eigentlich) return eigentlich;
	const holen = (eigentlich = window.fetch.bind(window));
	window.fetch = (was, wie) => {
		const url = was instanceof Request ? null : new URL(was, location.href);
		if (url?.origin !== location.origin) return holen(was, wie);
		// Wer etwas ändert, ändert vielleicht auch, was andere Seiten zeigen. Gelesen haben sie es womöglich noch, bevor die Antwort da ist.
		if (wie?.method && wie.method !== 'GET') return (vergessen(), holen(was, wie).finally(vergessen));
		if (!url.pathname.endsWith('/__data.json')) return holen(was, wie);
		// In die Angaben hinein statt in eine Kopie: An ihnen erkennt SvelteKit beim Entwickeln seine eigenen Abrufe.
		// `no-store`: Sonst wartet in Chrome jede Frage an dieselbe Adresse, bis die davor Antwort hat. Hängt die in einer toten Leitung, hülfe auch Nachfragen nicht.
		const mit = (signal: AbortSignal) => holen(was, Object.assign(wie ?? {}, { signal, cache: 'no-store' }));
		if (url.pathname !== unser?.pfad) return seite_holen(url, mit);
		const dieser = unser;
		unser = null;
		return nachgeladen(url, behutsam_holen(mit, { ...dieser, seite: adresse(url) }));
	};
	return holen;
}

/** `neu` ist das `invalidate` von SvelteKit. `true`: Es steht frisch da. Nach zehn Sekunden oder mit `abbruch` wartet niemand mehr. */
export function still(neu: () => Promise<unknown>, abbruch?: AbortSignal): Promise<boolean> {
	begleiten();
	return new Promise((sagen) => {
		const halt = new AbortController();
		const ende = (frisch: boolean) => {
			clearTimeout(uhr);
			abbruch?.removeEventListener('abort', aufgeben);
			if (unser === meiner) unser = null;
			sagen(frisch);
		};
		const aufgeben = () => {
			halt.abort();
			ende(false);
		};
		const uhr = setTimeout(aufgeben, HOECHSTENS_MS);
		abbruch?.addEventListener('abort', aufgeben, { once: true });
		const meiner: Abruf = (unser = { pfad: `${location.pathname.replace(/\/$/, '')}/__data.json`, signal: halt.signal, gescheitert: () => ende(false) });
		neu().then(() => ende(true), () => ende(false));
	});
}
