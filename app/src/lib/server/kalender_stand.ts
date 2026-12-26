/**
 * Kalender aus Home Assistant, für Aufgaben nach einem Kalender. Pleje liest
 * sie alle halbe Stunde und merkt sich in der Tabelle `einstellung`, was
 * darin stand. Das gilt weiter, wenn Home Assistant schweigt, auch nach einem
 * Neustart von Pleje: Sonst wüsste um 19 Uhr niemand, dass morgen der Müll
 * geholt wird.
 *
 * Vergangenes bleibt ein Jahr lang stehen, denn die meisten Kalender nennen
 * nur Kommendes. So weiß Pleje beim Nachtragen, welche Tonne es war.
 */
import { gemerkt, noch_da, vergessen } from './abruf';
import { einstellung_lesen, einstellung_setzen, einstellungen_loeschen } from './einstellung';
import { ha, ha_termine, ha_zustaende, termine_ordnen } from './ha';
import { grund } from './log';
import { heute, ist_tag, plus, type Termin } from '#lib/faellig';

const MINUTE = 60_000;
const TAG = 24 * 60 * MINUTE;
const FRISCH_MS = 30 * MINUTE;
/** So lange gilt der letzte Stand, wenn der Kalender schweigt, wie bei den Zählern. */
const GILT_MS = 14 * TAG;
/** Länger wartet niemand auf Home Assistant, wenn Pleje den letzten Stand noch kennt. */
const GEDULD_MS = 1500;
/** Kam keine Antwort, fragt Pleje so bald nicht wieder: Eine Seite fragt mehrmals nacheinander. */
const PAUSE_MS = 20_000;
/** Stand eben noch etwas darin und jetzt gar nichts: Oft lädt Home Assistant nach einem Neustart erst. So lange gilt das Alte. */
const LEER_GLAUBEN_MS = 3 * 60 * MINUTE;
const BEHALTEN_TAGE = 370;

/**
 * `am`: zuletzt gelesen. `von`: aus welchem Home Assistant. `ab`: Von diesem Tag an fehlt nichts. `leer_seit`: seit
 * wann Home Assistant nichts mehr nennt.
 */
type Stand = { am: number; von: string; ab: string; leer_seit?: number; termine: Termin[] };
export type Kalender = Pick<Stand, 'ab' | 'termine'>;

const zuletzt = new Map<string, Stand>();
const geschrieben = new Map<string, number>();
/** Wann die Antwort begann, die gerade gilt: Eine ältere kommt manchmal später an. */
const begonnen = new Map<string, number>();
/** Seit wann die Antwort aussteht: Wer dazukommt, wartet nicht noch einmal so lange. */
const unterwegs = new Map<string, number>();
const schweigt = new Set<string>();
const fehlt = new Set<string>();

/** Wie nach einem Neustart. */
export function kalender_vergessen() {
	for (const m of [zuletzt, geschrieben, begonnen, unterwegs, schweigt, fehlt]) m.clear();
	vergessen('ha:termine');
}

/** Home Assistant antwortet nicht, und Pleje weiß auch von früher nichts. Dann lohnt es, gleich noch einmal zu fragen. */
export const kalender_schweigt = (entity: string) => schweigt.has(entity);
/** Home Assistant antwortet, kennt diesen Kalender aber nicht: umbenannt oder entfernt. */
export const kalender_fehlt = (entity: string) => fehlt.has(entity);

const ist_termin = (t: Partial<Termin> | null): t is Termin => ist_tag(t?.tag) && typeof t?.was === 'string' && typeof t.bis === 'string';

/** `von`: Nach einem Umzug gilt nicht, was im Kalender eines anderen Haushalts stand. */
async function letzter_stand(entity: string, von: string): Promise<Stand | undefined> {
	if (!zuletzt.has(entity)) {
		const roh = await einstellung_lesen(`kalender:${entity}`);
		try {
			const s = JSON.parse(roh ?? '') as Stand;
			if (typeof s.am === 'number' && typeof s.von === 'string' && ist_tag(s.ab)) zuletzt.set(entity, { ...s, termine: s.termine.filter(ist_termin) });
		} catch {
			// Noch nie gelesen.
		}
	}
	const s = zuletzt.get(entity);
	return s?.von === von ? s : undefined;
}

