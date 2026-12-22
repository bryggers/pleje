/** Kennung dieser Instanz und was eingerichtet ist, für `GET /api/v1/info`. */
import { eq } from 'drizzle-orm';
import { HAUSHALT_NAME, METRIK_URL, PROBEDATEN } from '$app/env/private';
import { db } from './db';
import { haushalt } from './db/schema';
import { anmeldung_konfig } from './anmeldung_konfig';
import { ha } from './ha';
import { direkte_origin_lesen, ha_seitenpfad } from './ingress';
import { push_bereit } from './push';
import { styr } from './styr';
import { vink } from './vink';
import paket from '../../../package.json' with { type: 'json' };

export const VERSION = paket.version;

/** Legt die eine Zeile beim ersten Aufruf an. */
export async function haushalt_lesen() {
	await db.insert(haushalt).values({ id: 1 }).onConflictDoNothing();
	const [z] = await db.select().from(haushalt).where(eq(haushalt.id, 1));
	return { instanz_id: z.instanzId, name: z.name ?? HAUSHALT_NAME ?? null };
}

export async function instanz_info() {
	const [h, mit_ha, mit_styr, mit_vink] = await Promise.all([haushalt_lesen(), ha.bereit(), styr.bereit(), vink.bereit()]);
	return {
		app: 'pleje' as const,
		version: VERSION,
		instanz_id: h.instanz_id,
		haushalt_name: h.name,
		link: direkte_origin_lesen(),
		/** Seite in Home Assistant, wenn Pleje dort als App läuft. */
		ha_pfad: ha_seitenpfad(),
		funktionen: {
			home_assistant: mit_ha || PROBEDATEN,
			styr: mit_styr,
			vink: mit_vink,
			web_push: push_bereit(),
			metriken: Boolean(METRIK_URL),
			oidc: anmeldung_konfig().oidc !== null
		}
	};
}
