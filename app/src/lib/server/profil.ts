/** Was jede Person an sich selbst ändert (Einstellungen › Passwort), bei einem lokalen Konto. */
import { and, eq, ne } from 'drizzle-orm';
import { sitzungs_hash } from './auth';
import { db } from './db';
import { benutzer, passwortLink, pushAnmeldung, sitzung, type Benutzer } from './db/schema';
import { alle_stroeme_schliessen } from './ereignisse';
import { EingabeFehler } from './fehler';
import { eigenes_passwort_pruefen, passwort_hashen, passwort_mangel, wartezeit_text } from './passwort';

/**
 * Passwort ändern: nur mit dem alten. Alle anderen Sitzungen dieser Person
 * enden, und ein offener Link zum neuen Passwort gilt nicht mehr. Ihre anderen
 * Geräte bekommen auch keine Mitteilungen mehr: Die hängen nicht an der
 * Sitzung, und wer das Passwort ändert, weil es jemand kennt, wirft ihn damit
 * ganz hinaus. `endpunkt` ist dieses Gerät, es bleibt dabei.
 */
export async function passwort_aendern(b: Benutzer, alt: string, neu: string, eigene_sitzung: string | undefined, endpunkt = '') {
	const [frisch] = await db.select({ hash: benutzer.passwortHash }).from(benutzer).where(eq(benutzer.id, b.id));
	if (!frisch?.hash) throw new EingabeFehler('Dieses Konto meldet sich nicht mit Passwort an.');
	const r = await eigenes_passwort_pruefen(b.benutzername, alt, frisch.hash);
	if (!r.ok) {
		throw new EingabeFehler(r.warten_ms > 0 ? `Zu viele Fehlversuche. Bitte in ${wartezeit_text(r.warten_ms)} erneut versuchen.` : 'Das bisherige Passwort stimmt nicht.');
	}
	const mangel = passwort_mangel(neu);
	if (mangel) throw new EingabeFehler(mangel);
	const passwortHash = await passwort_hashen(neu);
	const weg = await db.transaction(async (tx) => {
		await tx.update(benutzer).set({ passwortHash }).where(eq(benutzer.id, b.id));
		await tx.delete(passwortLink).where(eq(passwortLink.benutzerId, b.id));
		await tx.delete(pushAnmeldung).where(and(eq(pushAnmeldung.benutzerId, b.id), ne(pushAnmeldung.endpunkt, endpunkt)));
		return tx
			.delete(sitzung)
			.where(and(eq(sitzung.benutzerId, b.id), eigene_sitzung ? ne(sitzung.id, sitzungs_hash(eigene_sitzung)) : undefined))
			.returning({ id: sitzung.id });
	});
	if (weg.length) alle_stroeme_schliessen();
	return weg.length;
}
