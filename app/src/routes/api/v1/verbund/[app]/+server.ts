import type { RequestHandler } from './$types';
import { antworten } from '#lib/server/api_v1';
import { EingabeFehler } from '#lib/server/fehler';
import { ist_app, nur_fuer_sich, trennen } from '#lib/server/verbund';

/**
 * Trennt die Verbindung. Kommt das mit dem Schlüssel, den die andere App vom
 * Verbund hat, weiß sie es schon. Bei jedem anderen sagt Pleje ihr Bescheid:
 * Es kann genauso Home Assistant gewesen sein.
 */
export const DELETE: RequestHandler = antworten(async ({ params, locals }) => {
	if (!ist_app(params.app)) throw new EingabeFehler('Diese App gibt es im Verbund nicht.', 404);
	nur_fuer_sich(params.app, { schluessel: locals.schluessel });
	await trennen(params.app, locals.schluessel);
	return { app: params.app, getrennt: true };
});
