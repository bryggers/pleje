/**
 * Die Daten der Seite frisch holen, auch wenn der Server gerade nicht antwortet, und nie
 * auf Kosten der Seite (lib/still.ts).
 */
import { invalidate, refreshAll } from '$app/navigation';
import { page } from '$app/state';
import { still } from './still';
import { server_abwarten } from './wecken';

let hier = new AbortController();
/** Nach jedem Wechsel der Seite: Dort steht Frisches, auch wenn der Abruf für die davor noch hängt. */
export function seite_gewechselt() {
	hier.abort();
	hier = new AbortController();
}

/** Mit `true` bleibt ein offenes Einstellungsblatt offen. */
async function hier_laden(): Promise<boolean> {
	const { href } = page.url;
	const da = await still(() => invalidate('app:pflege', true), hier.signal);
	// Ging inzwischen eine andere Seite auf, dort noch einmal: Vielleicht zeigt sie den Stand von vorhin, und die Zahlen im Rahmen sind noch die alten.
	return page.url.href === href ? da : hier_laden();
}
/**
 * Nach einer Änderung. Wachte Pleje dabei auf, gilt, was das Nachlesen danach ergibt: Eben Abgehaktes stünde sonst wieder da, bis es
 * fertig ist. Kam das Frische aus einem anderen Grund nicht, holt es Pleje im Hintergrund nach.
 */
export async function laden(): Promise<boolean> {
	const { signal } = hier;
	if (await hier_laden()) return true;
	if (signal.aborted) return laeuft ?? false;
	void nachlesen();
	return false;
}
/** Beim Herunterziehen. Wachte Pleje dabei auf, ebenso. */
export async function alles_laden(): Promise<boolean> {
	const { signal } = hier;
	return (await still(() => refreshAll(), signal)) || (signal.aborted && nachlesen());
}

/** Ist der Server länger weg, so oft und in diesem Abstand noch einmal. Danach lädt Pleje beim nächsten Aufwachen ohnehin. */
const VERSUCHE = 12;
const PAUSE_MS = 10_000;

let laeuft: Promise<boolean> | null = null;
let nochmal: ReturnType<typeof setTimeout> | undefined;

/**
 * Kam auf etwas keine Antwort, ist es vielleicht trotzdem angekommen. Dann lädt
 * Pleje, sobald der Server wieder da ist: Sonst stünde der alte Bestand da, und
 * jemand füllte ein zweites Mal auf. `true`, wenn es jetzt frisch dasteht. Bei
 * `false` versucht es Pleje im Hintergrund weiter. Wer dazwischen fragt, wartet mit.
 */
export function nachlesen(mal = 1): Promise<boolean> {
	clearTimeout(nochmal);
	return (laeuft ??= (async () => {
		let signal: AbortSignal;
		do {
			({ signal } = hier);
			if ((await server_abwarten()) && (await hier_laden())) return true;
			// Wachte Pleje währenddessen auf, hing das in einer Leitung, die es nicht mehr gibt: von vorn.
		} while (signal.aborted);
		if (mal < VERSUCHE) nochmal = setTimeout(() => void nachlesen(mal + 1), PAUSE_MS);
		return false;
	})().finally(() => (laeuft = null)));
}

/** Eben aufgewacht. Was davor begann, hielte das hier sonst bis zu zwanzig Sekunden auf. */
export function aufgewacht(): Promise<boolean> {
	seite_gewechselt();
	return nachlesen();
}
