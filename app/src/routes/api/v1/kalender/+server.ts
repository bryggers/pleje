import type { RequestHandler } from './$types';
import { heute, plus, tage_zwischen } from '#lib/faellig';
import { kalender } from '#lib/kalender';
import { antworten, tag_feld } from '#lib/server/api_v1';
import { EingabeFehler } from '#lib/server/fehler';
import { aufgaben_mit_stand, verlauf_lesen } from '#lib/server/pflege';

export const GET: RequestHandler = antworten(async ({ url, locals }) => {
	const von = tag_feld(url.searchParams.get('von'), 'von') ?? heute();
	const bis = tag_feld(url.searchParams.get('bis'), 'bis') ?? plus(von, 30, 'tage');
	if (bis < von) throw new EingabeFehler('„bis“ liegt vor „von“.');
	if (tage_zwischen(von, bis) > 400) throw new EingabeFehler('Höchstens 400 Tage auf einmal.');
	const [aufgaben, erledigt] = await Promise.all([aufgaben_mit_stand(), von <= heute() ? verlauf_lesen({ ab: von, vor: plus(bis, 1, 'tage'), grenze: 10_000 }) : []]);
	return { von, bis, eintraege: kalender(aufgaben, erledigt, von, bis, heute(), locals.schluessel?.haFreigaben?.notizen ?? true) };
});
