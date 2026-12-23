/**
 * Erledigen aus Code: schnell per Wischen (heute, ohne Notiz) und der
 * Hinweis danach mit Rückgängig. Das Blatt mit Datum und Notiz steht in
 * components/ErledigenBlatt.svelte und meldet sich über dieselbe Funktion.
 */
import { invalidate } from '$app/navigation';
import { aktion } from './aktion';
import { hinweis_zeigen } from './hinweis.svelte';
import { datum_lesbar, heute } from './faellig';
import { auffrischen, rueckgaengig } from './rueckgaengig';

export type ErledigtAntwort = { erledigt_id: number; naechste: string; material?: string | null };

/** Ein Schritt für `rueckgaengig()`. */
export const erledigt_zurueck = (d: { erledigt_id: number }) => ({ ziel: '/faellig?/zuruecknehmen', felder: { id: String(d.erledigt_id) } });

export function erledigt_melden(titel: string, d: ErledigtAntwort) {
	const wann = /^\d{4}-\d{2}-\d{2}$/.test(d.naechste) ? datum_lesbar(d.naechste, heute()) : null;
	hinweis_zeigen({
		text: [`„${titel}“ erledigt.`, wann ? `Wieder am ${wann}.` : '', d.material ?? ''].filter(Boolean).join(' '),
		rueckgaengig: rueckgaengig(erledigt_zurueck(d))
	});
}

export async function schnell_erledigen(a: { id: number; titel: string }) {
	const r = await aktion<ErledigtAntwort>('/faellig?/erledigen', { aufgabe: String(a.id) });
	if (!r.ok) {
		hinweis_zeigen({ text: r.fehler });
		// Vielleicht hat sie jemand anders entfernt, oder die Anmeldung ist vorbei: Das zeigt sich beim Laden.
		await auffrischen(r);
		return;
	}
	await invalidate('app:pflege');
	erledigt_melden(a.titel, r.daten);
}

/** „Später“ sichern (`bis` leer = aufheben), mit Rückgängig auf den alten Stand. */
export async function verschieben(a: { id: number; titel: string }, bis: string, vorher = ''): Promise<string | null> {
	const r = await aktion('/faellig?/verschieben', { aufgabe: String(a.id), bis });
	if (!r.ok) return r.fehler;
	await invalidate('app:pflege');
	hinweis_zeigen({
		text: bis ? `„${a.titel}“ verschoben auf den ${datum_lesbar(bis, heute())}.` : `„${a.titel}“ nicht mehr verschoben.`,
		rueckgaengig: rueckgaengig({ ziel: '/faellig?/verschieben', felder: { aufgabe: String(a.id), bis: vorher } })
	});
	return null;
}

export async function auslassen(a: { id: number; titel: string }): Promise<string | null> {
	const r = await aktion<{ erledigt_id: number }>('/faellig?/auslassen', { aufgabe: String(a.id) });
	if (!r.ok) return r.fehler;
	await invalidate('app:pflege');
	hinweis_zeigen({
		text: `„${a.titel}“ diesmal ausgelassen.`,
		rueckgaengig: rueckgaengig(erledigt_zurueck(r.daten))
	});
	return null;
}
