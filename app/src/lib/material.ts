/**
 * Verbrauchsmaterial: was da ist, was unterwegs ist und was zu bestellen
 * ist. Es wird beim Erledigen einer Aufgabe weniger oder mit jedem Lauf
 * eines Geräts (Spülmaschinentabs). Rein und getestet; gespeichert wird in
 * lib/server/material.ts. Batterien laufen nicht hierüber, die zählt Styr.
 */
import { einheit_text, stand_nach_tagen, type Faelligkeit } from './faellig.ts';
import { schlicht } from './umbruch.ts';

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

/** „3 da“, mit Einheit „3 Tassen“. */
export const bestand_text = (bestand: number | null, einheit: string | null = null) =>
	bestand === null ? 'Bestand nicht gezählt' : einheit ? `${bestand}\u00a0${einheit_text(bestand, einheit)}` : bestand === 0 ? 'keins da' : `${bestand}\u00a0da`;

/** „3 × Filter G4“, mit Einheit „45 Tassen Kaffee“. */
export const menge_text = (n: number, p: { name: string; einheit: string | null }) => (p.einheit ? `${n}\u00a0${einheit_text(n, p.einheit)} ${p.name}` : `${n}\u00a0× ${p.name}`);

/**
 * Läufe seit dem letzten Blick auf den Zähler. Fällt er, wurde er ersetzt
 * oder zurückgesetzt, und es zählt ab dem neuen Stand. Mehr als einer je
 * Minute (fünf gehen immer) kann nicht sein: Dann ist der Zähler gesprungen,
 * etwa von 0 zurück auf den alten Stand, und verbraucht hat niemand etwas. Von
 * 0 aus gehen auch nach langer Zeit nur fünf: Der alte Stand kommt vielleicht
 * erst wieder, wenn die Maschine am Morgen angeht.
 */
export function neue_laeufe(vorher: { wert: number; am: Date }, wert: number, jetzt: Date): number {
	const n = Math.floor(wert) - Math.floor(vorher.wert);
	return n > 0 && n <= Math.max(5, vorher.wert === 0 ? 0 : (jetzt.getTime() - vorher.am.getTime()) / 60_000) ? n : 0;
}

/** So lange darf ein Zähler schweigen (Gerät aus, HA weg), bis die Liste es sagt. */
const SCHWEIGT_NACH_TAGEN = 3;

/** Der Zähler, der ein Material herunterzählt. */
export type Zaehler = {
	entity: string;
	/** Seit so vielen Tagen meldet er nichts mehr; null = alles gut. */
	schweigt: number | null;
};

export function zaehler_von(m: { entity: string | null; letzterWertAm: Date | null }, jetzt = new Date()): Zaehler | null {
	if (!m.entity) return null;
	const tage = m.letzterWertAm ? Math.floor((jetzt.getTime() - m.letzterWertAm.getTime()) / 86_400_000) : 0;
	return { entity: m.entity, schweigt: tage >= SCHWEIGT_NACH_TAGEN ? tage : null };
}

export type Bestellung = { id: number; menge: number; bestellt_am: string };

export type GeraetWahl = { id: number; name: string };

export type Posten = {
	id: number;
	name: string;
	bestand: number | null;
	/** Worin gezählt wird, etwa „Tassen“; null = Stück. */
	einheit: string | null;
	/** Zu diesem Gerät gehört es, so eingetragen. Bei Material einer Aufgabe zählt deren Gerät. */
	geraet: GeraetWahl | null;
	/** Mit jedem Lauf dieses Zählers wird es eins weniger; null = nur von Hand und über Aufgaben. */
	zaehler: Zaehler | null;
	erinnern_ab: number | null;
	/** Es sind höchstens noch `erinnern_ab` da, Bestelltes mitgezählt. */
	knapp: boolean;
	/** Zu bestellen: Bedarf anstehender Aufgaben minus Bestand minus Unterwegs; wenn es knapp ist, was bis über `erinnern_ab` fehlt. */
	fehlt: number;
	/** Was heute im Regal fehlt, auch wenn es schon unterwegs ist. */
	fehlt_insgesamt: number;
	/** So viele kamen zuletzt dazu, als Vorschlag für das nächste Mal. */
	zuletzt_dazu: number | null;
	/** Steht es auf der Einkaufsliste in Styr? null: Styr fehlt, oder es wird nicht auf Vorrat gehalten. */
	auf_der_liste: boolean | null;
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
	faellig: Pick<Faelligkeit, 'stand'> & Partial<Pick<Faelligkeit, 'tage'>>;
	material: Material | null;
	anleitung: { teilenummer: string | null; url: string | null };
	felder: { bezugId: number | null };
	geraet: { name: string };
};

/**
 * Braucht die Aufgabe ihr Material bald? In den nächsten 30 Tagen, oder
 * sobald ihre Kauf-Aufgabe dran ist (die darf früher mahnen).
 */
const steht_an = (a: Aufgabe) => {
	// Auch wenn die Bestellung die Kauf-Aufgabe ruhen lässt, bleibt ihr Bedarf bis zur Lieferung.
	const stand = a.art === 'vorlauf' && a.faellig.tage != null ? stand_nach_tagen(a.faellig.tage) : a.faellig.stand;
	return stand === 'ueberfaellig' || stand === 'woche' || (a.art !== 'vorlauf' && stand === 'bald');
};

