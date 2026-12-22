/**
 * Verbrauchsmaterial: Bestand, Bestellungen und die Aktionen der Seite
 * „Material“ (routes/material). Die Regeln stehen in lib/material.ts.
 */
import { and, asc, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { db } from './db';
import { aufgabe, bestellung, erledigt, material, type Aufgabe } from './db/schema';
import { text_feld, zahl_feld } from './formular';
import { EingabeFehler, als_aktion } from './fehler';
import { geaendert } from './ereignisse';
import { heute } from '#lib/faellig';
import { fehlmenge, gleicher_name, name_glatt } from '#lib/material';

type Zugriff = Pick<typeof db, 'select' | 'insert' | 'update' | 'delete'>;

export const HOECHSTENS = 999;

export const material_lesen = () =>
	db.select({ id: material.id, name: material.name, bestand: material.bestand }).from(material).orderBy(asc(material.name));

export const offene_bestellungen = () =>
	db
		.select({ id: bestellung.id, material_id: bestellung.materialId, menge: bestellung.menge, bestellt_am: bestellung.bestelltAm })
		.from(bestellung)
		.where(isNull(bestellung.angekommenAm))
		.orderBy(asc(bestellung.bestelltAm), asc(bestellung.id));

/** Material zu einem Namen, neu angelegt mit ungezähltem Bestand. */
export async function material_finden(name: string): Promise<number> {
	const da = (await material_lesen()).find((m) => gleicher_name(m.name, name));
	if (da) return da.id;
	const [neu] = await db.insert(material).values({ name: name_glatt(name) }).returning({ id: material.id });
	return neu.id;
}

const dazu = (id: number, menge: number, tx: Zugriff) =>
	tx.update(material).set({ bestand: sql`greatest(0, coalesce(${material.bestand}, 0) + ${menge}::int)` }).where(eq(material.id, id));

/**
 * Nach dem Erledigen: Das Material vom Bestand abziehen. Eine Kauf-Aufgabe
 * verbraucht nichts, ihr Erledigen heißt „bestellt“. Klappt es nicht,
 * bleibt die Aufgabe erledigt und der Text sagt warum.
 */
export async function material_verbuchen(a: Aufgabe, erledigt_id: number, benutzer_id: string | null): Promise<string | null> {
	const [q] =
		a.materialId === null && a.art === 'vorlauf' && a.bezugAufgabeId
			? await db.select().from(aufgabe).where(eq(aufgabe.id, a.bezugAufgabeId))
			: [a];
	if (!q?.materialId) return null;
	const [m] = await db.select().from(material).where(eq(material.id, q.materialId));
	if (!m) return null;
	const menge = q.materialMenge ?? 1;

	if (a.art === 'vorlauf') {
		const unterwegs = (await offene_bestellungen()).filter((b) => b.material_id === m.id).reduce((s, b) => s + b.menge, 0);
		const n = fehlmenge({ id: m.id, name: m.name, menge, bestand: m.bestand, unterwegs });
		if (!n) return null;
		await db.insert(bestellung).values({ materialId: m.id, menge: n, bestelltAm: heute(), erledigtId: erledigt_id, benutzerId: benutzer_id });
		return `${n} × ${m.name} als bestellt eingetragen.`;
	}

	if (m.bestand === null) return `Bestand von „${m.name}“ ist nicht gezählt, nichts abgezogen.`;
	return await db.transaction(async (tx) => {
		const [ab] = await tx
			.update(material)
			.set({ bestand: sql`${material.bestand} - ${menge}::int` })
			.where(and(eq(material.id, m.id), sql`${material.bestand} >= ${menge}::int`))
			.returning({ bestand: material.bestand });
		if (!ab) return `Zu wenig „${m.name}“ da, nichts abgezogen.`;
		await tx.update(erledigt).set({ materialId: m.id, materialMenge: menge }).where(eq(erledigt.id, erledigt_id));
		return `${menge} × ${m.name} abgezogen, noch ${ab.bestand} da.`;
	});
}

/** Vor dem Löschen eines Erledigten: Material zurück, daraus Bestelltes weg. */
export async function material_zurueck(e: { id: number; materialId: number | null; materialMenge: number | null }, tx: Zugriff) {
	// Inzwischen „nicht gezählt“: Dabei bleibt es, aus der einen zurückgegebenen Packung wird kein Bestand.
	if (e.materialId && e.materialMenge) {
		await tx
			.update(material)
			.set({ bestand: sql`${material.bestand} + ${e.materialMenge}::int` })
			.where(and(eq(material.id, e.materialId), isNotNull(material.bestand)));
	}
	await tx.delete(bestellung).where(and(eq(bestellung.erledigtId, e.id), isNull(bestellung.angekommenAm)));
}

/* --- Regeln ---------------------------------------------------------------- */

const WEG = 'Dieses Material gibt es nicht mehr.';

export async function bestellen(material_id: number | null, menge: number | null, benutzer_id: string | null): Promise<number> {
	if (!menge || menge > HOECHSTENS) throw new EingabeFehler('Wie viel hast du bestellt?');
	const [m] = material_id === null ? [] : await db.select().from(material).where(eq(material.id, material_id));
	if (!m) throw new EingabeFehler(WEG, 404);
	const [b] = await db
		.insert(bestellung)
		.values({ materialId: m.id, menge, bestelltAm: heute(), benutzerId: benutzer_id })
		.returning({ id: bestellung.id });
	geaendert('material', 'pflege');
	return b.id;
}

/** Angekommen: einmal, auch wenn zwei Geräte gleichzeitig tippen. */
export async function angekommen(id: number | null) {
	if (id === null) throw new EingabeFehler('Welche Bestellung?');
	const ok = await db.transaction(async (tx) => {
		const [b] = await tx
			.update(bestellung)
			.set({ angekommenAm: heute() })
			.where(and(eq(bestellung.id, id), isNull(bestellung.angekommenAm)))
			.returning();
		if (b) await dazu(b.materialId, b.menge, tx);
		return !!b;
	});
	if (!ok) {
		const [da] = await db.select({ id: bestellung.id }).from(bestellung).where(eq(bestellung.id, id));
		throw da ? new EingabeFehler('Das ist schon eingetragen.', 409) : new EingabeFehler('Diese Bestellung gibt es nicht mehr.', 404);
	}
	geaendert('material', 'pflege');
}

/** Gezählter Bestand; null = nicht gezählt. */
export async function bestand_setzen(id: number, bestand: number | null) {
	if (bestand !== null && (!Number.isInteger(bestand) || bestand < 0 || bestand > HOECHSTENS)) throw new EingabeFehler('Den Bestand bitte als ganze Zahl.');
	const [m] = await db.update(material).set({ bestand }).where(eq(material.id, id)).returning({ id: material.id, name: material.name, bestand: material.bestand });
	if (!m) throw new EingabeFehler(WEG, 404);
	geaendert('material', 'pflege');
	return m;
}

/** Name und gezählter Bestand (leer heißt „nicht gezählt“) aus einem Blatt. */
async function name_und_bestand(form: FormData, id: number | null) {
	const name = name_glatt(text_feld(form, 'name', 120) ?? '');
	if (!name) throw new EingabeFehler('Wie heißt das Material?');
	const bestand = zahl_feld(form, 'bestand');
	if ((bestand === null && String(form.get('bestand') ?? '').trim()) || (bestand ?? 0) > HOECHSTENS) throw new EingabeFehler('Den Bestand bitte als ganze Zahl.');
	if ((await material_lesen()).some((m) => m.id !== id && gleicher_name(m.name, name))) throw new EingabeFehler('Diesen Namen gibt es schon.');
	return { name, bestand };
}

/* --- Aktionen -------------------------------------------------------------- */

export const bestellen_aktion = als_aktion(async ({ request, locals }) => {
	const form = await request.formData();
	return { bestellung_id: await bestellen(zahl_feld(form, 'material'), zahl_feld(form, 'menge'), locals.benutzer?.id ?? null) };
});

export const angekommen_aktion = als_aktion(async ({ request }) => {
	await angekommen(zahl_feld(await request.formData(), 'bestellung'));
	return { ok: true };
});

export const angekommen_zurueck_aktion = als_aktion(async ({ request }) => {
	const id = zahl_feld(await request.formData(), 'bestellung');
	if (id === null) throw new EingabeFehler('Welche Bestellung?');
	const ok = await db.transaction(async (tx) => {
		const [b] = await tx
			.update(bestellung)
			.set({ angekommenAm: null })
			.where(and(eq(bestellung.id, id), isNotNull(bestellung.angekommenAm)))
			.returning();
		if (b) await dazu(b.materialId, -b.menge, tx);
		return !!b;
	});
	if (!ok) throw new EingabeFehler('Das war schon zurückgenommen.', 409);
	geaendert('material', 'pflege');
	return { ok };
});

export const stornieren_aktion = als_aktion(async ({ request }) => {
	const id = zahl_feld(await request.formData(), 'bestellung');
	const weg = id === null ? [] : await db.delete(bestellung).where(and(eq(bestellung.id, id), isNull(bestellung.angekommenAm))).returning({ id: bestellung.id });
	if (!weg.length) throw new EingabeFehler('Diese Bestellung ist nicht mehr offen.', 409);
	geaendert('material', 'pflege');
	return { ok: true };
});

/** Neues Material, auf Wunsch gleich an einer Aufgabe, die noch keins hat. */
export const material_neu_aktion = als_aktion(async ({ request }) => {
	const form = await request.formData();
	const werte = await name_und_bestand(form, null);
	const aufgabe_id = zahl_feld(form, 'aufgabe');
	const menge = zahl_feld(form, 'menge');
	if (aufgabe_id !== null && (!menge || menge > 99)) throw new EingabeFehler('Wie viel braucht die Aufgabe je Mal?');
	const ok = await db.transaction(async (tx) => {
		if (aufgabe_id === null) {
			await tx.insert(material).values(werte);
			return true;
		}
		const [a] = await tx
			.select({ id: aufgabe.id })
			.from(aufgabe)
			.where(and(eq(aufgabe.id, aufgabe_id), eq(aufgabe.aktiv, true), ne(aufgabe.art, 'vorlauf'), isNull(aufgabe.materialId)))
			.for('update');
		if (!a) return false;
		const [m] = await tx.insert(material).values(werte).returning({ id: material.id });
		await tx.update(aufgabe).set({ materialId: m.id, materialMenge: menge }).where(eq(aufgabe.id, a.id));
		return true;
	});
	if (!ok) throw new EingabeFehler('Diese Aufgabe hat schon Material oder ist weg.', 409);
	geaendert('material', 'pflege');
	return { name: werte.name };
});

export const material_sichern_aktion = als_aktion(async ({ request }) => {
	const form = await request.formData();
	const id = zahl_feld(form, 'id');
	const werte = await name_und_bestand(form, id);
	const [m] = id === null ? [] : await db.update(material).set(werte).where(eq(material.id, id)).returning({ id: material.id });
	if (!m) throw new EingabeFehler(WEG, 404);
	geaendert('material', 'pflege');
	return { ok: true };
});

/** Nur, was keine aktive Aufgabe mehr braucht. */
export const material_entfernen_aktion = als_aktion(async ({ request }) => {
	const id = zahl_feld(await request.formData(), 'id');
	if (id === null) throw new EingabeFehler('Welches Material?');
	const [noch] = await db.select({ id: aufgabe.id }).from(aufgabe).where(and(eq(aufgabe.materialId, id), eq(aufgabe.aktiv, true))).limit(1);
	if (noch) throw new EingabeFehler('Eine Aufgabe braucht das noch.', 409);
	await db.delete(material).where(eq(material.id, id));
	geaendert('material');
	return { ok: true };
});
