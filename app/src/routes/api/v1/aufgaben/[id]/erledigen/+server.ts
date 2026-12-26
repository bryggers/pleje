import type { RequestHandler } from './$types';
import { antworten, faelligkeit_json, kennung, koerper, tag_feld, text_wert, vergangener_tag, wer } from '#lib/server/api_v1';
import { EingabeFehler } from '#lib/server/fehler';
import { aufgabe_lesen, erledigen } from '#lib/server/pflege';

export const POST: RequestHandler = antworten(async (e) => {
	const a = await aufgabe_lesen(kennung(e.params.id));
	const d = await koerper(e.request);
	const am = vergangener_tag(d.am, 'am');
	if (d.kosten !== undefined && d.kosten !== null && (typeof d.kosten !== 'number' || !(d.kosten >= 0) || d.kosten >= 1e6)) {
		throw new EingabeFehler('„kosten“ bitte in Euro als Zahl, etwa 38.9.');
	}
	if (d.ausbuchen !== undefined && typeof d.ausbuchen !== 'boolean') throw new EingabeFehler('„ausbuchen“ bitte als true oder false.');
	const r = await erledigen({
		aufgabe_id: a.id,
		am,
		notiz: text_wert(d.notiz, 'notiz'),
		kosten_cent: typeof d.kosten === 'number' ? Math.round(d.kosten * 100) : null,
		ausbuchen: d.ausbuchen !== false,
		termin: tag_feld(d.termin, 'termin'),
		...wer(e)
	});
	return { erledigt_id: r!.id, titel: r!.titel, am, naechste: faelligkeit_json(r!.naechste), material: r!.material };
});
