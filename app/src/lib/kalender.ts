/**
 * Kalender für Home Assistant (`/api/v1/kalender`): was künftig dran ist,
 * aus den Terminen des Jahresplans (jahr.ts), und was erledigt wurde. Rein,
 * getestet.
 */
import { termine, type JahrAufgabe } from './jahr.ts';
import { schlicht } from './umbruch.ts';

type Aufgabe = JahrAufgabe & { raum: string | null; wichtig: boolean; notiz: string | null };
type Erledigt = { art: string; id: number; aufgabe_id: number | null; am: string; titel: string; neben: string; notiz: string | null; quelle: string };

export type KalenderEintrag = {
	id: string;
	aufgabe_id: number | null;
	datum: string;
	titel: string;
	geraet: string;
	raum: string | null;
	art: 'faellig' | 'erledigt';
	wichtig: boolean;
	beschreibung: string | null;
};

export function kalender(aufgaben: Aufgabe[], erledigt: Erledigt[], von: string, bis: string, heute: string, mit_notizen = true): KalenderEintrag[] {
	const nach_id = new Map<number, JahrAufgabe>(aufgaben.map((a) => [a.id, a]));
	const kuenftig = aufgaben.flatMap((a) =>
		[...new Set(termine(a, nach_id, heute, bis))]
			.filter((d) => d >= von)
			.map((datum): KalenderEintrag => ({
				id: `${a.id}-${datum}`,
				aufgabe_id: a.id,
				datum,
				titel: a.titel,
				geraet: a.geraet.name,
				raum: a.raum,
				art: 'faellig',
				wichtig: a.wichtig,
				beschreibung: [schlicht(a.termine?.find((t) => t.am === datum || (t.am < heute && datum === heute))?.text ?? a.faellig.rhythmus), mit_notizen && a.notiz].filter(Boolean).join('\n') || null
			}))
	);
	const vergangen = erledigt
		.filter((e) => e.quelle !== 'uebersprungen' && e.am >= von && e.am <= bis)
		.map((e): KalenderEintrag => ({
			id: `${e.art}-${e.id}`,
			aufgabe_id: e.aufgabe_id,
			datum: e.am,
			titel: e.titel,
			geraet: e.neben,
			raum: null,
			art: 'erledigt',
			wichtig: false,
			beschreibung: mit_notizen ? e.notiz : null
		}));
	return [...vergangen, ...kuenftig].sort((x, y) => (x.datum < y.datum ? -1 : x.datum > y.datum ? 1 : x.titel.localeCompare(y.titel, 'de')));
}
