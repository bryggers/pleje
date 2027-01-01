/**
 * Verbindungen zu Home Assistant, Styr und Vink. Alle laufen gleich: Adresse und
 * Schlüssel stehen in den Einstellungen (Tabelle `zugang`), sonst gelten die
 * Werte aus der Umgebung. „Verbinden“ prüft und sichert nur bei Erfolg, der
 * Schlüssel kommt nie zurück in den Browser. Dass sich danach auch die
 * Gegenseite meldet, regelt verbund.ts.
 */
import { and, eq } from 'drizzle-orm';
import { schluessel_fuer_loeschen, verbund_sperren, type Tx } from './api_schluessel';
import { db } from './db';
import { zugang as tabelle } from './db/schema';
import { gut_gemerkt, vergessen } from './abruf';
import { alle_stroeme_schliessen, geaendert } from './ereignisse';
import { EingabeFehler } from './fehler';
import { kurz_lesen } from './kurz';
import { keine_antwort } from './woran';
import { grund } from './log';
import { adresse_glatt, host_glatt, ist_seitenleiste, link_glatt, type Dienst, type Stand } from '#lib/zugang';

export type Zugang = { url: string; schluessel: string };
/** Wer eine Verbindung einrichtet: eine Person, ein Schlüssel oder (beim Start aus der Umgebung) niemand. */
export type Herkunft = { von?: string | null; ueber?: string | null };
export type Werte = { url: string | null; schluessel: string | null; link?: string | null; instanzId?: string | null; gegenseitig?: boolean; geliehen?: boolean };
export type Verbunden = Extract<Stand, { stand: 'verbunden' }>;

type Wohin = { url: string | null; instanzId?: string | null };
/** Nach der Kennung, und wo eine fehlt, nach der Adresse. Ohne Adresse war niemand eingetragen. */
export const andere_instanz = (davor: Wohin | undefined, neu: Wohin) => Boolean(davor?.url) && (davor!.instanzId && neu.instanzId ? davor!.instanzId !== neu.instanzId : davor!.url !== neu.url);

/** Geprüft, bevor `fetch` es tut: Dessen Fehlermeldung nennt den ganzen Schlüssel, und die stünde im Log. */
export function kopf(z: Zugang) {
	if (!/^[\x21-\x7e]+$/.test(z.schluessel)) throw new Error('Der Schlüssel enthält Zeichen, die nicht hineingehören.');
	return { Authorization: `Bearer ${z.schluessel}`, 'Content-Type': 'application/json' };
}

