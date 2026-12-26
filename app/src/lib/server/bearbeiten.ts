/**
 * Geräte, Räume und Aufgaben anlegen, ändern, entfernen, verschieben und
 * auslassen. Entfernen blendet nur aus (`aktiv`), der Verlauf bleibt.
 */
import { and, asc, desc, eq, gt, max, ne, or, sql } from 'drizzle-orm';
import type { RequestEvent } from '@sveltejs/kit';
import { db } from './db';
import { aufgabe, erledigt, geraet, raum } from './db/schema';
import { adresse_feld, falsch, termin_feld, text_feld, zahl_feld } from './formular';
import { EingabeFehler, als_aktion } from './fehler';
import { geaendert } from './ereignisse';
import { heute, ist_tag, plus } from '#lib/faellig';
import { ARTEN } from '#lib/arten';
import { material_finden } from './material';
import { auslassen_am, naechster_termin, termin_dafuer } from './pflege';
import { zaehlerstand_am } from './quelle';
import { aufgabe_aus_form, auslassbar, verschieben_fehler } from '#lib/aufgabe_form';

export const raeume_lesen = () => db.select().from(raum).orderBy(asc(raum.reihenfolge), asc(raum.name));

const datum = (form: FormData, n: string) => {
	const w = String(form.get(n) ?? '').trim();
	return ist_tag(w) ? w : null;
};

/** Ohne `id` neu, mit `id` ändern. Raum `neu` legt den Raum aus `raum_neu` an. */
export async function geraet_sichern_aktion({ request }: RequestEvent) {
	const form = await request.formData();
	const id = zahl_feld(form, 'id');
	const name = text_feld(form, 'name', 80);
	if (!name) return falsch('Wie heißt das Gerät?');
	const art = String(form.get('art') ?? '');
	if (!Object.hasOwn(ARTEN, art)) return falsch('Bitte ein Symbol wählen.');
	const handbuchUrl = adresse_feld(form, 'handbuch');
	if (handbuchUrl === undefined) return falsch('Das Handbuch bitte als Adresse, etwa https://example.org/handbuch.pdf.');

	let raumId = zahl_feld(form, 'raum');
	if (form.get('raum') === 'neu') {
		const neu = text_feld(form, 'raum_neu', 60);
		if (!neu) return falsch('Wie heißt der neue Raum?');
		const vorhanden = (await raeume_lesen()).find((r) => r.name.toLocaleLowerCase('de') === neu.toLocaleLowerCase('de'));
		if (vorhanden) raumId = vorhanden.id;
		else {
			const [m] = await db.select({ n: max(raum.reihenfolge) }).from(raum);
			[{ id: raumId }] = await db.insert(raum).values({ name: neu, reihenfolge: (m.n ?? 0) + 1 }).returning({ id: raum.id });
		}
	}

	// Die weiteren Angaben schickt nur „Bearbeiten“.
	const angaben = form.has('notiz')
		? {
				gekauftAm: datum(form, 'gekauft'),
				garantieBis: datum(form, 'garantie'),
				paperlessId: zahl_feld(form, 'paperless'),
				handbuchUrl,
				notiz: text_feld(form, 'notiz')
			}
		: {};
	const werte = { name, art, raumId, ...angaben };
	if (id === null) {
		const [n] = await db.insert(geraet).values(werte).returning({ id: geraet.id });
		geaendert('pflege');
		return { geraet_id: n.id };
	}
	const [n] = await db.update(geraet).set(werte).where(eq(geraet.id, id)).returning({ id: geraet.id });
	geaendert('pflege');
	return n ? { geraet_id: n.id } : falsch('Dieses Gerät gibt es nicht mehr.');
}

export async function geraet_entfernen_aktion({ request }: RequestEvent) {
	const id = zahl_feld(await request.formData(), 'id');
	if (id === null) return falsch('Welches Gerät?');
	await db.update(geraet).set({ aktiv: false }).where(eq(geraet.id, id));
	geaendert('pflege');
	return { ok: true };
}

