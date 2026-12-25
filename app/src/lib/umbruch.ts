/**
 * Zahl und Einheit bleiben in einer Zeile: Dazwischen steht ein geschütztes
 * Leerzeichen (`\u00a0`). Ebenso vor dem Punkt zwischen zwei Angaben: Er steht
 * am Ende einer Zeile, nie am Anfang der nächsten. Eigene Texte bekommen es
 * dort, wo sie entstehen (lib/faellig.ts, lib/material.ts), Eingetragenes beim
 * Anzeigen mit `fest()`, etwa „Trommel bei 60 Grad reinigen“.
 *
 * Es gehört nur auf den Schirm. In der Schnittstelle, in Mitteilungen, in der
 * Datenbank und in der Suche steht ein gewöhnliches: Dort vergleicht oder
 * verarbeitet sie vielleicht jemand.
 */
const EINHEITEN = [
	'%|°C?|€|k?Wh?|[cm]?m|km|k?g|m?l|bar|h|min',
	'Sek|Min|Std|Tg|Uhr|Stück|Grad|Prozent|Gramm|Kilo|Liter|Meter|Mal|da',
	'Sekunden?|Minuten?|Stunden?|Tage?n?|Wochen?|Monate?n?|Jahre?n?'
];
const VOR_EINHEIT = new RegExp(`(\\d) (?=(?:${EINHEITEN.join('|')})(?![\\p{L}\\d]))`, 'gu');

/** Für alles, was hier niemand schützt und gleich auf dem Schirm steht: Titel, Notizen, Schritte, Sätze vom Server. */
export const fest = (text: string) => text.replace(VOR_EINHEIT, '$1\u00a0');

/** Zurück zu gewöhnlichen Leerzeichen, für alles, was den Schirm verlässt. */
export const schlicht = (text: string) => text.replaceAll('\u00a0', ' ');
