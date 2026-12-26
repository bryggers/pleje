/**
 * Die Zeile über dem Verlauf: „2026: 17 Einträge, zusammen 38,90 €.“ Rein, getestet. Gezählt hat die Datenbank
 * (`jahreszahlen` in lib/server/pflege.ts), denn die Seite hat meist nur den Anfang des Verlaufs.
 * Am 1. Januar steht im neuen Jahr noch nichts. Bis dahin gilt das letzte weiter, statt „2027: 0 Einträge“. Danach steht
 * es bis Ende Januar darunter: Gerade dann will man wissen, was im alten Jahr zusammenkam.
 */
export type Jahreszahl = { jahr: string; zahl: number; kosten: number };

/** Das jüngste Jahr zuerst. Leer, wenn es nichts zu zählen gibt. */
export function jahressummen(jahre: Jahreszahl[], heute: string): Jahreszahl[] {
	const [jahr, monat] = heute.split('-');
	const [neuestes, davor] = jahre.filter((j) => j.jahr <= jahr).sort((x, y) => y.jahr.localeCompare(x.jahr));
	if (!neuestes) return [];
	return monat === '01' && neuestes.jahr === jahr && Number(davor?.jahr) === Number(jahr) - 1 ? [neuestes, davor] : [neuestes];
}
