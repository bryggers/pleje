/**
 * Bringt zusammen, was Home Assistant in vier Listen nennt: Geräte, Entities,
 * Räume und Zustände. Rein, getestet (tests/ha_geraete.test.ts).
 */
import type { HaEntity, HaGeraet } from './ha_geraete';

/** So, wie Home Assistant sie schickt; nur, was Pleje davon braucht. */
export type RohGeraet = {
	id: string;
	name?: string | null;
	name_by_user?: string | null;
	manufacturer?: string | null;
	model?: string | null;
	area_id?: string | null;
	entry_type?: string | null;
	/** Hängt an einem anderen: über es erreichbar oder ein Teil davon. */
	via_device_id?: string | null;
	parent_device_id?: string | null;
	disabled_by?: string | null;
	identifiers?: unknown[][];
	connections?: unknown[][];
};
/** Kurzform aus `list_for_display`: Entity, Integration, Gerät, Schlüssel der Übersetzung, eigener Raum, versteckt. Abgeschaltete fehlen dort. */
export type RohEntity = { ei: string; pl: string; di?: string; tk?: string; ai?: string; hb?: boolean };
export type RohRaum = { area_id: string; name: string };
export type Register = { geraete: RohGeraet[]; entities: RohEntity[]; raeume: RohRaum[] };

export type Zustand = { state: string; attributes: Record<string, unknown>; last_changed?: string };

const text = (w: unknown) => (typeof w === 'string' && w.trim() ? w.trim() : null);

/**
 * Ein Gerät steht je Integration einmal im Register, seit Ende 2026 auch dann,
 * wenn es dasselbe ist (WashData oder Powercalc an der Waschmaschine, der
 * Router kennt sie auch noch). Was eine Kennung oder Adresse teilt, gehört
 * zusammen. Führend ist das mit den meisten Entities.
 */
export function geraete_zusammensetzen(r: Register, zustaende: Map<string, Zustand>): HaGeraet[] {
	const raum = new Map(r.raeume.map((x) => [x.area_id, x.name]));
	const je_geraet = new Map<string, RohEntity[]>();
	for (const e of r.entities) if (e.di) je_geraet.set(e.di, [...(je_geraet.get(e.di) ?? []), e]);

	const da = r.geraete.filter((g) => !g.disabled_by && g.entry_type !== 'service');
	const gruppe = new Map<string, RohGeraet[]>();
	const wohin = new Map<string, RohGeraet[]>();
	for (const g of da) {
		const kennungen = [...(g.identifiers ?? []), ...(g.connections ?? [])].map((k) => JSON.stringify(k));
		// Teilt es mit mehreren etwas, werden auch die zu einem.
		const treffer = [...new Set(kennungen.map((k) => wohin.get(k)).filter((x): x is RohGeraet[] => !!x))];
		const ziel = treffer[0] ?? [];
		for (const t of treffer.slice(1)) {
			ziel.push(...t);
			for (const [k, v] of wohin) if (v === t) wohin.set(k, ziel);
			for (const x of t) gruppe.set(x.id, ziel);
		}
		ziel.push(g);
		gruppe.set(g.id, ziel);
		for (const k of kennungen) wohin.set(k, ziel);
	}

	const quellen = (id: string) => new Set((je_geraet.get(id) ?? []).map((e) => e.pl));
	/** Nur, wenn beide aus derselben Integration kommen: An einer Bridge hängt alles. */
	const unter = (g: RohGeraet) => !!g.parent_device_id || (!!g.via_device_id && [...quellen(g.via_device_id)].some((q) => quellen(g.id).has(q)));

	const zahl = (g: RohGeraet) => je_geraet.get(g.id)?.length ?? 0;
	return [...new Set(gruppe.values())].flatMap((zusammen): HaGeraet[] => {
		const [haupt, ...andere] = [...zusammen].sort((a, b) => zahl(b) - zahl(a));
		const roh = [haupt, ...andere].flatMap((g) => je_geraet.get(g.id) ?? []);
		const name = text(haupt.name_by_user) ?? text(haupt.name);
		if (!roh.length || !name) return [];
		const bereich = [haupt, ...andere].map((g) => g.area_id).find(Boolean) ?? roh.map((e) => e.ai).find(Boolean);
		return [
			{
				id: haupt.id,
				ids: [haupt, ...andere].map((g) => g.id),
				name,
				benannt: text(haupt.name_by_user) !== null,
				hersteller: text(haupt.manufacturer),
				modell: text(haupt.model),
				raum: (bereich && raum.get(bereich)) || null,
				unter: unter(haupt),
				entities: roh.flatMap((e): HaEntity[] => {
					const z = zustaende.get(e.ei);
					if (!z) return [];
					const a = z.attributes;
					return [
						{
							entity: e.ei,
							eintrag: e.di!,
							quelle: e.pl,
							schluessel: e.tk ?? null,
							name: text(a.friendly_name) ?? e.ei,
							stand: z.state,
							einheit: text(a.unit_of_measurement),
							klasse: text(a.device_class),
							versteckt: e.hb === true,
							seit: z.last_changed ?? '',
							...(text(a.battery_size) ? { zelle: { typ: text(a.battery_size)!, anzahl: Number(a.battery_quantity) || null } } : {}),
							...(Array.isArray(a.hvac_modes) ? { betriebsarten: a.hvac_modes.map(String) } : {})
						}
					];
				})
			}
		];
	});
}
