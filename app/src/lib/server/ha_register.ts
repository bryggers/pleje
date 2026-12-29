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
import type { Zugang } from './zugang';
import type { HaGeraet } from '#lib/ha_geraete';
import { geraete_zusammensetzen, type Register, type RohEntity, type RohGeraet, type RohRaum } from '#lib/ha_zusammen';

const ZEITLIMIT_MS = 8000;
const SPEICHER_MS = 5 * 60_000;
/** So lange fragt Pleje nach einem Fehlschlag nicht wieder: Sonst wartete jede Seite von vorn. */
const PAUSE_MS = 60_000;
/** Gibt es noch gar keine Liste, wartet eine Seite höchstens so lange. */
const WARTEN_MS = 3000;

const LISTEN = ['config/device_registry/list', 'config/entity_registry/list_for_display', 'config/area_registry/list'] as const;

/** Der Supervisor hat seinen eigenen Weg, sonst liegt sie neben der REST-Schnittstelle. */
export const websocket_adresse = (url: string) => `${url.replace(/\/+$/, '').replace(/^http/, 'ws')}${/^https?:\/\/supervisor\/core\/?$/.test(url) ? '/websocket' : '/api/websocket'}`;

/** Stellt alle Fragen in einer Verbindung. Wirft, wenn eine davon scheitert. */
function fragen(z: Zugang, was: readonly string[]): Promise<unknown[]> {
	return new Promise((fertig, scheitern) => {
		const ws = new WebSocket(websocket_adresse(z.url));
		const antworten: unknown[] = [];
		let offen = was.length;
		const ende = (fehler?: string) => {
			clearTimeout(uhr);
			ws.onmessage = ws.onerror = ws.onclose = null;
			ws.close();
			if (fehler) scheitern(new Error(fehler));
			else fertig(antworten);
		};
		const uhr = setTimeout(() => ende('Home Assistant antwortet nicht über Websocket.'), ZEITLIMIT_MS);
		// Der Browser-Baustein nennt keinen Grund, auch Node nicht.
		ws.onerror = () => ende('Die Websocket-Verbindung zu Home Assistant kam nicht zustande.');
		ws.onclose = () => ende('Home Assistant hat die Websocket-Verbindung geschlossen.');
		ws.onmessage = (e) => {
			let m: { type?: string; id?: number; success?: boolean; result?: unknown; error?: { code?: string } };
			try {
				m = JSON.parse(String(e.data));
			} catch {
				return ende('Home Assistant schickt über Websocket etwas anderes als JSON.');
			}
			// `null` ist auch JSON. Hier geworfen, beendete es den ganzen Server.
			if (typeof m !== 'object' || m === null) return ende('Home Assistant schickt über Websocket etwas anderes als erwartet.');
			if (m.type === 'auth_required') ws.send(JSON.stringify({ type: 'auth', access_token: z.schluessel }));
			else if (m.type === 'auth_invalid') ende('Home Assistant lehnt den Token über Websocket ab.');
			else if (m.type === 'auth_ok') was.forEach((type, i) => ws.send(JSON.stringify({ id: i + 1, type })));
			else if (m.type === 'result' && m.id) {
				if (!m.success) return ende(`Home Assistant lehnt „${was[m.id - 1]}“ ab: ${m.error?.code ?? 'ohne Grund'}.`);
				antworten[m.id - 1] = m.result;
				if (--offen === 0) ende();
			}
		};
	});
}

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