/** Ohne `id` neu am Gerät `geraet`, mit `id` ändern. */
export async function aufgabe_sichern_aktion({ request }: RequestEvent) {
	const form = await request.formData();
	const id = zahl_feld(form, 'id');
	const titel = text_feld(form, 'titel', 120);
	if (!titel) return falsch('Was ist zu tun?');
	const gemeinsam = {
		titel,
		wichtig: form.get('wichtig') === '1',
		notiz: text_feld(form, 'notiz')
	};

	const [alt] = id === null ? [] : await db.select().from(aufgabe).where(eq(aufgabe.id, id));
	if (id !== null && !alt?.aktiv) return falsch('Diese Aufgabe gibt es nicht mehr.');

	// Erst nach allen Prüfungen aufrufen: Es legt neues Material an.
	const material_felder = async () => {
		const name = text_feld(form, 'material', 120);
		return name
			? { materialId: await material_finden(name), materialMenge: Math.min(99, Math.max(1, zahl_feld(form, 'menge') ?? 1)) }
			: { materialId: null, materialMenge: null };
	};

	const f = aufgabe_aus_form(form, heute(), alt?.entity ?? null);
	if (typeof f === 'string') return falsch(f);
	if (f.bezugAufgabeId !== null) {
		const [b] = await db.select().from(aufgabe).where(and(eq(aufgabe.id, f.bezugAufgabeId), eq(aufgabe.aktiv, true)));
		// Vorläufe hängen nie aneinander, sonst könnten sie sich im Kreis drehen.
		if (!b || b.id === id || b.art === 'vorlauf') return falsch('Vor dieser Aufgabe geht es nicht. Bitte eine andere wählen.');
		const [davor] = id === null ? [] : await db.select({ titel: aufgabe.titel }).from(aufgabe).where(and(eq(aufgabe.bezugAufgabeId, id), eq(aufgabe.aktiv, true)));
		if (davor) return falsch(`„${davor.titel}“ richtet sich nach dieser Aufgabe. Sie kann deshalb nicht selbst vor einer anderen dran sein.`);
	}
	const andere_quelle = f.entity !== null && f.entity !== alt?.entity;
	const andere_messung = andere_quelle || (alt !== undefined && (alt.art !== f.art || alt.richtung !== f.richtung));
	const neu = {
		...gemeinsam,
		...f,
		// Eine Kauf-Aufgabe zeigt im Blatt kein Materialfeld: Sie nimmt das ihrer Bezugsaufgabe.
		...(f.art === 'vorlauf' && alt?.art === 'vorlauf' ? {} : await material_felder()),
		...(andere_quelle ? { letzterWert: null, letzterWertAm: null } : {}),
		// Die Vorwarnung gehört zu Zähler und Richtung: Bei „ab“ warnt sie bei wenig, bei „auf“ bei viel.
		...(andere_messung ? { vorwarnung: null } : {}),
		...(f.art === 'laeufe' && (andere_messung || alt?.startAm !== f.startAm) ? { zaehlerBasis: await zaehlerstand_am(f.entity!, f.startAm ?? heute()) } : {})
	};
	if (alt) {
		// Eine andere Notiz oder ein Tippfehler im Titel holt nichts zurück, was jemand auf später gelegt hat. Ein anderer Rhythmus schon.
		const anders = Object.entries(f).some(([k, w]) => JSON.stringify(w) !== JSON.stringify(alt[k as keyof typeof alt] ?? null));
		// Wichtiges ruht höchstens einen Monat, auch wenn es erst jetzt wichtig wird.
		const hoechstens = plus(heute(), 1, 'monate');
		const zu_lang = gemeinsam.wichtig && alt.verschobenBis !== null && alt.verschobenBis > hoechstens;
		await db.update(aufgabe).set({ ...neu, ...(anders ? { verschobenBis: null } : zu_lang ? { verschobenBis: hoechstens } : {}) }).where(eq(aufgabe.id, alt.id));
		// Der gemerkte Stand gehört zum alten Zähler oder zur alten Art zu zählen. Von einem Kalender zum anderen bleibt es derselbe Tag.
		if (andere_messung && !(alt.art === 'kalender' && f.art === 'kalender')) await db.update(erledigt).set({ zaehlerStand: null }).where(eq(erledigt.aufgabeId, alt.id));
	} else {
		const geraetId = zahl_feld(form, 'geraet');
		if (geraetId === null) return falsch('Zu welchem Gerät?');
		await db.insert(aufgabe).values({ ...neu, geraetId });
	}
	geaendert('pflege', 'material');
	return { ok: true };
}

/** Aufgaben, vor denen eine andere dran sein kann (Filter kaufen vor Filter tauschen). */
export const bezuege_lesen = () =>
	db
		.select({ id: aufgabe.id, titel: aufgabe.titel, geraet_id: aufgabe.geraetId, geraet: geraet.name })
		.from(aufgabe)
		.innerJoin(geraet, eq(aufgabe.geraetId, geraet.id))
		.where(and(eq(aufgabe.aktiv, true), eq(geraet.aktiv, true), ne(aufgabe.art, 'vorlauf')))
		.orderBy(asc(geraet.name), asc(aufgabe.titel));

