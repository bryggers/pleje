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

/** Länger wartet niemand darauf. Vielleicht hängt es. */
const HOECHSTENS_MS = 10_000;

type Abruf = { pfad: string; signal: AbortSignal; gescheitert: () => void };
/** Der Abruf, den SvelteKit gleich für uns macht. */
let unser: Abruf | null = null;

let begleitet = false;
/** SvelteKit holt Daten mit `window.fetch` und lässt ausdrücklich zu, dass jemand es ersetzt. */
function begleiten() {
	if (begleitet) return;
	begleitet = true;
	const holen = window.fetch.bind(window);
	window.fetch = (was, wie) => {
		const url = was instanceof Request ? null : new URL(was, location.href);
		if (!unser || url?.origin !== location.origin || url.pathname !== unser.pfad) return holen(was, wie);
		const dieser = unser;
		unser = null;
		// In die Angaben hinein statt in eine Kopie: An ihnen erkennt SvelteKit beim Entwickeln seine eigenen Abrufe.
		return behutsam_holen((signal) => holen(was, Object.assign(wie ?? {}, { signal })), dieser);
	};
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
