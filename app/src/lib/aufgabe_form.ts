/**
 * Was die Blätter „Neue Aufgabe“ und „Bearbeiten“ schicken, geprüft. Rein,
 * getestet; gespeichert wird in lib/server/bearbeiten.ts.
 */
import { SOMMER_BIS, ist_tag, plus, type Einheit } from './faellig.ts';

export const EINHEITEN: Einheit[] = ['tage', 'wochen', 'monate', 'jahre'];

export const ARTEN_WANN = ['intervall', 'saison', 'laeufe', 'zaehler', 'vorlauf', 'kalender'] as const;

export type AufgabeFelder = {
	art: (typeof ARTEN_WANN)[number];
	intervallWert: number | null;
	intervallEinheit: Einheit | null;
	startAm: string | null;
	wochentag: number | null;
	monate: number[] | null;
	pvMinKwh: number | null;
	wetter: string | null;
	entity: string | null;
	schwelle: number | null;
	richtung: 'ab' | 'auf' | null;
	einheit: string | null;
	bezugAufgabeId: number | null;
	vorlaufTage: number | null;
};

const LEER: Omit<AufgabeFelder, 'art'> = {
	intervallWert: null,
	intervallEinheit: null,
	startAm: null,
	wochentag: null,
	monate: null,
	pvMinKwh: null,
	wetter: null,
	entity: null,
	schwelle: null,
	richtung: null,
	einheit: null,
	bezugAufgabeId: null,
	vorlaufTage: null
};

/** Eine Entity aus Home Assistant oder mehrere, mit Komma getrennt (etwa vier Druckerpatronen). */
export const entities_gueltig = (e: string) => {
	const teile = e.split(',').map((t) => t.trim());
	return teile.length <= 10 && teile.every((t) => /^[a-z_]+\.[a-z0-9_]+$/.test(t));
};

export const WETTER = ['frost', 'trocken', 'frostfrei'];

/** „1.250,5“ geht nicht, „1250,5“ schon: Ein Punkt könnte beides heißen. */
const zahl = (w: string) => (/^\d{1,9}([.,]\d{1,3})?$/.test(w) ? Number(w.replace(',', '.')) : null);
const ganz = (w: string, min: number, max: number) => (/^\d+$/.test(w) && +w >= min && +w <= max ? +w : null);

/**
 * Felder je Art, oder die Fehlermeldung. `bisher` ist die Entity, die schon
 * dran steht: `vm:`-Abfragen lassen sich behalten, aber nicht eintippen.
 */
export function aufgabe_aus_form(form: FormData, heute: string, bisher: string | null = null): AufgabeFelder | string {
	// Ein Nullzeichen nimmt Postgres nicht an.
	const lies = (n: string) => String(form.get(n) ?? '').replaceAll('\0', '').trim();
	/** Tag oder null, wenn leer; undefined, wenn er nicht geht. */
	const tag = (n: string) => {
		const t = lies(n);
		return !t ? null : ist_tag(t) && t <= heute ? t : undefined;
	};
	const art = lies('art');
	if (art === 'intervall') {
		const wert = ganz(lies('wert'), 1, 999);
		const einheit = lies('einheit') as Einheit;
		if (wert === null || !EINHEITEN.includes(einheit)) return 'Bitte einen Abstand angeben, etwa 3\u00a0Monate.';
		const zuletzt = tag('zuletzt');
		if (zuletzt === undefined) return 'Das Datum stimmt nicht.';
		return { ...LEER, art, intervallWert: wert, intervallEinheit: einheit, startAm: zuletzt, wochentag: einheit === 'wochen' ? ganz(lies('wochentag'), 1, 7) : null };
	}
	if (art === 'saison') {
		const monate = [...new Set(lies('monate').split(',').map((m) => ganz(m, 1, 12)))].filter((m): m is number => m !== null);
		if (!monate.length) return 'Bitte mindestens einen Monat wählen.';
		monate.sort((a, b) => a - b);
		let pv: number | null = null;
		if (lies('sonne') === '1') {
			pv = ganz(lies('pv'), 1, 100);
			if (pv === null) return 'Bitte die PV-Prognose in kWh angeben.';
			if (monate[0] > SOMMER_BIS) return 'Mit Sonne muss der Monat vor September liegen.';
		}
		return { ...LEER, art, monate, pvMinKwh: pv, wetter: pv === null && WETTER.includes(lies('wetter')) ? lies('wetter') : null };
	}
	if (art === 'laeufe' || art === 'zaehler') {
		const entity = lies('entity');
		if (!entity) return 'Bitte einen Wert aus Home Assistant wählen.';
		if (entity !== bisher && !entities_gueltig(entity)) return 'Das ist keine Entity aus Home Assistant.';
		const einheit = lies('masseinheit').slice(0, 20) || null;
		const schwelle = zahl(lies('schwelle'));
		if (art === 'laeufe') {
			// Gezählt wird ab einem gemerkten Stand, und den gibt es nur von einem Zähler.
			if (entity !== bisher && entity.includes(',')) return 'Für Läufe bitte nur einen Zähler wählen.';
			if (!schwelle) return 'Bitte angeben, nach wie vielen es dran ist.';
			const zuletzt = tag('zuletzt');
			if (zuletzt === undefined) return 'Das Datum stimmt nicht.';
			return { ...LEER, art, entity, schwelle, einheit: einheit ?? 'Läufe', startAm: zuletzt };
		}
		if (schwelle === null) return 'Bitte den Stand angeben, bei dem es dran ist.';
		return { ...LEER, art, entity, schwelle, einheit, richtung: lies('richtung') === 'auf' ? 'auf' : 'ab' };
	}
	if (art === 'vorlauf') {
		const bezug = ganz(lies('bezug'), 1, 2 ** 31 - 1);
		if (bezug === null) return 'Bitte wählen, vor welcher Aufgabe sie dran ist.';
		const tage = ganz(lies('tage'), 1, 365);
		if (tage === null) return 'Bitte angeben, wie viele Tage vorher.';
		return { ...LEER, art, bezugAufgabeId: bezug, vorlaufTage: tage };
	}
	if (art === 'kalender') {
		const entity = lies('entity');
		if (!/^calendar\.[a-z0-9_]+$/.test(entity)) return 'Bitte einen Kalender wählen.';
		const tage = ganz(lies('tage'), 0, 365);
		if (tage === null) return 'Bitte angeben, wie viele Tage vorher.';
		return { ...LEER, art, entity, vorlaufTage: tage };
	}
	return 'Bitte wählen, wann die Aufgabe dran ist.';
}

export const NACH_HEUTE = 'Bitte einen Tag nach heute wählen.';
/** Wichtige Aufgaben höchstens um einen Monat verschieben, sonst wird aus „wichtig“ nichts. */
export function verschieben_fehler(bis: string, heute: string, wichtig: boolean, termin: string | null = null): string | null {
	if (!ist_tag(bis) || bis <= heute) return NACH_HEUTE;
	if (termin && bis > termin) return 'Da ist der Termin schon vorbei. Fällt er aus, geht „Diesmal auslassen“.';
	if (wichtig && bis > plus(heute, 1, 'monate')) return 'Wichtige Aufgaben höchstens um einen Monat verschieben.';
	if (bis > plus(heute, 2, 'jahre')) return 'Höchstens zwei Jahre.';
	return null;
}

/** Nur wo es einen Termin gibt; Zähler und Läufe kommen aus HA. */
export const auslassbar = (art: string) => art === 'intervall' || art === 'saison' || art === 'vorlauf' || art === 'kalender';
