/**
 * Home Assistant über die REST-API. Adresse und Token stehen in den
 * Einstellungen (zugang.ts), sonst gelten HA_URL und HA_TOKEN.
 *
 * Gelesen wird über `/api/states`, nicht `/api/template`: Das Template-
 * Ende verlangt einen Admin, Pleje läuft aber mit dem eigenen Benutzer
 * `pleje` ohne Adminrechte. Die ganze Liste (2026-12: ~4000 Entities,
 * 2 MB, 0,2 s) kommt einmal und gilt 30 Sekunden.
 */
import { HA_APP_SLUG, HA_TOKEN, HA_URL } from '$app/env/private';
import { gemerkt, json_holen } from './abruf';
import { geaendert } from './ereignisse';
import { fragen } from './ha_socket';
import { kopf, verbindung } from './zugang';
import { aufzaehlen } from '#lib/aufzaehlen';
import { ha_deuten } from '#lib/zugang';
import { heute, ist_tag, tage_bis, tagesende, uhr, type Termin } from '#lib/faellig';

export const ha = verbindung({
	dienst: 'ha',
	name: 'Home Assistant',
	schluessel: 'den Token',
	beispiel: 'https://homeassistant.example.net',
	umgebung: () => ({ url: HA_URL, schluessel: HA_TOKEN }),
	// Der Supervisor kann beim Start schon den Zugang liefern, aber noch keinen App-Slug.
	fest: () => Boolean(HA_APP_SLUG) || HA_URL?.replace(/\/$/, '') === 'http://supervisor/core',
	pfad: '/api/config',
	deuten: ha_deuten
});

export type HaZustand = {
	entity_id: string;
	state: string;
	attributes: Record<string, unknown>;
	last_changed: string;
};

/** Sagt jemandem, warum gerade nichts kommt. Nur beim Hochfahren weiß Pleje den Grund, und dann lohnt sich das Warten. */
class StartetGerade extends Error {}
export const ha_schweigt = (e: unknown) => (e instanceof StartetGerade ? 'Home Assistant startet gerade.' : 'Home Assistant antwortet gerade nicht.');

const MINUTE = 60_000;
/** Seit wann Home Assistant nicht antwortet, `null`, solange es geht. */
let weg_seit: number | null = null;
let nachsehen: ReturnType<typeof setTimeout> | undefined;

/**
 * Startet Home Assistant neu, fragt seine Integration sofort nach, und Pleje
 * kennt von dort noch nichts: Batterien stehen auf „unbekannt“, und Aufgaben
 * mit einem Zähler von dort können fehlen. Von selbst fragt sie erst nach einer
 * halben Stunde wieder. Also sieht Pleje nach und sagt Bescheid, sobald es geht.
 */
function ha_antwortet(ja: boolean) {
	if (!ja) {
		if (weg_seit === null) {
			weg_seit = Date.now();
			geaendert('verbund');
		}
		// Meist startet es nur neu. Nach zehn Minuten genügt, dass Pleje ohnehin alle fünf liest.
		if (nachsehen || Date.now() - weg_seit > 10 * MINUTE) return;
		nachsehen = setTimeout(() => {
			nachsehen = undefined;
			void ha_zustaende().catch(() => undefined);
		}, MINUTE / 2);
		nachsehen.unref();
	} else if (weg_seit !== null) {
		clearTimeout(nachsehen);
		nachsehen = undefined;
		weg_seit = null;
		geaendert('pflege', 'batterien');
		// Gleich nach dem Start schweigen manche Geräte noch einen Moment.
		setTimeout(() => geaendert('pflege', 'batterien'), 2 * MINUTE).unref();
	}
}

/** Alle Zustände, nach Entity-ID. */
export function ha_zustaende(): Promise<Map<string, HaZustand>> {
	return gemerkt('ha:states', async () => {
		const z = await ha.noetig();
		try {
			// Beim Hochfahren antwortet Home Assistant schon, aber die Hälfte der Entities fehlt noch. Dann lieber wie „nicht erreichbar“.
			const { state } = await json_holen<{ state?: string }>(`${z.url}/api/config`, { headers: kopf(z) });
			if (state !== undefined && state !== 'RUNNING') throw new StartetGerade('Home Assistant startet gerade.');
			const liste = await json_holen<HaZustand[]>(`${z.url}/api/states`, { headers: kopf(z) });
			ha_antwortet(true);
			return new Map(liste.map((z) => [z.entity_id, z]));
		} catch (e) {
			ha_antwortet(false);
			throw e;
		}
	});
}