export function verbindung(v: {
	dienst: Dienst;
	/** „Home Assistant“, „Styr“. */
	name: string;
	/** „den Token“, „den Schlüssel“. */
	schluessel: string;
	beispiel: string;
	umgebung: () => { url?: string; schluessel?: string };
	/** Kommt der Zugang von selbst (als App in Home Assistant)? Dann gibt es nichts einzutragen. */
	fest?: () => boolean;
	/** Hier fragt „Verbinden“ nach. */
	pfad: string;
	deuten: (status: number, daten: unknown) => Stand;
}) {
	const zeile = async (tx: Tx = db) => (await tx.select().from(tabelle).where(eq(tabelle.dienst, v.dienst)))[0];

	/** Aus den Einstellungen, sonst aus der Umgebung; null = nicht angebunden. */
	async function lesen(tx: Tx = db): Promise<Zugang | null> {
		const { url, schluessel } = (await zeile(tx)) ?? v.umgebung();
		return url && schluessel ? { url, schluessel } : null;
	}

	async function noetig(): Promise<Zugang> {
		const z = await lesen();
		if (!z) throw new Error(`${v.name} ist nicht angebunden.`);
		return z;
	}

	/** Umleitungen folgt es nicht, der Schlüssel bleibt beim Ziel. */
	async function pruefen(z: Zugang): Promise<Stand> {
		try {
			const r = await fetch(`${z.url}${v.pfad}`, { headers: kopf(z), redirect: 'manual', signal: AbortSignal.timeout(5000) });
			return v.deuten(r.status, await kurz_lesen(r).catch(() => null));
		} catch (e) {
			console.warn(`Pleje: ${v.name} nicht erreichbar:`, grund(e));
			return { stand: 'fehler', fehler: keine_antwort(e) };
		}
	}

	/** Für die Einstellungen: Adresse und Stand, nie der Schlüssel. */
	async function stand(): Promise<Stand & { url: string | null; gegenseitig: boolean; fest: boolean }> {
		const [z, gesichert] = [await lesen(), await zeile()];
		if (!z) return { stand: 'aus', url: null, gegenseitig: false, fest: false };
		const s = await gut_gemerkt(`${v.dienst}:stand`, () => pruefen(z), (s) => s.stand === 'verbunden');
		return { ...s, url: z.url, gegenseitig: gesichert?.gegenseitig ?? false, fest: !gesichert && (v.fest?.() ?? false) };
	}

	function server_adresse(roh: string): string {
		const url = v.dienst === 'ha' ? host_glatt(roh) : adresse_glatt(roh);
		if (url) return url;
		if (ist_seitenleiste(roh)) {
			throw new EingabeFehler(`Das ist ein Link aus der Seitenleiste von Home Assistant. Bitte die direkte Serveradresse von ${v.name} eingeben.`);
		}
		throw new EingabeFehler(`Bitte die Adresse von ${v.name} angeben, etwa ${v.beispiel}.`);
	}

	/** Prüft Adresse und Schlüssel; wirft mit dem Grund, wenn sie nicht passen. */
	async function pruefen_noetig(roh: Zugang): Promise<{ zugang: Zugang; info: Verbunden }> {
		const url = server_adresse(roh.url);
		// Ein Kopfzeilenwert: ohne Umbrüche und Sonderzeichen.
		if (!/^[\x21-\x7e]{1,1000}$/.test(roh.schluessel)) throw new EingabeFehler('Darin stehen Zeichen, die nicht hineingehören. Bitte noch einmal kopieren.');
		const zugang = { url, schluessel: roh.schluessel };
		const r = await pruefen(zugang);
		if (r.stand !== 'verbunden') throw new EingabeFehler(r.stand === 'fehler' ? r.fehler : 'Das ging nicht.', 422);
		return { zugang, info: r };
	}

	const felder = (werte: Werte) => ({ instanzId: null, gegenseitig: false, geliehen: false, nachholen: true, ...werte, link: link_glatt(werte.link), geaendertAm: new Date() });
	/** Nach jedem Schreiben. Wer eine Transaktion mitgibt, ruft es selbst, wenn sie durch ist. */
	function geschrieben() {
		vergessen(`${v.dienst}:`);
		geaendert('verbund');
	}

	async function sichern(werte: Werte, { von = null, ueber = null }: Herkunft = {}, tx?: Tx) {
		const neu = { ...felder(werte), angelegtVon: von, ueberId: ueber };
		await (tx ?? db).insert(tabelle).values({ dienst: v.dienst, ...neu }).onConflictDoUpdate({ target: tabelle.dienst, set: neu });
		if (!tx) geschrieben();
	}

	/**
	 * Wie `sichern()`, aber nur, wenn noch dasselbe drinsteht wie vorher:
	 * Während eine Anfrage unterwegs war, kann die andere App sich selbst
	 * gemeldet oder jemand getrennt haben. Ohne `herkunft` bleibt die alte.
	 */
	async function ersetzen(alt: Zugang, werte: Werte, herkunft?: Herkunft, tx?: Tx): Promise<boolean> {
		const neu = { ...felder(werte), ...(herkunft ? { angelegtVon: herkunft.von ?? null, ueberId: herkunft.ueber ?? null } : {}) };
		const da = await (tx ?? db)
			.update(tabelle)
			.set(neu)
			.where(and(eq(tabelle.dienst, v.dienst), eq(tabelle.url, alt.url), eq(tabelle.schluessel, alt.schluessel)))
			.returning({ dienst: tabelle.dienst });
		// Aus der Umgebung verbunden: Es gibt noch keine Zeile.
		const ok = da.length > 0 || (await (tx ?? db).insert(tabelle).values({ dienst: v.dienst, ...neu }).onConflictDoNothing().returning({ dienst: tabelle.dienst })).length > 0;
		if (ok && !tx) geschrieben();
		return ok;
	}

	/** Es ging nicht: Steht `z` noch da, kommt zurück, was davor dastand (`zeile()`), auch wenn das nichts war. */
	async function zurueckstellen(z: Zugang, davor: typeof tabelle.$inferSelect | undefined, tx: Tx) {
		const noch_da = and(eq(tabelle.dienst, v.dienst), eq(tabelle.url, z.url), eq(tabelle.schluessel, z.schluessel));
		await (davor ? tx.update(tabelle).set(davor).where(noch_da) : tx.delete(tabelle).where(noch_da));
	}

	/** Die Adresse ist noch dieselbe, und die andere App kennt Pleje jetzt. */
	async function kennt_uns(url: string, tx: Tx): Promise<boolean> {
		const da = await tx
			.update(tabelle)
			.set({ gegenseitig: true, nachholen: true })
			.where(and(eq(tabelle.dienst, v.dienst), eq(tabelle.url, url)))
			.returning({ dienst: tabelle.dienst });
		return da.length > 0;
	}

	/**
	 * Aus dem Blatt: Ohne neuen Schlüssel gilt der alte weiter, aber nur für
	 * dieselbe Adresse. Sonst bekäme ein vertippter oder fremder Server ihn
	 * zu sehen.
	 */
	async function verbinden(eingabe: { url: string | null; schluessel: string | null }, herkunft: Herkunft = {}): Promise<{ url: string; info: Verbunden }> {
		const url = server_adresse(eingabe.url ?? '');
		const bisher = await zeile();
		const alt = bisher ?? v.umgebung();
		const schluessel = eingabe.schluessel ?? (alt.url === url ? alt.schluessel : null);
		if (!schluessel) throw new EingabeFehler(alt.url && alt.schluessel ? `Für eine neue Adresse bitte auch ${v.schluessel} eingeben.` : `Bitte ${v.schluessel} aus ${v.name} eingeben.`);
		const { info } = await pruefen_noetig({ url, schluessel });
		const werte = { url, schluessel, link: info.link, instanzId: info.instanz_id };
		// Der alte Schlüssel: nur, wenn er noch der aktuelle ist. Vielleicht hat die andere App inzwischen einen neuen gebracht.
		if (eingabe.schluessel) {
			// Tritt ein anderes Styr oder Vink an die Stelle des bisherigen, gilt nicht mehr, was Pleje dem gegeben hat. Sonst läse es weiter mit.
			const beendet = await db.transaction(async (tx) => {
				await verbund_sperren(tx);
				const davor = await zeile(tx);
				await sichern(werte, herkunft, tx);
				return v.dienst !== 'ha' && andere_instanz(davor, werte) ? schluessel_fuer_loeschen(v.dienst, tx) : 0;
			});
			geschrieben();
			if (beendet) alle_stroeme_schliessen();
		} else {
			// Bei einer unterbrochenen HA-Vermittlung steht noch deren geliehener Schlüssel da.
			// Erst der erfolgreiche Austausch hebt die Leihe auf. Ihre Herkunft bleibt erhalten.
			const geliehen = bisher?.geliehen ?? false;
			// Auch ein Lesekonto der Integration bleibt beim Prüfen desselben Tokens ein Lesekonto.
			const behalten = geliehen || (v.dienst === 'ha' && bisher?.ueberId);
			const ok = await ersetzen({ url, schluessel }, { ...werte, geliehen }, behalten ? undefined : herkunft);
			// Hat sich dieselbe App inzwischen selbst gemeldet, ist sie verbunden, und ihr neuer Schlüssel gilt.
			const da = ok ? null : await zeile();
			if (!ok && (da?.url !== url || andere_instanz(da, werte))) throw new EingabeFehler(`Die Verbindung zu ${v.name} wurde inzwischen geändert. Bitte noch einmal prüfen.`, 409);
		}
		return { url, info };
	}

	/** Gibt zurück, was dastand, gesperrt gelesen: Vorher nachzusehen genügt nicht, dazwischen kann sich die andere App gemeldet haben. */
	async function trennen(tx: Tx): Promise<Zugang | null> {
		await tx.select({ dienst: tabelle.dienst }).from(tabelle).where(eq(tabelle.dienst, v.dienst)).for('update');
		const alt = await lesen(tx);
		await sichern({ url: null, schluessel: null }, {}, tx);
		return alt;
	}

	return { name: v.name, lesen, zeile, noetig, stand, pruefen, pruefen_noetig, sichern, ersetzen, zurueckstellen, kennt_uns, geschrieben, verbinden, trennen, bereit: async () => (await lesen()) !== null };
}
