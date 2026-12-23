import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { abendtext_jetzt } from '#lib/server/abend';
import { push_bereit, verschicken } from '#lib/server/push';
import { wochentext_jetzt } from '#lib/server/woche';

/**
 * Probe aus den Einstellungen: was eingeschaltet ist, wie es jetzt aussähe.
 * Steht nichts an, kommt ein kurzer Hinweis, damit man sieht, dass der Weg
 * geht.
 */
export const POST: RequestHandler = async ({ locals }) => {
	if (!locals.benutzer) error(401, 'Nicht angemeldet.');
	if (!push_bereit()) error(503, 'Mitteilungen sind auf dem Server nicht eingerichtet.');

	const [woche, abend] = await Promise.all([wochentext_jetzt(), abendtext_jetzt()]);
	const [w, a] = await Promise.all([
		verschicken('woche', woche ?? { titel: 'Diese Woche in Pleje', text: 'Probe: Gerade steht nichts an. Am Samstag käme keine Mitteilung.', pfad: '/faellig', marke: 'woche' }, locals.benutzer.id),
		verschicken('abend', abend ?? { titel: 'Heute noch offen', text: 'Probe: Gerade ist alles abgehakt. Um 19 Uhr käme keine Mitteilung.', pfad: '/faellig', marke: 'abend' }, locals.benutzer.id)
	]);
	return json({ zugestellt: w.zugestellt + a.zugestellt });
};
