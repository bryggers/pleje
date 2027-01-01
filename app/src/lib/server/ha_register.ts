/**
 * Geräte, Entities und Räume aus Home Assistant. Die Listen gibt es nur über
 * die Websocket-Schnittstelle, nicht über REST. Lesen darf sie jeder
 * Benutzer, auch der von Pleje ohne Adminrechte.
 *
 * Pleje fragt einmal und legt wieder auf. Die Antwort gilt fünf Minuten, für
 * die Seite zum Übernehmen fragt es frisch. Für die Batterien genügen die
 * letzten Listen: Der Stand selbst kommt über REST.
 */
import { gemerkt, noch_da, vergessen } from './abruf';
import { ha, ha_zustaende } from './ha';
import { grund } from './log';
import { fragen } from './ha_socket';
export { websocket_adresse } from './ha_socket';
import type { HaGeraet } from '#lib/ha_geraete';
import { geraete_zusammensetzen, type Register, type RohEntity, type RohGeraet, type RohRaum } from '#lib/ha_zusammen';

const SPEICHER_MS = 5 * 60_000;
/** So lange fragt Pleje nach einem Fehlschlag nicht wieder: Sonst wartete jede Seite von vorn. */
const PAUSE_MS = 60_000;
/** Gibt es noch gar keine Liste, wartet eine Seite höchstens so lange. */
const WARTEN_MS = 3000;

const LISTEN = ['config/device_registry/list', 'config/entity_registry/list_for_display', 'config/area_registry/list'] as const;

/**
 * Wie dringend: `gleich` nimmt, was da ist, und wartet sonst nicht lange, `geduldig` wartet, bis Home Assistant geantwortet hat,
 * `frisch` fragt in jedem Fall neu und nimmt nichts Altes.
 */
export type Eile = 'gleich' | 'geduldig' | 'frisch';

const spaetestens = <T>(p: Promise<T>, ms: number): Promise<T> => {
	let uhr: ReturnType<typeof setTimeout>;
	return Promise.race([p, new Promise<never>((_, nein) => (uhr = setTimeout(nein, ms, new Error('Home Assistant braucht für seine Geräte länger.'))))]).finally(() => clearTimeout(uhr));
};

/** Die drei Listen. Die letzten gelten einen Tag lang weiter, Pleje frischt sie im Hintergrund auf: So wartet keine Seite darauf. */
export async function ha_register(eile: Eile = 'gleich'): Promise<Register> {
	const z = await ha.noetig();
	// Mit Adresse und Token im Namen: Nach einem Wechsel gilt nichts vom alten Home Assistant, auch kein Fehlschlag.
	const [jetzt, letzte, pause] = ['jetzt', 'letzte', 'pause'].map((x) => `register:${x}:${z.url}\n${z.schluessel}`);
	const holen = () => {
		const p = gemerkt(
			jetzt,
			async () => {
				const [geraete, entities, raeume] = await fragen(z, LISTEN);
				const wert: Register = { geraete: (geraete ?? []) as RohGeraet[], entities: (entities as { entities?: RohEntity[] } | null)?.entities ?? [], raeume: (raeume ?? []) as RohRaum[] };
				vergessen(letzte);
				void gemerkt(letzte, async () => wert, 24 * 3600_000);
				return wert;
			},
			SPEICHER_MS
		);
		p.catch((e) => {
			console.warn('Pleje: Geräte aus Home Assistant nicht lesbar:', grund(e));
			void gemerkt(pause, async () => e, PAUSE_MS);
		});
		return p;
	};
	if (eile === 'frisch') {
		vergessen(jetzt);
		return holen();
	}
	const da = noch_da<Register>(letzte);
	const gescheitert = await noch_da<unknown>(pause);
	if (da) {
		if (!gescheitert && !noch_da(jetzt)) void holen().catch(() => undefined);
		return da;
	}
	if (gescheitert) throw gescheitert;
	return eile === 'geduldig' ? holen() : spaetestens(holen(), WARTEN_MS);
}

/** Alle Geräte mit ihren Entities. Wirft, wenn Home Assistant sie nicht nennt. */
export async function ha_geraete(eile: Eile = 'gleich'): Promise<HaGeraet[]> {
	const [r, z] = await Promise.all([ha_register(eile), ha_zustaende()]);
	return geraete_zusammensetzen(r, z);
}
