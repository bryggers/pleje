/**
 * Schlüssel für `/api/v1/` und `/metrics` (docs/api.md), Muster aus Styr. Im
 * Klartext erscheint einer genau einmal, beim Anlegen; gespeichert ist der
 * SHA-256 (bei 192 Bit Zufall genügt das). Eine Seite öffnet ein Schlüssel nie
 * (hooks.server.ts).
 */
import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, inArray, isNull, lt, ne, or, sql, type SQL } from 'drizzle-orm';
import { vergessen } from './abruf';
import { db } from './db';
import { apiSchluessel, benutzer, zugang } from './db/schema';
import { alle_stroeme_schliessen, geaendert, stroeme_schliessen } from './ereignisse';
import { EingabeFehler } from './fehler';
import { KLOPFEN_MS } from '#lib/nachbar';
import { PRIVAT, type Freigaben } from '#lib/ha_freigaben';
import { ist_uuid } from '#lib/uuid';

export const BEREICHE = ['haushalt', 'lesen'] as const;
export type SchluesselBereich = (typeof BEREICHE)[number];
export const ist_bereich = (w: unknown): w is SchluesselBereich => w === 'haushalt' || w === 'lesen';
/** Dazu der vom Anklopfen (klopfen.ts): Er taugt nur dazu, sich zu verbinden (hooks.server.ts), und endet nach fünf Minuten. */
type Bereich = SchluesselBereich | 'klopfen';

const MUSTER = /^pleje_[A-Za-z0-9_-]{32}$/;
/** Mehr braucht kein Haushalt; schützt vor einem Skript, das endlos welche anlegt. */
export const HOECHSTENS = 20;

const hash = (klartext: string) => createHash('sha256').update(klartext).digest('hex');

/** Die Datenbank selbst oder eine Transaktion darin. */
export type Tx = Pick<typeof db, 'select' | 'selectDistinct' | 'insert' | 'update' | 'delete' | 'execute' | '$count'>;

/** Nummer der Advisory-Sperre um den Verbund ("verb"). */
const VERBUND = 0x76657262;

/**
 * Eine Verbindung (`zugang`) und die Schlüssel dazu ändern sich nur zusammen
 * und nacheinander. Sonst übersieht „Trennen“ eine App, die sich im selben
 * Moment anmeldet, und sie behält einen Schlüssel zu einer Verbindung, die es
 * nicht gibt. Die Sperre kommt in der Transaktion zuerst, und bis zu deren Ende
 * fragt niemand die andere App: Sonst wartet einer auf den anderen.
 */
