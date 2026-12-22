/**
 * Woher kam man? Der Zurück-Knopf einer Seite geht per `history.back()`
 * zurück, wenn die Seite davor genau sein Ziel ist – dann bleibt die
 * Liste an ihrer Stelle stehen und es schiebt wie in iOS. Sonst (direkt
 * aus einer Mitteilung geöffnet) ist er ein gewöhnlicher Verweis.
 */
import { ohne_basis } from './pfad';

export const verlauf = $state<{ davor: string | null }>({ davor: null });

export function merken(von: URL | null) {
	verlauf.davor = von ? ohne_basis(von.pathname) + von.search : null;
}
