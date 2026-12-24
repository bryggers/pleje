/**
 * „Von HA erkannt“: Springt ein Zähler zurück, war jemand dran. Die
 * Kaffeemaschine zählt nach dem Entkalken wieder von vorn herunter, die
 * Verschleißanzeige des Mähroboters fällt nach dem Messertausch auf 0.
 * Pleje trägt das dann selbst als erledigt ein (Quelle `ha`), am Tag des
 * Sprungs.
 *
 * Mit VictoriaMetrics läuft das stündlich über die Zeitreihe
 * (`erkennen()`), ohne vergleicht staende.ts alle fünf Minuten mit dem
 * letzten Wert. Gilt für Zähler-Aufgaben mit genau einer HA-Entity; Läufe
 * brauchen das nicht, die zählen ohnehin ab dem letzten Erledigen.
 */
import { and, eq, gte } from 'drizzle-orm';
import { PROBEDATEN } from '$app/env/private';
import { db } from './db';
import { aufgabe, erledigt, geraet, sprungVerworfen, type Aufgabe } from './db/schema';
import { geaendert, melden } from './ereignisse';
import { entity_gueltig } from './ha';
import { reihe, vm_bereit, vm_verlauf } from './vm';
import { heute, plus, tage_zwischen } from '#lib/faellig';
import { material_verbuchen } from './material';
import { grund } from './log';
import { HAND_NACH_SPRUNG_TAGE, SPRUNG_NACH_HAND_TAGE } from './sprung';

/** Höchstens so weit zurück wird gesucht. */
const FENSTER_TAGE = 60;

/**
 * Abgehakt und Sprung gehören zusammen, auch wenn sie nicht auf denselben
 * Tag fallen: Die Maschine zählt oft erst nach dem nächsten Bezug neu, oder
 * jemand trägt es am Tag danach noch von Hand nach.
 */
const deckt_ab = (am: string, sprung: string) => {
	const t = tage_zwischen(am, sprung);
	return t >= -HAND_NACH_SPRUNG_TAGE && t <= SPRUNG_NACH_HAND_TAGE;
};

/**
 * Sprünge in einer Wertefolge: für `ab` ein Anstieg, für `auf` ein Abfall,
 * jeweils um mindestens `mindestens`, und nur, wenn der Wert vorher nahe
 * an der Fälligkeit stand (`ab`: höchstens `nahe`, `auf`: mindestens
 * `nahe`) und danach heraus ist (`heraus`). Die Kaffeemaschine schwankt sonst
 * täglich um ±30 Getränke (VictoriaMetrics, November 2026). Liefert die
 * Zeitpunkte (Sekunden).
 */
export function spruenge(werte: [number, number][], richtung: string, mindestens: number, nahe: number, heraus = nahe): number[] {
	const treffer: number[] = [];
	for (let i = 1; i < werte.length; i++) {
		const vorher = werte[i - 1][1];
		const d = werte[i][1] - vorher;
		if (Number.isNaN(d)) continue;
		// Kurz auf 0 und zurück, wo er war, ist ein Aussetzer.
		if (richtung === 'auf' && werte[i][1] === 0 && werte[i + 1]?.[1] >= nahe) continue;
		if (richtung !== 'auf' && vorher === 0 && i > 1 && (werte[i - 2][1] > nahe || werte[i][1] <= werte[i - 2][1])) continue;
		// Danach muss er aus dem Bereich um die Fälligkeit heraus sein, sonst hat er nur geschwankt.
		if (richtung === 'auf' ? d <= -mindestens && vorher >= nahe && werte[i][1] <= nahe : d >= mindestens && vorher <= nahe && werte[i][1] >= heraus) treffer.push(werte[i][0]);
	}
	return treffer;
}

const tag_in_berlin = (sekunden: number) => heute(new Date(sekunden * 1000));

/** Tage, an denen der Zähler dieser Aufgabe zurücksprang. */
export function sprung_tage(a: Pick<Aufgabe, 'schwelle' | 'vorwarnung' | 'richtung'>, werte: [number, number][]): string[] {
	// Mindestsprung: ein Viertel der Spanne zwischen Schwelle und Vorwarnung, wenigstens 5.
	// „Nahe“: Countdown höchstens doppelte Vorwarnung, Verschleiß mindestens halbe.
	const schwelle = a.schwelle ?? 0;
	const vorwarnung = a.vorwarnung ?? (a.richtung === 'auf' ? schwelle : schwelle + 10);
	const spanne = Math.abs(vorwarnung - schwelle);
	const nahe = a.richtung === 'auf' ? vorwarnung / 2 : Math.max(vorwarnung * 2, schwelle + 10);
	// „Heraus“ ist er ebenso weit weg. Ohne eigene Vorwarnung sagt „nahe“ aber nichts darüber, wie weit der Zähler reicht: Einer, der bei 14 oder bei 100 % beginnt, käme nie so weit.
	const heraus = a.richtung !== 'auf' && a.vorwarnung === null ? vorwarnung : nahe;
	return [...new Set(spruenge(werte, a.richtung ?? 'ab', Math.max(5, spanne / 4), nahe, heraus).map(tag_in_berlin))];
}

