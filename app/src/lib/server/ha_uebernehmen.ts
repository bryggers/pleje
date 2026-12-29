/**
 * Geräte aus Home Assistant übernehmen (`/geraete/home-assistant`): was Pleje
 * erkennt (lib/ha_geraete.ts), was davon schon da ist, und das Anlegen mit
 * Raum und Aufgaben. Angelegt wird nur, was jemand auswählt.
 */
import { and, eq, gt, inArray, isNotNull, max, notExists, sql } from 'drizzle-orm';
import { PROBEDATEN } from '$app/env/private';
import { db } from './db';
import { aufgabe, erledigt, geraet, raum } from './db/schema';
import { geaendert } from './ereignisse';
import { EingabeFehler } from './fehler';
import { ha, ha_kalender, ha_schweigt } from './ha';
import { ha_geraete, type Eile } from './ha_register';
import { probe_geraete, PROBE_KALENDER } from './probedaten';
import { aufgaben_text, vorschlaege, type Vorschlag } from '#lib/ha_geraete';

const klein = (t: string) => t.trim().toLocaleLowerCase('de');

/** So viele auf einmal, mehr hat auch ein großes Haus nicht. */
const HOECHSTENS = 200;

export type VorschlagZeile = {
	id: string;
	name: string;
	art: string;
	raum: string;
	/** „Filter tauschen (noch 42 Tage) und Bürsten reinigen“ */
	text: string;
	/** Gibt es in Pleje schon, übernommen oder von Hand angelegt. */
	da: boolean;
	/** Heißt anders, ist aber wohl dasselbe: So hat es jemand von Hand angelegt. */
	vielleicht: string | null;
};

/** Von diesen Arten hat ein Haus meist nur eins. „Kühlen“ und „Sicherheit“ sagen dagegen nichts. */
const EINS_JE_HAUS = ['auto', 'backofen', 'bewaesserung', 'dampfgarer', 'drucker', 'garagentor', 'kaffee', 'maeher', 'muell', 'rolladen', 'saugroboter', 'solar', 'spuelmaschine', 'trinkbrunnen', 'trockner', 'waschmaschine'];

async function lesen(eile: Eile): Promise<ReturnType<typeof vorschlaege> & { /** Jede Kennung, die Home Assistant noch kennt. */ bekannt: Set<string> }> {
	const [geraete, kalender] = PROBEDATEN ? [probe_geraete(), PROBE_KALENDER] : await Promise.all([ha_geraete(eile), ha_kalender()]);
	return { ...vorschlaege(geraete, kalender), bekannt: new Set(geraete.flatMap((g) => g.ids)) };
}

const vorhandene = () => db.select({ name: geraet.name, art: geraet.art, ha: geraet.haGeraetId, raum: raum.name }).from(geraet).leftJoin(raum, eq(geraet.raumId, raum.id)).where(eq(geraet.aktiv, true));

type Vorhanden = Awaited<ReturnType<typeof vorhandene>>[number];
/** Von Hand angelegt, oder seine Kennung kennt Home Assistant nicht mehr. */
const ohne_verbindung = (g: Vorhanden, bekannt: Set<string>) => g.ha === null || !(g.ha.startsWith('art:') || bekannt.has(g.ha));

/**
 * Schon da: aus Home Assistant übernommen, oder unter demselben Namen im selben Raum oder als Einziges. Der Name zählt, wenn es
 * jemand von Hand angelegt hat, und auch, wenn Home Assistant seine Kennung nicht mehr kennt: Neu aufgesetzt, vergibt es neue.
 */
function schon_da(v: Pick<Vorschlag, 'id' | 'auch' | 'name' | 'raum'>, alle: Vorhanden[], bekannt: Set<string>, gleiche: number): boolean {
	if (alle.some((g) => g.ha !== null && (g.ha === v.id || (!v.id.startsWith('art:') && v.auch.includes(g.ha))))) return true;
	const namen = alle.filter((g) => ohne_verbindung(g, bekannt) && klein(g.name) === klein(v.name));
	return namen.length > 0 && (gleiche === 1 || namen.some((g) => klein(g.raum ?? '') === klein(v.raum)));
}

export type Uebersicht = { vorschlaege: VorschlagZeile[]; weitere: { id: string; name: string; raum: string | null; da: boolean }[] };

