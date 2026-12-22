/**
 * Jahresplan: die nächsten zwölf Monate ab dem laufenden. Rein, getestet.
 * Abstände werden so hochgerechnet, als würde immer pünktlich erledigt.
 * Überfälliges steht im laufenden Monat.
 */
import { plus, type Einheit, type Faelligkeit } from './faellig.ts';

export type JahrAufgabe = {
	id: number;
	titel: string;
	art: string;
	geraet: { id: number; name: string; art: string };
	faellig: Faelligkeit;
	felder: {
		intervallWert: number | null;
		intervallEinheit: string | null;
		monate: number[] | null;
		pvMinKwh: number | null;
		/** Bei `vorlauf`: Tage vorher. */
		schwelle: number | null;
		bezugId: number | null;
	};
};

export type Eintrag = {
	id: number;
	titel: string;
	geraet: { id: number; name: string; art: string };
	/** „bei Sonne“, „im Monat“, „Abstand“ … */
	wie: string;
};

export type Jahresplan = {
	/** `JJJJ-MM` mit den Aufgaben des Monats. */
	monate: { monat: string; eintraege: Eintrag[] }[];
	monatlich: Eintrag[];
	nutzung: Eintrag[];
};

const monat_plus = (monat: string, n: number) => plus(`${monat}-01`, n, 'monate').slice(0, 7);

/** Öfter als alle anderthalb Monate: steht einmal unter „Jeden Monat“. */
export function haeufig(wert: number, einheit: string): boolean {
	const tage = { tage: 1, wochen: 7, monate: 30, jahre: 365 }[einheit as Einheit] ?? 30;
	return wert * tage <= 45;
}

/**
 * Tage von heute bis `bis`, an denen eine Aufgabe dran ist, so gerechnet,
 * als würde immer pünktlich erledigt. Überfälliges steht auf heute.
 * Zähler und Läufe haben keinen Tag.
 */
export function termine(a: JahrAufgabe, alle: Map<number, JahrAufgabe>, heute: string, bis: string): string[] {
	const naechster = a.faellig.faellig_am;
	if (!naechster) return [];
	const f = a.felder;
	const erste = naechster < heute ? heute : naechster;
	if (a.art === 'intervall') {
		const liste: string[] = [];
		for (let d = erste; d <= bis && liste.length < 400; d = plus(d, f.intervallWert ?? 1, (f.intervallEinheit ?? 'monate') as Einheit)) liste.push(d);
		return liste;
	}
	if (a.art === 'saison') {
		const liste = [erste];
		for (let m = monat_plus(erste.slice(0, 7), 1); `${m}-01` <= bis; m = monat_plus(m, 1)) if ((f.monate ?? []).includes(Number(m.slice(5)))) liste.push(`${m}-01`);
		return liste.filter((d) => d <= bis);
	}
	if (a.art === 'vorlauf') {
		const bezug = f.bezugId ? alle.get(f.bezugId) : undefined;
		if (!bezug) return [];
		const vorher = f.schwelle ?? 14;
		// Die Bezugsaufgabe darf später liegen als `bis`, der Vorlauf nicht.
		const liste = termine(bezug, alle, heute, plus(bis, vorher, 'tage')).map((d) => plus(d, -vorher, 'tage'));
		// Für diesen Durchgang schon erledigt.
		if (['erledigt', 'liegt bereit', 'bestellt'].includes(a.faellig.rechts)) liste.shift();
		return liste.map((d) => (d < heute ? heute : d)).filter((d) => d <= bis);
	}
	return [];
}

export function jahresplan(aufgaben: JahrAufgabe[], heute: string): Jahresplan {
	const erster = heute.slice(0, 7);
	const fenster = Array.from({ length: 12 }, (_, i) => monat_plus(erster, i));
	const bis = plus(`${monat_plus(erster, 12)}-01`, -1, 'tage');
	const monate = new Map<string, Eintrag[]>(fenster.map((m) => [m, []]));
	const monatlich: Eintrag[] = [];
	const nutzung: Eintrag[] = [];
	const nach_id = new Map(aufgaben.map((a) => [a.id, a]));

	for (const a of aufgaben) {
		const f = a.felder;
		const wie = f.pvMinKwh != null ? 'bei Sonne' : a.art === 'saison' ? 'im Monat' : a.art === 'vorlauf' ? 'vorher' : a.art === 'intervall' ? 'Abstand' : 'nach Nutzung';
		const eintrag: Eintrag = { id: a.id, titel: a.titel, geraet: a.geraet, wie };
		if (a.art === 'zaehler' || a.art === 'laeufe') nutzung.push(eintrag);
		else if (a.art === 'intervall' && haeufig(f.intervallWert ?? 1, f.intervallEinheit ?? 'monate')) monatlich.push(eintrag);
		else for (const m of new Set(termine(a, nach_id, heute, bis).map((d) => d.slice(0, 7)))) monate.get(m)?.push(eintrag);
	}
	const nach_geraet = (x: Eintrag, y: Eintrag) => x.geraet.name.localeCompare(y.geraet.name, 'de') || x.titel.localeCompare(y.titel, 'de');
	return {
		monate: fenster.map((monat) => ({ monat, eintraege: monate.get(monat)!.sort(nach_geraet) })),
		monatlich: monatlich.sort(nach_geraet),
		nutzung: nutzung.sort(nach_geraet)
	};
}
