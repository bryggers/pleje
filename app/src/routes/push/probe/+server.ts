import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { an_benutzer, push_bereit } from '#lib/server/push';
import { wochentext_jetzt } from '#lib/server/woche';

/**
 * Probe aus den Einstellungen: die Wochenmitteilung, wie sie jetzt
 * aussähe. Steht nichts an, kommt ein kurzer Hinweis, damit man sieht,
 * dass der Weg geht.
 */
export const POST: RequestHandler = async ({ locals }) => {
	if (!locals.benutzer) error(401, 'Nicht angemeldet.');
	if (!push_bereit()) error(503, 'Mitteilungen sind auf dem Server nicht eingerichtet.');

	const m = await wochentext_jetzt();
	const zugestellt = await an_benutzer(
		locals.benutzer.id,
		m ?? { titel: 'Diese Woche in Pleje', text: 'Probe: Gerade steht nichts an. Am Samstag käme keine Mitteilung.', pfad: '/faellig', marke: 'woche' }
	);
	return json({ zugestellt, leer: !m });
};
