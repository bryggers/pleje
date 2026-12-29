/** Was beim Anklopfen (klopfen.ts) an Pleje anders ist als an Styr und Vink. */
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Partner } from '#lib/klopfen';
import { NAMEN } from '#lib/nachbar';
import { schluessel_anlegen, schluessel_verwerfen, verbund_sperren } from './api_schluessel';
import { db } from './db';
import { benutzer } from './db/schema';
import { geaendert } from './ereignisse';
import type { Einlass, Welche } from './klopfen';
import { EingabeFehler } from './fehler';
import { verschicken } from './push';
import { styr } from './styr';
import { eigene_adressen, einlassen, trennen } from './verbund';
import { alarme_melden, vink } from './vink';

const DIENSTE = { styr, vink } as const;

export const hier = {
	app: 'pleje',
	partner: ['styr', 'vink'],
	Fehler: EingabeFehler,
	adressen: () => eigene_adressen(),
	/** Mit der Kennung: Daran erkennt sie dieselbe App unter einer anderen Adresse. */
	async verbindung(app: Partner) {
		const [z, zeile] = [await DIENSTE[app].lesen(), await DIENSTE[app].zeile()];
		return z && { ...z, instanzId: zeile?.instanzId ?? null };
	},
	/** Er taugt nur zum Verbinden (api_schluessel.ts). */
	schluessel: (app: Partner, von: string) => schluessel_anlegen({ name: NAMEN[app], bereich: 'klopfen', fuer: app, von }),
	/** Unter derselben Sperre, unter der die andere App sich einträgt: Danach kommt sie damit nicht mehr herein. */
	verwerfen: (id: string) =>
		db.transaction(async (tx) => {
			await verbund_sperren(tx);
			await schluessel_verwerfen(id, tx);
		}),
	einlassen: (app: Partner, z: Einlass, von: string) => einlassen(app, z, { von }),
	/** Nur diese Verbindung, nicht, was inzwischen vielleicht dasteht. */
	trennen: (app: Partner, welche: Welche) => trennen(app, null, welche),
	/** Offene Seiten sehen nach. */
	melden: () => geaendert('verbund'),
	/** Zuerst dem, der drüben getippt hat: Er sitzt davor. Heißt hier niemand so, oder hat er keine Mitteilungen an, allen. */
	async bescheid(_app: Partner, was: { titel: string; text: string; marke: string }, wer: string | null) {
		// Länger steht die Frage nicht da.
		const m = { ...was, pfad: '/faellig', gilt_stunden: 0.075 };
		const [b] = wer ? await db.select({ id: benutzer.id }).from(benutzer).where(and(eq(sql`lower(${benutzer.benutzername})`, wer.toLowerCase()), isNull(benutzer.entferntAm))) : [];
		if (b && (await verschicken('alle', m, b.id)).geraete) return;
		await verschicken('alle', m);
	},
	danach(app: Partner) {
		if (app === 'vink') void alarme_melden().catch(() => undefined);
	}
} as const;
