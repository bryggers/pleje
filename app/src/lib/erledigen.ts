/**
 * Erledigen aus Code: schnell per Wischen (heute, ohne Notiz) und der
 * Hinweis danach mit Rückgängig. Das Blatt mit Datum und Notiz steht in
 * components/ErledigenBlatt.svelte und meldet sich über dieselbe Funktion.
 *
 * Alles läuft als Auftrag (lib/auftrag.ts): Er geht beim Loslassen hinaus und
 * gehört keiner Seite, der Hinweis kommt auch an, wenn man schon woanders ist.
 */
import { preloadData } from '$app/navigation';
import { page } from '$app/state';
import { aktion, kam_an } from './aktion';
import { auftrag, auftragsstand } from './auftrag';
import { hinweis_zeigen, type Hinweis } from './hinweis.svelte';
import { datum_lesbar, heute, type Faelligkeit } from './faellig';
import { laden, nachlesen } from './nachlesen';
import { rueckgaengig } from './rueckgaengig';

export type ErledigtAntwort = { erledigt_id: number; naechste: string; material?: string | null };
type Aufgabe = { id: number; titel: string; faellig?: Pick<Faelligkeit, 'termin'> };

/** Steht etwas Wichtiges da, muss man es auch lesen können. */
const LESEN_MS = 6000;

const sache = (a: Aufgabe) => `aufgabe ${a.id}`;
/** Was der Server zu einer Aufgabe wissen muss. Nach einem Kalender auch, welcher Termin hier steht: Den hakt der Tipp ab, nicht einen späteren. */
export const aufgabe_felder = (a: Omit<Aufgabe, 'titel'>): Record<string, string> => ({ aufgabe: String(a.id), ...(a.faellig?.termin ? { termin: a.faellig.termin } : {}) });
/** Für die Zeile: Läuft zu dieser Aufgabe gerade etwas? */
export const aufgabe_stand = (id: number) => auftragsstand(`aufgabe ${id}`);

/** Ein Schritt für `rueckgaengig()`. */
export const erledigt_zurueck = (d: { erledigt_id: number }) => ({ ziel: '/faellig?/zuruecknehmen', felder: { id: String(d.erledigt_id) } });

export function erledigt_melden(titel: string, d: ErledigtAntwort) {
	const wann = /^\d{4}-\d{2}-\d{2}$/.test(d.naechste) ? datum_lesbar(d.naechste, heute()) : null;
	hinweis_zeigen({
		text: [`„${titel}“ erledigt.`, wann ? `Wieder am ${wann}.` : '', d.material ?? ''].filter(Boolean).join(' '),
		rueckgaengig: rueckgaengig(erledigt_zurueck(d))
	});
}

type Gezeigt = { id: number; faellig: Faelligkeit };
/**
 * Wann die Aufgabe laut diesen Daten dran ist. Daran zeigt sich nach einer
 * ausgebliebenen Antwort, ob es ankam. `undefined`: Hier stehen keine Aufgaben.
 */
function dran_am(id: number, daten: object): string | null | undefined {
	const d = daten as Partial<Record<'ueberfaellig' | 'woche' | 'bald' | 'aufgaben', Gezeigt[]>>;
	const listen = [d.ueberfaellig, d.woche, d.bald, d.aufgaben].filter((l) => l !== undefined);
	if (!listen.length) return undefined;
	const f = listen.flat().find((a) => a.id === id)?.faellig;
	return f ? `${f.stand} ${f.faellig_am ?? f.rechts}` : null;
}

/**
 * Dieselbe Frage an die Seite, von der getippt wurde, frisch vom Server. Wer
 * inzwischen woanders ist, sähe dort nur, dass die Aufgabe fehlt, und das hieße nichts.
 */
async function dort_dran_am(id: number, seite: string): Promise<string | null | undefined> {
	const r = await preloadData(seite).catch(() => null);
	return r?.type === 'loaded' ? dran_am(id, r.data) : undefined;
}

export function schnell_erledigen(a: Aufgabe): Promise<void> {
	// Jetzt festhalten: Bis die Antwort da ist, zeigt die Seite vielleicht schon etwas anderes.
	return auftrag([{ id: a.id, titel: a.titel, felder: aufgabe_felder(a) }], sache, async ([d], setzen) => {
		const seite = page.url.href;
		const vorher = dran_am(d.id, page.data);
		const r = await aktion<ErledigtAntwort>('/faellig?/erledigen', d.felder);
		if (r.ok) {
			erledigt_melden(d.titel, r.daten);
			// Der Server hat zugestimmt: Die Zeile geht, die frischen Daten kommen gleich nach.
			setzen('weg');
			return void (await laden());
		}
		hinweis_zeigen({ text: `„${d.titel}“: ${r.fehler}` }, kam_an(r) ? undefined : LESEN_MS);
		// Ein Nein: Vielleicht hat sie jemand anders entfernt, oder die Anmeldung ist vorbei. Das zeigt sich beim Laden.
		if (kam_an(r)) return void laden();
		// Keine Antwort: nachlesen, nicht noch einmal schicken.
		if (!(await nachlesen()) || vorher === undefined) return;
		const nachher = await dort_dran_am(d.id, seite);
		if (nachher === undefined) return;
		hinweis_zeigen({ text: nachher === vorher ? `„${d.titel}“ ist noch nicht eingetragen.` : `„${d.titel}“ erledigt.` }, LESEN_MS);
	});
}

/**
 * Aus einem Blatt: Sobald die Antwort da ist, darf es zu. Die Zeile dahinter
 * zeigt, dass noch geladen wird. Liefert die Fehlermeldung, `null` heißt: geklappt.
 */
function aus_dem_blatt<T>(a: Aufgabe, ziel: string, felder: Record<string, string>, fertig: (d: T) => Hinweis): Promise<string | null> {
	return new Promise((sagen) => {
		void auftrag([a], sache, async () => {
			const r = await aktion<T>(ziel, felder);
			sagen(r.ok ? null : r.fehler);
			if (!r.ok) return;
			hinweis_zeigen(fertig(r.daten));
			await laden();
		}).then(() => sagen('Einen Moment, dazu läuft noch etwas.'));
	});
}

/** „Später“ sichern (`bis` leer = aufheben), mit Rückgängig auf den alten Stand. */
export function verschieben(a: Aufgabe, bis: string, vorher = ''): Promise<string | null> {
	const { id, titel } = a;
	return aus_dem_blatt({ id, titel }, '/faellig?/verschieben', { aufgabe: String(id), bis }, () => ({
		text: bis ? `„${titel}“ verschoben auf den ${datum_lesbar(bis, heute())}.` : `„${titel}“ nicht mehr verschoben.`,
		rueckgaengig: rueckgaengig({ ziel: '/faellig?/verschieben', felder: { aufgabe: String(id), bis: vorher } })
	}));
}

export function auslassen(a: Aufgabe): Promise<string | null> {
	const { id, titel } = a;
	return aus_dem_blatt<{ erledigt_id: number }>({ id, titel }, '/faellig?/auslassen', aufgabe_felder(a), (d) => ({
		text: `„${titel}“ diesmal ausgelassen.`,
		rueckgaengig: rueckgaengig(erledigt_zurueck(d))
	}));
}
