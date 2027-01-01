/**
 * Abfragen und Änderungen für Aufgaben, Geräte, Erledigtes und
 * Batteriewechsel. Die Fälligkeit rechnet lib/faellig.ts, die Werte aus
 * HA liefert lib/server/quelle.ts.
 */
import { and, asc, between, desc, eq, gt, gte, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import { db } from './db';
import { fotos_je_aufgabe } from './anleitung';
import type { Anleitung } from '#lib/anleitung';
import { aufgabe, batteriewechsel, benutzer, erledigt, geraet, raum, sprungVerworfen } from './db/schema';
import type { Aufgabe, Geraet, Raum } from './db/schema';
import { faelligkeit, heute, ist_gedeckt, KALENDER_VORLAUF, MELDUNG, noch_offen, offene_termine, plus, tag_des_auslassens, tage_zwischen, termin_als_zahl, termin_text, uhr, vergleichen, zahl_als_termin, type Bezug, type Faelligkeit, type Gedeckt, type Termin, type Wettertag } from '#lib/faellig';
import { kalender_fehlt, type Kalender } from './kalender_stand';
import { aus_heiterem_himmel, batterien, kalender_termine, kennungen, laeufe_seit, pv_heute, wetter_tage, zaehlerstaende, zaehlerstand_am, WERT_GILT_TAGE, type Batterie } from './quelle';
import { HA_SCHREIBEN } from '$app/env/private';
import { einstellung_lesen } from './einstellung';
import { EingabeFehler } from './fehler';
import { geaendert, melden } from './ereignisse';
import { ha, ha_dienst, ha_lesekonto, batterie_ziel } from './ha';
import { vergessen } from './abruf';
import { auf_die_liste, buchung_zuruecknehmen, einkaufsliste, entnehmen, styr, zellvorrat } from './styr';
import { HAND_NACH_SPRUNG_TAGE, SPRUNG_NACH_HAND_TAGE } from './sprung';
import { lager_lesen, material_lesen, material_verbuchen, material_zurueck, offene_bestellungen } from './material';
import { am_geraet, auf_vorrat, materialliste, mit_material, type Lager, type Material, type Posten } from '#lib/material';
import type { Jahreszahl } from '#lib/jahressumme';
import type { Stueck } from '#lib/nachschub';
import { fuers_log, grund } from './log';
import { BALD_AB, LEER_AB } from './batterie_stand';

export type AufgabeMitStand = {
	id: number;
	titel: string;
	art: string;
	wichtig: boolean;
	notiz: string | null;
	letzte: string | null;
	faellig: Faelligkeit;
	/** Heutige PV-Prognose, nur bei Sonnen-Aufgaben. */
	pv: number | null;
	/** Hängt am Wetter oder an der Sonne, und Home Assistant sagt dazu gerade nichts. */
	ohne_vorhersage: boolean;
	material: Material | null;
	anleitung: Anleitung;
	/** Nur nach Kalender: wann sie nach heutigem Stand dran ist, und wofür: „Biomüll“ und „Biomüll am Mittwoch“. */
	termine?: { am: string; was: string; text: string }[];
	/** Diesen Kalender gibt es in Home Assistant nicht mehr. */
	kalender_fehlt?: true;
	felder: {
		intervallWert: number | null;
		intervallEinheit: string | null;
		startAm: string | null;
		wochentag: number | null;
		monate: number[] | null;
		pvMinKwh: number | null;
		wetter: string | null;
		schwelle: number | null;
		einheit: string | null;
		entity: string | null;
		richtung: string | null;
		bezugId: number | null;
	};
	geraet: { id: number; name: string; art: string };
	raum: string | null;
};

type Letztes = { am: string; stand: number | null; quelle: string; eingetragen: Date };

/** Letztes Erledigen je Aufgabe, mit dem Zählerstand dabei und wann es eingetragen wurde. */
async function letzte_mit_stand(): Promise<Map<number, Letztes>> {
	const zeilen = await db
		.selectDistinctOn([erledigt.aufgabeId], { id: erledigt.aufgabeId, am: erledigt.am, stand: erledigt.zaehlerStand, quelle: erledigt.quelle, eingetragen: erledigt.angelegtAm })
		.from(erledigt)
		.orderBy(erledigt.aufgabeId, desc(erledigt.am), desc(erledigt.id));
	return new Map(zeilen.map(({ id, ...z }) => [id, z]));
}

/**
 * Taugt der gemerkte Stand einer Zähler-Aufgabe noch, wenn der Zähler
 * schweigt? Nicht, wenn seit dem Abhaken nichts Besseres kam: Viele Maschinen
 * zählen erst nach dem nächsten Gebrauch neu und melden bis dahin den alten
 * Wert. Hat HA das Erledigen selbst erkannt, ist der gemerkte schon der neue.
 * Hat er sich seitdem bewegt, steht an dem Eintrag kein Stand mehr (staende.ts).
 */
export function stand_gilt_noch(a: Pick<Aufgabe, 'letzterWert' | 'letzterWertAm' | 'richtung'>, l: Letztes | undefined): boolean {
	if (!l || l.quelle === 'ha' || a.letzterWert === null || !a.letzterWertAm) return true;
	if (l.eingetragen > a.letzterWertAm) return false;
	return l.stand === null || (a.richtung === 'auf' ? a.letzterWert < l.stand : a.letzterWert > l.stand);
}
const letzte_je_aufgabe = async () => new Map([...(await letzte_mit_stand())].map(([id, l]) => [id, l.am]));

/** Alle aktiven Aufgaben mit Fälligkeit, dringend zuerst. */
export async function aufgaben_mit_stand(): Promise<AufgabeMitStand[]> {
	const zeilen = await db
		.select({ a: aufgabe, g: geraet, r: raum })
		.from(aufgabe)
		.innerJoin(geraet, eq(aufgabe.geraetId, geraet.id))
		.leftJoin(raum, eq(geraet.raumId, raum.id))
		.where(and(eq(aufgabe.aktiv, true), eq(geraet.aktiv, true)));

	const mit_stand = await letzte_mit_stand();
	const letzte = new Map([...mit_stand].map(([id, l]) => [id, l.am]));
	const fotos = await fotos_je_aufgabe();
	// Läufe zählen ab dem letzten Erledigen, sonst ab dem Bezugstag bzw. der Anlage.
	const seit = (a: Aufgabe) => letzte.get(a.id) ?? a.startAm ?? heute(a.angelegtAm);
	const pv = zeilen.some((z) => z.a.pvMinKwh != null) ? await pv_heute() : null;
	const vorhersage = zeilen.some((z) => z.a.wetter) ? await wetter_tage() : [];
	const [kalender, gedeckt] = await Promise.all([termine_fuer(zeilen.map((z) => z.a)), gedeckte(zeilen.map((z) => z.a))]);
	const bezug = await bezuege(zeilen.map((z) => z.a), mit_stand, vorhersage);
	const mit_zaehler = zeilen.map((z) => z.a).filter((a) => a.art === 'zaehler' && a.entity);
	const mit_laeufen = zeilen.map((z) => z.a).filter((a) => a.art === 'laeufe' && a.entity);
	const [zaehler, laeufe] = await Promise.all([
		zaehlerstaende(mit_zaehler.map((a) => ({ entity: a.entity!, richtung: a.richtung, einheit: a.einheit, gemerkt: stand_gilt_noch(a, mit_stand.get(a.id)) ? a : undefined }))),
		laeufe_seit(mit_laeufen.map((a) => ({ entity: a.entity!, seit: seit(a), stand: mit_stand.has(a.id) ? mit_stand.get(a.id)!.stand : a.zaehlerBasis, basis: a.zaehlerBasis, gemerkt: a })))
	]);
	// Je Aufgabe, nicht je Zähler: Zwei Aufgaben an derselben Maschine zählen ab verschiedenen Ständen.
	// Abgehakt, und seitdem schweigt die Maschine: Das Salz ist nachgefüllt, auch wenn sie es noch nicht gemeldet hat. So lange, wie sonst ein gemerkter Wert gilt.
	const versorgt = (a: Aufgabe, i: number) => {
		const l = mit_stand.get(a.id);
		return a.einheit === MELDUNG && !zaehler[i].vollstaendig && !zaehler[i].fehlt && !stand_gilt_noch(a, l) && tage_zwischen(heute(l!.eingetragen), heute()) < WERT_GILT_TAGE;
	};
	const messungen = new Map([...mit_zaehler.map((a, i) => [a.id, zaehler[i].wert ?? (versorgt(a, i) ? 0 : null)] as const), ...mit_laeufen.map((a, i) => [a.id, laeufe[i]] as const)]);

	// Kauf-Aufgaben ohne eigenes Material nehmen das ihrer Bezugsaufgabe.
	const nach_id = new Map(zeilen.map((z) => [z.a.id, z.a]));
	const material_von = (a: Aufgabe) =>
		a.materialId ? a : a.art === 'vorlauf' && a.bezugAufgabeId ? nach_id.get(a.bezugAufgabeId) : undefined;
	const hat_material = zeilen.some((z) => z.a.materialId);
	const lager = new Map((hat_material ? await material_lesen() : []).map((m) => [m.id, m]));
	const offen = hat_material ? await offene_bestellungen() : [];
	const material_fuer = (q: Aufgabe | undefined): Material | null => {
		const m = q?.materialId ? lager.get(q.materialId) : undefined;
		if (!m) return null;
		const unterwegs = offen.filter((b) => b.material_id === m.id).reduce((s, b) => s + b.menge, 0);
		return { ...m, menge: q!.materialMenge ?? 1, unterwegs };
	};

	const ergebnis = zeilen.map(({ a, g, r }) => {
		const material = material_fuer(material_von(a));
		const l = letzte.get(a.id) ?? null;
		const messung = messungen.get(a.id) ?? null;
		return {
			id: a.id,
			titel: a.titel,
			art: a.art,
			wichtig: a.wichtig,
			notiz: a.notiz,
			letzte: l,
			faellig: mit_material(a.art, rechnen(a, () => faelligkeit({ ...regel(a, bezug.get(a.id)), ...nach_kalender(a, kalender, gedeckt), pvHeute: pv, vorhersage }, l, messung)), material),
			material,
			pv: a.pvMinKwh != null ? pv : null,
			ohne_vorhersage: (!!a.wetter && vorhersage.length === 0) || (a.pvMinKwh != null && pv === null),
			anleitung: { schritte: a.anleitung, teilenummer: a.teilenummer, url: a.materialUrl, fotos: fotos.get(a.id) ?? [] },
			...(a.art === 'kalender' ? { termine: anstehend(a, kalender, gedeckt), ...(kalender_fehlt(a.entity ?? '') ? { kalender_fehlt: true as const } : {}) } : {}),
			// Für das Blatt „Bearbeiten“.
			felder: {
				intervallWert: a.intervallWert,
				intervallEinheit: a.intervallEinheit,
				startAm: a.startAm,
				wochentag: a.wochentag,
				monate: a.monate,
				pvMinKwh: a.pvMinKwh,
				wetter: a.wetter,
				schwelle: a.art === 'vorlauf' || a.art === 'kalender' ? a.vorlaufTage : a.schwelle,
				einheit: a.einheit,
				entity: a.entity,
				richtung: a.richtung,
				bezugId: a.bezugAufgabeId
			},
			geraet: { id: g.id, name: g.name, art: g.art },
			raum: r?.name ?? null
		};
	});
	return ergebnis.sort((x, y) => vergleichen(x.faellig, y.faellig) || x.titel.localeCompare(y.titel, 'de'));
}

/** Die Kalender der Aufgaben, die nach einem gehen. */
const termine_fuer = (liste: Aufgabe[]) => kalender_termine(liste.filter((a) => a.art === 'kalender' && a.entity).map((a) => a.entity!));

/**
 * Je Kalender-Aufgabe, welche Termine erledigt sind. Beim Abhaken merkt sich
 * Pleje den Termin (`zaehler_stand`). Wusste ihn da niemand, etwa weil Home
 * Assistant schwieg, gilt es bis zum Tag danach, bei langem Vorlauf also nicht
 * gleich für alles, was da schon dran war.
 */
async function gedeckte(liste: Aufgabe[]): Promise<Map<number, Gedeckt>> {
	const vorlauf = new Map(liste.filter((a) => a.art === 'kalender').map((a) => [a.id, a.vorlaufTage ?? KALENDER_VORLAUF]));
	const m = new Map<number, Gedeckt>();
	if (!vorlauf.size) return m;
	const zeilen = await db
		.select({ id: erledigt.aufgabeId, am: erledigt.am, stand: erledigt.zaehlerStand })
		.from(erledigt)
		.where(inArray(erledigt.aufgabeId, [...vorlauf.keys()]));
	for (const z of zeilen) {
		const g = m.get(z.id) ?? { tage: [], bis: null };
		m.set(z.id, g);
		if (z.stand !== null) g.tage.push(zahl_als_termin(z.stand));
		else {
			const bis = plus(z.am, Math.min(1, vorlauf.get(z.id)!), 'tage');
			if (g.bis === null || bis > g.bis) g.bis = bis;
		}
	}
	return m;
}

const nach_kalender = (a: Aufgabe, kalender: Map<string, Kalender>, gedeckt: Map<number, Gedeckt>): { termine?: Termin[] | null; gedeckt?: Gedeckt | null } =>
	a.art === 'kalender' ? { termine: kalender.get(a.entity ?? '')?.termine ?? null, gedeckt: gedeckt.get(a.id) } : {};

function anstehend(a: Aufgabe, kalender: Map<string, Kalender>, gedeckt: Map<number, Gedeckt>): { am: string; was: string; text: string }[] {
	const n = a.vorlaufTage ?? KALENDER_VORLAUF;
	const termine = (kalender.get(a.entity ?? '')?.termine ?? []).filter((t) => t.tag >= heute(a.angelegtAm));
	return offene_termine(termine, { vorlauf: n, gedeckt: gedeckt.get(a.id), wichtig: a.wichtig }).map((t) => ({ am: plus(t.tag, -n, 'tage'), was: t.was, text: termin_text(t, heute()) }));
}

/** Lässt sich eine nicht rechnen (ein Datum, das keins ist), steht sie auf „unbekannt“, statt jede Seite und jeden Alarm mitzureißen. */
function rechnen(a: Aufgabe, f: () => Faelligkeit): Faelligkeit {
	try {
		return f();
	} catch (e) {
		console.error(`Pleje: Fälligkeit von „${a.titel}“ (${a.id}) nicht zu rechnen:`, fuers_log(e));
		return { stand: 'unbekannt', faellig_am: null, tage: null, rechts: 'kein Wert', rhythmus: '' };
	}
}

/** Der Termin, um den es bei einer Kalender-Aufgabe gerade geht. */
export const naechster_termin = async (a: Aufgabe): Promise<string | null> =>
	a.art === 'kalender' ? (faelligkeit({ ...regel(a), ...nach_kalender(a, await termine_fuer([a]), await gedeckte([a])) }, null).termin ?? null) : null;

/** Eine aktive Aufgabe mit Stand, für die Schnittstelle. */
export async function aufgabe_lesen(id: number): Promise<AufgabeMitStand> {
	const a = (await aufgaben_mit_stand()).find((x) => x.id === id);
	if (!a) throw new EingabeFehler('Diese Aufgabe gibt es nicht (mehr).', 404);
	return a;
}

/** Material mit Bestand, Bestelltem, dem, was fehlt, und ob es schon auf der Einkaufsliste steht; mit `nur` eine Auswahl. */
export async function material_mit_stand(aufgaben?: AufgabeMitStand[], nur: (m: Lager) => boolean = () => true): Promise<Posten[]> {
	const [lager, offen] = await Promise.all([lager_lesen(), offene_bestellungen()]);
	const alle = lager.filter(nur);
	if (!alle.length) return [];
	const liste = alle.some(auf_vorrat) ? await einkaufsliste() : null;
	return materialliste(alle, offen, aufgaben ?? (await aufgaben_mit_stand()), liste);
}

/**
 * Für Aufgaben der Art `vorlauf`: die Bezugsaufgabe mit ihrem nächsten
 * Termin und dem Beginn ihres laufenden Durchgangs. Nur Arten mit einem
 * Tag (intervall, saison, kalender) liefern einen Termin, deshalb ohne Messwert. Mit
 * Vorhersage: Zieht der Frost sie vor, muss auch das Kaufen früher sein.
 */
async function bezuege(liste: Aufgabe[], letzte: Map<number, Letztes>, vorhersage: Wettertag[] = []): Promise<Map<number, Bezug>> {
	const ids = [...new Set(liste.filter((a) => a.art === 'vorlauf' && a.bezugAufgabeId).map((a) => a.bezugAufgabeId!))];
	if (!ids.length) return new Map();
	// Entfernt oder an einem entfernten Gerät: Davor ist nichts mehr zu kaufen.
	const zeilen = await db
		.select({ a: aufgabe })
		.from(aufgabe)
		.innerJoin(geraet, eq(aufgabe.geraetId, geraet.id))
		.where(and(inArray(aufgabe.id, ids), eq(aufgabe.aktiv, true), eq(geraet.aktiv, true)));
	const b = new Map(zeilen.map((x) => [x.a.id, x.a]));
	const [kalender, gedeckt] = await Promise.all([termine_fuer(zeilen.map((x) => x.a)), gedeckte(zeilen.map((x) => x.a))]);
	const m = new Map<number, Bezug>();
	for (const a of liste) {
		const z = a.art === 'vorlauf' && a.bezugAufgabeId ? b.get(a.bezugAufgabeId) : undefined;
		if (!z) continue;
		const l = letzte.get(z.id);
		// Ausgelassen steht oft unter einem späteren Tag. Der nächste Durchgang beginnt trotzdem an dem, an dem es jemand ausließ.
		const seit = l ? [l.am, heute(l.eingetragen)].sort()[0] : (z.startAm ?? heute(z.angelegtAm));
		const f = rechnen(z, () => faelligkeit({ ...regel(z), ...nach_kalender(z, kalender, gedeckt), vorhersage }, l?.am ?? null));
		// Eine Kalender-Aufgabe geht von selbst zum nächsten Termin weiter, auch wenn sie niemand abhakt. Ihr Durchgang beginnt dann mit dem
		// letzten Termin. Was an dem Tag selbst geschah, zählt schon dazu: Leere Tonnen wäscht man, wenn sie abgeholt sind.
		const davor = z.art === 'kalender' ? kalender.get(z.entity ?? '')?.termine.findLast((t) => t.tag <= heute() && t.tag < (f.termin ?? '9'))?.tag : undefined;
		const beginn = davor ? plus(davor, -1, 'tage') : '';
		m.set(a.id, { titel: z.titel, faellig_am: f.faellig_am, seit: beginn > seit ? beginn : seit });
	}
	return m;
}

function regel(a: Aufgabe, bezug: Bezug | null = null) {
	return {
		art: a.art,
		intervallWert: a.intervallWert,
		intervallEinheit: a.intervallEinheit,
		startAm: a.startAm,
		wochentag: a.wochentag,
		wichtig: a.wichtig,
		monate: a.monate,
		pvMinKwh: a.pvMinKwh,
		wetter: a.wetter,
		verschobenBis: a.verschobenBis,
		schwelle: a.schwelle,
		richtung: a.richtung,
		vorwarnung: a.vorwarnung,
		einheit: a.einheit,
		vorlaufTage: a.vorlaufTage,
		bezug,
		angelegtAm: heute(a.angelegtAm)
	};
}

/** Der Tag, unter dem „Diesmal auslassen“ steht (lib/faellig.ts › tag_des_auslassens). */
export async function auslassen_am(a: Aufgabe): Promise<string> {
	if (a.art !== 'saison' || a.pvMinKwh != null) return heute();
	// Ohne Vorhersage gerechnet: Es zählt der Monat, nicht der Tag vor dem Frost.
	const letzte = (await letzte_je_aufgabe()).get(a.id) ?? null;
	const erster = rechnen(a, () => faelligkeit(regel({ ...a, verschobenBis: null }), letzte)).faellig_am;
	return erster ? tag_des_auslassens(erster, heute()) : heute();
}

export type GeraetZeile = Geraet & { raum: string | null; aufgaben: number; faellig: number; naechste: AufgabeMitStand | null };

/** Geräte nach Raum, mit Zahl der fälligen Aufgaben und der nächsten. */
export async function geraete_nach_raum(): Promise<{ raum: string; geraete: GeraetZeile[] }[]> {
	const [alle, raeume, aufgaben] = await Promise.all([
		db.select().from(geraet).where(eq(geraet.aktiv, true)).orderBy(asc(geraet.name)),
		db.select().from(raum).orderBy(asc(raum.reihenfolge), asc(raum.name)),
		aufgaben_mit_stand()
	]);
	const je_geraet = new Map<number, AufgabeMitStand[]>();
	for (const a of aufgaben) je_geraet.set(a.geraet.id, [...(je_geraet.get(a.geraet.id) ?? []), a]);

	const zeile = (g: Geraet, r: Raum | undefined): GeraetZeile => {
		const liste = je_geraet.get(g.id) ?? [];
		return {
			...g,
			raum: r?.name ?? null,
			aufgaben: liste.length,
			faellig: liste.filter((a) => a.faellig.stand === 'ueberfaellig' || a.faellig.stand === 'woche').length,
			naechste: liste[0] ?? null
		};
	};
	const gruppen = raeume
		.map((r) => ({ raum: r.name, geraete: alle.filter((g) => g.raumId === r.id).map((g) => zeile(g, r)) }))
		.filter((gr) => gr.geraete.length > 0);
	const ohne = alle.filter((g) => g.raumId === null || !raeume.some((r) => r.id === g.raumId));
	if (ohne.length) gruppen.push({ raum: 'Ohne Raum', geraete: ohne.map((g) => zeile(g, undefined)) });
	return gruppen;
}

/** Aktive Geräte zum Auswählen. */
export const geraete_wahl = () => db.select({ id: geraet.id, name: geraet.name }).from(geraet).where(eq(geraet.aktiv, true)).orderBy(asc(geraet.name));

export async function geraet_lesen(id: number) {
	const [z] = await db.select({ g: geraet, r: raum }).from(geraet).leftJoin(raum, eq(geraet.raumId, raum.id)).where(eq(geraet.id, id));
	if (!z || !z.g.aktiv) return null;
	// Alle Aufgaben, nicht nur seine: Was vom Material fehlt, hängt auch am Bedarf der anderen Geräte.
	const [alle, verlauf, kosten] = await Promise.all([aufgaben_mit_stand(), verlauf_stueck({ geraet_id: id }), kosten_von(id)]);
	const aufgaben = alle.filter((a) => a.geraet.id === id);
	const material = await material_mit_stand(alle, (m) => am_geraet(m, id, aufgaben));
	return { geraet: z.g, raum: z.r?.name ?? null, aufgaben, material, verlauf: verlauf.zeilen, verlauf_weiter: verlauf.weiter, kosten };
}

/**
 * Der Zählerstand, der zum Erledigen gehört. Antwortet der Zähler gerade
 * nicht, der letzte bekannte: von den fünfminütlichen Blicken oder vom vorigen
 * Erledigen, je nachdem, was jünger ist. Sonst wäre die Aufgabe gleich wieder dran.
 */
async function stand_beim_erledigen(a: Aufgabe, am: string): Promise<number | null> {
	if (!a.entity || a.entity.startsWith('vm:')) return null;
	if (a.art === 'zaehler') {
		const [z] = await zaehlerstaende([{ entity: a.entity, richtung: a.richtung, einheit: a.einheit, gemerkt: a }]);
		return z.vollstaendig ? (z.wert ?? a.letzterWert) : a.letzterWert;
	}
	if (a.art !== 'laeufe') return null;
	const jetzt = await zaehlerstand_am(a.entity, am);
	// Steht er nur kurz auf 0, zählte sonst gleich danach alles, was die Maschine je gelaufen ist.
	if (jetzt !== null && !aus_heiterem_himmel(a.letzterWert, jetzt)) return jetzt;
	const l = (await letzte_mit_stand()).get(a.id);
	return l && l.stand !== null && (!a.letzterWertAm || l.eingetragen > a.letzterWertAm) ? l.stand : a.letzterWert;
}

/** So lange nach einem Termin gilt ein Haken noch ihm, wenn niemand sagt, welchen er meint: Die Liste, von der er kommt, ist vielleicht von vorhin. */
const EBEN_VORBEI_MS = 60 * 60_000;
/** So viele Tage, bevor sie dran ist, meint ein Haken noch diesen Termin. */
const FRUEH_TAGE = 7;

/**
 * Bei einer Kalender-Aufgabe der Termin, für den jemand sie erledigt oder
 * auslässt (`am`). Was es war, kommt in die Notiz. `null`: Das weiß niemand.
 *
 * `gemeint` nennt die Ansicht: der Termin, der dort stand. Heute gilt genau der, auch wenn ihn inzwischen
 * jemand abgehakt hat oder er vorbei ist.
 *
 * Ohne ihn, etwa aus Home Assistant oder Vink, und nachgetragen der Reihe nach, aber nie ein späterer als der gemeinte:
 * 1. der eben erst vorbei ist,
 * 2. der gerade dran ist,
 * 3. der an `am` dran war oder seitdem vorbei ist und offen blieb,
 * 4. ein schon erledigter ab `am`: Dann ist es dasselbe Mal, und der zweite Haken zählt nicht still für den nächsten,
 * 5. der nächste, wenn er nicht mehr weit ist.
 */
export async function termin_dafuer(a: Aufgabe, am: string, gemeint: string | null = null): Promise<{ zaehlerStand: number; was: string | null } | null> {
	if (a.art !== 'kalender') return null;
	const h = heute();
	const k = (await termine_fuer([a])).get(a.entity ?? '');
	const dafuer = (tag: string) => ({ zaehlerStand: termin_als_zahl(tag), was: k?.termine.find((t) => t.tag === tag)?.was ?? null });
	if (am === h && gemeint) return dafuer(gemeint);
	// So weit zurück kennt Pleje den Kalender nicht: Vielleicht lag noch ein anderer dazwischen.
	if (!k || am < k.ab) return null;
	const g = (await gedeckte([a])).get(a.id);
	const vorlauf = a.vorlaufTage ?? KALENDER_VORLAUF;
	const dran_am = (t: Termin) => plus(t.tag, -vorlauf, 'tage');
	const ab_am = k.termine.filter((t) => t.tag >= am && (!gemeint || t.tag <= gemeint));
	const offen = ab_am.filter((t) => !ist_gedeckt(t.tag, g));
	const nah = (t: Termin | undefined) => (t && tage_zwischen(am, dran_am(t)) <= FRUEH_TAGE ? t : undefined);
	const eben_vorbei = offen.find((t) => am === h && t.tag === h && uhr(new Date()) >= t.bis && uhr(new Date(Date.now() - EBEN_VORBEI_MS)) < t.bis);
	const steht_da = am === h ? offene_termine(k.termine, { vorlauf, gedeckt: g, wichtig: a.wichtig }).find((t) => dran_am(t) <= h) : undefined;
	const t = eben_vorbei ?? steht_da ?? offen.find((t) => dran_am(t) <= am || t.tag < h) ?? ab_am.find((t) => ist_gedeckt(t.tag, g)) ?? nah(offen[0]);
	return t ? dafuer(t.tag) : null;
}

/** So kurz hintereinander ist es dasselbe Mal. */
const DOPPELT = sql`now() - interval '2 minutes'`;

export async function erledigen(f: {
	aufgabe_id: number;
	am: string;
	notiz: string | null;
	kosten_cent: number | null;
	benutzer_id: string | null;
	/** Name des Schlüssels, wenn es über die Schnittstelle kam. */
	ueber?: string | null;
	/** Material abziehen, bei einer Kauf-Aufgabe als bestellt eintragen. */
	ausbuchen?: boolean;
	/** Nach einem Kalender: der Termin, der auf der Ansicht stand. */
	termin?: string | null;
}): Promise<{ id: number; titel: string; naechste: Faelligkeit; material: string | null } | null> {
	// Auf einer alten Ansicht steht vielleicht noch, was inzwischen jemand entfernt hat.
	const [z] = await db
		.select({ a: aufgabe, geraet: geraet.name })
		.from(aufgabe)
		.innerJoin(geraet, eq(aufgabe.geraetId, geraet.id))
		.where(and(eq(aufgabe.id, f.aufgabe_id), eq(aufgabe.aktiv, true), eq(geraet.aktiv, true)));
	if (!z) return null;
	const a = z.a;
	const termin = await termin_dafuer(a, f.am, f.termin);
	const zaehlerStand = termin?.zaehlerStand ?? (await stand_beim_erledigen(a, f.am));
	const notiz = [termin?.was, f.notiz].filter(Boolean).join('. ') || null;
	/** Zweimal getippt oder zwei zugleich: So kurz hintereinander am selben Tag ist es dasselbe Mal. */
	const eben = and(eq(erledigt.am, f.am), eq(erledigt.quelle, 'hand'), gt(erledigt.angelegtAm, DOPPELT));
	/** Für einen Kalender zählt der Termin, egal wann und von wem. Nennt ihn die Ansicht, sind zwei Termine kurz nacheinander auch zwei. */
	const derselbe = termin && and(eq(erledigt.quelle, 'hand'), eq(erledigt.zaehlerStand, termin.zaehlerStand));
	const { neu, schon, gebucht } = await db.transaction(async (tx) => {
		// Sperrt die Aufgabe: Der zweite Tipp wartet hier und sieht dann den ersten. Auch „Später“ erst jetzt lesen, sonst merkten es sich beide.
		const [jetzt] = await tx.select({ bis: aufgabe.verschobenBis }).from(aufgabe).where(eq(aufgabe.id, a.id)).for('update');
		await tx.update(aufgabe).set({ verschobenBis: null }).where(eq(aufgabe.id, a.id));
		const [schon] = await tx
			.select({ id: erledigt.id })
			.from(erledigt)
			.where(
				and(
					eq(erledigt.aufgabeId, a.id),
					derselbe
						? f.termin
							? derselbe
							: or(derselbe, eben)
						: or(
								eben,
								// Home Assistant war schneller: derselbe Zeitraum wie in erkennen.ts › deckt_ab, nur andersherum.
								and(eq(erledigt.quelle, 'ha'), between(erledigt.am, plus(f.am, -HAND_NACH_SPRUNG_TAGE, 'tage'), plus(f.am, SPRUNG_NACH_HAND_TAGE, 'tage')))
							)
				)
			)
			.orderBy(desc(erledigt.id))
			.limit(1);
		if (schon) {
			// Kam beim zweiten Mal eine Notiz oder ein Preis dazu, geht das nicht verloren.
			if (f.notiz || f.kosten_cent !== null) await tx.update(erledigt).set({ ...(f.notiz ? { notiz } : {}), ...(f.kosten_cent !== null ? { kostenCent: f.kosten_cent } : {}) }).where(eq(erledigt.id, schon.id));
			return { neu: schon, schon: true, gebucht: null };
		}
		const [neu] = await tx
			.insert(erledigt)
			.values({
				aufgabeId: a.id,
				am: f.am,
				notiz,
				kostenCent: f.kosten_cent,
				quelle: 'hand',
				benutzerId: f.benutzer_id,
				ueber: f.ueber ?? null,
				zaehlerStand,
				verschobenBis: jetzt?.bis ?? null
			})
			.returning({ id: erledigt.id });
		// Im selben Zug: Scheitert das Abziehen, ist auch nichts erledigt, und der nächste Tipp holt beides nach.
		return { neu, schon: false, gebucht: f.ausbuchen ? await material_verbuchen(a, neu.id, f.benutzer_id, tx) : null };
	});
	const alle_letzten = await letzte_mit_stand();
	const letzte = alle_letzten.get(a.id)?.am ?? f.am;
	const bezug = (await bezuege([a], alle_letzten)).get(a.id) ?? null;
	// Gleich nach dem Erledigen stehen Läufe wieder bei null, Zähler bleiben,
	// bis HA den neuen Stand meldet (Phase 2).
	const naechste = faelligkeit({ ...regel({ ...a, verschobenBis: null }, bezug), ...nach_kalender(a, await termine_fuer([a]), await gedeckte([a])) }, letzte, a.art === 'laeufe' ? 0 : null);
	if (schon) {
		geaendert('pflege');
		return { id: neu.id, titel: a.titel, naechste, material: null };
	}
	const [person] = f.benutzer_id ? await db.select({ name: benutzer.anzeigename }).from(benutzer).where(eq(benutzer.id, f.benutzer_id)) : [];
	melden({
		art: 'aufgabe_erledigt',
		daten: { erledigt_id: neu.id, aufgabe_id: a.id, titel: a.titel, geraet: z.geraet, am: f.am, quelle: 'hand', wer: person?.name.split(' ')[0] ?? f.ueber ?? null }
	});
	geaendert('pflege', 'material');
	return { id: neu.id, titel: a.titel, naechste, material: gebucht };
}

/** Rückgängig: Material zurück, „Später“ gilt wieder, und was HA erkannt hatte, trägt Pleje nicht noch einmal ein. */
export async function erledigt_loeschen(id: number): Promise<boolean> {
	const weg = await db.transaction(async (tx) => {
		// Erst die Aufgabe, dann der Eintrag, wie beim Erledigen: Sonst warten zwei aufeinander.
		await tx.execute(sql`select 1 from ${aufgabe} where ${aufgabe.id} = (select e.aufgabe_id from erledigt e where e.id = ${id}) for update`);
		const [e] = await tx.select().from(erledigt).where(eq(erledigt.id, id)).for('update');
		if (!e) return null;
		await material_zurueck(e, tx);
		await tx.delete(erledigt).where(eq(erledigt.id, id));
		if (e.quelle === 'ha') await tx.insert(sprungVerworfen).values({ aufgabeId: e.aufgabeId, am: e.am }).onConflictDoNothing();
		if (e.verschobenBis) {
			// Inzwischen schon wieder erledigt: „Später“ gilt erst wieder, wenn auch das zurückgenommen wird.
			const [danach] = await tx
				.select({ id: erledigt.id })
				.from(erledigt)
				.where(and(eq(erledigt.aufgabeId, e.aufgabeId), gt(erledigt.id, e.id)))
				.orderBy(asc(erledigt.id))
				.limit(1);
			if (danach) await tx.update(erledigt).set({ verschobenBis: e.verschobenBis }).where(and(eq(erledigt.id, danach.id), isNull(erledigt.verschobenBis)));
			else if (e.verschobenBis > heute()) await tx.update(aufgabe).set({ verschobenBis: e.verschobenBis }).where(and(eq(aufgabe.id, e.aufgabeId), isNull(aufgabe.verschobenBis)));
		}
		return e;
	});
	if (weg?.styrBuchung) {
		await buchung_zuruecknehmen(weg.styrBuchung).catch((e) => console.warn('Pleje: Styr-Buchung nicht zurückgenommen:', grund(e)));
	}
	if (weg) geaendert('pflege', 'material');
	return !!weg;
}

export type VerlaufEintrag = {
	schluessel: string;
	art: 'erledigt' | 'batterie';
	id: number;
	am: string;
	titel: string;
	neben: string;
	notiz: string | null;
	kosten_cent: number | null;
	quelle: string;
	wer: string | null;
	aufgabe_id: number | null;
	geraet_id: number | null;
	geraet_art: string;
	/** Tägliches, je Monat gebündelt: wie oft. `am` ist dann das letzte Mal. */
	mal?: number;
};

/** Tägliches, das jemand nur abgehakt hat. Mit Notiz oder Kosten ist es eine Zeile wert. */
const nur_abgehakt = and(
	eq(aufgabe.art, 'intervall'),
	eq(aufgabe.intervallWert, 1),
	eq(aufgabe.intervallEinheit, 'tage'),
	eq(erledigt.quelle, 'hand'),
	isNull(erledigt.notiz),
	isNull(erledigt.kostenCent)
)!;

/**
 * Erledigtes und Batteriewechsel, neueste zuerst. Mit `buendeln` (für die
 * Ansichten) steht nur Abgehaktes je Monat in einer Zeile und zählt nicht zur
 * `grenze`: Tägliches verdrängte sonst nach wenigen Wochen alles andere.
 */
export async function verlauf_lesen(o: { geraet_id?: number; grenze?: number; ab?: string; vor?: string; buendeln?: boolean } = {}): Promise<VerlaufEintrag[]> {
	const grenze = o.grenze ?? 300;
	const e = await db
		.select({ e: erledigt, a: aufgabe, g: geraet, wer: benutzer.anzeigename })
		.from(erledigt)
		.innerJoin(aufgabe, eq(erledigt.aufgabeId, aufgabe.id))
		.innerJoin(geraet, eq(aufgabe.geraetId, geraet.id))
		.leftJoin(benutzer, eq(erledigt.benutzerId, benutzer.id))
		.where(and(o.geraet_id === undefined ? undefined : eq(aufgabe.geraetId, o.geraet_id), o.ab ? gte(erledigt.am, o.ab) : undefined, o.vor ? lt(erledigt.am, o.vor) : undefined, o.buendeln ? sql`(${nur_abgehakt}) is not true` : undefined))
		.orderBy(desc(erledigt.am), desc(erledigt.id))
		.limit(grenze);
	const liste: VerlaufEintrag[] = e.map((z) => ({
		schluessel: `e${z.e.id}`,
		art: 'erledigt',
		id: z.e.id,
		am: z.e.am,
		titel: z.a.titel,
		neben: z.g.name,
		notiz: z.e.notiz,
		kosten_cent: z.e.kostenCent,
		quelle: z.e.quelle,
		wer: z.wer?.split(' ')[0] ?? z.e.ueber,
		aufgabe_id: z.a.id,
		// Entfernte Geräte haben keine Seite mehr.
		geraet_id: z.g.aktiv ? z.g.id : null,
		geraet_art: z.g.art
	}));
	if (o.geraet_id === undefined) {
		const b = await db
			.select({ b: batteriewechsel, wer: benutzer.anzeigename })
			.from(batteriewechsel)
			.leftJoin(benutzer, eq(batteriewechsel.benutzerId, benutzer.id))
			.where(and(eq(batteriewechsel.verworfen, false), o.ab ? gte(batteriewechsel.am, o.ab) : undefined, o.vor ? lt(batteriewechsel.am, o.vor) : undefined))
			.orderBy(desc(batteriewechsel.am), desc(batteriewechsel.id))
			.limit(grenze);
		for (const z of b) {
			liste.push({
				schluessel: `b${z.b.id}`,
				art: 'batterie',
				id: z.b.id,
				am: z.b.am,
				titel: 'Batterie gewechselt',
				neben: [z.b.name, zellen(z.b.zelltyp, z.b.anzahl)].filter(Boolean).join(' · '),
				notiz: z.b.quelle === 'ha' ? 'Von Home Assistant erkannt.' : null,
				kosten_cent: null,
				quelle: z.b.quelle,
				wer: z.wer?.split(' ')[0] ?? z.b.ueber,
				aufgabe_id: null,
				geraet_id: null,
				geraet_art: 'batterie'
			});
		}
	}
	const neueste_zuerst = (x: VerlaufEintrag, y: VerlaufEintrag) => (x.am < y.am ? 1 : x.am > y.am ? -1 : y.id - x.id);
	const einzeln = liste.sort(neueste_zuerst).slice(0, grenze);
	return o.buendeln ? [...einzeln, ...(await abgehakt_je_monat(o))].sort(neueste_zuerst) : einzeln;
}

async function abgehakt_je_monat({ geraet_id, ab, vor }: { geraet_id?: number; ab?: string; vor?: string }): Promise<VerlaufEintrag[]> {
	const monat = sql<string>`to_char(${erledigt.am}, 'YYYY-MM')`;
	const zeilen = await db
		.select({
			aufgabe_id: aufgabe.id,
			titel: aufgabe.titel,
			geraet: geraet.name,
			geraet_id: geraet.id,
			geraet_art: geraet.art,
			aktiv: geraet.aktiv,
			monat,
			mal: sql<number>`count(*)::int`,
			am: sql<string>`max(${erledigt.am})::text`,
			id: sql<number>`max(${erledigt.id})::int`
		})
		.from(erledigt)
		.innerJoin(aufgabe, eq(erledigt.aufgabeId, aufgabe.id))
		.innerJoin(geraet, eq(aufgabe.geraetId, geraet.id))
		.where(and(nur_abgehakt, geraet_id === undefined ? undefined : eq(aufgabe.geraetId, geraet_id), ab ? gte(erledigt.am, ab) : undefined, vor ? lt(erledigt.am, vor) : undefined))
		.groupBy(aufgabe.id, geraet.id, monat);
	return zeilen.map((z) => ({
		schluessel: `t${z.aufgabe_id}-${z.monat}`,
		art: 'erledigt',
		id: z.id,
		am: z.am,
		titel: z.titel,
		neben: z.geraet,
		notiz: null,
		kosten_cent: null,
		quelle: 'hand',
		wer: null,
		aufgabe_id: z.aufgabe_id,
		geraet_id: z.aktiv ? z.geraet_id : null,
		geraet_art: z.geraet_art,
		mal: z.mal
	}));
}

/** So viele Zeilen bringt der Verlauf mindestens auf einmal, immer in ganzen Monaten: Sonst stimmte nicht, was ein Monat gekostet hat. */
export const VERLAUF_ZEILEN = 60;

/**
 * Ein Stück des Verlaufs, neueste zuerst, ab dem Monat vor `vor`. `weiter` ist der Monatserste, vor dem es weitergeht,
 * `null` am Ende. Mit `bis` reicht das Stück genau bis dahin zurück (`null`: bis zum Anfang): So holt eine offene Liste
 * noch einmal, was sie schon zeigt.
 */
export async function verlauf_stueck(o: { geraet_id?: number; vor?: string; bis?: string | null } = {}): Promise<Stueck<VerlaufEintrag>> {
	let ab = o.bis ?? null;
	if (o.bis === undefined) {
		const einzeln = db
			.select({ am: erledigt.am })
			.from(erledigt)
			.innerJoin(aufgabe, eq(erledigt.aufgabeId, aufgabe.id))
			.where(and(o.geraet_id === undefined ? undefined : eq(aufgabe.geraetId, o.geraet_id), o.vor ? lt(erledigt.am, o.vor) : undefined, sql`(${nur_abgehakt}) is not true`));
		const gewechselt = db
			.select({ am: batteriewechsel.am })
			.from(batteriewechsel)
			.where(and(eq(batteriewechsel.verworfen, false), o.geraet_id === undefined ? undefined : sql`false`, o.vor ? lt(batteriewechsel.am, o.vor) : undefined));
		const [letzte] = await unionAll(einzeln, gewechselt).orderBy(sql`am desc`).offset(VERLAUF_ZEILEN - 1).limit(1);
		ab = letzte ? `${letzte.am.slice(0, 7)}-01` : null;
	}
	const zeilen = await verlauf_lesen({ geraet_id: o.geraet_id, ab: ab ?? undefined, vor: o.vor, grenze: 100_000, buendeln: true });
	return { zeilen, weiter: ab };
}

/** Wie oft in jedem Jahr etwas getan wurde und was es gekostet hat. Ausgelassenes zählt nicht: Da hat niemand etwas getan. */
export async function jahreszahlen(): Promise<Jahreszahl[]> {
	const getan = db.select({ am: erledigt.am, cent: erledigt.kostenCent }).from(erledigt).where(ne(erledigt.quelle, 'uebersprungen'));
	const gewechselt = db.select({ am: batteriewechsel.am, cent: sql<number | null>`null::int` }).from(batteriewechsel).where(eq(batteriewechsel.verworfen, false));
	const x = unionAll(getan, gewechselt).as('x');
	const jahr = sql<string>`to_char(${x.am}, 'YYYY')`;
	return db.select({ jahr, zahl: sql<number>`count(*)::int`, kosten: sql<number>`coalesce(sum(${x.cent}), 0)::int` }).from(x).groupBy(jahr);
}

/** Was ein Gerät bisher gekostet hat, auch das, was die Seite noch nicht geladen hat. */
async function kosten_von(geraet_id: number): Promise<number> {
	const [z] = await db
		.select({ cent: sql<number>`coalesce(sum(${erledigt.kostenCent}), 0)::int` })
		.from(erledigt)
		.innerJoin(aufgabe, eq(erledigt.aufgabeId, aufgabe.id))
		.where(eq(aufgabe.geraetId, geraet_id));
	return z.cent;
}

/** „CR2032“, „AAA × 2“. */
export function zellen(typ: string | null, anzahl: number | null): string {
	if (!typ) return '';
	return anzahl && anzahl > 1 ? `${typ} × ${anzahl}` : typ;
}

/* --- Batterien ------------------------------------------------------------ */

export type BatterieMitStand = Batterie & {
	still: boolean;
	still_seit_tagen: number | null;
	alter_tage: number | null;
	leer: boolean;
	bald: boolean;
	/** Zellen dieses Typs im Vorrat von Styr; `null`, wenn Styr sie nicht kennt oder nicht antwortet. */
	vorrat: number | null;
	auf_der_liste: boolean;
};

/**
 * Meldet das Gerät nach dem Wechsel noch die alte Batterie? Dann gilt sie als
 * voll, höchstens 14 Tage lang: Steht sie danach noch tief, ist etwas faul,
 * und sie soll auffallen.
 *
 * Wann Home Assistant den Stand bekam, genügt dafür nicht allein: Das springt
 * mit jedem Neustart, und wer abends wechselt, was mittags knapp wurde, hat
 * denselben Tag. Ein knapper Stand gilt deshalb auch dann noch drei Tage als
 * der alte. Danach hätte sich die neue gemeldet, und der Eintrag war wohl
 * falsch. Hat das Gerät seit dem Wechsel schon etwas Höheres gemeldet, gilt
 * sein Stand sofort. Das hat es immer, wenn Home Assistant den Wechsel am
 * Anstieg erkannt hat. Am selben Tag von Hand eingetragen, steht auch die
 * Uhrzeit fest: Was davor gemeldet wurde, ist sicher der alte.
 */
const ALTER_STAND_TAGE = 14;
const UNSICHERER_STAND_TAGE = 3;
export function noch_die_alte(b: Pick<Batterie, 'stand' | 'stand_seit' | 'hoch_am'>, wechsel: { am: string; eingetragen: Date | null }, h: string): boolean {
	const her = tage_zwischen(wechsel.am, h);
	if (her > ALTER_STAND_TAGE) return false;
	// Der Tag in Berlin: Home Assistant schreibt UTC, und kurz nach Mitternacht wäre das noch gestern.
	if (b.stand === null || (b.stand_seit !== null && heute(new Date(b.stand_seit)) < wechsel.am)) return true;
	if (b.stand > BALD_AB) return false;
	const um = wechsel.eingetragen !== null && heute(wechsel.eingetragen) === wechsel.am ? wechsel.eingetragen : null;
	if (um && b.stand_seit !== null && new Date(b.stand_seit) < um) return true;
	if (her > UNSICHERER_STAND_TAGE) return false;
	// Seit Pleje sie kennt, war sie immer knapp: Wer von Hand einträgt, hat wirklich gewechselt. Was Home Assistant erkannt haben will, war dann ein Messfehler.
	if (!b.hoch_am) return wechsel.eingetragen !== null;
	const hoch = new Date(b.hoch_am);
	return um ? hoch < um : heute(hoch) < wechsel.am;
}

/** Je Gerät der jüngste zurückgenommene Wechsel, dessen Datum in Battery Notes stehen blieb. */
const verworfene_wechsel = async () =>
	new Map(
		(await db.select({ id: batteriewechsel.haGeraetId, am: sql<string>`max(${batteriewechsel.am})::text` }).from(batteriewechsel).where(eq(batteriewechsel.verworfen, true)).groupBy(batteriewechsel.haGeraetId)).map((z) => [z.id, z.am])
	);
/** Der jüngste Tag, unter welcher Kennung er auch steht. */
const juengster = (b: Pick<Batterie, 'id' | 'auch'>, tage: Map<string, string>) => kennungen(b).flatMap((id) => tage.get(id) ?? []).sort().at(-1);

export async function batterien_mit_stand() {
	const { ok, liste, ausgeblendet, unklar } = await batterien();
	// Der eigene Wechsel geht vor, solange Battery Notes ihn noch nicht kennt (Phase 2 schreibt ihn hin).
	const eigene = await db
		.selectDistinctOn([batteriewechsel.haGeraetId], { id: batteriewechsel.haGeraetId, am: batteriewechsel.am, quelle: batteriewechsel.quelle, eingetragen: batteriewechsel.angelegtAm })
		.from(batteriewechsel)
		.where(eq(batteriewechsel.verworfen, false))
		.orderBy(batteriewechsel.haGeraetId, desc(batteriewechsel.am), desc(batteriewechsel.id));
	const eigen = new Map(eigene.map((z) => [z.id, z]));
	// Zurückgenommen, aber das Datum steht noch in Battery Notes: Es zählt nicht.
	const verworfen = await verworfene_wechsel();
	const h = heute();
	const jetzt = Date.now();
	const mit: BatterieMitStand[] = liste.map((b) => {
		const e = kennungen(b).flatMap((id) => eigen.get(id) ?? []).sort((x, y) => (x.am < y.am ? 1 : -1))[0];
		const aus_ha = b.gewechselt_am && b.gewechselt_am > (juengster(b, verworfen) ?? '') ? b.gewechselt_am : null;
		const gewechselt = [aus_ha, e?.am].filter(Boolean).sort().at(-1) ?? null;
		const frisch = gewechselt !== null && noch_die_alte(b, { am: gewechselt, eingetragen: e?.am === gewechselt && e.quelle === 'hand' ? e.eingetragen : null }, h);
		// Knapp gemeldet und dann verstummt: Die Batterie ist wohl ganz leer. Bis jemand sie wechselt.
		const z = b.stand === null && !b.meldet ? b.zuletzt : null;
		const war_knapp = z && z.stand <= BALD_AB && (gewechselt === null || gewechselt < heute(new Date(z.am))) ? z.stand : null;
		const stand = frisch ? 100 : (b.stand ?? war_knapp);
		const still_ms = b.still_seit ? jetzt - new Date(b.still_seit).getTime() : null;
		// Was noch nie etwas gemeldet hat, ist nicht verstummt.
		const still = still_ms !== null && !b.nie_gesehen;
		// Nur an oder aus: Nach einem Wechsel gilt sie als gut, bis das Gerät sich seitdem gemeldet hat, wie bei `noch_die_alte()`.
		const her = gewechselt === null ? Infinity : tage_zwischen(gewechselt, h);
		const alt = her <= UNSICHERER_STAND_TAGE || (her <= ALTER_STAND_TAGE && (b.stand_seit === null || heute(new Date(b.stand_seit)) <= gewechselt!));
		const meldet = !b.an_aus ? null : b.meldet === 'leer' && alt ? 'gut' : (b.meldet ?? (war_knapp !== null && !frisch ? 'leer' : null));
		return {
			...b,
			stand: b.an_aus ? null : stand,
			meldet,
			gewechselt_am: gewechselt,
			still,
			still_seit_tagen: still && still_ms !== null ? Math.floor(still_ms / 86400e3) : null,
			alter_tage: gewechselt ? tage_zwischen(gewechselt, h) : null,
			vorrat: null,
			auf_der_liste: false,
			leer: b.an_aus ? meldet === 'leer' : stand !== null && stand <= LEER_AB,
			bald: !b.an_aus && stand !== null && stand > LEER_AB && stand <= BALD_AB
		};
	});
	const rang = (b: BatterieMitStand) => b.stand ?? (b.meldet === 'leer' ? 0 : 101);
	mit.sort((a, b) => rang(a) - rang(b) || a.name.localeCompare(b.name, 'de'));

	// Einkaufszettel: Zellen für alles, was leer oder bald leer ist.
	const bedarf = new Map<string, number>();
	for (const b of mit) if ((b.leer || b.bald) && b.zelltyp) bedarf.set(b.zelltyp, (bedarf.get(b.zelltyp) ?? 0) + (b.anzahl ?? 1));
	// Mit Styr: was davon schon im Vorrat liegt; nur der Rest fehlt.
	const alle_typen = [...new Set(mit.map((b) => b.zelltyp).filter((t): t is string => !!t))];
	const vorrat = await zellvorrat(alle_typen);
	for (const b of mit) {
		const v = b.zelltyp ? vorrat.je_typ.get(b.zelltyp) : undefined;
		b.vorrat = v?.menge ?? null;
		b.auf_der_liste = v?.auf_der_liste ?? false;
	}
	const zettel = [...bedarf.entries()]
		.sort((a, b) => b[1] - a[1])
		.map(([typ, n]) => {
			const v = vorrat.je_typ.get(typ);
			return { typ, n, vorrat: v ? v.menge : null, fehlt: v ? Math.max(0, n - v.menge) : n, auf_der_liste: v?.auf_der_liste ?? false };
		});
	const lager = alle_typen
		.map((typ) => ({ typ, menge: vorrat.je_typ.get(typ)?.menge ?? 0 }))
		.filter((z) => z.menge > 0)
		.sort((a, b) => b.menge - a.menge);

	const alter = mit.map((b) => b.alter_tage).filter((t): t is number => t !== null);
	return {
		ok,
		liste: mit,
		ausgeblendet,
		unklar: unklar ?? false,
		zettel,
		styr: vorrat.ok,
		lager,
		zahl: { alle: mit.length, leer: mit.filter((b) => b.leer).length, bald: mit.filter((b) => b.bald).length, still: mit.filter((b) => b.still).length },
		alter_mittel_monate: alter.length ? Math.round(alter.reduce((s, t) => s + t, 0) / alter.length / 30.44) : null
	};
}

/**
 * Eintragen und Übernehmen nacheinander: Das Datum steht schon in Battery Notes,
 * bevor Pleje seine Zeile schreibt. Wer genau dann nachsieht, trüge denselben
 * Wechsel noch einmal ein.
 */
let wechsel_reihe: Promise<unknown> = Promise.resolve();
function wechsel_nacheinander<T>(tun: () => Promise<T>): Promise<T> {
	const p = wechsel_reihe.then(tun, tun);
	wechsel_reihe = p.catch(() => undefined);
	return p;
}

/**
 * Wechsel eintragen: bei uns, mit HA_SCHREIBEN auch in Battery Notes, und
 * mit Styr die Zellen aus dem Vorrat nehmen. Was davon nicht klappt, steht
 * in `hinweise`; der Wechsel selbst gilt trotzdem.
 */
export const batterie_gewechselt = (f: { id: string; am: string; benutzer_id: string | null; ueber?: string | null }) => wechsel_nacheinander(() => wechsel_eintragen(f));

async function wechsel_eintragen(f: { id: string; am: string; benutzer_id: string | null; ueber?: string | null }) {
	const { liste } = await batterien();
	// Die Seite stand vielleicht schon offen, als sie noch unter einer anderen Kennung lief.
	const b = liste.find((x) => x.id === f.id) ?? liste.find((x) => kennungen(x).includes(f.id));
	if (!b) {
		console.warn(`Pleje: Batteriewechsel für unbekanntes Gerät ${f.id}`);
		return null;
	}
	// Schon da (etwa von HA erkannt, bevor jemand gewischt hat): nicht doppelt.
	const [da] = await db
		.select({ id: batteriewechsel.id, am: batteriewechsel.am, quelle: batteriewechsel.quelle, styrBuchung: batteriewechsel.styrBuchung })
		.from(batteriewechsel)
		.where(
			and(
				inArray(batteriewechsel.haGeraetId, kennungen(b)),
				eq(batteriewechsel.verworfen, false),
				or(eq(batteriewechsel.am, f.am), and(eq(batteriewechsel.quelle, 'ha'), between(batteriewechsel.am, plus(f.am, -GLEICHER_WECHSEL_TAGE, 'tage'), plus(f.am, GLEICHER_WECHSEL_TAGE, 'tage'))))
			)
		)
		.orderBy(desc(batteriewechsel.quelle), desc(batteriewechsel.am));
	// Home Assistant trug ihn ein, und das Gerät meldet trotzdem einen knappen Stand: Das war ein Messfehler, gewechselt ist sie erst jetzt.
	const irrtum = da?.quelle === 'ha' && b.stand !== null && b.stand <= BALD_AB ? da : null;
	if (da && !irrtum) return { id: da.id, name: b.name, hinweise: ['Der Wechsel stand schon drin.'] };
	const hinweise: string[] = [];

	let in_ha = false;
	// Was Battery Notes nicht führt, lässt sich dort auch nicht eintragen.
	if (!b.sensor && (await batterien_melden()) && (await ha.bereit()) && !b.id.startsWith('probe-')) {
		try {
			await ha_dienst('battery_notes', 'set_battery_replaced', { ...batterie_ziel(b.id), datetime_replaced: `${f.am}T12:00:00` });
			in_ha = true;
			vergessen('ha:');
		} catch (e) {
			console.warn('Pleje: Battery Notes nicht gesetzt:', grund(e));
			hinweise.push('Home Assistant hat den Wechsel nicht übernommen.');
		}
	}

	// Die Zellen des Irrtums sind schon abgebucht, es waren dieselben.
	const buchung = irrtum?.styrBuchung ?? (await zellen_ausbuchen(b, f.am, hinweise));

	const wer = { benutzerId: f.benutzer_id, ueber: f.ueber ?? null, styrBuchung: buchung };
	const [neu] = irrtum
		? await db
				.update(batteriewechsel)
				.set({ ...wer, am: f.am > irrtum.am ? f.am : irrtum.am, quelle: 'hand', angelegtAm: sql`now()` })
				.where(eq(batteriewechsel.id, irrtum.id))
				.returning({ id: batteriewechsel.id })
		: await db
				.insert(batteriewechsel)
				.values({ ...wer, haGeraetId: b.id, name: b.name, zelltyp: b.zelltyp, anzahl: b.anzahl, am: f.am, vorherAm: b.gewechselt_am, inHa: in_ha })
				.returning({ id: batteriewechsel.id });
	console.log(`Pleje: Batteriewechsel ${neu.id} ${b.name} am ${f.am}, HA ${in_ha ? 'gesetzt' : 'nicht gesetzt'}${hinweise.length ? `, ${hinweise.join(' ')}` : ''}`);
	melden({ art: 'batterie_gewechselt', daten: { wechsel_id: neu.id, name: b.name, zelltyp: b.zelltyp, am: f.am, quelle: 'hand' } });
	geaendert('batterien');
	return { id: neu.id, name: b.name, hinweise };
}

/**
 * Die Zellen in Styr ausbuchen. Styr bucht unter demselben Schlüssel nie noch
 * einmal, auch nicht nach einer Rücknahme: Deshalb bekommt jeder Eintrag einen
 * eigenen. Dass Wischen und Übernahme aus HA nicht zweimal buchen, sichert
 * `wechsel_nacheinander()`.
 */
async function zellen_ausbuchen(b: Batterie, am: string, hinweise: string[]): Promise<string | null> {
	if (!b.zelltyp || !(await styr.bereit())) return null;
	// Frisch nachsehen: Wer gerade eingeräumt hat, soll das auch abgebucht bekommen.
	vergessen('styr:');
	const { ok, je_typ } = await zellvorrat([b.zelltyp]);
	if (!ok) {
		hinweise.push('Styr antwortet nicht. Im Vorrat ist nichts abgebucht.');
		return null;
	}
	const v = je_typ.get(b.zelltyp);
	try {
		const buchung = v?.vorrat_id ? await entnehmen(v.vorrat_id, b.anzahl ?? 1, `pleje-${b.id}-${am}-${Date.now().toString(36)}`) : null;
		if (!buchung) hinweise.push(`Laut Styr ist keine ${b.zelltyp} im Vorrat.`);
		return buchung;
	} catch (e) {
		// Ging nur die Antwort verloren, ist die Zelle dort vielleicht doch abgebucht.
		console.warn('Pleje: Styr-Buchung fehlgeschlagen:', grund(e));
		hinweise.push('Styr hat das Abbuchen nicht bestätigt. Sieh dort im Vorrat nach.');
		return null;
	}
}

/** Setzt alle fehlenden Zellen in Styr auf die Einkaufsliste; was schon draufsteht, bleibt. */
export async function fehlende_auf_die_liste(): Promise<{ typ: string; menge: number }[]> {
	if (!(await styr.bereit())) throw new EingabeFehler('Styr ist nicht verbunden.', 409);
	vergessen('styr:');
	const { zettel, styr: erreichbar } = await batterien_mit_stand();
	if (!erreichbar) throw new EingabeFehler('Styr antwortet gerade nicht.', 409);
	const fehlt = zettel.filter((z) => z.fehlt > 0 && !z.auf_der_liste);
	const vorrat = (await zellvorrat(fehlt.map((z) => z.typ))).je_typ;
	const neu: { typ: string; menge: number }[] = [];
	for (const z of fehlt) {
		const r = await auf_die_liste(vorrat.get(z.typ)?.name ?? `Batterien ${z.typ}`, z.fehlt).catch((e) => {
			console.warn('Pleje: Einkaufsliste in Styr nicht geändert:', grund(e));
			throw new EingabeFehler('Styr hat das nicht angenommen.', 409);
		});
		if (!r.schon_drauf) neu.push({ typ: z.typ, menge: z.fehlt });
	}
	if (neu.length) geaendert('batterien');
	return neu;
}

/** Meldet Pleje Batteriewechsel an Battery Notes zurück? Einstellung, sonst HA_SCHREIBEN. */
export async function batterien_melden(): Promise<boolean> {
	const e = await einstellung_lesen('batterien_melden');
	return (e === null ? HA_SCHREIBEN : e === 'an') && !(await ha_lesekonto());
}

/** So weit zurück übernimmt Pleje Wechsel aus Battery Notes (beim ersten Lauf nicht die ganze Geschichte). */
export const UEBERNAHME_TAGE = 14;
/** So nah beieinander ist es derselbe Wechsel: Das Gerät meldet seinen neuen Stand oft erst am nächsten Tag, und Home Assistant nimmt dessen Datum. */
export const GLEICHER_WECHSEL_TAGE = 3;

/**
 * Welche Wechsel aus Battery Notes neu sind: Datum in den letzten
 * `UEBERNAHME_TAGE` Tagen, nicht in der Zukunft, und neuer als alles, was
 * Pleje für das Gerät kennt (`bekannt`: Gerät → jüngster Tag). Was jemand
 * zurückgenommen hat (`verworfen`), kommt nicht wieder, ein späteres Datum
 * aber schon am nächsten Tag: Der erste war ein Irrtum, der zweite vielleicht echt.
 */
export function zu_uebernehmen(liste: Batterie[], bekannt: Map<string, string>, h: string, verworfen: Map<string, string> = new Map()): Batterie[] {
	return liste.filter((b) => {
		const am = b.gewechselt_am;
		if (!am || am > h || tage_zwischen(am, h) > UEBERNAHME_TAGE) return false;
		const vorher = juengster(b, bekannt);
		return (!vorher || tage_zwischen(vorher, am) > GLEICHER_WECHSEL_TAGE) && am > (juengster(b, verworfen) ?? '');
	});
}

/**
 * Wechsel aus Home Assistant übernehmen: Steigt ein Akku um mindestens 25
 * Prozentpunkte, setzt die HA-Automation „Batterie gewechselt – Datum in
 * Battery Notes setzen“ das Datum. Ist es neuer als alles, was Pleje für
 * das Gerät kennt, trägt Pleje den Wechsel ein (Quelle `ha`) und bucht die
 * Zellen in Styr aus. Liefert die Zahl der neuen Wechsel.
 */
export const batterien_uebernehmen = () => wechsel_nacheinander(wechsel_uebernehmen);

async function wechsel_uebernehmen(): Promise<number> {
	if (!(await ha.bereit())) return 0;
	vergessen('ha:');
	const { ok, liste } = await batterien();
	if (!ok) return 0;
	const verworfen = await verworfene_wechsel();
	const bekannt = new Map(
		(
			await db
				.select({ id: batteriewechsel.haGeraetId, am: sql<string>`max(${batteriewechsel.am})::text` })
				.from(batteriewechsel)
				.where(eq(batteriewechsel.verworfen, false))
				.groupBy(batteriewechsel.haGeraetId)
		).map((z) => [z.id, z.am])
	);
	let neu = 0;
	for (const b of zu_uebernehmen(liste, bekannt, heute(), verworfen)) {
		const am = b.gewechselt_am!;
		const vorher = juengster(b, bekannt);
		// Styr antwortet gerade nicht: in fünf Minuten wieder, sonst fehlte die Buchung für immer. Das Datum bleibt in Battery Notes
		// stehen. Ist Styr auch am Tag danach noch weg, kommt der Wechsel ohne Buchung.
		if (b.zelltyp && tage_zwischen(am, heute()) <= 1 && (await styr.bereit()) && !(await zellvorrat([b.zelltyp])).ok) continue;
		const hinweise: string[] = [];
		const buchung = await zellen_ausbuchen(b, am, hinweise);
		const [z] = await db
			.insert(batteriewechsel)
			.values({
				haGeraetId: b.id,
				name: b.name,
				zelltyp: b.zelltyp,
				anzahl: b.anzahl,
				am,
				vorherAm: vorher ?? null,
				inHa: true,
				styrBuchung: buchung,
				quelle: 'ha'
			})
			.returning({ id: batteriewechsel.id });
		bekannt.set(b.id, am);
		neu++;
		melden({ art: 'batterie_gewechselt', daten: { wechsel_id: z.id, name: b.name, zelltyp: b.zelltyp, am, quelle: 'ha' } });
		console.log(`Pleje: Batteriewechsel ${z.id} ${b.name} am ${am} von Home Assistant erkannt${buchung ? ', in Styr ausgebucht' : ''}${hinweise.length ? `, ${hinweise.join(' ')}` : ''}`);
	}
	if (neu) geaendert('batterien');
	return neu;
}

/**
 * Rückgängig: in Styr (Buchung zurück) und in HA (altes Datum), aber nur,
 * wenn Pleje dort auch sonst schreiben darf. Steht das neue Datum danach
 * noch in Battery Notes (kein altes bekannt, Schreiben aus, HA weg), bleibt
 * die Zeile als verworfen stehen, sonst trüge die Übernahme den Wechsel in
 * fünf Minuten wieder ein.
 */
export const batteriewechsel_loeschen = (id: number) => wechsel_nacheinander(() => wechsel_zuruecknehmen(id));

async function wechsel_zuruecknehmen(id: number): Promise<boolean> {
	// Erst verwerfen: Tippen zwei gleichzeitig, kommt nur einer weiter.
	const [w] = await db
		.update(batteriewechsel)
		.set({ verworfen: true })
		.where(and(eq(batteriewechsel.id, id), eq(batteriewechsel.verworfen, false)))
		.returning();
	if (!w) return false;
	let in_ha = w.inHa;
	if (w.inHa && w.vorherAm && (await batterien_melden())) {
		try {
			await ha_dienst('battery_notes', 'set_battery_replaced', { ...batterie_ziel(w.haGeraetId), datetime_replaced: `${w.vorherAm}T12:00:00` });
			in_ha = false;
			vergessen('ha:');
		} catch (e) {
			console.warn('Pleje: Battery Notes nicht zurückgesetzt:', grund(e));
		}
	}
	if (!in_ha) await db.delete(batteriewechsel).where(eq(batteriewechsel.id, id));
	console.log(`Pleje: Batteriewechsel ${w.id} ${w.name} zurückgenommen, HA ${w.inHa && !in_ha ? `auf ${w.vorherAm}` : 'unverändert'}`);
	if (w.styrBuchung) {
		await buchung_zuruecknehmen(w.styrBuchung).catch((e) => console.warn('Pleje: Styr-Buchung nicht zurückgenommen:', grund(e)));
	}
	geaendert('batterien');
	return true;
}

/** Für die Zahl am Tab und am App-Symbol: überfällig plus diese Woche. `abends`: was die Abendmitteilung nennen würde. */
export async function zahl_faellig(): Promise<{ jetzt: number; ueberfaellig: number; abends: number }> {
	const a = await aufgaben_mit_stand();
	return {
		jetzt: a.filter((x) => x.faellig.stand === 'ueberfaellig' || x.faellig.stand === 'woche').length,
		ueberfaellig: a.filter((x) => x.faellig.stand === 'ueberfaellig').length,
		abends: a.filter((x) => noch_offen(x.faellig)).length
	};
}
