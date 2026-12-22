/**
 * Scheitert ein Formular am Netz, bleibt die Seite stehen und unten steht,
 * was unverändert blieb, statt der Fehlerseite (aus Styr lib/netz.ts).
 */
import { hinweis_zeigen } from './hinweis.svelte';

export const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/** Scheiterte das an der Verbindung, nicht am Server? `TypeError` wirft `fetch` selbst. */
export const am_netz = (fehler: unknown) => offline() || fehler instanceof TypeError;

export function keine_verbindung(was?: string, zustand = 'ist unverändert') {
	hinweis_zeigen({ text: was ? `Keine Verbindung – ${was} ${zustand}.` : 'Keine Verbindung – später noch einmal versuchen.' });
}