/** Genau eine Entity, die zählt: nur daran lässt sich ein Sprung erkennen. */
export const erkennbar = (a: Pick<Aufgabe, 'art' | 'entity'>) =>
	a.art === 'zaehler' && !!a.entity && entity_gueltig(a.entity) && !a.entity.startsWith('binary_sensor.');

/** Trägt Sprünge als erledigt ein, wenn nicht schon jemand von Hand abgehakt oder genau das zurückgenommen hat. */
export async function spruenge_eintragen(a: Aufgabe, tage: string[]): Promise<number> {
	if (!tage.length) return 0;
	const ab = plus(heute(), -FENSTER_TAGE - SPRUNG_NACH_HAND_TAGE, 'tage');
	const [g] = await db.select({ name: geraet.name }).from(geraet).where(eq(geraet.id, a.geraetId));
	let neu = 0;
	for (const t of tage) {
		const eintrag = await db.transaction(async (tx) => {
			// Sperrt die Aufgabe wie das Abhaken (pflege.ts › erledigen): Wer zuerst kommt, trägt ein. Hat jemand den Zähler gewechselt, gehört der Sprung nicht mehr dazu.
			const [jetzt] = await tx.select({ entity: aufgabe.entity, bis: aufgabe.verschobenBis }).from(aufgabe).where(eq(aufgabe.id, a.id)).for('update');
			if (jetzt?.entity !== a.entity) return null;
			const schon = await tx.select({ am: erledigt.am }).from(erledigt).where(and(eq(erledigt.aufgabeId, a.id), gte(erledigt.am, ab)));
			const verworfen = await tx.select({ am: sprungVerworfen.am }).from(sprungVerworfen).where(and(eq(sprungVerworfen.aufgabeId, a.id), gte(sprungVerworfen.am, ab)));
			if (schon.some((s) => deckt_ab(s.am, t)) || verworfen.some((v) => Math.abs(tage_zwischen(v.am, t)) <= 1)) return null;
			const [e] = await tx
				.insert(erledigt)
				.values({ aufgabeId: a.id, am: t, quelle: 'ha', notiz: 'Von Home Assistant erkannt.', verschobenBis: jetzt.bis })
				.returning({ id: erledigt.id });
			await tx.update(aufgabe).set({ verschobenBis: null }).where(eq(aufgabe.id, a.id));
			// Nur frisch Erkanntes verbraucht jetzt Material.
			if (tage_zwischen(t, heute()) <= 7) await material_verbuchen(a, e.id, null, tx);
			return e;
		});
		if (!eintrag) continue;
		neu++;
		melden({ art: 'aufgabe_erledigt', daten: { erledigt_id: eintrag.id, aufgabe_id: a.id, titel: a.titel, geraet: g?.name ?? '', am: t, quelle: 'ha', wer: null } });
	}
	if (neu) {
		geaendert('pflege', 'material');
		console.log(`Pleje: ${a.titel} (${g?.name}) ${neu} Mal von HA erkannt eingetragen.`);
	}
	return neu;
}

/** Stündlich, nur mit VictoriaMetrics: Dort steht auch, was während eines Neustarts geschah. */
export async function erkennen(): Promise<number> {
	if (PROBEDATEN || !vm_bereit()) return 0;
	const aufgaben = (await db.select({ a: aufgabe }).from(aufgabe).innerJoin(geraet, eq(aufgabe.geraetId, geraet.id)).where(and(eq(aufgabe.aktiv, true), eq(geraet.aktiv, true)))).map((z) => z.a).filter(erkennbar);
	const bis = Date.now() / 1000;
	const von = bis - FENSTER_TAGE * 86400;
	let neu = 0;
	for (const a of aufgaben) {
		let werte: [number, number][];
		try {
			const r = await reihe(a.entity!.split('.')[1]);
			if (!r) continue;
			werte = await vm_verlauf(`last_over_time(${r}[1d])`, von, bis);
			// Steht er jetzt auf 0, weiß erst der nächste Lauf, ob er dort bleibt.
			if (werte.at(-1)?.[1] === 0 && werte.at(-2)?.[1] !== 0) werte.pop();
		} catch (e) {
			console.warn('Pleje: Erkennen, VM nicht lesbar:', grund(e));
			return neu;
		}
		neu += await spruenge_eintragen(a, sprung_tage(a, werte));
	}
	return neu;
}
