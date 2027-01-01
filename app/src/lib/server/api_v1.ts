/**
 * Gemeinsames für `/api/v1/` (docs/api.md): Antworten und Fehler in einer
 * Form, Eingaben prüfen, und wie Aufgaben, Batterien und Material nach
 * außen aussehen. Einlass und Schlüsselbereich prüft hooks.server.ts.
 */
import type { Freigaben } from '#lib/ha_freigaben';
import { json, type RequestEvent } from '@sveltejs/kit';
import { NACH_NUTZUNG, heute, ist_tag, type Faelligkeit } from '#lib/faellig';
import { schritte } from '#lib/anleitung';
import { auslassbar } from '#lib/aufgabe_form';
import { fehlmenge, type Posten } from '#lib/material';
import { schlicht } from '#lib/umbruch';
import { EingabeFehler } from './fehler';
import { fuers_log } from './log';
import type { AufgabeMitStand, BatterieMitStand, VerlaufEintrag } from './pflege';

/** Wickelt einen Handler ein: Ergebnis als JSON, EingabeFehler mit seinem Status. */
export const antworten =
	<E extends RequestEvent>(f: (e: E) => Promise<unknown>) =>
	async (e: E): Promise<Response> => {
		try {
			return json(await f(e), { headers: { 'cache-control': 'no-store' } });
		} catch (x) {
			if (x instanceof EingabeFehler) return json({ fehler: x.message }, { status: x.status });
			console.error(`Pleje: ${e.request.method} ${e.route?.id ?? e.url.pathname}: ${fuers_log(x)}`);
			return json({ fehler: 'Das ging gerade nicht. Einzelheiten stehen im Log von Pleje.' }, { status: 500 });
		}
	};

/** Wer etwas tut: eine angemeldete Person oder der Name des Schlüssels. */
export const wer = (e: RequestEvent) => ({ benutzer_id: e.locals.benutzer?.id ?? null, ueber: e.locals.schluessel?.name ?? null });

export async function koerper(request: Request): Promise<Record<string, unknown>> {
	const text = await request.text();
	if (!text.trim()) return {};
	try {
		const d: unknown = JSON.parse(text);
		if (d && typeof d === 'object' && !Array.isArray(d)) return d as Record<string, unknown>;
	} catch {
		// unten
	}
	throw new EingabeFehler('Bitte ein JSON-Objekt senden.');
}

/** Kennung aus dem Pfad. */
export function kennung(roh: string | undefined): number {
	if (!roh || !/^\d{1,9}$/.test(roh)) throw new EingabeFehler('Das ist keine gültige Kennung.');
	return Number(roh);
}

/** Kalendertag oder null, wenn das Feld fehlt. */
export function tag_feld(wert: unknown, name: string): string | null {
	if (wert === undefined || wert === null || wert === '') return null;
	if (!ist_tag(wert)) throw new EingabeFehler(`„${name}“ bitte als JJJJ-MM-TT.`);
	return wert;
}

/** Tag, an dem etwas geschah: nie in der Zukunft, ohne Angabe heute. */
export function vergangener_tag(wert: unknown, name: string): string {
	const t = tag_feld(wert, name) ?? heute();
	if (t > heute()) throw new EingabeFehler('Erledigt in der Zukunft geht nicht.');
	return t;
}

export function text_wert(wert: unknown, name: string, max = 2000): string | null {
	if (wert === undefined || wert === null) return null;
	if (typeof wert !== 'string') throw new EingabeFehler(`„${name}“ bitte als Text.`);
	return wert.replaceAll('\0', '').trim().slice(0, max) || null;
}

/** Zahl aus der Adresse (`?tage=7`) in Grenzen, sonst der Standard. */
export function zahl_aus(url: URL, name: string, standard: number, min: number, max: number): number {
	const roh = url.searchParams.get(name);
	if (roh === null) return standard;
	if (!/^\d+$/.test(roh) || Number(roh) < min || Number(roh) > max) throw new EingabeFehler(`„${name}“ bitte zwischen ${min} und ${max}.`);
	return Number(roh);
}

/* --- Wie etwas nach außen aussieht ------------------------------------------ */

export const faelligkeit_json = (f: Faelligkeit) => ({ stand: f.stand, faellig_am: f.faellig_am, tage: f.tage, text: schlicht(f.rechts) });

export const aufgabe_json = (a: AufgabeMitStand, f: Freigaben | undefined) => ({
	id: a.id,
	titel: a.titel,
	art: a.art,
	wichtig: a.wichtig,
	geraet: a.geraet,
	raum: a.raum,
	...faelligkeit_json(a.faellig),
	// Hier lesen Programme mit, der Wortlaut bleibt.
	rhythmus: a.faellig.rhythmus === NACH_NUTZUNG ? 'Zähler aus HA' : schlicht(a.faellig.rhythmus),
	...(a.art === 'kalender' ? { termin: a.faellig.termin ?? null } : {}),
	letzte: a.letzte,
	verschoben: a.faellig.verschoben ?? false,
	notiz: !f || f.notizen ? a.notiz : null,
	material: a.material
		? {
				id: a.material.id,
				name: a.material.name,
				menge: a.material.menge,
				bestand: a.material.bestand,
				unterwegs: a.material.unterwegs,
				fehlt: fehlmenge(a.material)
			}
		: null,
	anleitung: { schritte: schritte(a.anleitung.schritte), teilenummer: a.anleitung.teilenummer, url: a.anleitung.url },
	auslassbar: auslassbar(a.art),
	pfad: `/geraete/${a.geraet.id}`
});

export const batterie_json = (b: BatterieMitStand) => ({
	id: b.id,
	name: b.name,
	stand: b.stand,
	/** `leer` oder `gut`, wenn das Gerät keinen Stand in Prozent nennt. */
	meldet: b.meldet ?? null,
	zelltyp: b.zelltyp,
	anzahl: b.anzahl,
	gewechselt_am: b.gewechselt_am,
	leer: b.leer,
	bald: b.bald,
	still: b.still,
	still_seit_tagen: b.still_seit_tagen,
	vorrat: b.vorrat,
	auf_der_liste: b.auf_der_liste
});

export const material_json = (p: Posten) => ({
	id: p.id,
	name: p.name,
	bestand: p.bestand,
	einheit: p.einheit,
	geraet: p.geraet,
	zaehler: p.zaehler?.entity ?? null,
	erinnern_ab: p.erinnern_ab,
	auf_der_liste: p.auf_der_liste,
	fehlt: p.fehlt,
	fehlt_insgesamt: p.fehlt_insgesamt,
	unterwegs: p.unterwegs,
	aufgaben: p.aufgaben,
	teilenummer: p.teilenummer,
	url: p.url
});

export const verlauf_json = (e: VerlaufEintrag, f: Freigaben | undefined) => ({
	id: e.id,
	art: e.art,
	aufgabe_id: e.aufgabe_id,
	am: e.am,
	titel: e.titel,
	geraet: e.neben,
	geraet_id: e.geraet_id,
	notiz: !f || f.notizen ? e.notiz : null,
	kosten: (f && !f.kosten) || e.kosten_cent === null ? null : e.kosten_cent / 100,
	quelle: e.quelle,
	wer: !f || f.namen ? e.wer : null
});
