/** Anleitung je Aufgabe: Grenzen und Prüfungen, rein und getestet. */
export const FOTOS_MAX = 3;
/** Unter der Grenze von adapter-node für eine Anfrage (512 K). */
export const FOTO_BYTES_MAX = 450_000;

export type Anleitung = {
	schritte: string | null;
	teilenummer: string | null;
	url: string | null;
	fotos: number[];
};

/** Eine Zeile je Schritt, leere Zeilen und selbst getippte Nummern fallen weg. */
export function schritte(text: string | null): string[] {
	return (text ?? '')
		.split('\n')
		.map((z) => z.trim().replace(/^(\d{1,2}[.)]|[-•*])\s+/, ''))
		.filter(Boolean);
}

export const hat_anleitung = (a: Anleitung) => !!(a.schritte || a.teilenummer || a.url || a.fotos.length);

export const adresse_gueltig = (url: string) => /^https?:\/\/\S+$/i.test(url);

export const ist_jpeg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
