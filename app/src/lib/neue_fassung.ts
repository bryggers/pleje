/**
 * Nach einem Update versteht die offene Seite womöglich die neuen Daten nicht. Und iOS hält eine
 * App vom Home-Bildschirm tagelang im Hintergrund, die alte Fassung liefe weiter, bis jemand sie
 * wegwischt. Deshalb lädt der nächste Wechsel die Seite ganz neu.
 *
 * Dass es eine neue gibt, merkt SvelteKit an jeder Antwort des Servers und beim Aufwachen.
 */
import type { BeforeNavigate } from '$app/navigation';
import { updated } from '$app/state';

/** Aus `beforeNavigate` im Layout. */
export function neue_fassung(weg: BeforeNavigate) {
	if (!updated.current || weg.willUnload || !weg.to) return;
	// Sonst wechselte erst noch die alte Seite. Bei einem Schritt im Verlauf ist die Adresse schon die neue, da nähme `cancel` ihn zurück.
	if (weg.type !== 'popstate') weg.cancel();
	location.href = weg.to.url.href;
}