export type Lager = Pick<Posten, 'id' | 'name' | 'bestand'> & Partial<Pick<Posten, 'einheit' | 'geraet' | 'zaehler' | 'erinnern_ab' | 'zuletzt_dazu'>>;

/**
 * Davon hält man einen Vorrat: Es wird je Lauf weniger oder hat ein „Erinnern
 * ab“. Tabs kauft man im Laden nach, sie kommen per Knopf auf die Einkaufsliste.
 * Alles andere, etwa Filter, bestellt man, wenn eine Aufgabe es braucht.
 */
export const auf_vorrat = (m: Pick<Lager, 'zaehler' | 'erinnern_ab'>) => !!m.zaehler || (m.erinnern_ab ?? null) !== null;

/** Was „Erinnern ab“ heißt, für die Blätter. Leer, solange keine Zahl dasteht. */
export function erinnern_text(ab: string, einheit = ''): string {
	if (!/^\s*\d+\s*$/.test(ab)) return '';
	const n = Number(ab);
	const e = einheit.trim() && `\u00a0${einheit_text(n, einheit.trim())}`;
	return `${n === 0 ? `Ist ${e ? 'nichts' : 'keins'} mehr` : n === 1 ? `Ist nur noch 1${e}` : `Sind nur noch ${n}${e}`} da, erinnert Pleje ans Nachkaufen.`;
}

/**
 * Alles Material mit Stand; was fehlt zuerst, dann was unterwegs ist.
 * `einkaufsliste` sind die Namen darauf (null ohne Styr).
 */
export function materialliste(alle: Lager[], offen: (Bestellung & { material_id: number })[], aufgaben: Aufgabe[], einkaufsliste: string[] | null = null): Posten[] {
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
		const bestand = m.bestand ?? 0;
		const da = bestand + unterwegs.reduce((s, b) => s + b.menge, 0);
		const erinnern_ab = m.erinnern_ab ?? null;
		// Ungezählt weiß niemand, ob es knapp ist.
		const knapp = erinnern_ab !== null && m.bestand !== null && da <= erinnern_ab;
		const fehlt = (wert: number) => Math.max(0, summe - wert, erinnern_ab !== null && m.bestand !== null && wert <= erinnern_ab ? erinnern_ab + 1 - wert : 0);
		// Die Kauf-Aufgabe sagt nichts Neues, wenn die eigentliche dabeisteht.
		const wofuer = dazu.filter((a) => a.art !== 'vorlauf' || !dazu.some((b) => b.id === a.felder.bezugId));
		return {
			id: m.id,
			name: m.name,
			bestand: m.bestand,
			einheit: m.einheit ?? null,
			geraet: m.geraet ?? null,
			zaehler: m.zaehler ?? null,
			erinnern_ab,
			knapp,
			fehlt: fehlt(da),
			fehlt_insgesamt: fehlt(bestand),
			zuletzt_dazu: m.zuletzt_dazu ?? null,
			auf_der_liste: auf_vorrat(m) && einkaufsliste ? einkaufsliste.some((n) => gleicher_name(n, m.name)) : null,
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

/** Gehört es zu diesem Gerät? So ist es eingetragen, oder eine seiner Aufgaben braucht es. */
export const am_geraet = (m: Lager, geraet_id: number, aufgaben: { material: { id: number } | null }[]) =>
	m.geraet?.id === geraet_id || aufgaben.some((a) => a.material?.id === m.id);

/** Das Gerät zu einem Wert, als Vorschlag: Home Assistant stellt den Namen des Geräts voran, „Waschmaschine Zyklusanzahl“. */
export function geraet_zum_wert(name: string, geraete: GeraetWahl[]): GeraetWahl | null {
	const klein = (t: string) => name_glatt(t).toLocaleLowerCase('de');
	return geraete.filter((g) => klein(name).startsWith(klein(g.name))).sort((x, y) => y.name.length - x.name.length)[0] ?? null;
}

/** Auf „Fällig“ nur, was zu tun ist. */
export const zu_bestellen = (p: Posten) => p.fehlt > 0 || p.unterwegs.length > 0;

export type Knapp = Pick<Posten, 'name' | 'bestand' | 'knapp' | 'auf_der_liste'> & Partial<Pick<Posten, 'einheit'>>;

/**
 * Für die Mitteilungen: „Geht zur Neige: Spülmaschinentabs (noch 8)“, leer, wenn
 * nichts. Solange es auf der Einkaufsliste steht, kümmert sich schon jemand. Ist
 * es dort abgehakt, kommt der Satz wieder, bis der Bestand aufgefüllt ist.
 */
export function geht_zur_neige(posten: Knapp[]): string {
	const rest = (p: Knapp) => (!p.bestand ? (p.einheit ? 'nichts mehr' : 'keine mehr') : `noch ${p.einheit ? bestand_text(p.bestand, p.einheit) : p.bestand}`);
	const teile = posten.filter((p) => p.knapp && !p.auf_der_liste).map((p) => `${p.name} (${rest(p)})`);
	return teile.length ? schlicht(`Geht zur Neige: ${teile.join(', ')}`) : '';
}
