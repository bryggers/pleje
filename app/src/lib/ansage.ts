/**
 * Sagt etwas an, das man sonst nur sieht. Zu sehen ist davon nichts.
 *
 * Für alles, was neu ins Bild kommt: WebKit liest einen Statusbereich nur vor, wenn er schon
 * da war, bevor sich sein Text ändert, und denselben Text kein zweites Mal. `{#if …}<p
 * role="status">` bleibt deshalb stumm, nur `role="alert"` spricht beim Erscheinen. Ändert sich
 * bloß das Wort in einem Knopf, der stehen bleibt („Gerät löschen“ wird „Wirklich löschen?“),
 * genügt `aria-live="polite"` am Knopf.
 *
 * Kommt auch durch, solange ein Blatt offen ist. Weiß nichts von der App darum herum.
 */

/** In Safari 27. Ohne es dient der feste Platz im Layout: `<p id="ansage" class="nur-vorlesen" role="status"></p>`. */
type Ansagend = Document & { ariaNotify?: (text: string) => void };

/**
 * Erst rückt der Fokus nach (lib/fokus.ts), dann die Ansage: Andersherum läse VoiceOver gleich die
 * neue Zeile und schnitte sie ab. Und kürzer geleert, hält WebKit im festen Platz den neuen Text für den alten.
 */
const PAUSE_MS = 120;
/** So oft wartet sie noch einmal, falls der Fokus gleich springt. */
const GEDULD = 10;
/** Danach ist der feste Platz wieder leer, sonst fände VoiceOver ihn beim Blättern als eigene Zeile. */
const STEHT_MS = 5000;

/** Ein Blatt geht gerade zu, oder die Zeile, auf der er liegt, ist noch unterwegs und geht vielleicht. */
const springt_gleich = () => document.querySelector('dialog[open] > [inert]') || document.activeElement?.closest('[aria-busy="true"]');

let wartend: string[] = [];
let leeren: ReturnType<typeof setTimeout> | undefined;
const platz = () => document.getElementById('ansage');

export function ansagen(text: string): void {
	// Auf dem Server und in den Tests hört niemand zu.
	if (typeof document === 'undefined') return;
	// Zwei kurz nacheinander kommen zusammen an, sonst verschluckte die zweite die erste.
	wartend.push(text);
	if (wartend.length > 1) return;
	clearTimeout(leeren);
	if (!(document as Ansagend).ariaNotify) platz()?.replaceChildren();
	setTimeout(sagen, PAUSE_MS, GEDULD);
}

function sagen(geduld: number) {
	if (geduld && springt_gleich()) return void setTimeout(sagen, PAUSE_MS, geduld - 1);
	const text = wartend.join(' ');
	wartend = [];
	const d = document as Ansagend;
	if (d.ariaNotify) return d.ariaNotify(text);
	platz()?.replaceChildren(text);
	leeren = setTimeout(() => platz()?.replaceChildren(), STEHT_MS);
}
