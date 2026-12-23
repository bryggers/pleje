/**
 * Felder aus Formular-Aktionen lesen, mit klaren Fehlern statt
 * Ausnahmen. Datum als `JJJJ-MM-TT`, Kosten als „38,90“ oder „38.90“.
 */
import { fail } from '@sveltejs/kit';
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

/** Kosten in Cent; leer = null, Unsinn = undefined. */
export function kosten_feld(form: FormData, name: string): number | null | undefined {
	const roh = String(form.get(name) ?? '').trim().replace(/\s*€$/, '');
	if (!roh) return null;
	const m = roh.match(/^(\d{1,6})(?:[.,](\d{1,2}))?$/);
	if (!m) return undefined;
	return Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0'));
}

export function text_feld(form: FormData, name: string, max = 2000): string | null {
	// Ein Nullzeichen nimmt Postgres nicht an.
	const roh = String(form.get(name) ?? '').replaceAll('\0', '').trim();
	return roh ? roh.slice(0, max) : null;
}

export const falsch = (fehler: string) => fail(400, { fehler });
