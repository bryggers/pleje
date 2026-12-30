/**
 * Zahlen über Pleje im Textformat von Prometheus (Muster aus Vink). Zwei Wege,
 * einer genügt, sonst steht alles doppelt da:
 *
 * - Pleje schickt sie alle fünf Minuten an `METRIK_URL` (VictoriaMetrics nimmt
 *   das so). Aus, wenn METRIK_URL leer ist.
 * - Prometheus holt sie unter `/metrics` ab, mit Schlüssel (hooks.server.ts).
 *
 * Daraus werden die Alarme `BatterieOhneErsatz` und `PflegeUeberfaellig`
 * (docs/monitoring.md). Ohne vmalert oder Prometheus meldet Pleje dasselbe
 * direkt an Vink (vink.ts), dann nicht beides einschalten.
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
import { gemerkt, mit_zugang } from './abruf';
import { grund } from './log';

/** Für `# HELP`. Alles sind Momentwerte (`gauge`). */
const HILFE = {
	pleje_aufgaben: 'Aufgaben je Stand',
	pleje_aufgabe_ueberfaellig: '1 je überfällige wichtige Aufgabe',
	pleje_quelle_ok: '1, wenn Home Assistant (ha) und Styr (styr) zuletzt geantwortet haben',
	pleje_batterien: 'Batterien: alle, leere, bald leere und stille',
	pleje_batterie_ohne_ersatz: 'Zellen, die für leere Batterien fehlen, weder im Vorrat noch auf der Liste',
	pleje_metriken_zeitstempel: 'Wann diese Zahlen entstanden, in Sekunden seit 1970'
};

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

/** Der fertige Text: vor den Werten einer Metrik einmal, was sie ist. */
export function als_text(werte: string[]): string {
	let zuletzt = '';
	const z = werte.flatMap((w) => {
		const name = w.slice(0, w.search(/[{ ]/)) as keyof typeof HILFE;
		if (name === zuletzt) return [w];
		zuletzt = name;
		return [`# HELP ${name} ${HILFE[name]}`, `# TYPE ${name} gauge`, w];
	});
	return z.join('\n') + '\n';
}

async function metriken_text(): Promise<string> {
	const [aufgaben, b] = await Promise.all([aufgaben_mit_stand(), batterien_mit_stand()]);
	return als_text(zeilen(aufgaben, b, Math.floor(Date.now() / 1000)));
}

/**
 * Für `/metrics`. Prometheus fragt gern alle 15 Sekunden, und hinter den
 * Zahlen stehen Home Assistant und Styr. Deshalb höchstens einmal je Minute neu.
 */
export const metriken_abholen = () => gemerkt('metriken', metriken_text, 60_000);

async function schicken() {
	if (!METRIK_URL) return;
	try {
		const { url, kopf } = mit_zugang(METRIK_URL);
		const antwort = await fetch(url, {
			method: 'POST',
			headers: kopf,
			body: await metriken_text(),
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
