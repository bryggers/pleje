/**
 * Verbrauchsmaterial: Bestand, Bestellungen, der Verbrauch je Lauf und die
 * Aktionen der Seite „Material“ (routes/material). Die Regeln stehen in
 * lib/material.ts.
 */
import { and, asc, desc, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { PROBEDATEN } from '$app/env/private';
import { db } from './db';
import { aufgabe, bestellung, erledigt, geraet, material, type Aufgabe, type MaterialZeile } from './db/schema';
import { vergessen } from './abruf';
import { text_feld, zahl_feld } from './formular';
import { EingabeFehler, als_aktion } from './fehler';
import { geaendert } from './ereignisse';
import { entity_gueltig } from './ha';
import { kurz_auf_null, zaehlerstaende, zaehlerstand_am } from './quelle';
import { auf_die_liste, styr, von_der_liste } from './styr';
import { grund } from './log';
import { heute } from '#lib/faellig';
import { fehlmenge, gleicher_name, name_glatt, neue_laeufe, zaehler_von, type Lager } from '#lib/material';

type Zugriff = Pick<typeof db, 'select' | 'insert' | 'update' | 'delete'>;

export const HOECHSTENS = 999;

export const material_lesen = () =>
	db.select({ id: material.id, name: material.name, bestand: material.bestand }).from(material).orderBy(asc(material.name));

/** Für die Liste: dazu Gerät und Zähler und wie viele zuletzt dazukamen. */
export async function lager_lesen(): Promise<Lager[]> {
	const [alle, dazu] = await Promise.all([
		db
			.select({ m: material, g: { id: geraet.id, name: geraet.name } })
			.from(material)
			.leftJoin(geraet, and(eq(material.geraetId, geraet.id), eq(geraet.aktiv, true)))
			.orderBy(asc(material.name)),
		db.selectDistinctOn([bestellung.materialId], { id: bestellung.materialId, menge: bestellung.menge }).from(bestellung).orderBy(bestellung.materialId, desc(bestellung.id))
	]);
	const mengen = new Map(dazu.map((z) => [z.id, z.menge]));
	return alle.map(({ m, g }) => ({
		id: m.id,
		name: m.name,
		bestand: m.bestand,
		einheit: m.einheit,
		geraet: g,
		zaehler: zaehler_von(m),
		erinnern_ab: m.erinnernAb,
		zuletzt_dazu: mengen.get(m.id) ?? null
	}));
}

export const offene_bestellungen = (tx: Zugriff = db) =>
	tx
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
	tx
		.update(material)
		.set({ bestand: sql`greatest(0, coalesce(${material.bestand}, 0) + ${menge}::int)` })
		.where(eq(material.id, id))
		.returning({ id: material.id, bestand: material.bestand });

/** Rückgängig nach „dazu“. Inzwischen oder vorher „nicht gezählt“: Dabei bleibt es. */
const wieder_weg = (id: number, menge: number, ungezaehlt: boolean, tx: Zugriff) =>
	tx
		.update(material)
		// Ausdrücklich: `greatest(0, null)` ist in Postgres 0.
		.set({ bestand: ungezaehlt ? null : sql`case when ${material.bestand} is null then null else greatest(0, ${material.bestand} - ${menge}::int) end` })
		.where(eq(material.id, id));

/**
 * Nach dem Erledigen: Das Material vom Bestand abziehen. Eine Kauf-Aufgabe
 * verbraucht nichts, ihr Erledigen heißt „bestellt“. Klappt es nicht,
 * bleibt die Aufgabe erledigt und der Text sagt warum.
 */
export async function material_verbuchen(a: Aufgabe, erledigt_id: number, benutzer_id: string | null, tx: Zugriff): Promise<string | null> {
	const [q] =
		a.materialId === null && a.art === 'vorlauf' && a.bezugAufgabeId
			? await tx.select().from(aufgabe).where(eq(aufgabe.id, a.bezugAufgabeId))
			: [a];
	if (!q?.materialId) return null;
	const [m] = await tx.select().from(material).where(eq(material.id, q.materialId));
	if (!m) return null;
	const menge = q.materialMenge ?? 1;

	if (a.art === 'vorlauf') {
		const unterwegs = (await offene_bestellungen(tx)).filter((b) => b.material_id === m.id).reduce((s, b) => s + b.menge, 0);
		const n = fehlmenge({ id: m.id, name: m.name, menge, bestand: m.bestand, unterwegs });
		if (!n) return null;
		await tx.insert(bestellung).values({ materialId: m.id, menge: n, bestelltAm: heute(), erledigtId: erledigt_id, benutzerId: benutzer_id });
		return `${n} × ${m.name} als bestellt eingetragen.`;
	}

	if (m.bestand === null) return `Bestand von „${m.name}“ ist nicht gezählt, nichts abgezogen.`;
	const [ab] = await tx
		.update(material)
		.set({ bestand: sql`${material.bestand} - ${menge}::int` })
		.where(and(eq(material.id, m.id), sql`${material.bestand} >= ${menge}::int`))
		.returning({ bestand: material.bestand });
	if (!ab) return `Zu wenig „${m.name}“ da, nichts abgezogen.`;
	await tx.update(erledigt).set({ materialId: m.id, materialMenge: menge }).where(eq(erledigt.id, erledigt_id));
	return `${menge} × ${m.name} abgezogen, noch ${ab.bestand} da.`;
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

/* --- Verbrauch je Lauf ------------------------------------------------------ */

/**
 * Alle fünf Minuten (hooks.server.ts): Was mit jedem Lauf weniger wird, um
 * die neuen Läufe herunterzählen. Was passierte, während Pleje oder Home
 * Assistant aus war, holt der nächste Blick nach.
 */
export async function verbrauch_nachziehen(jetzt = new Date()): Promise<number> {
	if (PROBEDATEN) return 0;
	const alle = await db.select().from(material).where(isNotNull(material.entity));
	if (!alle.length) return 0;
	const werte = await zaehlerstaende(alle.map((m) => ({ entity: m.entity!, richtung: null })));
	let weniger = 0;
	for (const [i, m] of alle.entries()) {
		const { wert } = werte[i];
		if (wert === null || kurz_auf_null(`m${m.id}`, m.letzterWert, wert)) continue;
		const n = m.bestand && m.letzterWert !== null && m.letzterWertAm ? neue_laeufe({ wert: m.letzterWert, am: m.letzterWertAm }, wert, jetzt) : 0;
		// Ein, zwei Läufe weniger: der alte Stand nach einem Absturz von Home Assistant (quelle.ts › laeufe_seit). Holt er auf, sind sie schon abgezogen.
		const zurueckgefallen = m.letzterWert !== null && wert < m.letzterWert && m.letzterWert - wert <= 2;
		const [neu] = await db
			.update(material)
			.set({ letzterWert: zurueckgefallen ? m.letzterWert : wert, letzterWertAm: jetzt, ...(n ? { bestand: sql`greatest(0, ${material.bestand} - ${n}::int)` } : {}) })
			// Hat inzwischen jemand neu gezählt oder den Zähler gewechselt, gilt das.
			.where(and(eq(material.id, m.id), eq(material.entity, m.entity!), m.letzterWert === null ? isNull(material.letzterWert) : eq(material.letzterWert, m.letzterWert)))
			.returning({ bestand: material.bestand });
		if (!neu || !n) continue;
		weniger++;
		console.log(`Pleje: ${m.name}: ${n === 1 ? 'ein Lauf' : `${n} Läufe`}, noch ${neu.bestand} da.`);
	}
	if (weniger) geaendert('material', 'pflege');
	return weniger;
}

/** Gerade gezählt: Alle Läufe bis jetzt stecken schon im Bestand. Schweigt der Zähler, fängt es mit seinem nächsten Wert an. */
async function ab_jetzt(entity: string) {
	// Frisch lesen: Was die Maschine in der letzten halben Minute fertig hatte, ginge sonst noch einmal ab.
	vergessen('ha:');
	return { letzterWert: await zaehlerstand_am(entity, heute()), letzterWertAm: new Date() };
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

/** Gekauft und schon da. Bleibt als Bestellung stehen, die heute ankam. */
export async function auffuellen(material_id: number | null, menge: number | null, benutzer_id: string | null): Promise<{ bestellung_id: number; bestand: number }> {
	if (!menge || menge > HOECHSTENS) throw new EingabeFehler('Wie viel ist dazugekommen?');
	const r = await db.transaction(async (tx) => {
		const [m] = material_id === null ? [] : await dazu(material_id, menge, tx);
		if (!m) return null;
		const [b] = await tx
			.insert(bestellung)
			.values({ materialId: m.id, menge, bestelltAm: heute(), angekommenAm: heute(), benutzerId: benutzer_id })
			.returning({ id: bestellung.id });
		return { bestellung_id: b.id, bestand: m.bestand! };
	});
	if (!r) throw new EingabeFehler(WEG, 404);
	geaendert('material', 'pflege');
	return r;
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
	const [alt] = await db.select({ entity: material.entity }).from(material).where(eq(material.id, id));
	const [m] = await db
		.update(material)
		.set({ bestand, ...(alt?.entity ? await ab_jetzt(alt.entity) : {}) })
		.where(eq(material.id, id))
		.returning({ id: material.id, name: material.name, bestand: material.bestand });
	if (!m) throw new EingabeFehler(WEG, 404);
	geaendert('material', 'pflege');
	return m;
}

/** Eine ganze Zahl oder leer (null). */
function anzahl_feld(form: FormData, name: string, fehler: string): number | null {
	const n = zahl_feld(form, name);
	if ((n === null && String(form.get(name) ?? '').trim()) || (n ?? 0) > HOECHSTENS) throw new EingabeFehler(fehler);
	return n;
}

/** Das gewählte Gerät, leer = keins. */
async function geraet_feld(form: FormData): Promise<number | null> {
	const id = zahl_feld(form, 'geraet');
	if (id === null) return null;
	const [g] = await db.select({ id: geraet.id }).from(geraet).where(and(eq(geraet.id, id), eq(geraet.aktiv, true)));
	if (!g) throw new EingabeFehler('Dieses Gerät gibt es nicht (mehr).');
	return g.id;
}

/**
 * Was ein Blatt sichert. Was fehlt, hat niemand angefasst: Der Bestand im
 * Blatt kann inzwischen einen Lauf alt sein. Leer heißt beim Bestand „nicht
 * gezählt“. `wann` ist `lauf` (dann mit Zähler), sonst gibt es keinen.
 */
async function aus_blatt(form: FormData, alt: MaterialZeile | null) {
	const name = name_glatt(text_feld(form, 'name', 120) ?? '');
	if (!name) throw new EingabeFehler('Wie heißt das Material?');
	const gezaehlt = form.has('bestand');
	const bestand = anzahl_feld(form, 'bestand', 'Den Bestand bitte als ganze Zahl.');
	let entity = alt?.entity ?? null;
	if (form.has('wann')) {
		const lauf = form.get('wann') === 'lauf';
		entity = lauf ? text_feld(form, 'entity', 200) : null;
		if (lauf && (!entity || !entity_gueltig(entity))) throw new EingabeFehler('Welcher Zähler? Bitte einen Wert aus Home Assistant wählen.');
	}
	const einheit = form.has('einheit') ? text_feld(form, 'einheit', 40) : (alt?.einheit ?? null);
	const geraetId = form.has('geraet') ? await geraet_feld(form) : (alt?.geraetId ?? null);
	const erinnernAb = form.has('erinnern_ab') ? anzahl_feld(form, 'erinnern_ab', '„Erinnern ab“ bitte als ganze Zahl.') : (alt?.erinnernAb ?? null);
	if ((await material_lesen()).some((m) => m.id !== alt?.id && gleicher_name(m.name, name))) throw new EingabeFehler('Diesen Namen gibt es schon.');
	const zaehler = !entity ? { letzterWert: null, letzterWertAm: null } : gezaehlt || entity !== alt?.entity ? await ab_jetzt(entity) : {};
	return { name, ...(gezaehlt ? { bestand } : {}), einheit, geraetId, entity, erinnernAb, ...zaehler };
}

/* --- Aktionen -------------------------------------------------------------- */

export const bestellen_aktion = als_aktion(async ({ request, locals }) => {
	const form = await request.formData();
	return { bestellung_id: await bestellen(zahl_feld(form, 'material'), zahl_feld(form, 'menge'), locals.benutzer?.id ?? null) };
});

export const auffuellen_aktion = als_aktion(async ({ request, locals }) => {
	const form = await request.formData();
	return await auffuellen(zahl_feld(form, 'material'), zahl_feld(form, 'menge'), locals.benutzer?.id ?? null);
});

export const auffuellen_zurueck_aktion = als_aktion(async ({ request }) => {
	const form = await request.formData();
	const id = zahl_feld(form, 'bestellung');
	if (id === null) throw new EingabeFehler('Was war dazugekommen?');
	const ok = await db.transaction(async (tx) => {
		const [b] = await tx.delete(bestellung).where(and(eq(bestellung.id, id), isNotNull(bestellung.angekommenAm))).returning();
		// Vorher „nicht gezählt“: Das ist es dann wieder, nicht „keins da“.
		if (b) await wieder_weg(b.materialId, b.menge, !!form.get('ungezaehlt'), tx);
		return !!b;
	});
	if (!ok) throw new EingabeFehler('Das war schon zurückgenommen.', 409);
	geaendert('material', 'pflege');
	return { ok };
});

/** Ein Aufruf in Styr; geht er schief, sagt das Blatt es, statt dass die Seite scheitert. */
async function in_styr<T>(f: () => Promise<T>): Promise<T> {
	if (!(await styr.bereit())) throw new EingabeFehler('Styr ist nicht verbunden.', 409);
	try {
		return await f();
	} catch (e) {
		console.warn('Pleje: Einkaufsliste in Styr nicht geändert:', grund(e));
		throw new EingabeFehler('Styr hat das nicht angenommen.', 409);
	}
}

/** Auf die Einkaufsliste in Styr, nur per Knopf. Ohne Menge: Wie groß die Packung ist, entscheidet sich im Laden. */
export const liste_aktion = als_aktion(async ({ request }) => {
	const id = zahl_feld(await request.formData(), 'material');
	const [m] = id === null ? [] : await db.select({ name: material.name }).from(material).where(eq(material.id, id));
	if (!m) throw new EingabeFehler(WEG, 404);
	const r = await in_styr(() => auf_die_liste(m.name));
	geaendert('material');
	return r;
});

export const liste_zurueck_aktion = als_aktion(async ({ request }) => {
	const id = text_feld(await request.formData(), 'posten', 60);
	if (!id) throw new EingabeFehler('Was soll von der Liste?');
	await in_styr(() => von_der_liste(id));
	geaendert('material');
	return { ok: true };
});

export const angekommen_aktion = als_aktion(async ({ request }) => {
	await angekommen(zahl_feld(await request.formData(), 'bestellung'));
	return { ok: true };
});

export const angekommen_zurueck_aktion = als_aktion(async ({ request }) => {
	const form = await request.formData();
	const id = zahl_feld(form, 'bestellung');
	if (id === null) throw new EingabeFehler('Welche Bestellung?');
	const ok = await db.transaction(async (tx) => {
		const [b] = await tx
			.update(bestellung)
			.set({ angekommenAm: null })
			.where(and(eq(bestellung.id, id), isNotNull(bestellung.angekommenAm)))
			.returning();
		if (b) await wieder_weg(b.materialId, b.menge, !!form.get('ungezaehlt'), tx);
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

/** Neues Material, auf Wunsch gleich mit Zähler (`wann` = `lauf`) oder an einer Aufgabe, die noch keins hat (`wann` = ihre Kennung). */
export const material_neu_aktion = als_aktion(async ({ request }) => {
	const form = await request.formData();
	const werte = await aus_blatt(form, null);
	const aufgabe_id = zahl_feld(form, 'wann');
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
	const [alt] = id === null ? [] : await db.select().from(material).where(eq(material.id, id));
	if (!alt) throw new EingabeFehler(WEG, 404);
	await db.update(material).set(await aus_blatt(form, alt)).where(eq(material.id, alt.id));
	geaendert('material', 'pflege');
	return { ok: true };
});

/** Nur, was keine aktive Aufgabe mehr braucht. */
export const material_entfernen_aktion = als_aktion(async ({ request }) => {
	const id = zahl_feld(await request.formData(), 'id');
	if (id === null) throw new EingabeFehler('Welches Material?');
	const [noch] = await db.select({ id: aufgabe.id }).from(aufgabe).innerJoin(geraet, eq(aufgabe.geraetId, geraet.id)).where(and(eq(aufgabe.materialId, id), eq(aufgabe.aktiv, true), eq(geraet.aktiv, true))).limit(1);
	if (noch) throw new EingabeFehler('Eine Aufgabe braucht das noch.', 409);
	await db.delete(material).where(eq(material.id, id));
	geaendert('material');
	return { ok: true };
});
