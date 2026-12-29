/**
 * Felder aus Formular-Aktionen lesen, mit klaren Fehlern statt
 * Ausnahmen. Datum als `JJJJ-MM-TT`, Kosten als „38,90“ oder „38.90“.
 */
import { fail } from '@sveltejs/kit';
import { adresse_gueltig } from '#lib/anleitung';
import { heute, ist_tag } from '#lib/faellig';

/** Mehr passt nicht in eine Spalte (`integer`), und die Abfrage damit scheiterte. */
const HOECHSTE_ZAHL = 2_147_483_647;

export function zahl_feld(form: FormData, name: string): number | null {
	const roh = String(form.get(name) ?? '').trim();
	if (!/^\d{1,10}$/.test(roh)) return null;
	const n = Number(roh);
	return n <= HOECHSTE_ZAHL ? n : null;
}

export function datum_feld(form: FormData, name: string): string | null {
	const roh = String(form.get(name) ?? '').trim();
	if (!roh) return heute();
	return ist_tag(roh) ? roh : null;
}

/** Bei einer Aufgabe nach einem Kalender der Termin, der auf der Ansicht stand. Eine ältere Ansicht schickt keinen. */
export function termin_feld(form: FormData): string | null {
	const roh = form.get('termin');
	return ist_tag(roh) ? roh : null;
}

/** Kosten in Cent; leer = null, Unsinn = undefined. */
export function kosten_feld(form: FormData, name: string): number | null | undefined {
	const roh = String(form.get(name) ?? '').replace(/€|EUR|\s/gi, '');
	if (!roh) return null;
	// „1.234,50“ kommt aus einer Rechnung hierher: Ein Punkt vor genau drei Ziffern trennt Tausender.
	const m = roh.match(/^([1-9]\d{0,2}(?:\.\d{3})+|\d{1,6})(?:,(\d{1,2}))?$/) ?? roh.match(/^(\d{1,6})\.(\d{1,2})$/);
	if (!m) return undefined;
	const cent = Number(m[1].replaceAll('.', '')) * 100 + Number((m[2] ?? '0').padEnd(2, '0'));
	return cent < 100_000_000 ? cent : undefined;
}

export function text_feld(form: FormData, name: string, max = 2000): string | null {
	// Ein Nullzeichen nimmt Postgres nicht an. Und ein Formular schickt jede neue Zeile als zwei Zeichen, eine lange Notiz wäre damit am Ende abgeschnitten.
	const roh = String(form.get(name) ?? '').replaceAll('\0', '').replace(/\r\n?/g, '\n').trim();
	return roh ? roh.slice(0, max) : null;
}

/** Eine Adresse zum Öffnen, auch ohne „https://“ davor. Leer = null, was keine ist = undefined. */
export function adresse_feld(form: FormData, name: string, max = 500): string | null | undefined {
	const roh = text_feld(form, name, max);
	if (!roh) return null;
	const ganz = /^[\w-]+(\.[\w-]+)+([:/?#]|$)/.test(roh) ? `https://${roh}` : roh;
	return adresse_gueltig(ganz) ? ganz : undefined;
}

export const falsch = (fehler: string) => fail(400, { fehler });

/** Mehrere Werte in einem Feld, je Zeile einer. Der Browser schickt jeden Umbruch als `\r\n`. */
export const zeilen_feld = (form: FormData, name: string): string[] =>
	String(form.get(name) ?? '')
		.split(/\r?\n/)
		.filter(Boolean);
