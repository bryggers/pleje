import type { RequestHandler } from './$types';
import { antworten } from '#lib/server/api_v1';
import { EingabeFehler } from '#lib/server/fehler';
import { getrennt_mit_klopfschluessel, ist_partner } from '#lib/server/klopfen';
import { ist_app, nur_fuer_sich, trennen } from '#lib/server/verbund';

/**
 * Trennt die Verbindung. Kommt das mit dem Schlüssel, den die andere App vom
 * Verbund hat, weiß sie es schon. Bei jedem anderen sagt Pleje ihr Bescheid:
 * Es kann genauso Home Assistant gewesen sein. `x-instanz` nennt, welche
 * Installation sich abmeldet, sonst träfe es auch die Verbindung einer anderen.
 */
export const DELETE: RequestHandler = antworten(async ({ params, locals, request }) => {
	if (!ist_app(params.app)) throw new EingabeFehler('Diese App gibt es im Verbund nicht.', 404);
	const s = locals.schluessel;
	nur_fuer_sich(params.app, { schluessel: s });
	if (s?.bereich === 'klopfen' && ist_partner(params.app)) await getrennt_mit_klopfschluessel(params.app, s.id);
	else await trennen(params.app, s, undefined, request.headers.get('x-instanz'));
	return { app: params.app, getrennt: true };
});
