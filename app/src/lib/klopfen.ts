/** Was Pleje beim Anklopfen über die andere App sagt (lib/server/klopfen.ts, components/Klopft.svelte). */
import type { App } from './nachbar';

export type Partner = Exclude<App, 'pleje'>;
/** Am Fenster, wenn hier jemand „Erlauben“ getippt hat. Offene Einstellungen, auch als Blatt, holen sich dann, wer verbunden ist. */
export const ERLAUBT = 'pleje:erlaubt';
export const TEXTE: Record<Partner, { /** Was der Schlüssel erlaubt, den die App hier bekommt. */ hier: string; /** Und der, den Pleje dort bekommt. */ dort: string; danach: string }> = {
	styr: {
		hier: 'Aufgaben, Batterien und Material sehen und ändern',
		dort: 'Vorrat, Einkaufsliste und Essensplan sehen und ändern, Rezepte lesen',
		danach: 'Der Vorrat an Batterien kommt ab jetzt aus Styr, und dort steht, was hier fällig ist.'
	},
	vink: {
		hier: 'Aufgaben, Batterien und Material sehen und ändern',
		dort: 'Überfälliges als Alarm melden',
		danach: 'Am Batterie-Alarm steht ab jetzt, welche Zelle passt und ob sie da ist.'
	}
};