export const verbund_sperren = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(${VERBUND})`);

export async function schluessel_anlegen(
	o: {
		name: string;
		bereich?: Bereich;
		haFreigaben?: Freigaben;
		von?: string | null;
		fuer?: 'styr' | 'vink' | null;
		/** Kennung des Schlüssels, über den dieser hier eingetauscht wurde. */
		ueber?: string | null;
	},
	tx: Tx = db
) {
	const name = o.name.replace(/\s+/g, ' ').trim();
	if (!name || name.length > 60) throw new EingabeFehler('Bitte einen Namen mit höchstens 60\u00a0Zeichen angeben.');
	if (!o.fuer && (await tx.$count(apiSchluessel)) >= HOECHSTENS) {
		throw new EingabeFehler(`Mehr als ${HOECHSTENS} Schlüssel gehen nicht. Bitte erst einen widerrufen.`);
	}
	const klartext = `pleje_${randomBytes(24).toString('base64url')}`;
	const [z] = await tx
		.insert(apiSchluessel)
		.values({
			name,
			hash: hash(klartext),
			anfang: klartext.slice(0, 10),
			bereich: o.bereich ?? 'haushalt',
			haFreigaben: o.haFreigaben,
			angelegtVon: o.von ?? null,
			fuer: o.fuer ?? null,
			ueberId: o.ueber ?? null,
			// `now()` ist der Beginn der Transaktion: Nach Warten auf die Sperre sähe der Schlüssel älter aus als einer von vorhin.
			angelegtAm: sql`clock_timestamp()`
		})
		.returning({ id: apiSchluessel.id });
	return { id: z.id, klartext };
}

export async function schluessel_liste() {
	return db
		.select({
			id: apiSchluessel.id,
			name: apiSchluessel.name,
			anfang: apiSchluessel.anfang,
			bereich: apiSchluessel.bereich,
			haFreigaben: apiSchluessel.haFreigaben,
			verbindetHa: sql<boolean>`exists (select 1 from ${zugang} where ${zugang.dienst} = 'ha' and ${zugang.ueberId} = ${apiSchluessel.id})`,
			fuer: apiSchluessel.fuer,
			ueberId: apiSchluessel.ueberId,
			vonId: apiSchluessel.angelegtVon,
			von: benutzer.anzeigename,
			angelegtAm: apiSchluessel.angelegtAm,
			zuletztBenutztAm: apiSchluessel.zuletztBenutztAm
		})
		.from(apiSchluessel)
		.leftJoin(benutzer, eq(apiSchluessel.angelegtVon, benutzer.id))
		.where(ne(apiSchluessel.bereich, 'klopfen'))
		.orderBy(desc(apiSchluessel.angelegtAm));
}

const PARTNER = ['styr', 'vink'] as const;

/**
 * Löscht Schlüssel samt denen, die darüber entstanden sind (die nimmt die
 * Datenbank mit). Kam eine andere App damit herein, kennt sie Pleje danach
 * nicht mehr. Von selbst meldet sich Pleje dort auch nicht wieder an: Wer
 * widerruft, traut dem Schlüssel nicht, und mit ihm ließ sich auch
 * bestimmen, wohin die Verbindung zeigt. Der Aufrufer hält `verbund_sperren()`.
 */
export async function schluessel_loeschen(welche: SQL | undefined, tx: Tx): Promise<{ id: string; name: string }[]> {
	const weg = await tx.select({ id: apiSchluessel.id, name: apiSchluessel.name }).from(apiSchluessel).where(welche);
	if (!weg.length) return [];
	const ids = weg.map((s) => s.id);
	const apps = await tx
		.selectDistinct({ fuer: apiSchluessel.fuer })
		.from(apiSchluessel)
		.where(or(inArray(apiSchluessel.id, ids), inArray(apiSchluessel.ueberId, ids)));
	const dienste = PARTNER.filter((p) => apps.some((a) => a.fuer === p));
	await verbindungen_kappen(or(inArray(zugang.ueberId, ids), dienste.length ? inArray(zugang.dienst, dienste) : undefined), tx);
	// Den vermittelten Token mit widerrufen. Sonst bliebe er ohne Herkunft als manueller Zugang stehen.
	await tx.update(zugang)
		.set({ url: null, schluessel: null, link: null, instanzId: null, gegenseitig: false, angelegtVon: null, geaendertAm: new Date() })
		.where(and(eq(zugang.dienst, 'ha'), inArray(zugang.ueberId, ids)));
	await tx.delete(apiSchluessel).where(inArray(apiSchluessel.id, ids));
	return weg;
}

/** Diese Apps kommen nicht mehr herein, bis jemand sie ausdrücklich neu verbindet. */
export const verbindungen_kappen = (welche: SQL | undefined, tx: Tx) =>
	tx.update(zugang).set({ gegenseitig: false, nachholen: false }).where(and(inArray(zugang.dienst, [...PARTNER]), welche));

export async function schluessel_widerrufen(id: string): Promise<boolean> {
	if (!ist_uuid(id)) return false;
	const weg = await db.transaction(async (tx) => {
		await verbund_sperren(tx);
		return schluessel_loeschen(eq(apiSchluessel.id, id), tx);
	});
	if (!weg.length) return false;
	vergessen('ha:');
	alle_stroeme_schliessen();
	geaendert('verbund');
	return true;
}

/*
 * Schlüssel, die der Verbund einer App ausgestellt hat (`fuer`). Kurz kann es
 * mehrere geben: Pleje meldet sich an und gibt einen mit, und im selben
 * Moment holt sich die andere App selbst einen. Welchen sie behält,
 * entscheidet sie, und Pleje erfährt es erst, wenn sie ihn benutzt. Deshalb
 * endet hier nie einer, den sie noch halten könnte:
 *
 * - Hat Pleje sich dort neu angemeldet, enden die älteren (`aeltere_loeschen`).
 * - Benutzt die App einen, enden die, die davor kamen und nicht von eben sind.
 * - Was seit einem Tag stumm ist, während ein anderer benutzt wird, endet
 *   beim täglichen Aufräumen.
 */
const eben = sql`now() - interval '2 minutes'`;

async function verbund_weg(welche: SQL | undefined) {
	if (await weg(welche, db)) alle_stroeme_schliessen();
}
const weg = async (welche: SQL | undefined, tx: Tx) => (await tx.delete(apiSchluessel).where(welche).returning({ id: apiSchluessel.id })).length;

/*
 * Die beiden hier laufen in einer Transaktion und geben zurück, wie viele es
 * waren. Die offenen Ströme schließt der Aufrufer danach: Vorher gälte der
 * Schlüssel beim Wiederkommen noch.
 */
/** Beim Trennen und wenn eine andere Installation an ihre Stelle tritt: alle, die diese App hat, bis auf `ausser`. */
export const schluessel_fuer_loeschen = (fuer: 'styr' | 'vink', tx: Tx, ausser?: string) => weg(and(eq(apiSchluessel.fuer, fuer), ausser ? ne(apiSchluessel.id, ausser) : undefined), tx);

/** Die App hat `id` angenommen: Was davor kam, hält sie nicht mehr. */
export const aeltere_loeschen = (fuer: 'styr' | 'vink', id: string, tx: Tx) =>
	weg(and(eq(apiSchluessel.fuer, fuer), sql`${apiSchluessel.angelegtAm} < (select s.angelegt_am from api_schluessel s where s.id = ${id})`), tx);

/** Täglich (verbund.ts): liegen gebliebene Schlüssel, die neben einem benutzten seit einem Tag stumm sind. */
export const verbund_schluessel_aufraeumen = () =>
	verbund_weg(
		and(
			inArray(apiSchluessel.fuer, [...PARTNER]),
			sql`coalesce(${apiSchluessel.zuletztBenutztAm}, ${apiSchluessel.angelegtAm}) < (select max(s.zuletzt_benutzt_am) from api_schluessel s where s.fuer = ${apiSchluessel.fuer}) - interval '1 day'`
		)
	);

/** Eben ausgestellt, aber nie angekommen: ohne Folgen wieder weg. */
export const schluessel_verwerfen = (id: string, tx: Tx = db) => tx.delete(apiSchluessel).where(eq(apiSchluessel.id, id));

/** Beim Start: Was von einem Anklopfen übrig ist. Wer klopfte, weiß davon nichts mehr (klopfen.ts). */
export const klopfschluessel_loeschen = () => db.delete(apiSchluessel).where(eq(apiSchluessel.bereich, 'klopfen'));

export const schluessel_da = async (id: string, tx: Tx) => (await tx.$count(apiSchluessel, eq(apiSchluessel.id, id))) > 0;

export type Treffer = {
	id: string;
	name: string;
	bereich: Bereich;
	haFreigaben?: Freigaben;
	/** Gehört dieser App im Verbund; dort darf er nur ihre eigene Verbindung ändern. */
	fuer: string | null;
	/** Über welchen Schlüssel er eingetauscht wurde und wer ihn angelegt hat. */
	ueber: string | null;
	von: string | null;
};

/**
 * Gilt der Schlüssel? Vermerkt höchstens einmal je Minute, wann er zuletzt
 * benutzt wurde. `probe`: Die andere App fragt nur nach, ob er gilt, bevor
 * sie ihn speichert; das heißt noch nicht, dass sie ihn behält.
 */
export async function schluessel_aufloesen(klartext: string, { probe = false } = {}): Promise<Treffer | null> {
	if (!MUSTER.test(klartext)) return null;
	const [z] = await db
		.select({ s: apiSchluessel, entfernt: benutzer.entferntAm })
		.from(apiSchluessel)
		.leftJoin(benutzer, eq(apiSchluessel.angelegtVon, benutzer.id))
		.where(eq(apiSchluessel.hash, hash(klartext)));
	// Entstand er genau, während die Person entfernt wurde, ist er noch da und gilt trotzdem nicht.
	if (!z || z.entfernt) return null;
	const { s } = z;
	// Der Supervisor legt den App-Schlüssel direkt in der Datenbank an.
	const haFreigaben = s.haFreigaben ?? (!s.fuer && ['Home Assistant', 'Home Assistant (App)'].includes(s.name) ? PRIVAT : undefined);
	const treffer = { ...(haFreigaben && { haFreigaben }), id: s.id, name: s.name, fuer: s.fuer, ueber: s.ueberId, von: s.angelegtVon };
	if (s.bereich === 'klopfen') return Date.now() - s.angelegtAm.getTime() < KLOPFEN_MS ? { ...treffer, bereich: 'klopfen' } : null;
	if (Date.now() - (s.zuletztBenutztAm?.getTime() ?? 0) > 60_000) {
		await db.update(apiSchluessel).set({ zuletztBenutztAm: new Date() }).where(eq(apiSchluessel.id, s.id));
		if (s.fuer && !probe) await verbund_weg(and(eq(apiSchluessel.fuer, s.fuer), lt(apiSchluessel.angelegtAm, s.angelegtAm), sql`${apiSchluessel.angelegtAm} < ${eben}`));
	}
	return { ...treffer, bereich: ist_bereich(s.bereich) ? s.bereich : 'lesen' };
}

/** Eine Person in Pleje ändert nur den ausgewählten Zugang. Laufende Ereignisabos lesen die Rechte beim Wiederverbinden neu. */
export async function ha_freigaben_setzen(id: string, aendern: boolean, daten: Freigaben) {
	if (!ist_uuid(id)) return false;
	const [z] = await db.update(apiSchluessel)
		.set({ haFreigaben: daten, bereich: aendern ? 'haushalt' : 'lesen' })
		.where(and(eq(apiSchluessel.id, id), isNull(apiSchluessel.fuer), inArray(apiSchluessel.bereich, [...BEREICHE])))
		.returning({ id: apiSchluessel.id });
	if (!z) return false;
	stroeme_schliessen(id);
	return true;
}
