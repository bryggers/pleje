/**
 * Ereigniskanal für Home Assistant und andere Programme
 * (`GET /api/v1/ereignisse`, Muster aus Styr lib/server/live.ts). Alles im
 * Speicher dieses einen Prozesses: Nach einem Neustart verbinden sich die
 * Gegenseiten neu und laden einmal alles.
 */
export type Bereich = 'pflege' | 'batterien' | 'material' | 'verbund';

export type Ereignis =
	| { art: Bereich; daten: Record<string, never> }
	| {
			art: 'aufgabe_faellig';
			daten: { aufgabe_id: number; titel: string; geraet: string; raum: string | null; stand: string; wichtig: boolean; faellig_am: string | null; text: string };
	  }
	| {
			art: 'aufgabe_erledigt';
			daten: { erledigt_id: number; aufgabe_id: number; titel: string; geraet: string; am: string; quelle: string; wer: string | null };
	  }
	| { art: 'batterie_gewechselt'; daten: { wechsel_id: number; name: string; zelltyp: string | null; am: string; quelle: string } };

const hoerer = new Set<(e: Ereignis) => void>();
const stroeme = new Set<() => void>();

/** Meldet einen Kanal an und gibt die Abmeldung zurück. */
export function zuhoeren(fn: (e: Ereignis) => void): () => void {
	hoerer.add(fn);
	return () => hoerer.delete(fn);
}

export function melden(e: Ereignis): void {
	for (const fn of hoerer) {
		try {
			fn(e);
		} catch {
			// Ein abgerissener Kanal darf die anderen nicht aufhalten.
		}
	}
}

/** Nach jeder Änderung an Aufgaben, Batterien, Material oder Verbindungen. */
export const geaendert = (...bereiche: Bereich[]) => {
	for (const art of bereiche) melden({ art, daten: {} });
};

/** Offene Ströme, damit der Server beim Beenden nicht auf sie wartet. */
export function strom_registrieren(schliessen: () => void): () => void {
	stroeme.add(schliessen);
	return () => stroeme.delete(schliessen);
}

/**
 * Beim Beenden, und wenn ein Zugang wegfällt (Schlüssel widerrufen, Person
 * entfernt): Alle verbinden sich in Sekunden neu, wer nicht mehr darf,
 * scheitert dabei. So muss niemand Buch führen, welcher Strom wem gehört.
 */
export function alle_stroeme_schliessen(): void {
	for (const schliessen of [...stroeme]) schliessen();
	stroeme.clear();
}
