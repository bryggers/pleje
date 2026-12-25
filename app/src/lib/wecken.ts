/**
 * Zurück aus dem Hintergrund oder über eine Mitteilung: Das Netz wacht oft
 * erst nach der App auf. Lädt SvelteKit vorher, ersetzt es die ganze Seite
 * durch „Keine Verbindung“, samt allem, was gerade getippt war. Deshalb erst
 * fragen, ob der Server antwortet.
 */
import { pfad } from './pfad';

/** So lange zwischen zwei Versuchen warten, zusammen gut fünf Sekunden. */
const PAUSEN_MS = [250, 500, 750, 1000, 1500, 1500];
const ZEITLIMIT_MS = 2000;

const warten = (ms: number) => new Promise<void>((weiter) => setTimeout(weiter, ms));

/** Ist der Server gerade da? */
export async function antwortet(ms = ZEITLIMIT_MS): Promise<boolean> {
	return fetch(pfad('/gesundheit'), { cache: 'no-store', signal: AbortSignal.timeout(ms) }).then(
		(r) => r.ok,
		() => false
	);
}

let laeuft: Promise<boolean> | null = null;

/** Wartet, bis der Server antwortet, längstens ein paar Sekunden; `false`, wenn nicht. Wer dazwischen fragt, wartet mit. */
export function server_abwarten(): Promise<boolean> {
	return (laeuft ??= (async () => {
		const ende = Date.now() + PAUSEN_MS.reduce((s, ms) => s + ms, 0);
		for (const pause of PAUSEN_MS) {
			if (await antwortet()) return true;
			if (Date.now() > ende) break;
			await warten(pause);
		}
		return false;
	})().finally(() => (laeuft = null)));
}
