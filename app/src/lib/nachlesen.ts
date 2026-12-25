/**
 * Die Daten der Seite frisch holen, auch wenn der Server gerade nicht antwortet, und nie
 * auf Kosten der Seite (lib/still.ts).
 */
import { invalidate, refreshAll } from '$app/navigation';
import { still } from './still';
import { server_abwarten } from './wecken';

let hier = new AbortController();
/** Nach jedem Wechsel der Seite: Dort steht Frisches, auch wenn der Abruf für die davor noch hängt. */
export function seite_gewechselt() {
	hier.abort();
	hier = new AbortController();
}

/** Mit `true` bleibt ein offenes Einstellungsblatt offen. */
export const laden = () => still(() => invalidate('app:pflege', true), hier.signal);
export const alles_laden = () => still(() => refreshAll(), hier.signal);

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
		if ((await server_abwarten()) && (await laden())) return true;
		if (mal < VERSUCHE) nochmal = setTimeout(() => void nachlesen(mal + 1), PAUSE_MS);
		return false;
	})().finally(() => (laeuft = null)));
}

/**
 * Eben aufgewacht. Was davor begann, hängt vielleicht in einer Leitung, die es nicht mehr gibt, und
 * hielte das hier bis zu zwanzig Sekunden auf.
 */
export async function aufgewacht(): Promise<boolean> {
	const davor = laeuft;
	seite_gewechselt();
	return (await davor) || nachlesen();
}
