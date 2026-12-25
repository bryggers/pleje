import { hinweis_zeigen } from './hinweis.svelte';

/** In die Zwischenablage. Der Hinweis nennt, was: „Link kopiert“. Ohne Zwischenablage (http) steht der Text noch zum Markieren da. */
export async function kopieren(text: string, was: string): Promise<void> {
	try {
		await navigator.clipboard.writeText(text);
		hinweis_zeigen({ text: `${was} kopiert` });
	} catch {
		hinweis_zeigen({ text: 'Kopieren ging nicht. Zum Markieren lange drücken.' });
	}
}
