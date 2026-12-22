import type { RequestHandler } from './$types';
import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { benutzerBild } from '#lib/server/db/schema';

/**
 * Das Profilbild aus Plejes eigener Datenbank (lib/server/abgleich.ts).
 * Nur mit Sitzung erreichbar (hooks.server.ts). Die Adresse trägt den
 * Zeitpunkt des Abholens (?v=…), deshalb darf der Browser lange cachen.
 */
export const GET: RequestHandler = async ({ params }) => {
	if (!/^[0-9a-f-]{36}$/.test(params.id)) error(404, 'Kein Bild.');
	const [b] = await db
		.select({ mime: benutzerBild.mime, daten: benutzerBild.daten })
		.from(benutzerBild)
		.where(eq(benutzerBild.benutzerId, params.id));
	if (!b) error(404, 'Kein Bild.');
	return new Response(Buffer.from(b.daten), {
		headers: {
			'content-type': b.mime,
			'cache-control': 'private, max-age=31536000, immutable',
			'x-content-type-options': 'nosniff'
		}
	});
};
