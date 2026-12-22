import type { RequestHandler } from './$types';
import { antworten, koerper, text_wert, vergangener_tag, wer } from '#lib/server/api_v1';
import { EingabeFehler } from '#lib/server/fehler';
import { batterie_gewechselt } from '#lib/server/pflege';

export const POST: RequestHandler = antworten(async (e) => {
	const d = await koerper(e.request);
	const id = text_wert(d.id, 'id', 200);
	if (!id) throw new EingabeFehler('„id“ fehlt.');
	const r = await batterie_gewechselt({ id, am: vergangener_tag(d.am, 'am'), ...wer(e) });
	if (!r) throw new EingabeFehler('Dieses Gerät kennt Home Assistant nicht.', 404);
	return { wechsel_id: r.id, name: r.name, hinweise: r.hinweise };
});
