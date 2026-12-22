/**
 * Styr: Batterien im Vorrat, Einkaufsliste, Ausbuchen beim Wechsel
 * (Plan „Batterien mit Styr und Vink“). Nur Batterien, anderes Material
 * zählt Pleje selbst (material.ts). Adresse und Schlüssel stehen in den
 * Einstellungen (zugang.ts), sonst gelten STYR_*. Schlüssel mit Bereich `haushalt`,
 * API-Doku in Styr `docs/api.md`.
 *
 * Zuordnung über den Namen: Eine Vorratszeile gehört zu einem Zelltyp,
 * wenn ihr Name das Wort enthält („Batterien CR2032“, „AAA Batterie“).
 * AA und AAA werden als ganze Wörter verglichen.
 */
import { STYR_SCHLUESSEL, STYR_URL } from '$app/env/private';
import { gemerkt, json_holen, vergessen } from './abruf';
import { kopf, verbindung, type Zugang } from './zugang';
import { styr_deuten } from '#lib/zugang';
import { grund } from './log';

type Vorratszeile = { id: string; name: string; menge: number; einheit: string; steht_auf_der_liste: boolean };

export const styr = verbindung({
	dienst: 'styr',
	name: 'Styr',
	schluessel: 'den Schlüssel',
	beispiel: 'https://styr.example.net',
	umgebung: () => ({ url: STYR_URL, schluessel: STYR_SCHLUESSEL }),
	pfad: '/api/v1/info',
	deuten: styr_deuten
});

/* --- Batterien ------------------------------------------------------------- */

async function vorrat_und_liste(z: Zugang) {
	return Promise.all([
		gemerkt('styr:vorrat', () => json_holen<{ bestand: Vorratszeile[] }>(`${z.url}/api/v1/vorrat`, { headers: kopf(z) })),
		gemerkt('styr:liste', () => json_holen<{ offen: { name: string }[] }>(`${z.url}/api/v1/liste`, { headers: kopf(z) }))
	]);
}

export type Zellvorrat = { menge: number; vorrat_id: string | null; auf_der_liste: boolean; name: string };

const norm = (t: string) => t.toLocaleLowerCase('de').replace(/[^a-z0-9]+/g, ' ').trim();

/** Passt der Name einer Vorratszeile zum Zelltyp? */
export function passt_zum_typ(name: string, typ: string): boolean {
	const worte = norm(name).split(' ');
	const t = norm(typ).replace(/ /g, '');
	if (!/batter|zelle|knopf/.test(norm(name)) && !/^(cr|lr|sr)\d/.test(t)) return false;
	return worte.includes(t);
}

/** Vorrat je Zelltyp; ohne Styr leer. */
export async function zellvorrat(typen: string[]): Promise<{ ok: boolean; je_typ: Map<string, Zellvorrat> }> {
	const je_typ = new Map<string, Zellvorrat>();
	const z = await styr.lesen();
	if (!z) return { ok: false, je_typ };
	try {
		const [r, liste] = await vorrat_und_liste(z);
		for (const typ of typen) {
			const zeilen = r.bestand.filter((z) => passt_zum_typ(z.name, typ) && (z.einheit === 'Stück' || z.einheit === 'Stk'));
			je_typ.set(typ, {
				menge: zeilen.reduce((s, z) => s + Number(z.menge || 0), 0),
				vorrat_id: zeilen.sort((a, b) => Number(b.menge) - Number(a.menge))[0]?.id ?? null,
				auf_der_liste: zeilen.some((z) => z.steht_auf_der_liste) || liste.offen.some((p) => passt_zum_typ(p.name, typ)),
				name: zeilen[0]?.name ?? `Batterien ${typ}`
			});
		}
		return { ok: true, je_typ };
	} catch (e) {
		console.warn('Pleje: Styr nicht erreichbar:', grund(e));
		return { ok: false, je_typ };
	}
}

/** Auf die Einkaufsliste in Styr. */
export async function auf_die_liste(name: string, menge: number, einheit = 'Stück'): Promise<{ schon_drauf: boolean }> {
	const z = await styr.noetig();
	const r = await json_holen<{ schon_drauf: boolean }>(`${z.url}/api/v1/liste`, {
		method: 'POST',
		headers: kopf(z),
		body: JSON.stringify({ name, menge, einheit, notiz: 'Von Pleje' })
	});
	vergessen('styr:');
	return { schon_drauf: r.schon_drauf };
}

/** Zellen aus dem Vorrat nehmen. Liefert die Buchung oder null, wenn nichts da ist. */
export async function entnehmen(vorrat_id: string, menge: number, schluessel: string): Promise<string | null> {
	const z = await styr.noetig();
	const antwort = await fetch(`${z.url}/api/v1/vorrat/buchen`, {
		method: 'POST',
		headers: kopf(z),
		body: JSON.stringify({ vorrat_id, menge, aktion: 'entnehmen', schluessel }),
		signal: AbortSignal.timeout(8000)
	});
	vergessen('styr:');
	if (antwort.status === 409) return null;
	if (!antwort.ok) throw new Error(`Styr ${antwort.status}: ${(await antwort.text()).slice(0, 200)}`);
	return ((await antwort.json()) as { buchung_id: string }).buchung_id;
}

export async function buchung_zuruecknehmen(buchung_id: string) {
	const z = await styr.noetig();
	await json_holen(`${z.url}/api/v1/vorrat/rueckgaengig`, {
		method: 'POST',
		headers: kopf(z),
		body: JSON.stringify({ buchung_id })
	});
	vergessen('styr:');
}
