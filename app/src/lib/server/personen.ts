/**
 * Personen im Haushalt verwalten (Einstellungen › Personen): entfernen und
 * zurückholen, und ein Link zum Neusetzen des Passworts eines lokalen
 * Kontos. Wie beim Einladen darf das jede angemeldete Person, für jede
 * andere: Pleje gehört dem Haushalt, nicht einer Verwaltung.
 *
 * Entfernen löscht die Person nicht. `benutzer.entfernt_am` wird gesetzt,
 * die Zeile bleibt, und damit bleibt der Verlauf mit ihrem Namen stehen.
 * Weg ist alles, womit sie hereinkäme: Sitzungen (Refresh-Tokens werden
 * beim Anbieter widerrufen), Mitteilungen auf ihren Geräten, ein offener
 * Passwort-Link für sie, dazu was sie selbst ausgestellt hat, denn das hat
 * sie im Klartext gesehen: Schlüssel, offene Einladungen und Passwort-Links
 * für andere. Anmelden geht danach weder mit Passwort (passwort.ts) noch
 * über OIDC (konten.ts); eine neue Einladung oder „Zurückholen“ nimmt sie
 * wieder auf.
 */
import { createHash, randomBytes } from 'node:crypto';
import { and, asc, eq, gt, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { anmeldung_konfig } from './anmeldung_konfig';
import { vergessen } from './abruf';
import { db } from './db';
import { apiSchluessel, benutzer, einladung, passwortLink, pushAnmeldung, sitzung, zugang, type Benutzer } from './db/schema';
import { sitzung_beenden_hash } from './auth';
import { schluessel_loeschen, verbindungen_kappen, verbund_sperren } from './api_schluessel';
import { alle_stroeme_schliessen } from './ereignisse';
import { EingabeFehler } from './fehler';
import { bremse_freigeben, passwort_hashen, passwort_mangel } from './passwort';

/** Eine Meldung für die Person vor dem Bildschirm. */
export const PersonFehler = EingabeFehler;

async function person(id: string): Promise<Benutzer> {
	const [b] = await db.select().from(benutzer).where(eq(benutzer.id, id)).limit(1);
	if (!b) throw new PersonFehler('Diese Person gibt es nicht mehr.', 404);
	return b;
}

/* ------------------------------------------------------------------ */
/* Entfernen und zurückholen                                     */
/* ------------------------------------------------------------------ */

/**
 * Nimmt `id` aus dem Haushalt. Sich selbst entfernt man nicht (sonst
 * stünde man womöglich allein ausgesperrt da); damit bleibt auch immer
 * mindestens eine Person übrig, selbst wenn zwei sich gleichzeitig
 * gegenseitig entfernen: Die Zeilen sind gesperrt, der Zweite gehört dann
 * schon nicht mehr dazu.
 */
export async function person_entfernen(id: string, von: string, jetzt = new Date()): Promise<Benutzer> {
	if (id === von) throw new PersonFehler('Sich selbst kann man nicht entfernen.');
	const { b, sitzungen, schluessel } = await db.transaction(async (tx) => {
		await verbund_sperren(tx);
		const beide = await tx.select().from(benutzer).where(inArray(benutzer.id, [id, von])).orderBy(asc(benutzer.id)).for('update');
		const b = beide.find((x) => x.id === id);
		if (!b) throw new PersonFehler('Diese Person gibt es nicht mehr.', 404);
		if (b.entferntAm) return { b, sitzungen: [], schluessel: null };
		const wer = beide.find((x) => x.id === von);
		if (!wer || wer.entferntAm) throw new PersonFehler('Du gehörst selbst nicht mehr zum Haushalt.');

		await tx.update(benutzer).set({ entferntAm: jetzt }).where(eq(benutzer.id, id));
		await tx.delete(pushAnmeldung).where(eq(pushAnmeldung.benutzerId, id));
		await tx.delete(passwortLink).where(or(eq(passwortLink.benutzerId, id), and(eq(passwortLink.angelegtVon, id), isNull(passwortLink.eingeloestAm))));
		await tx.delete(einladung).where(and(eq(einladung.angelegtVon, id), isNull(einladung.eingeloestAm)));
		const schluessel = await schluessel_loeschen(eq(apiSchluessel.angelegtVon, id), tx);
		await verbindungen_kappen(eq(zugang.angelegtVon, id), tx);
		const sitzungen = await tx.select({ id: sitzung.id }).from(sitzung).where(eq(sitzung.benutzerId, id));
		return { b: { ...b, entferntAm: jetzt }, sitzungen, schluessel };
	});
	if (!schluessel) return b;
	if (schluessel.length) vergessen('ha:');
	// Einzeln beenden, damit die Refresh-Tokens beim Anbieter widerrufen
	// werden. Schon vorher sperrt `sitzung_pruefen()` jede Sitzung einer
	// entfernten Person, auch wenn hier etwas schiefgeht.
	for (const s of sitzungen) await sitzung_beenden_hash(s.id);
	alle_stroeme_schliessen();
	console.log(
		`[personen] ${b.benutzername} aus dem Haushalt entfernt (${sitzungen.length} Sitzung(en) beendet${schluessel.length ? `, Schlüssel widerrufen: ${schluessel.map((s) => s.name).join(', ')}` : ''}).`
	);
	return b;
}

export async function person_zurueckholen(id: string, von: string): Promise<Benutzer> {
	const b = await db.transaction(async (tx) => {
		const beide = await tx.select().from(benutzer).where(inArray(benutzer.id, [id, von])).orderBy(asc(benutzer.id)).for('update');
		const b = beide.find((x) => x.id === id);
		if (!b) throw new PersonFehler('Diese Person gibt es nicht mehr.', 404);
		// Eine Anfrage kann schon an der Anmeldung vorbei sein, wenn jemand entfernt wird. Sonst holte er sich damit selbst zurück.
		if (beide.find((x) => x.id === von)?.entferntAm !== null) throw new PersonFehler('Du gehörst selbst nicht mehr zum Haushalt.');
		if (b.entferntAm) await tx.update(benutzer).set({ entferntAm: null }).where(eq(benutzer.id, id));
		return b;
	});
	if (!b.entferntAm) return b;
	console.log(`[personen] ${b.benutzername} zurückgeholt.`);
	return { ...b, entferntAm: null };
}

/* ------------------------------------------------------------------ */
/* Link zum neuen Passwort                                       */
/* ------------------------------------------------------------------ */

export const PASSWORT_LINK_STUNDEN = 24;
const MUSTER = /^[A-Za-z0-9_-]{32}$/;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
/** Entstand der Link genau, während die Person entfernt wurde, die ihn ausgestellt hat, liegt er noch da und gilt trotzdem nicht. */
const AUSSTELLER_WEG = sql<boolean>`exists (select 1 from benutzer a where a.id = ${passwortLink.angelegtVon} and a.entfernt_am is not null)`;

/**
 * Für ein lokales Konto einer anderen Person. Ein neuer Link ersetzt
 * einen noch offenen älteren: Es gilt immer nur der zuletzt erzeugte.
 */
export async function passwort_link_anlegen(fuer: string, von: string, jetzt = new Date()) {
	if (fuer === von) throw new PersonFehler('Das eigene Passwort änderst du unter Einstellungen › Konto.');
	const b = await person(fuer);
	if (b.entferntAm) throw new PersonFehler(`${b.anzeigename} gehört nicht mehr zum Haushalt.`);
	if (!b.passwortHash) throw new PersonFehler(`${b.anzeigename} meldet sich nicht mit Passwort an.`);

	const token = randomBytes(24).toString('base64url');
	const bis = new Date(jetzt.getTime() + PASSWORT_LINK_STUNDEN * 60 * 60 * 1000);
	await db.transaction(async (tx) => {
		await tx.delete(passwortLink).where(eq(passwortLink.benutzerId, fuer));
		await tx
			.insert(passwortLink)
			.values({ tokenHash: hash(token), benutzerId: fuer, angelegtVon: von, angelegtAm: jetzt, laeuftAbAm: bis });
	});
	return { token, bis, anzeigename: b.anzeigename };
}

export type LinkStand = 'gueltig' | 'benutzt' | 'abgelaufen' | 'unbekannt';

export const LINK_TEXTE: Record<Exclude<LinkStand, 'gueltig'>, string> = {
	benutzt: 'Mit diesem Link wurde das Passwort schon neu gesetzt. Für ein weiteres Mal um einen neuen Link bitten.',
	abgelaufen: 'Dieser Link ist abgelaufen. Um einen neuen bitten.',
	unbekannt: 'Diesen Link gibt es nicht mehr. Vielleicht wurde inzwischen ein neuer erzeugt.'
};

export async function passwort_link_lesen(token: string): Promise<{
	stand: LinkStand;
	person?: { anzeigename: string; benutzername: string };
	von?: string | null;
	bis?: Date;
}> {
	if (!MUSTER.test(token)) return { stand: 'unbekannt' };
	const [l] = await db
		.select({
			link: passwortLink,
			anzeigename: benutzer.anzeigename,
			benutzername: benutzer.benutzername,
			lokal: benutzer.passwortHash,
			entfernt: benutzer.entferntAm,
			von: sql<string | null>`(select anzeigename from benutzer v where v.id = ${passwortLink.angelegtVon})`,
			aussteller_weg: AUSSTELLER_WEG
		})
		.from(passwortLink)
		.innerJoin(benutzer, eq(passwortLink.benutzerId, benutzer.id))
		.where(eq(passwortLink.tokenHash, hash(token)))
		.limit(1);
	// Ein Link meldet danach an: Sind lokale Konten inzwischen aus, gilt er nicht mehr.
	if (!l || l.entfernt || l.aussteller_weg || !l.lokal || !anmeldung_konfig().lokal) return { stand: 'unbekannt' };
	if (l.link.eingeloestAm) return { stand: 'benutzt' };
	if (l.link.laeuftAbAm.getTime() <= Date.now()) return { stand: 'abgelaufen' };
	return {
		stand: 'gueltig',
		person: { anzeigename: l.anzeigename, benutzername: l.benutzername },
		von: l.von,
		bis: l.link.laeuftAbAm
	};
}

/**
 * Setzt das neue Passwort und löst den Link ein, in einem Schritt. Alle
 * Sitzungen der Person enden (wer das Passwort vergessen hat, weiß nicht,
 * wer es sonst noch kennt); die Seite meldet sie danach auf diesem Gerät
 * neu an. Wirft `PersonFehler`, wenn der Link nicht (mehr) gilt.
 */
export async function passwort_neu_setzen(token: string, passwort: string, endpunkt = ''): Promise<Benutzer> {
	if (!MUSTER.test(token) || !anmeldung_konfig().lokal) throw new PersonFehler(LINK_TEXTE.unbekannt, 404);
	const mangel = passwort_mangel(passwort);
	if (mangel) throw new PersonFehler(mangel);
	// Vor dem Rechnen: Sonst hielten erfundene Links den Server beschäftigt.
	const { stand } = await passwort_link_lesen(token);
	if (stand !== 'gueltig') throw new PersonFehler(LINK_TEXTE[stand], stand === 'unbekannt' ? 404 : 400);
	const neu = await passwort_hashen(passwort);

	const b = await db.transaction(async (tx) => {
		const [l] = await tx
			.update(passwortLink)
			.set({ eingeloestAm: new Date() })
			.where(
				and(
					eq(passwortLink.tokenHash, hash(token)),
					isNull(passwortLink.eingeloestAm),
					gt(passwortLink.laeuftAbAm, sql`now()`),
					sql`not ${AUSSTELLER_WEG}`
				)
			)
			.returning({ benutzerId: passwortLink.benutzerId });
		if (!l) return null;
		const [p] = await tx
			.update(benutzer)
			.set({ passwortHash: neu })
			.where(and(eq(benutzer.id, l.benutzerId), isNull(benutzer.entferntAm), isNotNull(benutzer.passwortHash)))
			.returning();
		// Inzwischen entfernt: Den Link nicht verbrauchen, alles zurück.
		if (!p) throw new PersonFehler(LINK_TEXTE.unbekannt, 404);
		await tx.delete(sitzung).where(eq(sitzung.benutzerId, p.id));
		await tx.delete(pushAnmeldung).where(and(eq(pushAnmeldung.benutzerId, p.id), ne(pushAnmeldung.endpunkt, endpunkt)));
		return p;
	});
	if (!b) throw new PersonFehler((await passwort_link_lesen(token)).stand === 'benutzt' ? LINK_TEXTE.benutzt : LINK_TEXTE.abgelaufen);
	// Wer mit dem alten Passwort hereinkam, hört nicht weiter zu.
	alle_stroeme_schliessen();
	// Wer sich vorher ausgesperrt hat, soll nicht noch warten müssen.
	bremse_freigeben(b.benutzername);
	console.log(`[personen] ${b.benutzername} hat das Passwort über einen Link neu gesetzt.`);
	return b;
}
