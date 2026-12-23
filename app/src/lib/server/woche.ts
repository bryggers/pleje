/**
 * Die Wochenmitteilung: Samstag 9 Uhr Berliner Zeit, eine pro Woche, nur
 * wenn etwas ansteht (Plan, „Mitteilungen“). Läuft Pleje um 9 Uhr nicht,
 * holt es den Versand bis 12 Uhr nach. Alarme bleiben bei Vink.
 */
import { eq } from 'drizzle-orm';
import { VAPID_PUBLIC_KEY } from '$app/env/public';
import { db } from './db';
import { versand } from './db/schema';
import { ohne_ersatz } from './metriken';
import { aufgaben_mit_stand, batterien_mit_stand, material_mit_stand, type AufgabeMitStand } from './pflege';
import { an_alle, type Mitteilung } from './push';
import { fuers_log } from './log';
import { geht_zur_neige, type Knapp } from '#lib/material';

const HOECHSTENS = 4;

type Batterien = Awaited<ReturnType<typeof batterien_mit_stand>>;

/** „A, B und C“ */
function aufzaehlen(teile: string[]): string {
	return teile.length < 2 ? (teile[0] ?? '') : `${teile.slice(0, -1).join(', ')} und ${teile.at(-1)}`;
}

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
		const namen = dran.slice(0, HOECHSTENS).map((a) => `${a.titel} (${a.geraet.name})`);
		if (dran.length > HOECHSTENS) namen.push(`${dran.length - HOECHSTENS} weitere`);
		saetze.push(`${aufzaehlen(namen)}.`);
	}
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
	return { titel: 'Diese Woche in Pleje', text: saetze.join(' '), pfad: dran.length || knapp ? '/faellig' : '/batterien', marke: 'woche' };
}

/** Samstag 9–12 Uhr in Berlin? Dann der Kalendertag als Schlüssel. */
export function versandfenster(jetzt: Date): string | null {
	const teile = Object.fromEntries(
		new Intl.DateTimeFormat('en-CA', {
			timeZone: 'Europe/Berlin',
			weekday: 'short',
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			hourCycle: 'h23'
		})
			.formatToParts(jetzt)
			.map((t) => [t.type, t.value])
	);
	const stunde = Number(teile.hour);
	if (teile.weekday !== 'Sat' || stunde < 9 || stunde >= 12) return null;
	return `${teile.year}-${teile.month}-${teile.day}`;
}

/** Die Mitteilung, wie sie jetzt aussähe (Probe in den Einstellungen). */
export async function wochentext_jetzt(): Promise<Mitteilung | null> {
	const [aufgaben, b] = await Promise.all([aufgaben_mit_stand(), batterien_mit_stand()]);
	return wochentext(aufgaben, b, await material_mit_stand(aufgaben));
}

export async function woche_pruefen(jetzt = new Date()) {
	const tag = versandfenster(jetzt);
	if (!tag || !VAPID_PUBLIC_KEY) return;
	// Erst den Platz belegen, dann schicken.
	const [frei] = await db
		.insert(versand)
		.values({ schluessel: `woche-${tag}` })
		.onConflictDoNothing()
		.returning({ s: versand.schluessel });
	if (!frei) return;
	const m = await wochentext_jetzt();
	let ergebnis = 'nichts fällig';
	if (m) {
		const r = await an_alle(m);
		ergebnis = `${r.zugestellt} von ${r.geraete} Geräten: ${m.text}`;
	}
	console.log(`Pleje: Wochenmitteilung ${tag}, ${ergebnis}`);
	await db.update(versand).set({ ergebnis: ergebnis.slice(0, 500) }).where(eq(versand.schluessel, `woche-${tag}`));
}

let zeitgeber: NodeJS.Timeout | undefined;
export function woche_starten() {
	if (zeitgeber) return;
	const lauf = () => void woche_pruefen().catch((f) => console.error('Pleje: Wochenmitteilung gescheitert:', fuers_log(f)));
	setTimeout(lauf, 60_000).unref();
	zeitgeber = setInterval(lauf, 300_000);
	zeitgeber.unref();
}
