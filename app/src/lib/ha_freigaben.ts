/** Zusätzliche Daten pro Verbindung. Die Namen der Geräte und Aufgaben bleiben sichtbar. */
export const FELDER = {
	namen: 'Namen bei Erledigungen',
	kosten: 'Kosten im Verlauf',
	notizen: 'Notizen in Aufgaben, Kalender und Verlauf'
} as const;
export type Freigaben = Record<keyof typeof FELDER, boolean>;
export const PRIVAT: Freigaben = { namen: false, kosten: false, notizen: false };

export function freigaben_aus(form: FormData): Freigaben {
	return { namen: form.get('namen') === 'an', kosten: form.get('kosten') === 'an', notizen: form.get('notizen') === 'an' };
}
