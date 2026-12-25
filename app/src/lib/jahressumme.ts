/**
 * Die Zeile über dem Verlauf: „2026: 17 Einträge, zusammen 38,90 €.“ Rein, getestet. Gezählt hat die Datenbank
 * (`jahreszahlen` in lib/server/pflege.ts), denn die Seite hat meist nur den Anfang des Verlaufs.
 * Am 1. Januar steht im neuen Jahr noch nichts. Bis dahin gilt das letzte weiter, statt „2027: 0 Einträge“.
 */
export type Jahreszahl = { jahr: string; zahl: number; kosten: number };

/** `null`, wenn es nichts zu zählen gibt. */
export function jahressumme(jahre: Jahreszahl[], heute: string): Jahreszahl | null {
	const bisher = jahre.filter((j) => j.jahr <= heute.slice(0, 4));
	return bisher.length ? bisher.reduce((x, y) => (y.jahr > x.jahr ? y : x)) : null;
}
