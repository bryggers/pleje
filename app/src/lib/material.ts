/**
 * Verbrauchsmaterial zu Aufgaben: was da ist, was unterwegs ist und was
 * zu bestellen ist. Rein und getestet; gespeichert wird in
 * lib/server/material.ts. Batterien laufen nicht hierüber, die zählt Styr.
 */
import type { Faelligkeit } from './faellig.ts';

export type Material = {
	id: number;
	name: string;
	/** So viel braucht die Aufgabe je Mal. */
	menge: number;
	/** null = noch nicht gezählt. */
	bestand: number | null;
	/** Bestellt, noch nicht angekommen. */
	unterwegs: number;
};

export const genug = (m: Material) => m.bestand !== null && m.bestand >= m.menge;

/** Was für diese eine Aufgabe noch zu bestellen ist. */
export const fehlmenge = (m: Material) => Math.max(0, m.menge - (m.bestand ?? 0) - m.unterwegs);

/** Eine Kauf-Aufgabe ruht, solange genug da oder unterwegs ist. */
export function mit_material(art: string, f: Faelligkeit, m: Material | null): Faelligkeit {
	if (art !== 'vorlauf' || !m || fehlmenge(m) > 0 || f.rechts === 'erledigt') return f;
	return { ...f, stand: 'spaeter', rechts: genug(m) ? 'liegt bereit' : 'bestellt' };
}

/** „Lüftungsfilter  G4 “ und „lüftungsfilter g4“ sind dasselbe. */
export const name_glatt = (t: string) => t.replace(/\s+/g, ' ').trim();
export const gleicher_name = (a: string, b: string) => name_glatt(a).toLocaleLowerCase('de') === name_glatt(b).toLocaleLowerCase('de');

export const bestand_text = (bestand: number | null) => (bestand === null ? 'Bestand nicht gezählt' : bestand === 0 ? 'keins da' : `${bestand} da`);

export type Bestellung = { id: number; menge: number; bestellt_am: string };

export type Posten = {
	id: number;
	name: string;
	bestand: number | null;
	/** Zu bestellen: Bedarf anstehender Aufgaben minus Bestand minus Unterwegs. */
	fehlt: number;
	unterwegs: Bestellung[];
	/** Wofür, Anstehendes zuerst. */
	aufgaben: { titel: string; geraet: string }[];
	teilenummer: string | null;
	url: string | null;
};

type Aufgabe = {
	id: number;
	titel: string;
	art: string;
	faellig: Pick<Faelligkeit, 'stand'>;
	material: Material | null;
	anleitung: { teilenummer: string | null; url: string | null };
	felder: { bezugId: number | null };
	geraet: { name: string };
};

/**
 * Braucht die Aufgabe ihr Material bald? In den nächsten 30 Tagen, oder
 * sobald ihre Kauf-Aufgabe dran ist (die darf früher mahnen).
 */
const steht_an = (a: Aufgabe) =>
	a.faellig.stand === 'ueberfaellig' || a.faellig.stand === 'woche' || (a.art !== 'vorlauf' && a.faellig.stand === 'bald');

/** Alles Material mit Stand; was fehlt zuerst, dann was unterwegs ist. */
export function materialliste(
	alle: { id: number; name: string; bestand: number | null }[],
	offen: (Bestellung & { material_id: number })[],
	aufgaben: Aufgabe[]
): Posten[] {
	const posten = alle.map((m) => {
		const dazu = aufgaben
			.filter((a) => a.material?.id === m.id)
			.sort((x, y) => Number(steht_an(y)) - Number(steht_an(x)));
		const unterwegs = offen
			.filter((b) => b.material_id === m.id)
			.map(({ id, menge, bestellt_am }) => ({ id, menge, bestellt_am }));
		// Kauf- und Bezugsaufgabe brauchen dasselbe Stück, nicht zwei.
		const bedarf = new Map<number, number>();
		for (const a of dazu) if (steht_an(a)) bedarf.set(a.art === 'vorlauf' ? (a.felder.bezugId ?? a.id) : a.id, a.material!.menge);
		const summe = [...bedarf.values()].reduce((s, n) => s + n, 0);
		// Die Kauf-Aufgabe sagt nichts Neues, wenn die eigentliche dabeisteht.
		const wofuer = dazu.filter((a) => a.art !== 'vorlauf' || !dazu.some((b) => b.id === a.felder.bezugId));
		return {
			id: m.id,
			name: m.name,
			bestand: m.bestand,
			fehlt: Math.max(0, summe - (m.bestand ?? 0) - unterwegs.reduce((s, b) => s + b.menge, 0)),
			unterwegs,
			aufgaben: wofuer.map((a) => ({ titel: a.titel, geraet: a.geraet.name })),
			teilenummer: dazu.find((a) => a.anleitung.teilenummer)?.anleitung.teilenummer ?? null,
			url: dazu.find((a) => a.anleitung.url)?.anleitung.url ?? null
		};
	});
	const rang = (p: Posten) => (p.fehlt > 0 ? 0 : p.unterwegs.length ? 1 : 2);
	return posten.sort((x, y) => rang(x) - rang(y) || x.name.localeCompare(y.name, 'de'));
}

/** Aufgaben nach Gerät, denen man neues Material geben kann. */
export type AufgabenWahl = { id: number; geraet: string; aufgaben: { id: number; titel: string }[] }[];

/** Nur ohne eigenes Material; Kauf-Aufgaben nehmen das ihrer Bezugsaufgabe. */
export function ohne_material(
	aufgaben: { id: number; titel: string; art: string; material: unknown; geraet: { id: number; name: string } }[]
): AufgabenWahl {
	const nach = new Map<number, AufgabenWahl[number]>();
	for (const a of aufgaben) {
		if (a.art === 'vorlauf' || a.material) continue;
		const g = nach.get(a.geraet.id) ?? { id: a.geraet.id, geraet: a.geraet.name, aufgaben: [] };
		g.aufgaben.push({ id: a.id, titel: a.titel });
		nach.set(a.geraet.id, g);
	}
	const wahl = [...nach.values()].sort((x, y) => x.geraet.localeCompare(y.geraet, 'de'));
	for (const g of wahl) g.aufgaben.sort((x, y) => x.titel.localeCompare(y.titel, 'de'));
	return wahl;
}

/** Auf „Fällig“ nur, was zu tun ist. */
export const zu_bestellen = (p: Posten) => p.fehlt > 0 || p.unterwegs.length > 0;