/** Das von der Integration eingerichtete Lesekonto darf keinen Dienst ausführen. */
export const ha_lesekonto = async () => Boolean((await ha.zeile())?.ueberId);

export async function ha_dienst(domain: string, dienst: string, daten: Record<string, unknown>) {
	const z = await ha.noetig();
	return json_holen<unknown>(`${z.url}/api/services/${domain}/${dienst}`, {
		method: 'POST',
		headers: kopf(z),
		body: JSON.stringify(daten)
	});
}

type Wettertag = { datetime: string; templow?: number; precipitation?: number };

/** Das Lesekonto der Integration abonniert die Vorhersage, ohne einen Gerätedienst aufzurufen. */
export async function ha_vorhersage(entity: string | null) {
	if (!entity) return [];
	const z = await ha.noetig();
	if (await ha_lesekonto()) {
		const [tage] = await fragen(z, [{ type: 'weather/subscribe_forecast', entity_id: entity, forecast_type: 'daily' }]);
		return Array.isArray(tage) ? tage as Wettertag[] : [];
	}
	const r = await json_holen<{
		service_response?: Record<string, { forecast?: Wettertag[] }>;
	}>(`${z.url}/api/services/weather/get_forecasts?return_response`, {
		method: 'POST',
		headers: kopf(z),
		body: JSON.stringify({ entity_id: entity, type: 'daily' })
	});
	return r.service_response?.[entity]?.forecast ?? [];
}

/** Die erste weather-Entity, die es gibt; „home“ geht vor (so heißt die ab Werk). */
export async function ha_wetter_entity(): Promise<string | null> {
	const alle = [...(await ha_zustaende()).keys()].filter((e) => e.startsWith('weather.')).sort();
	return alle.find((e) => /home|zuhause/.test(e)) ?? alle[0] ?? null;
}

export type HaTermin = { summary?: string | null; start?: { date?: string; dateTime?: string } };

/** Termine eines Kalenders von gestern an für gut ein Jahr. */
export async function ha_termine(entity: string): Promise<HaTermin[]> {
	const z = await ha.noetig();
	const tag_ms = 86_400_000;
	const p = new URLSearchParams({ start: new Date(Date.now() - tag_ms).toISOString(), end: new Date(Date.now() + 370 * tag_ms).toISOString() });
	return json_holen<HaTermin[]>(`${z.url}/api/calendars/${encodeURIComponent(entity)}?${p}`, { headers: kopf(z) });
}

/** Ein ganzer Tag gilt ab mittags als vorbei: Was vormittags abgeholt wird, steht nachmittags nicht mehr da. */
const GANZTAGS_BIS = '12:00';

