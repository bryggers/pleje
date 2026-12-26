/**
 * Die Wochenmitteilung: Samstag 9 Uhr Berliner Zeit, eine pro Woche, nur
 * wenn etwas ansteht (Plan, „Mitteilungen“). Läuft Pleje um 9 Uhr nicht,
 * holt es den Versand bis 12 Uhr nach. Alarme bleiben bei Vink.
 */
import { eq } from 'drizzle-orm';
import { VAPID_PUBLIC_KEY } from '$app/env/public';
import { db } from './db';
import { versand } from './db/schema';
import { ha } from './ha';
import { ohne_ersatz } from './metriken';
import { aufgaben_mit_stand, batterien_mit_stand, material_mit_stand, type AufgabeMitStand } from './pflege';
import { verschicken, type Mitteilung } from './push';
import { benannt } from './ueberblick';
import { aufzaehlen } from '#lib/aufzaehlen';
import { heute } from '#lib/faellig';
import { geht_zur_neige, type Knapp } from '#lib/material';
import { stunde_in_berlin } from '#lib/zeit';

const HOECHSTENS = 4;

type Batterien = Awaited<ReturnType<typeof batterien_mit_stand>>;

/**
 * Was rausginge, oder null, wenn nichts ansteht. Rein, getestet. Tägliches und
 * Wöchentliches steht nur überfällig darin, sonst käme jeden Samstag eine.
 */
export function wochentext(
	aufgaben: AufgabeMitStand[],
	b: Pick<Batterien, 'ok' | 'styr' | 'liste' | 'zettel'>,
	material: Knapp[] = []
): Mitteilung | null {
	const reihe = { ueberfaellig: 0, woche: 1 } as Record<string, number>;
	const dran = aufgaben
		.filter((a) => a.faellig.stand in reihe && !(a.faellig.kurz && a.faellig.stand === 'woche'))
		.sort((x, y) => reihe[x.faellig.stand] - reihe[y.faellig.stand]);
	const saetze: string[] = [];
	if (dran.length) {
		const namen = dran.slice(0, HOECHSTENS).map((a) => (a.art === 'kalender' ? benannt(a) : `${a.titel} (${a.geraet.name})`));
		if (dran.length > HOECHSTENS) namen.push(`${dran.length - HOECHSTENS} weitere`);
		saetze.push(`${aufzaehlen(namen)}.`);
	}
	// Sonst erinnerte an diese Aufgaben nie wieder jemand, und in der App steht es nur klein am Ende.
	const ohne = aufgaben.filter((a) => a.kalender_fehlt).map((a) => `„${a.titel}“`);
	if (ohne.length) saetze.push(`Den Kalender für ${aufzaehlen(ohne)} gibt es in Home Assistant nicht mehr.`);
	const knapp = geht_zur_neige(material);
	if (knapp) saetze.push(`${knapp}.`);

	const leer = b.ok ? b.liste.filter((x) => x.leer) : [];
	// Eine leere, die verstummt ist, steht schon im Satz davor.
	const still = b.ok ? b.liste.filter((x) => x.still && !x.leer).length : 0;
	if (leer.length) {
		let satz = leer.length === 1 ? `1 Batterie leer (${leer[0].name})` : `${leer.length} Batterien leer`;
		if (b.styr) {
			const vorrat = new Map(b.zettel.map((z) => [z.typ, { menge: z.vorrat ?? 0, auf_der_liste: z.auf_der_liste }]));
			const fehlt = [...(ohne_ersatz(leer, vorrat) ?? new Map()).keys()];
			const versorgt = leer.filter((x) => x.zelltyp);
			if (fehlt.length) satz += `, ${aufzaehlen(fehlt)} ${fehlt.length === 1 ? 'fehlt' : 'fehlen'} noch`;
			else if (versorgt.some((x) => b.zettel.find((z) => z.typ === x.zelltyp)?.auf_der_liste)) satz += ', Ersatz steht auf der Liste';
			else if (versorgt.length) satz += ', Ersatz liegt bereit';
		}
		saetze.push(`${satz}.`);
	}
	if (still) saetze.push(still === 1 ? '1 Batterie ohne Lebenszeichen.' : `${still} Batterien ohne Lebenszeichen.`);

	if (!saetze.length) return null;
	return { titel: 'Diese Woche in Pleje', text: saetze.join(' '), pfad: dran.length || ohne.length || knapp ? '/faellig' : '/batterien', marke: 'woche' };
}

/** Samstag 9–12 Uhr in Berlin? Dann der Kalendertag als Schlüssel. */
export function versandfenster(jetzt: Date): string | null {
	const tag = heute(jetzt);
	const stunde = stunde_in_berlin(jetzt);
	return new Date(`${tag}T00:00:00Z`).getUTCDay() === 6 && stunde >= 9 && stunde < 12 ? tag : null;
}

/** Die Mitteilung, wie sie jetzt aussähe (Probe in den Einstellungen). */
export const wochentext_jetzt = async () => (await nachsehen()).m;

/** `vollstaendig`: Home Assistant hat geantwortet, oder es gibt keins. */
async function nachsehen(): Promise<{ m: Mitteilung | null; vollstaendig: boolean }> {
	const [aufgaben, b, mit_ha] = await Promise.all([aufgaben_mit_stand(), batterien_mit_stand(), ha.bereit()]);
	return { m: wochentext(aufgaben, b, await material_mit_stand(aufgaben)), vollstaendig: b.ok || !mit_ha };
}

export async function woche_pruefen(jetzt = new Date()) {
	const tag = versandfenster(jetzt);
	if (!tag || !VAPID_PUBLIC_KEY) return;
	const [schon] = await db.select({ s: versand.schluessel }).from(versand).where(eq(versand.schluessel, `woche-${tag}`));
	if (schon) return;
	// Vor dem Belegen: Scheitert das Nachsehen, versucht es der nächste Blick in fünf Minuten.
	const { m, vollstaendig } = await nachsehen();
	// Home Assistant startet gerade neu: Die leere Batterie fehlte sonst eine ganze Woche. Die letzte Stunde nimmt, was da ist.
	if (!vollstaendig && stunde_in_berlin(jetzt) < 11) return;
	// Erst den Platz belegen, dann schicken.
	const [frei] = await db
		.insert(versand)
		.values({ schluessel: `woche-${tag}` })
		.onConflictDoNothing()
		.returning({ s: versand.schluessel });
	if (!frei) return;
	let ergebnis = 'nichts fällig';
	if (m) {
		const r = await verschicken('woche', m);
		ergebnis = `${r.zugestellt} von ${r.geraete} Geräten: ${m.text}`;
	}
	console.log(`Pleje: Wochenmitteilung ${tag}, ${ergebnis}`);
	await db.update(versand).set({ ergebnis: ergebnis.slice(0, 500) }).where(eq(versand.schluessel, `woche-${tag}`));
}