/** Für die Seite. Wirft, wenn Home Assistant seine Geräte nicht nennt. */
export async function ha_uebersicht(eile: Eile = 'frisch'): Promise<Uebersicht> {
	const [{ vorschlaege: liste, weitere, bekannt }, alle] = await Promise.all([lesen(eile), vorhandene()]);
	const zahl = new Map<string, number>();
	for (const v of liste) zahl.set(klein(v.name), (zahl.get(klein(v.name)) ?? 0) + 1);
	return {
		vorschlaege: liste.map((v) => {
			const da = schon_da(v, alle, bekannt, zahl.get(klein(v.name))!);
			const aehnlich = (g: Vorhanden) => ohne_verbindung(g, bekannt) && ((EINS_JE_HAUS.includes(v.art) && g.art === v.art) || (v.sorte !== null && klein(g.name) === klein(v.sorte)));
			const vielleicht = (!da && alle.find(aehnlich)?.name) || null;
			return { id: v.id, name: v.name, art: v.art, raum: v.raum, text: aufgaben_text(v.aufgaben), da, vielleicht };
		}),
		weitere: weitere.map(({ auch, ...w }) => ({ ...w, da: alle.some((g) => g.ha !== null && auch.includes(g.ha)) }))
	};
}

export type Gefunden = { /** Noch zu übernehmen. */ zahl: number; /** Die ersten davon, „Kühlschrank (2)“, wenn zwei so heißen. */ namen: string[]; /** Und so viele stehen nicht darunter. */ weitere: number; /** Schon in Pleje. */ da: number };

/** Was es zu übernehmen gibt. `null`: Home Assistant ist nicht verbunden oder sagt gerade nichts. `hoechstens`: So lange darf eine Seite darauf warten. */
export async function ha_gefunden(hoechstens?: number): Promise<Gefunden | null> {
	if (!PROBEDATEN && !(await ha.bereit())) return null;
	const suche = ha_uebersicht('geduldig').then(
		({ vorschlaege: alle }) => {
			const neu = alle.filter((v) => !v.da && !v.vielleicht);
			const gleiche = new Map<string, number>();
			for (const v of neu) gleiche.set(v.name, (gleiche.get(v.name) ?? 0) + 1);
			const erste = [...gleiche].slice(0, gleiche.size > 4 ? 3 : 4);
			return { zahl: neu.length, namen: erste.map(([name, n]) => (n > 1 ? `${name} (${n})` : name)), weitere: neu.length - erste.reduce((s, [, n]) => s + n, 0), da: alle.length - neu.length };
		},
		// Warum, steht im Log (ha_register.ts).
		() => null
	);
	if (!hoechstens) return suche;
	let uhr: ReturnType<typeof setTimeout>;
	return Promise.race([suche, new Promise<null>((r) => (uhr = setTimeout(r, hoechstens, null)))]).finally(() => clearTimeout(uhr));
}

/** Was dabei entstand, für „Rückgängig“. */
export type Angelegt = { geraete: number[]; raeume: number[] };