export async function aufgabe_entfernen_aktion({ request }: RequestEvent) {
	const id = zahl_feld(await request.formData(), 'id');
	if (id === null) return falsch('Welche Aufgabe?');
	await db.update(aufgabe).set({ aktiv: false }).where(eq(aufgabe.id, id));
	geaendert('pflege');
	return { ok: true };
}

async function aufgabe_noetig(id: number | null) {
	const [z] =
		id === null
			? []
			: await db
					.select({ a: aufgabe })
					.from(aufgabe)
					.innerJoin(geraet, eq(aufgabe.geraetId, geraet.id))
					.where(and(eq(aufgabe.id, id), eq(aufgabe.aktiv, true), eq(geraet.aktiv, true)));
	if (!z) throw new EingabeFehler('Diese Aufgabe gibt es nicht mehr.', 404);
	return z.a;
}

/** „Später“; `bis` null hebt die Verschiebung auf. */
export async function verschieben(id: number | null, bis: string | null) {
	const a = await aufgabe_noetig(id);
	if (bis) {
		const fehler = verschieben_fehler(bis, heute(), a.wichtig, await naechster_termin(a));
		if (fehler) throw new EingabeFehler(fehler);
	}
	await db.update(aufgabe).set({ verschobenBis: bis }).where(eq(aufgabe.id, a.id));
	geaendert('pflege');
}

/** Zwei Tipps, die dasselbe meinen. Kürzer als beim Erledigen: Wer auch den Termin danach auslassen will, tut das gleich. */
const EBEN = sql`now() - interval '10 seconds'`;

/** Diesmal auslassen: schiebt den Termin weiter, gilt aber nicht als erledigt. `gemeint`: bei einem Kalender der Termin, der auf der Ansicht stand. */
export async function auslassen(id: number | null, wer: { benutzer_id: string | null; ueber?: string | null }, gemeint: string | null = null): Promise<number> {
	const a = await aufgabe_noetig(id);
	if (!auslassbar(a.art)) throw new EingabeFehler('Zähler aus Home Assistant lassen sich nur verschieben.', 409);
	const am = await auslassen_am(a);
	// Bei einem Kalender zählt der Termin, der ausfällt, nicht der Tag.
	const termin = await termin_dafuer(a, am, gemeint);
	const eben = and(eq(erledigt.quelle, 'uebersprungen'), gt(erledigt.angelegtAm, EBEN));
	const derselbe = termin && eq(erledigt.zaehlerStand, termin.zaehlerStand);
	const n = await db.transaction(async (tx) => {
		// Wie beim Erledigen: Der zweite Tipp wartet auf die Aufgabe und sieht dann den ersten.
		const [jetzt] = await tx.select({ bis: aufgabe.verschobenBis }).from(aufgabe).where(eq(aufgabe.id, a.id)).for('update');
		await tx.update(aufgabe).set({ verschobenBis: null }).where(eq(aufgabe.id, a.id));
		const [schon] = await tx
			.select({ id: erledigt.id })
			.from(erledigt)
			.where(and(eq(erledigt.aufgabeId, a.id), derselbe ? (gemeint ? derselbe : or(derselbe, eben)) : eben))
			.orderBy(desc(erledigt.id))
			.limit(1);
		if (schon) return schon;
		const [neu] = await tx
			.insert(erledigt)
			.values({ aufgabeId: a.id, am, quelle: 'uebersprungen', benutzerId: wer.benutzer_id, ueber: wer.ueber ?? null, zaehlerStand: termin?.zaehlerStand ?? null, notiz: termin?.was ?? null, verschobenBis: jetzt?.bis ?? null })
			.returning({ id: erledigt.id });
		return neu;
	});
	geaendert('pflege');
	return n.id;
}

export const verschieben_aktion = als_aktion(async ({ request }) => {
	const form = await request.formData();
	await verschieben(zahl_feld(form, 'aufgabe'), String(form.get('bis') ?? '').trim() || null);
	return { ok: true };
});

export const auslassen_aktion = als_aktion(async ({ request, locals }) => {
	const form = await request.formData();
	return { erledigt_id: await auslassen(zahl_feld(form, 'aufgabe'), { benutzer_id: locals.benutzer?.id ?? null }, termin_feld(form)) };
});
