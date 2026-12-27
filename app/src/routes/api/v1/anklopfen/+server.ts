import type { RequestHandler } from './$types';
import { ist_zahl } from '#lib/nachbar';
import { antworten, koerper, text_wert } from '#lib/server/api_v1';
import { EingabeFehler } from '#lib/server/fehler';
import { abgesagt, es_klopft, ist_nachbar, ist_partner } from '#lib/server/klopfen';
import { adresse_glatt } from '#lib/zugang';

/** Ohne Anmeldung (hooks.server.ts). Mehr als den Namen, und ob Pleje aufmachte, wenn es von `von` klopft, erfährt hier niemand. */
export const GET: RequestHandler = antworten(async ({ url }) => ({ app: 'pleje', nachbar: ist_nachbar(adresse_glatt(url.searchParams.get('von') ?? '')) }));

async function lesen(request: Request) {
	const d = await koerper(request);
	const schluessel = text_wert(d.schluessel, 'schluessel', 200);
	if (!ist_partner(d.app) || !schluessel) throw new EingabeFehler('Gebraucht werden „app“ (styr oder vink) und „schluessel“.');
	return { d, app: d.app, schluessel };
}

export const POST: RequestHandler = antworten(async ({ request }) => {
	const { d, app, schluessel } = await lesen(request);
	const url = adresse_glatt(text_wert(d.url, 'url', 300) ?? '');
	if (!url || !ist_zahl(d.zahl)) throw new EingabeFehler('Gebraucht werden „url“ und eine zweistellige „zahl“.');
	const { bis } = await es_klopft({ app, url, schluessel, zahl: d.zahl, wer: text_wert(d.wer, 'wer', 80) });
	return { app: 'pleje', bis: new Date(bis).toISOString() };
});

/** Daraus wird nichts: Der Nachbar klopft nicht mehr, oder bei ihm macht niemand auf. */
export const DELETE: RequestHandler = antworten(async ({ request }) => {
	const { d, app, schluessel } = await lesen(request);
	return { app: 'pleje', erledigt: await abgesagt(app, schluessel, d.gescheitert === true) };
});