/** Legt an, was ausgewählt ist. Was inzwischen da ist, entsteht nicht noch einmal. */
export async function ha_anlegen(ids: string[]): Promise<Angelegt> {
	const gewaehlt = new Set(ids);
	if (!gewaehlt.size) throw new EingabeFehler('Bitte mindestens ein Gerät wählen.');
	if (gewaehlt.size > HOECHSTENS) throw new EingabeFehler(`Bitte höchstens ${HOECHSTENS} auf einmal.`);
	let gelesen: Awaited<ReturnType<typeof lesen>>;
	try {
		gelesen = await lesen('geduldig');
	} catch (e) {
		throw new EingabeFehler(ha_schweigt(e), 409);
	}
	const { vorschlaege: liste, weitere } = gelesen;
	const auswahl: Vorschlag[] = [
		...liste.filter((v) => gewaehlt.has(v.id)),
		// Über die Suche gewählt: Was daran zu tun ist, trägt jemand selbst ein.
		...weitere.filter((w) => gewaehlt.has(w.id)).map((w) => ({ id: w.id, auch: w.auch, name: w.name, sorte: null, art: 'sonstiges', raum: w.raum ?? 'Ohne Raum', aufgaben: [], notiz: null }))
	];
	if (!auswahl.length) throw new EingabeFehler('Diese Geräte nennt Home Assistant nicht mehr. Bitte die Seite neu laden.', 409);

	const neu = await db.transaction(async (tx) => {
		// Zweimal getippt oder zwei zugleich: Der zweite wartet hier und sieht dann, was der erste angelegt hat.
		await tx.execute('lock table geraet in share row exclusive mode');
		const da = new Set((await tx.select({ ha: geraet.haGeraetId }).from(geraet).where(eq(geraet.aktiv, true))).map((g) => g.ha).filter((x): x is string => x !== null));
		const raeume = new Map((await tx.select().from(raum)).map((r) => [klein(r.name), r.id]));
		let [{ n: reihe }] = await tx.select({ n: max(raum.reihenfolge) }).from(raum);
		const angelegt: Angelegt = { geraete: [], raeume: [] };
		for (const v of auswahl) {
			// Rollläden heißen immer `art:…`, auch wenn eins davon schon für sich übernommen ist.
			if ((v.id.startsWith('art:') ? [v.id] : [v.id, ...v.auch]).some((id) => da.has(id))) continue;
			let raumId: number | null = null;
			if (v.raum !== 'Ohne Raum') {
				const r = v.raum.trim().slice(0, 60);
				raumId = raeume.get(klein(r)) ?? null;
				if (raumId === null) {
					reihe = (reihe ?? 0) + 1;
					[{ id: raumId }] = await tx.insert(raum).values({ name: r, reihenfolge: reihe }).returning({ id: raum.id });
					raeume.set(klein(r), raumId);
					angelegt.raeume.push(raumId);
				}
			}
			const [g] = await tx.insert(geraet).values({ name: v.name.slice(0, 80), art: v.art, raumId, haGeraetId: v.id, notiz: v.notiz }).returning({ id: geraet.id });
			if (v.aufgaben.length) {
				await tx.insert(aufgabe).values(
					v.aufgaben.map((a) => {
						if ('entity' in a) return { geraetId: g.id, titel: a.titel, art: 'zaehler', entity: a.entity, richtung: a.richtung, schwelle: a.schwelle, vorwarnung: a.vorwarnung, einheit: a.einheit, letzterWert: a.jetzt, letzterWertAm: a.jetzt === null ? null : new Date() };
						if ('kalender' in a) return { geraetId: g.id, titel: a.titel.slice(0, 120), art: 'kalender', entity: a.kalender, vorlaufTage: a.vorlauf };
						return {
							geraetId: g.id,
							titel: a.titel,
							wichtig: a.wichtig ?? false,
							notiz: a.notiz ?? null,
							...('alle' in a ? { art: 'intervall', intervallWert: a.alle[0], intervallEinheit: a.alle[1] } : { art: 'saison', monate: a.monate, wetter: a.wetter ?? null })
						};
					})
				);
			}
			for (const id of [v.id, ...v.auch]) da.add(id);
			angelegt.geraete.push(g.id);
		}
		return angelegt;
	});
	if (neu.geraete.length) geaendert('pflege');
	return neu;
}

/** Eben übernommen und doch nicht gewollt: Geräte, Aufgaben und die Räume dafür verschwinden ganz. Hat inzwischen jemand etwas daran abgehakt, bleibt das Gerät. */
export async function ha_zuruecknehmen({ geraete, raeume }: Angelegt): Promise<void> {
	await db.transaction(async (tx) => {
		if (geraete.length) {
			const abgehakt = tx.select({ eins: sql`1` }).from(erledigt).innerJoin(aufgabe, eq(erledigt.aufgabeId, aufgabe.id)).where(eq(aufgabe.geraetId, geraet.id));
			await tx.delete(geraet).where(and(inArray(geraet.id, geraete), isNotNull(geraet.haGeraetId), gt(geraet.angelegtAm, sql`now() - interval '1 hour'`), notExists(abgehakt)));
		}
		if (raeume.length) await tx.delete(raum).where(and(inArray(raum.id, raeume), notExists(tx.select({ eins: sql`1` }).from(geraet).where(eq(geraet.raumId, raum.id)))));
	});
	geaendert('pflege');
}