/** Schreibt nur, was sich geändert hat, und zweimal am Tag, dass es noch gilt. */
async function merken(entity: string, stand: Stand) {
	const alt = zuletzt.get(entity);
	zuletzt.set(entity, stand);
	const gleich = alt && JSON.stringify({ ...alt, am: 0 }) === JSON.stringify({ ...stand, am: 0 });
	if (gleich && stand.am - (geschrieben.get(entity) ?? 0) < TAG / 2) return;
	try {
		await einstellung_setzen(`kalender:${entity}`, JSON.stringify(stand));
		geschrieben.set(entity, stand.am);
	} catch (e) {
		// Beim nächsten Lesen noch einmal.
		geschrieben.delete(entity);
		console.warn(`Pleje: Kalender ${entity} nicht gemerkt:`, grund(e));
	}
}

/** Was Home Assistant jetzt nennt, dazu, was schon vorbei ist. Rein, getestet. */
export function zusammenfuehren(neu: Termin[], alt: Kalender | undefined, h: string): Kalender {
	const vorbei = (alt?.termine ?? []).filter((t) => t.tag < h && t.tag >= plus(h, -BEHALTEN_TAGE, 'tage') && !neu.some((n) => n.tag === t.tag));
	return {
		// Gefragt wird von gestern an.
		ab: alt && alt.ab < h ? alt.ab : plus(h, -1, 'tage'),
		termine: [...vorbei, ...neu].sort((a, b) => (a.tag < b.tag ? -1 : 1))
	};
}

async function lesen(entity: string, von: string): Promise<Kalender> {
	const beginn = performance.now();
	const neu = termine_ordnen(await ha_termine(entity));
	const alt = await letzter_stand(entity, von);
	if (alt && beginn < (begonnen.get(entity) ?? 0)) return alt;
	begonnen.set(entity, beginn);
	const am = Date.now();
	const h = heute();
	const kommt = (l: Termin[]) => l.some((t) => t.tag >= h);
	const leer_seit = alt && !kommt(neu) && kommt(alt.termine) ? (alt.leer_seit ?? am) : undefined;
	const stand: Stand = leer_seit !== undefined && am - leer_seit < LEER_GLAUBEN_MS ? { ...alt!, leer_seit } : { am, von, ...zusammenfuehren(neu, alt, h) };
	await merken(entity, stand);
	return stand;
}

/** Ein Kalender, oder `null`: Den gibt es nicht, oder es weiß gerade niemand, was darin steht. */
async function kalender_lesen(entity: string, von: string): Promise<Kalender | null> {
	const ohne_antwort = `ha:termine-ohne:${entity}`;
	const eben = noch_da<Kalender | null>(ohne_antwort);
	if (eben) return eben;
	const alt = await letzter_stand(entity, von);
	const gilt = alt && Date.now() - alt.am < GILT_MS ? alt : null;
	const frisch = gemerkt(
		`ha:termine:${entity}`,
		() => {
			unterwegs.set(entity, performance.now());
			return lesen(entity, von).finally(() => unterwegs.delete(entity));
		},
		FRISCH_MS
	);
	try {
		const seit = unterwegs.get(entity);
		// Hängt Home Assistant, genügt der letzte Stand. Der neue kommt nach.
		const da = gilt && seit !== undefined ? await Promise.race([frisch, new Promise<null>((r) => setTimeout(r, Math.max(0, GEDULD_MS - (performance.now() - seit)), null))]) : await frisch;
		schweigt.delete(entity);
		if (da) fehlt.delete(entity);
		return da ?? gilt;
	} catch (e) {
		console.warn(`Pleje: Kalender ${entity} nicht erreichbar:`, grund(e));
		// Hat Home Assistant geantwortet und kennt ihn nicht mehr, muss jemand etwas ändern.
		const zustaende = typeof (e as { status?: unknown }).status === 'number' ? await ha_zustaende().catch(() => null) : null;
		const weg = zustaende !== null && !zustaende.has(entity);
		const sonst = weg ? null : gilt;
		if (weg) fehlt.add(entity);
		if (weg || gilt) schweigt.delete(entity);
		else schweigt.add(entity);
		return gemerkt(ohne_antwort, async () => sonst, PAUSE_MS);
	}
}

/** Je Kalender, was darin steht, auch Vergangenes. Fehlt einer, weiß Pleje ihn gerade nicht. */
export async function kalender_aus_ha(entities: string[]): Promise<Map<string, Kalender>> {
	if (!entities.length) return new Map();
	if (!(await ha.bereit())) {
		// Getrennt: Wer danach ein anderes Home Assistant verbindet, hat auch andere Termine.
		kalender_vergessen();
		await einstellungen_loeschen('kalender:');
		return new Map();
	}
	const { url } = await ha.noetig();
	const l = await Promise.all([...new Set(entities)].map(async (e) => [e, await kalender_lesen(e, url)] as const));
	return new Map(l.filter((x): x is [string, Kalender] => x[1] !== null));
}
