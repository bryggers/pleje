/**
 * Zahlen aus Home Assistant, nach denen sich eine Aufgabe richten kann:
 * Zähler, Restlaufzeiten, Prozente. Gesucht wird über Name und Entity-ID.
 */
import { PROBEDATEN } from '$app/env/private';
import { als_zahl, ha, ha_kalender, ha_zustaende, type HaZustand } from './ha';
import { PROBE_KALENDER, PROBE_ZAEHLER } from './probedaten';
import { MELDUNG } from '#lib/faellig';

export type Wert = { entity: string; name: string; stand: number; einheit: string | null };

const BEREICHE = /^(sensor|counter|input_number|number)\./;
const klein = (t: string) => t.toLocaleLowerCase('de').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss');
const text = (w: unknown) => (typeof w === 'string' && w ? w : null);

/** Rein, getestet: passende Werte, die besten zuerst. */
export function werte_filtern(alle: Iterable<HaZustand>, suche: string, hoechstens = 20): Wert[] {
	const worte = klein(suche).split(/[\s_.]+/).filter(Boolean);
	const genau = suche.trim();
	const treffer: { w: Wert; rang: number }[] = [];
	for (const z of alle) {
		// Genau diese steht schon an einer Aufgabe: Dann zählt auch, was selbst keine Zahl ist, eine Meldung oder ein Datum.
		if (z.entity_id === genau) {
			const stand = als_zahl(z);
			const datum = z.attributes.device_class === 'timestamp' || z.attributes.device_class === 'date';
			const zahl = z.state !== '' && !Number.isNaN(Number(z.state));
			if (stand !== null) return [{ entity: z.entity_id, name: text(z.attributes.friendly_name) ?? z.entity_id, stand, einheit: datum ? 'Tage' : zahl ? text(z.attributes.unit_of_measurement) : MELDUNG }];
		}
		if (!BEREICHE.test(z.entity_id) || z.state === '' || Number.isNaN(Number(z.state))) continue;
		const name = text(z.attributes.friendly_name) ?? z.entity_id;
		const [n, id] = [klein(name), z.entity_id.toLowerCase()];
		if (!worte.every((w) => n.includes(w) || id.includes(w))) continue;
		// Zähler, die nur wachsen, stehen vor Messwerten; Namen, die so anfangen, vor allem anderen.
		const zaehlt = z.attributes.state_class === 'total_increasing' || z.entity_id.startsWith('counter.');
		treffer.push({
			w: { entity: z.entity_id, name, stand: Number(z.state), einheit: text(z.attributes.unit_of_measurement) },
			rang: (worte.length && n.startsWith(worte[0]) ? 0 : 2) + (zaehlt ? 0 : 1)
		});
	}
	return treffer
		.sort((a, b) => a.rang - b.rang || a.w.name.localeCompare(b.w.name, 'de'))
		.slice(0, hoechstens)
		.map((t) => t.w);
}

export async function werte_suchen(suche: string): Promise<{ verbunden: boolean; werte: Wert[] }> {
	if (PROBEDATEN) {
		const alle = Object.entries(PROBE_ZAEHLER).map(([entity_id, z]) => ({ entity_id, state: String(z), attributes: {}, last_changed: '' }));
		return { verbunden: true, werte: werte_filtern(alle, suche) };
	}
	if (!(await ha.bereit())) return { verbunden: false, werte: [] };
	return { verbunden: true, werte: werte_filtern((await ha_zustaende()).values(), suche) };
}

/** Kalender, nach denen sich eine Aufgabe richten kann. */
export async function kalender_waehlen(): Promise<{ verbunden: boolean; kalender: { entity: string; name: string }[] }> {
	if (PROBEDATEN) return { verbunden: true, kalender: PROBE_KALENDER };
	if (!(await ha.bereit())) return { verbunden: false, kalender: [] };
	return { verbunden: true, kalender: await ha_kalender() };
}