/** Je Tag einer, mit allem, was dort steht. Rein, getestet. */
export function termine_ordnen(roh: HaTermin[]): Termin[] {
	const tage = new Map<string, { was: string[]; bis: string }>();
	for (const r of roh) {
		const beginn = r.start?.dateTime ? new Date(r.start.dateTime) : null;
		const tag = r.start?.date ?? (beginn && !Number.isNaN(beginn.getTime()) ? heute(beginn) : null);
		if (!ist_tag(tag)) continue;
		const bis = beginn ? uhr(beginn) : GANZTAGS_BIS;
		// Mancher Kalender schreibt „Weihnachts&shy;bäume“.
		const was = (r.summary ?? '').replace(/&shy;|\u00ad/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Termin';
		const da = tage.get(tag) ?? { was: [], bis };
		tage.set(tag, { was: da.was.includes(was) ? da.was : [...da.was, was], bis: da.bis > bis ? da.bis : bis });
	}
	return [...tage].map(([tag, t]) => ({ tag, was: aufzaehlen(t.was), bis: t.bis })).sort((a, b) => (a.tag < b.tag ? -1 : 1));
}

/** Der Kalender, den die Integration von Pleje in Home Assistant anlegt: `calendar.pleje_pflege`. */
const EIGENER = /^calendar\.pleje(_|$)/;

/**
 * Kalender zum Auswählen, nach Namen. Der eigene fehlt: Eine Aufgabe, die nach
 * ihm ginge, stünde selbst darin und rückte mit jedem Lesen weiter vor.
 */
export async function ha_kalender(): Promise<{ entity: string; name: string }[]> {
	return [...(await ha_zustaende()).values()]
		.filter((z) => z.entity_id.startsWith('calendar.') && !EIGENER.test(z.entity_id))
		.map((z) => ({ entity: z.entity_id, name: text(z.attributes.friendly_name) ?? z.entity_id }))
		.sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/** Nur erlaubte Zeichen in Entity-IDs. */
export const entity_gueltig = (e: string) => /^[a-z_]+\.[a-z0-9_]+$/.test(e);

/** Was Home Connect zu einem Ereignis wie „Salz fast leer“ meldet. `confirmed`: am Gerät weggedrückt, das Salz fehlt trotzdem. */
const WORTE: Record<string, number> = { on: 1, off: 0, present: 1, confirmed: 1 };

/** Ein Zustand als Zahl, `null`, wenn keine darin steckt. Rein, getestet. */
export function als_zahl(z: Pick<HaZustand, 'state' | 'attributes'>, jetzt = Date.now()): number | null {
	const w = z.state;
	if (w in WORTE) return WORTE[w];
	// „Nächster Filterwechsel“: die Tage bis dahin.
	if (z.attributes.device_class === 'timestamp' || z.attributes.device_class === 'date') return tage_bis(w, new Date(jetzt));
	return w === '' || Number.isNaN(Number(w)) ? null : Number(w);
}

/**
 * Zustände als Zahl: Zahlen bleiben Zahlen, on/off wird 1/0, ein Datum die
 * Tage bis dahin, alles andere (unavailable, unknown) null. Was es in HA
 * nicht gibt, fehlt.
 */
export async function ha_zahlen(entities: string[]): Promise<Map<string, number | null>> {
	const m = new Map<string, number | null>();
	const gesucht = [...new Set(entities)];
	if (!gesucht.length) return m;
	const alle = await ha_zustaende();
	for (const e of gesucht) {
		const z = alle.get(e);
		if (z) m.set(e, als_zahl(z));
	}
	return m;
}

/**
 * Stand einer Entity am Ende eines vergangenen Tages, aus dem Verlauf von
 * Home Assistant. Der reicht ab Werk zehn Tage zurück; davor null.
 */
export async function ha_stand_am(entity: string, tag: string): Promise<number | null> {
	if (!entity_gueltig(entity)) return null;
	const z = await ha.noetig();
	const ende = tagesende(tag);
	const p = new URLSearchParams({ filter_entity_id: entity, end_time: ende.toISOString(), minimal_response: '', no_attributes: '' });
	const r = await json_holen<{ state: string }[][]>(`${z.url}/api/history/period/${encodeURIComponent(new Date(ende.getTime() - 60_000).toISOString())}?${p}`, { headers: kopf(z) });
	const zahl = Number(r[0]?.at(-1)?.state || NaN);
	return Number.isNaN(zahl) ? null : zahl;
}

export type HaBatterie = {
	entity: string;
	/** device_id; fehlt sie in Battery Notes, `entity:<Quell-Entity>`. */
	id: string;
	name: string | null;
	stand: string;
	typ: string | null;
	anzahl: number | null;
	ersetzt: string | null;
	seit: string;
	/** Die Entity, aus der Battery Notes liest. */
	quelle: string | null;
	/** Davon steht nur noch der Name da: Battery Notes ist nicht geladen oder findet das Gerät nicht mehr. */
	verwaist?: boolean;
};

const text = (w: unknown) => (typeof w === 'string' && w ? w : null);

/** Alle Batterien aus Battery Notes (`sensor.*_battery_plus`). */
export async function ha_batterien(): Promise<HaBatterie[]> {
	const alle = await ha_zustaende();
	return [...alle.values()]
		.filter((z) => z.entity_id.startsWith('sensor.') && z.entity_id.endsWith('_battery_plus'))
		.map((z) => {
			const a = z.attributes;
			return {
				entity: z.entity_id,
				id: text(a.device_id) ?? `entity:${text(a.source_entity_id) ?? z.entity_id}`,
				name: text(a.device_name) ?? text(a.friendly_name),
				stand: z.state,
				typ: text(a.battery_type),
				anzahl: Number(a.battery_quantity) || null,
				ersetzt: text(a.battery_last_replaced),
				seit: z.last_changed,
				quelle: text(a.source_entity_id),
				verwaist: a.restored === true
			};
		});
}

/** Ziel für `battery_notes.set_battery_replaced` aus unserer Batterie-ID. */
export const batterie_ziel = (id: string) => (id.startsWith('entity:') ? { source_entity_id: id.slice(7) } : { device_id: id });
