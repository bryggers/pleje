/**
 * Die Zeile über dem Verlauf: „2026: 17 Einträge, zusammen 38,90 €.“ Rein, getestet.
 * Am 1. Januar steht im neuen Jahr noch nichts. Bis dahin gilt das letzte weiter, statt „2027: 0 Einträge“.
 */
type Eintrag = { am: string; quelle: string; mal?: number; kosten_cent: number | null };

/** Ausgelassenes zählt nicht: Da hat niemand etwas getan. `null`, wenn es nichts zu zählen gibt. */
export function jahressumme(eintraege: Eintrag[], heute: string): { jahr: string; zahl: number; kosten: number } | null {
	const getan = eintraege.filter((e) => e.quelle !== 'uebersprungen');
	const jahre = getan.map((e) => e.am.slice(0, 4)).filter((j) => j <= heute.slice(0, 4));
	if (!jahre.length) return null;
	const jahr = jahre.reduce((x, y) => (y > x ? y : x));
	const darin = getan.filter((e) => e.am.startsWith(jahr));
	return { jahr, zahl: darin.reduce((n, e) => n + (e.mal ?? 1), 0), kosten: darin.reduce((n, e) => n + (e.kosten_cent ?? 0), 0) };
}
