import type { RequestHandler } from './$types';
import { antworten, koerper, text_wert } from '#lib/server/api_v1';
import { EingabeFehler } from '#lib/server/fehler';
import { ha } from '#lib/server/ha';
import { styr } from '#lib/server/styr';
import { annehmen, ist_app } from '#lib/server/verbund';
import { vink, vink_meldet } from '#lib/server/vink';

export const GET: RequestHandler = antworten(async () => {
	const [h, s, v, melden] = await Promise.all([ha.stand(), styr.stand(), vink.stand(), vink_meldet()]);
	return {
		home_assistant: { stand: h.stand, url: h.url, gegenseitig: h.gegenseitig },
		styr: { stand: s.stand, url: s.url, gegenseitig: s.gegenseitig },
		vink: { stand: v.stand, url: v.url, gegenseitig: v.gegenseitig, melden }
	};
});

/** Eine andere App meldet sich (Styr, Vink) oder vermittelt (Home Assistant). */
export const POST: RequestHandler = antworten(async ({ request, locals }) => {
	const d = await koerper(request);
	if (!ist_app(d.app)) throw new EingabeFehler('„app“ kennt nur home_assistant, styr und vink.');
	const url = text_wert(d.url, 'url', 300);
	const schluessel = text_wert(d.schluessel, 'schluessel', 1000);
	if (!url || !schluessel) throw new EingabeFehler('„url“ und „schluessel“ werden gebraucht.');
	return await annehmen(
		{
			app: d.app,
			url,
			schluessel,
			link: text_wert(d.link, 'link', 300),
			deine_url: text_wert(d.deine_url, 'deine_url', 300),
			leihweise: d.leihweise === true,
			brauche_schluessel: d.brauche_schluessel === true,
			melden: typeof d.melden === 'boolean' ? d.melden : null,
			ersetzen: d.ersetzen === true
		},
		{ schluessel: locals.schluessel, benutzer_id: locals.benutzer?.id }
	);
});
