/**
 * Zahlen nach VictoriaMetrics, alle fünf Minuten (Muster aus Vink). Daraus
 * werden die Alarme `BatterieOhneErsatz` und `PflegeUeberfaellig`
 * (docs/verbindungen.md). Ohne vmalert meldet Pleje dasselbe direkt an Vink
 * (vink.ts), dann nicht beides einschalten. Aus, wenn METRIK_URL leer ist.
 *
 * pleje_aufgaben{stand}                          Aufgaben je Stand
 * pleje_aufgabe_ueberfaellig{aufgabe,geraet}     1 je überfällige *wichtige* Aufgabe
 * pleje_batterien{art="alle|leer|bald|still"}    Batterien aus Battery Notes
 * pleje_batterie_ohne_ersatz{zelltyp}            Zellen, die für leere Batterien fehlen:
 *                                                nicht im Vorrat, nicht auf der Liste
 * pleje_quelle_ok{quelle="ha|styr"}              1, wenn die Quelle beim letzten Lauf antwortete
 * pleje_metriken_zeitstempel                     Frische dieser Zahlen
 *
 * Titel als Label nur bei den wenigen wichtigen Aufgaben, damit der Alarm
 * sagen kann, worum es geht.
 */
import { METRIK_URL } from '$app/env/private';
import { aufgaben_mit_stand, batterien_mit_stand, type AufgabeMitStand, type BatterieMitStand } from './pflege';
import { grund } from './log';

/** Label-Wert für das Prometheus-Textformat. */
const wert = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ');

/** Fehlende Zellen je Typ, nur für *leere* Batterien, abzüglich Vorrat; null ohne Styr. */
export function ohne_ersatz(
	liste: Pick<BatterieMitStand, 'leer' | 'zelltyp' | 'anzahl'>[],
	vorrat: Map<string, { menge: number; auf_der_liste: boolean }> | null
): Map<string, number> | null {
	if (!vorrat) return null;
	const bedarf = new Map<string, number>();
	for (const b of liste) if (b.leer && b.zelltyp) bedarf.set(b.zelltyp, (bedarf.get(b.zelltyp) ?? 0) + (b.anzahl ?? 1));
	const fehlt = new Map<string, number>();
	for (const [typ, n] of bedarf) {
		const v = vorrat.get(typ);
		if (v?.auf_der_liste) continue;
		const rest = n - (v?.menge ?? 0);
		if (rest > 0) fehlt.set(typ, rest);
	}
	return fehlt;
}

export function zeilen(aufgaben: AufgabeMitStand[], b: Awaited<ReturnType<typeof batterien_mit_stand>>, jetzt: number): string[] {
	const z: string[] = [];
	for (const stand of ['ueberfaellig', 'woche', 'bald', 'spaeter', 'unbekannt'] as const)
		z.push(`pleje_aufgaben{stand="${stand}"} ${aufgaben.filter((a) => a.faellig.stand === stand).length}`);
	for (const a of aufgaben.filter((a) => a.wichtig && a.faellig.stand === 'ueberfaellig'))
		z.push(`pleje_aufgabe_ueberfaellig{aufgabe_id="${a.id}",aufgabe="${wert(a.titel)}",geraet="${wert(a.geraet.name)}"} 1`);
	z.push(`pleje_quelle_ok{quelle="ha"} ${b.ok ? 1 : 0}`, `pleje_quelle_ok{quelle="styr"} ${b.styr ? 1 : 0}`);
	if (b.ok) {
		z.push(
			`pleje_batterien{art="alle"} ${b.zahl.alle}`,
			`pleje_batterien{art="leer"} ${b.zahl.leer}`,
			`pleje_batterien{art="bald"} ${b.zahl.bald}`,
			`pleje_batterien{art="still"} ${b.zahl.still}`
		);
		const vorrat = b.styr ? new Map(b.zettel.map((x) => [x.typ, { menge: x.vorrat ?? 0, auf_der_liste: x.auf_der_liste }])) : null;
		for (const [typ, n] of ohne_ersatz(b.liste, vorrat) ?? []) z.push(`pleje_batterie_ohne_ersatz{zelltyp="${wert(typ)}"} ${n}`);
	}
	z.push(`pleje_metriken_zeitstempel ${jetzt}`);
	return z;
}

async function schicken() {
	if (!METRIK_URL) return;
	try {
		const [aufgaben, b] = await Promise.all([aufgaben_mit_stand(), batterien_mit_stand()]);
		const antwort = await fetch(METRIK_URL, {
			method: 'POST',
			body: zeilen(aufgaben, b, Math.floor(Date.now() / 1000)).join('\n') + '\n',
			signal: AbortSignal.timeout(10_000)
		});
		if (!antwort.ok) throw new Error(`HTTP ${antwort.status}`);
	} catch (fehler) {
		console.warn('Pleje: Zahlen nicht geschrieben:', grund(fehler));
	}
}

let zeitgeber: NodeJS.Timeout | undefined;
export function metriken_starten() {
	if (zeitgeber || !METRIK_URL) return;
	setTimeout(() => void schicken(), 30_000).unref();
	zeitgeber = setInterval(() => void schicken(), 300_000);
	zeitgeber.unref();
}
