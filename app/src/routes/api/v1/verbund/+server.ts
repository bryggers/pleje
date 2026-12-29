import type { RequestHandler } from './$types';
import { antworten, koerper, text_wert } from '#lib/server/api_v1';
import { EingabeFehler } from '#lib/server/fehler';
import { ist_partner, mit_klopfschluessel } from '#lib/server/klopfen';
import { ha } from '#lib/server/ha';
import { styr } from '#lib/server/styr';
import { annehmen, ist_app } from '#lib/server/verbund';
import { vink, vink_meldet } from '#lib/server/vink';

export const GET: RequestHandler = antworten(async () => {
	const [h, s, v, melden] = await Promise.all([ha.stand(), styr.stand(), vink.stand(), vink_meldet()]);
	return {
		home_assistant: { stand: h.stand, url: h.url, gegenseitig: h.gegenseitig, fest: h.fest },
		styr: { stand: s.stand, url: s.url, gegenseitig: s.gegenseitig, instanz_id: s.stand === 'verbunden' ? s.instanz_id : null },
		vink: { stand: v.stand, url: v.url, gegenseitig: v.gegenseitig, melden, instanz_id: v.stand === 'verbunden' ? v.instanz_id : null }
	};
});

/** Eine andere App meldet sich (Styr, Vink) oder vermittelt (Home Assistant). */
export const POST: RequestHandler = antworten(async ({ request, locals }) => {
	const d = await koerper(request);
	if (!ist_app(d.app)) throw new EingabeFehler('„app“ kennt nur home_assistant, styr und vink.');
	const url = text_wert(d.url, 'url', 300);
	const schluessel = text_wert(d.schluessel, 'schluessel', 1000);
	if (!url || !schluessel) throw new EingabeFehler('„url“ und „schluessel“ werden gebraucht.');
	const s = locals.schluessel;
	// Hier hat jemand auf „Verbinden“ getippt und drüben jemand auf „Erlauben“. Mehr als das gibt dieser Schlüssel nicht her.
	if (s?.bereich === 'klopfen') {
		if (!ist_partner(d.app)) throw new EingabeFehler('Dieser Schlüssel taugt nur zum Verbinden.', 403);
		const angebot = { app: d.app, schluessel, link: text_wert(d.link, 'link', 300), deine_url: null, leihweise: false, brauche_schluessel: true, melden: null, ersetzen: false };
		return await mit_klopfschluessel(d.app, s.id, schluessel, (dort) => annehmen({ ...angebot, url: dort }, { schluessel: s }));
	}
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
		{ schluessel: s, benutzer_id: locals.benutzer?.id }
	);
});
