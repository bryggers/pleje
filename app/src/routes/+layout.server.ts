import type { LayoutServerLoad } from './$types';
import { bild_adresse } from '#lib/server/benutzerbild';
import { db } from '#lib/server/db';
import { benutzerBild } from '#lib/server/db/schema';
import { gaeste, kann_klopfen } from '#lib/server/klopfen';
import { zahl_faellig } from '#lib/server/pflege';
import { eq } from 'drizzle-orm';

export const load: LayoutServerLoad = async ({ locals, depends, cookies }) => {
	depends('app:pflege');
	// Seitenleiste ab 1100 px offen oder eingeklappt (+layout.svelte), vom Gerät gemerkt.
	const seitenleiste: 'auf' | 'zu' = cookies.get('pleje_seitenleiste') === 'zu' ? 'zu' : 'auf';
	const basis = locals.ingressPfad ?? '';
	if (!locals.benutzer) return { basis, benutzer: null, faellig: { jetzt: 0, ueberfaellig: 0, abends: 0 }, seitenleiste, klopft: { gaeste: [], moeglich: false } };
	const [bild] = await db
		.select({ geholtAm: benutzerBild.geholtAm })
		.from(benutzerBild)
		.where(eq(benutzerBild.benutzerId, locals.benutzer.id));
	return {
		basis,
		benutzer: {
			bild: bild_adresse(locals.benutzer.id, bild?.geholtAm),
			id: locals.benutzer.id,
			anzeigename: locals.benutzer.anzeigename,
			benutzername: locals.benutzer.benutzername
		},
		faellig: await zahl_faellig(),
		seitenleiste,
		/** Styr oder Vink steht vor der Tür, oder könnte es (lib/server/klopfen.ts). */
		klopft: { gaeste: await gaeste(), moeglich: await kann_klopfen() }
	};
};
