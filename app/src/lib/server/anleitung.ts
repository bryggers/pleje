/** Anleitung und Fotos einer Aufgabe sichern. */
import { asc, count, eq } from 'drizzle-orm';
import type { RequestEvent } from '@sveltejs/kit';
import { db } from './db';
import { aufgabe, aufgabeFoto } from './db/schema';
import { adresse_feld, falsch, text_feld, zahl_feld } from './formular';
import { geaendert } from './ereignisse';
import { FOTOS_MAX, FOTO_BYTES_MAX, ist_jpeg } from '#lib/anleitung';

/** Foto-Kennungen je Aufgabe, ohne die Bilder selbst. */
export async function fotos_je_aufgabe(): Promise<Map<number, number[]>> {
	const zeilen = await db
		.select({ id: aufgabeFoto.id, aufgabeId: aufgabeFoto.aufgabeId })
		.from(aufgabeFoto)
		.orderBy(asc(aufgabeFoto.id));
	const m = new Map<number, number[]>();
	for (const z of zeilen) m.set(z.aufgabeId, [...(m.get(z.aufgabeId) ?? []), z.id]);
	return m;
}

export async function foto_lesen(id: number): Promise<Uint8Array | null> {
	const [z] = await db.select({ daten: aufgabeFoto.daten }).from(aufgabeFoto).where(eq(aufgabeFoto.id, id));
	return z?.daten ?? null;
}

async function aufgabe_da(id: number | null) {
	if (id === null) return null;
	const [a] = await db.select({ id: aufgabe.id }).from(aufgabe).where(eq(aufgabe.id, id));
	return a?.id ?? null;
}

export async function anleitung_aktion({ request }: RequestEvent) {
	const form = await request.formData();
	const id = await aufgabe_da(zahl_feld(form, 'aufgabe'));
	if (id === null) return falsch('Diese Aufgabe gibt es nicht mehr.');
	const materialUrl = adresse_feld(form, 'url');
	if (materialUrl === undefined) return falsch('Den Link bitte als Adresse, etwa https://example.org/filter.');
	await db
		.update(aufgabe)
		.set({ anleitung: text_feld(form, 'schritte', 4000), teilenummer: text_feld(form, 'teilenummer', 120), materialUrl })
		.where(eq(aufgabe.id, id));
	geaendert('pflege');
	return { ok: true };
}

export async function foto_neu_aktion({ request }: RequestEvent) {
	const form = await request.formData();
	const id = await aufgabe_da(zahl_feld(form, 'aufgabe'));
	if (id === null) return falsch('Diese Aufgabe gibt es nicht mehr.');
	const datei = form.get('foto');
	if (!(datei instanceof Blob) || datei.size > FOTO_BYTES_MAX) return falsch('Das Foto ist zu groß.');
	const daten = new Uint8Array(await datei.arrayBuffer());
	if (!ist_jpeg(daten)) return falsch('Das ist kein Foto.');
	const [{ n }] = await db.select({ n: count() }).from(aufgabeFoto).where(eq(aufgabeFoto.aufgabeId, id));
	if (n >= FOTOS_MAX) return falsch(`Höchstens ${FOTOS_MAX}\u00a0Fotos.`);
	await db.insert(aufgabeFoto).values({ aufgabeId: id, daten });
	return { ok: true };
}

export async function foto_weg_aktion({ request }: RequestEvent) {
	const id = zahl_feld(await request.formData(), 'foto');
	if (id === null) return falsch('Welches Foto?');
	await db.delete(aufgabeFoto).where(eq(aufgabeFoto.id, id));
	return { ok: true };
}
