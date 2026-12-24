/**
 * Zufällige, wiederholbare Abläufe gegen ein einfaches Gegenmodell: Ein Haushalt hakt ab, nimmt zurück, verschiebt,
 * zählt Material und wechselt Batterien. Zähler laufen, springen und setzen aus, Home Assistant, Styr und Vink sind mal
 * weg, Tage und Monate vergehen, und die Fünf-Minuten-Läufe laufen dazwischen und zugleich. Nach jedem Schritt muss
 * Pleje genau das sagen, was das Modell weiß.
 *
 * Eine Saat bestimmt alles. Scheitert eine, steht der auf das Nötigste eingedampfte Ablauf in der Meldung.
 * Mehr davon: `AB=1000 SAATEN=500 SCHRITTE=20 SEKUNDEN=600 npx vitest run tests/zustand.test.ts`, eine bestimmte: `AB=17 SAATEN=1`.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';

const { schluessel, verschickt, vm } = vi.hoisted(() => ({
	schluessel: { VAPID_PUBLIC_KEY: 'oeffentlich', VAPID_PRIVATE_KEY: 'privat', VAPID_SUBJECT: 'mailto:pleje@example.net' },
	verschickt: [] as { titel: string; text: string }[],
	/** VictoriaMetrics, wenn es da ist: je Objekt der ganze Verlauf, Sekunde und Wert. */
	vm: { an: false, verlauf: new Map<string, [number, number][]>() }
}));
vi.mock('web-push', () => ({ sendNotification: async (_: unknown, m: string) => void verschickt.push(JSON.parse(m)), setVapidDetails: () => undefined, WebPushError: class extends Error {} }));
vi.mock('$app/env/public', async (echt) => ({ ...(await echt<object>()), ...schluessel }));
vi.mock('$app/env/private', async (echt) => ({ ...(await echt<object>()), ...schluessel }));
vi.mock('../src/lib/server/vm.ts', () => {
	/** Letzter Wert bis zu diesem Zeitpunkt, höchstens so alt. */
	const zuletzt = (o: string, t: number, fenster: number) => vm.verlauf.get(o)?.findLast(([s]) => s <= t && s > t - fenster)?.[1] ?? null;
	return {
		vm_bereit: () => vm.an,
		vmalert_bereit: () => false,
		reihe: async (o: string) => (vm.verlauf.has(o) ? o : null),
		vm_wert: async () => null,
		zaehler_am: async (e: string, tag: string) => (vm.an ? zuletzt(e.split('.')[1], Math.min(Date.now(), Date.parse(`${tag}T22:59:59Z`)) / 1000, 60 * 86400) : null),
		vm_verlauf: async (q: string, von: number, bis: number) => {
			const o = q.match(/\((\w+)\[/)![1];
			return Array.from({ length: Math.floor((bis - von) / 3600) + 1 }, (_, i) => von + i * 3600)
				.map((t) => [t, zuletzt(o, t, 86400)] as [number, number | null])
				.filter(([, w]) => w !== null);
		},
		stumme_geraete: async () => new Map()
	};
});

import { db } from '#lib/server/db';
import { aufgabe, batteriewechsel, benutzer, bestellung, erledigt, material, pushAnmeldung, zugang } from '#lib/server/db/schema';
import { vergessen } from '#lib/server/abruf';
import { erledigen_aktion, zuruecknehmen_aktion } from '#lib/server/aktionen';
import { abend_pruefen } from '#lib/server/abend';
import { aufgabe_entfernen_aktion, aufgabe_sichern_aktion, auslassen_aktion, geraet_entfernen_aktion, verschieben_aktion } from '#lib/server/bearbeiten';
import { zuhoeren } from '#lib/server/ereignisse';
import { erkennen } from '#lib/server/erkennen';
import { angekommen_aktion, angekommen_zurueck_aktion, auffuellen_aktion, auffuellen_zurueck_aktion, bestand_setzen, bestellen_aktion, stornieren_aktion, verbrauch_nachziehen } from '#lib/server/material';
import { aufgaben_mit_stand, batterie_gewechselt, batterien_mit_stand, batterien_uebernehmen, batteriewechsel_loeschen } from '#lib/server/pflege';
import { kurz_auf_null } from '#lib/server/quelle';
import { staende_nachziehen } from '#lib/server/staende';
import { alarme_melden, vink_melden_setzen, vink_vergessen } from '#lib/server/vink';
import { faellige_melden, vergessen_alles } from '#lib/server/waechter';
import { woche_pruefen } from '#lib/server/woche';
import { faelligkeit, type AufgabeRegel } from '#lib/faellig';
import { jahresplan, termine, type JahrAufgabe } from '#lib/jahr';
import { geraet_neu, leeren } from './hilfe';
import { HA, STYR, STYR_KEY, TOKEN, VINK, VINK_KEY, welt } from './falsche_welt';

/* --- Zufall und Kalender, bewusst ohne lib/faellig.ts gerechnet --------------------- */

/** mulberry32: dieselbe Saat, dieselbe Folge. */
function wuerfel(saat: number) {
	let a = saat >>> 0;
	const z = () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	return { z, ganz: (von: number, bis: number) => zwischen(von, bis, z()), aus: <T>(l: readonly T[]): T => l[Math.floor(z() * l.length)], mal: (p: number) => z() < p };
}
type Wuerfel = ReturnType<typeof wuerfel>;
/** Eine Zahl von 0 bis 1 als Wahl aus einer Liste oder als ganze Zahl. */
const waehle = <T>(l: readonly T[], z: number): T | undefined => l[Math.floor(z * l.length)];
const zwischen = (von: number, bis: number, z: number) => von + Math.floor(z * (bis - von + 1));

const TAG = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });
const UHR = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
/** Kalendertag als laufende Nummer und zurück. */
const nr = (t: string) => Date.parse(`${t}T00:00:00Z`) / 864e5;
const tg = (n: number) => new Date(n * 864e5).toISOString().slice(0, 10);
const monat = (n: number) => Number(tg(n).slice(5, 7));
/** 1 = Montag … 7 = Sonntag. */
const wochentag = (n: number) => ((n + 3) % 7) + 1;
const erster = (j: number, m: number) => Date.UTC(j, m - 1, 1) / 864e5;
const letzter_des_monats = (n: number) => erster(Number(tg(n).slice(0, 4)), monat(n) + 1) - 1;
function plus(t: string, wert: number, einheit: string): string {
	if (einheit === 'tage' || einheit === 'wochen') return tg(nr(t) + wert * (einheit === 'tage' ? 1 : 7));
	const [j, m, d] = t.split('-').map(Number);
	const e = erster(j, m + wert * (einheit === 'jahre' ? 12 : 1));
	return tg(Math.min(e + d - 1, letzter_des_monats(e)));
}

/* --- Gegenmodell: Fälligkeit nach docs/architektur.md ------------------------------ */

/** `am`: für diesen Tag zählt es. `eingetragen`: an diesem geschah es; ein Auslassen steht oft unter einem späteren. */
type Eintrag = { id: number; am: string; eingetragen: string; quelle: string; stand: number; verschoben: string | null; weg?: [Mat, number]; bestellung?: number };
/** `offen`: was unterwegs ist, Kennung und Menge. */
type Mat = { id: number; name: string; bestand: number | null; offen: Map<number, number> };
type Zaehler = { entity: string; wahr: number; voll: number };
type Auf = {
	id: number;
	titel: string;
	art: string;
	wert?: number;
	einheit?: string;
	wochentag?: number | null;
	start?: string | null;
	monate?: number[];
	wetter?: string | null;
	tage?: number;
	bezug?: Auf;
	schwelle?: number;
	richtung?: 'ab' | 'auf';
	geraet?: Zaehler;
	/** Läufe: der Stand, ab dem es ohne Eintrag zählt. */
	basis?: number;
	wichtig: boolean;
	angelegt: string;
	verschoben: string | null;
	aktiv: boolean;
	eintraege: Eintrag[];
	material?: Mat;
	menge: number;
	/** Zuletzt wirklich gemacht: Zweimal in einer Woche zählt als einmal, das bleibt hier außen vor. */
	gemacht: number;
};
/** Die Vorhersage aus Home Assistant: Tiefstwerte ab heute. */
type Wetter = { tag: string; min: number }[];
type Stand = { stand: string; faellig_am: string | null };

const summe = (m: Map<number, number>) => [...m.values()].reduce((s, n) => s + n, 0);
const letzter = (a: Auf) => a.eintraege.reduce<Eintrag | null>((x, e) => (!x || e.am > x.am || (e.am === x.am && e.id > x.id) ? e : x), null);
const nach_tagen = (t: number) => (t < 0 ? 'ueberfaellig' : t <= 7 ? 'woche' : t <= 30 ? 'bald' : 'spaeter');

/** Der nächste Termin für Abstände und Monate. */
function termin(a: Auf): string {
	const l = letzter(a)?.am ?? null;
	if (a.art === 'intervall') {
		const gemacht = l ?? a.start ?? null;
		if (!a.wochentag) return plus(gemacht ?? a.angelegt, a.wert!, a.einheit!);
		// Bis zu drei Tage früher oder später zählt für denselben Wochentag.
		let n = gemacht ? nr(gemacht) + a.wert! * 7 - 3 : nr(a.angelegt);
		while (wochentag(n) !== a.wochentag) n++;
		return tg(n);
	}
	const j = Number((l ?? a.angelegt).slice(0, 4));
	const erste = [j - 1, j, j + 1, j + 2].flatMap((x) => a.monate!.map((m) => erster(x, m)));
	if (!l) return tg(erste.find((e) => letzter_des_monats(e) >= nr(a.angelegt))!);
	const danach = erste.filter((e) => e > nr(l));
	const davor = letzter_des_monats(erste.filter((e) => e <= nr(l)).at(-1)!);
	// Zwischen zwei Monaten zählt es für den näheren, nach vorn höchstens 45 Tage. Vor dem Frost gemacht, gilt es auch für den Dezember.
	const weit = a.wetter === 'frost' && monat(nr(l)) >= 9 && monat(danach[0]) >= 9 ? 91 : 45;
	const bis = danach[0] - nr(l);
	return tg(danach[davor < nr(l) && bis <= weit && bis < nr(l) - davor ? 1 : 0]);
}

function soll(a: Auf, h: string, wetter: Wetter = []): Stand {
	return a.verschoben && a.verschoben > h ? { stand: 'spaeter', faellig_am: a.verschoben } : ohne_spaeter(a, h, wetter);
}
function ohne_spaeter(a: Auf, h: string, wetter: Wetter): Stand {
	const l = letzter(a);
	const heute = nr(h);
	if (a.art === 'intervall') {
		const basis = l?.am ?? a.start ?? a.angelegt;
		const taeglich = a.wert === 1 && a.einheit === 'tage';
		const am = taeglich && !a.wichtig && termin(a) < h ? h : termin(a);
		const kurz = nr(plus(basis, a.wert!, a.einheit!)) - nr(basis) <= 7;
		return { stand: kurz && am > h ? 'bald' : nach_tagen(nr(am) - heute), faellig_am: am };
	}
	if (a.art === 'saison') {
		const am = termin(a);
		const stand = heute > letzter_des_monats(nr(am)) ? 'ueberfaellig' : h >= am ? 'woche' : nach_tagen(nr(am) - heute);
		const frost = wetter.filter((t) => t.tag >= h && t.min <= 1).map((t) => nr(t.tag));
		// Im Herbst dieses Jahres vor die erste Frostnacht der nächsten fünf Tage.
		const nacht = frost.find((n) => n - heute <= 5);
		if (a.wetter === 'frost' && nacht && stand !== 'ueberfaellig' && monat(heute) >= 9 && monat(nr(am)) >= 9 && am.slice(0, 4) <= h.slice(0, 4)) return { stand: 'woche', faellig_am: tg(Math.max(heute, nacht - 1)) };
		if (a.wetter === 'frostfrei' && h >= am && monat(heute) <= 6 && frost.length) return { stand: 'bald', faellig_am: am };
		return { stand, faellig_am: am };
	}
	if (a.art === 'vorlauf') {
		const b = a.bezug!;
		if (!b.aktiv) return { stand: 'unbekannt', faellig_am: null };
		// Ihr Durchgang beginnt, wenn sie gemacht oder ausgelassen wurde, nicht erst im ausgelassenen Monat.
		const lb = letzter(b);
		const seit = lb ? (lb.am < lb.eingetragen ? lb.am : lb.eingetragen) : (b.start ?? b.angelegt);
		if (l && l.am > seit) return { stand: 'spaeter', faellig_am: null };
		// Zieht der Frost sie vor, muss auch das Kaufen früher sein.
		const am = tg(nr(soll(b, h, wetter).faellig_am!) - a.tage!);
		const versorgt = b.material && (b.material.bestand ?? 0) + summe(b.material.offen) >= b.menge;
		return { stand: versorgt ? 'spaeter' : nach_tagen(nr(am) - heute), faellig_am: am };
	}
	const w = a.geraet!.wahr;
	if (a.art === 'laeufe') {
		const rest = 1 - (w - (l?.stand ?? a.basis!)) / a.schwelle!;
		return { stand: rest <= 0 ? 'ueberfaellig' : rest <= 0.2 ? 'woche' : rest <= 0.5 ? 'bald' : 'spaeter', faellig_am: null };
	}
	// Zwei Tage Ruhe nach dem Erledigen.
	const dran = (a.richtung === 'ab' ? w <= a.schwelle! : w >= a.schwelle!) && !(l && heute - nr(l.am) <= 2);
	return { stand: dran ? 'ueberfaellig' : 'spaeter', faellig_am: null };
}

/* --- Der Haushalt: Welt, Modell und Handgriffe -------------------------------------- */

/** Pleje widerspricht dem Modell. An `was`, der verletzten Regel, erkennt der Eindampfer denselben Fehler. */
class Widerspruch extends Error {
	constructor(
		readonly was: string,
		text: string
	) {
		super(text);
	}
}
/** Beide Listen in jeder Reihenfolge. */
function gleich(was: string, ist: unknown[], sollen: unknown[], wo = '') {
	const [i, s] = [ist, sollen].map((l) => l.map(String).sort().join(', '));
	if (i !== s) throw new Widerspruch(was, `${wo}[${i}] statt [${s}]`);
}

/** `um`: Die neue steckt drin, hat sich aber noch nicht gemeldet. `ha`: der Tag, den Home Assistant als Wechsel führt. */
type Zelle = { id: string; typ: string; anzahl: number; wahr: number; um: number | null; neustart: boolean; ha: string | null; wechsel: Wechsel[]; sensor: { entity_id: string; state: string; last_changed: string; attributes: Record<string, unknown> } };
type Wechsel = { am: string; quelle: string; zellen: number; weg?: true };

const MINUTE = 60_000;
const form = (felder: Record<string, string>) => {
	const f = new FormData();
	for (const [k, v] of Object.entries(felder)) f.set(k, v);
	return { request: { formData: async () => f }, locals: {} } as never;
};

class Haus {
	zeit: number;
	kaffee: Zaehler;
	maeher: Zaehler = { entity: 'sensor.maeher', wahr: 0, voll: 0 };
	spuel: Zaehler;
	aufgaben: Auf[] = [];
	material: Mat[] = [];
	zellen: Zelle[];
	geraet = 0;
	wetter: Wetter = [];
	w!: ReturnType<typeof welt>;
	/** Der Vorrat in Styr und wie er sein sollte. */
	vorrat = [['AAA', 40], ['CR2032', 1]].map(([typ, menge]) => ({ id: `v-${typ}`, name: `Batterien ${typ}`, menge: menge as number, einheit: 'Stück', steht_auf_der_liste: false }));
	zellen_da = new Map(this.vorrat.map((v) => [v.name.split(' ')[1], v.menge]));
	/** Was in Vink feuert, was davon schon vorher feuerte, und was zwischendurch entwarnt wurde: Jede Entwarnung ist eine Mitteilung auf dem Handy. */
	vink: string[] = [];
	feuerte: string[] = [];
	entwarnt: string[] = [];
	/** Ereignisse „wird fällig“, gehört und erwartet. */
	gehoert: string[] = [];
	erwartet: string[] = [];
	stand_zuletzt = new Map<number, string>();
	/** Was sich zurücknehmen lässt, das Jüngste zuletzt. */
	zurueck: { was: string; tun: () => Promise<unknown>; modell: () => void }[] = [];
	/** Verzögert die Antworten von außen, damit sich zwei Läufe ins Gehege kommen. */
	langsam: Wuerfel | null = null;
	erkannt_um = 0;
	ende: () => void = () => {};

	constructor(readonly wurf: Wuerfel) {
		this.zeit = Date.UTC(2026, 0, 1) + wurf.ganz(0, 900) * 864e5 + wurf.ganz(0, 1439) * MINUTE;
		vm.an = wurf.mal(0.3);
		vm.verlauf.clear();
		const voll = wurf.aus([10, 14, 30, 60, 100, 200, 400]);
		this.kaffee = { entity: 'sensor.kaffee', wahr: voll, voll };
		this.spuel = { entity: 'sensor.spuelmaschine', wahr: wurf.ganz(100, 900), voll: 0 };
		this.zellen = [['tuer', 'AAA', 2] as const, ['fenster', 'CR2032', 1] as const].map(([id, typ, anzahl]) => ({
			...{ id, typ, anzahl, wahr: 80, um: null, neustart: false, ha: null, wechsel: [] },
			sensor: { entity_id: `sensor.${id}_battery_plus`, state: '80', last_changed: new Date(this.zeit - 40 * 864e5).toISOString(), attributes: { device_id: id, device_name: id, battery_type: typ, battery_quantity: anzahl, battery_last_replaced: null } }
		}));
	}
	get heute() {
		return TAG.format(this.zeit);
	}
	/** Minuten seit Mitternacht in Berlin. */
	get uhr() {
		const [st, min] = UHR.format(this.zeit).split(':').map(Number);
		return st * 60 + min;
	}
	async vor(minuten: number) {
		this.zeit += minuten * MINUTE;
		vi.setSystemTime(this.zeit);
		await db.execute(sql`update zeit.uhr set jetzt = ${new Date(this.zeit).toISOString()}::timestamptz`);
	}
	aktive = (...arten: string[]) => this.aufgaben.filter((a) => a.aktiv && (!arten.length || arten.includes(a.art)));
	get tabs() {
		return this.material[2];
	}

	async aufbauen() {
		const w = this.wurf;
		await leeren();
		vergessen_alles();
		vink_vergessen(this.zeit - 60 * MINUTE);
		for (let i = 0; i < 40; i++) for (const k of ['a', 'm']) kurz_auf_null(`${k}${i}`, null, 1);
		await this.vor(0);
		await db.insert(zugang).values([{ dienst: 'ha', url: HA, schluessel: TOKEN }, { dienst: 'styr', url: STYR, schluessel: STYR_KEY }, { dienst: 'vink', url: VINK, schluessel: VINK_KEY }]);
		const [anna] = await db.insert(benutzer).values({ benutzername: 'anna', anzeigename: 'Anna' }).returning();
		await db.insert(pushAnmeldung).values({ benutzerId: anna.id, endpunkt: 'https://push.example.net/1', p256dh: 'p', auth: 'a' });
		this.w = welt({ states: { 'weather.home': 'sunny' }, mehr: this.zellen.map((z) => z.sensor), styr: { vorrat: this.vorrat }, vink: {} });
		this.umleiten();
		this.vorhersagen(8);
		for (const z of [this.kaffee, this.maeher, this.spuel]) this.zeigen(z);
		this.geraet = (await geraet_neu('Haus', 'Überall')).id;

		const lauf = { entity: this.spuel.entity, erinnernAb: 5, letzterWert: this.spuel.wahr, letzterWertAm: new Date(this.zeit) };
		const mat = await db.insert(material).values([{ name: 'Filter', bestand: w.aus([null, 0, 1, 5]) }, { name: 'Entkalker', bestand: w.aus([1, 10]) }, { name: 'Spültabs', bestand: w.ganz(20, 60), ...lauf }]).returning();
		this.material = mat.map((m) => ({ id: m.id, name: m.name, bestand: m.bestand, offen: new Map() }));
		const neu = (titel: string, art: string, mehr: Partial<Auf>): Auf => ({ ...{ id: 0, titel, art, wichtig: w.mal(0.5), angelegt: this.heute, verschoben: null, aktiv: true, eintraege: [], menge: 1, gemacht: -99 }, ...mehr });
		const einheit = w.aus(['tage', 'wochen', 'monate'] as const);
		const tausch = neu('Filter tauschen', 'intervall', { wert: einheit === 'tage' ? w.ganz(8, 60) : w.ganz(1, 6), einheit, wochentag: einheit === 'wochen' && w.mal(0.5) ? w.ganz(1, 7) : null, start: w.mal(0.5) ? tg(nr(this.heute) - w.ganz(1, 120)) : null, material: this.material[0], menge: w.ganz(1, 2) });
		const hahn = neu('Hahn', 'saison', { monate: [...new Set([w.ganz(1, 12), w.ganz(1, 12), w.ganz(1, 12)])].sort((x, y) => x - y), wetter: w.aus([null, 'frost', 'trocken', 'frostfrei']) });
		const schwelle = w.aus([0, 0, 0.1, 0.45].map((t) => Math.floor(this.kaffee.voll * t)).filter((x) => this.kaffee.voll - x >= 10));
		for (const a of [
			tausch,
			hahn,
			neu('Blumen gießen', 'intervall', { wert: 1, einheit: 'tage', wichtig: w.mal(0.2) }),
			neu('Filter kaufen', 'vorlauf', { bezug: w.mal(0.6) ? tausch : hahn, tage: w.ganz(1, 6) }),
			neu('Entkalken', 'zaehler', { geraet: this.kaffee, schwelle, richtung: 'ab', material: this.material[1] }),
			neu('Klingen', 'zaehler', { geraet: this.maeher, schwelle: w.aus([80, 90]), richtung: 'auf' }),
			neu('Sieb', 'laeufe', { geraet: this.spuel, schwelle: w.ganz(10, 30), basis: this.spuel.wahr, wichtig: true })
		]) await this.sichern(a);
		this.ende = zuhoeren((e) => e.art === 'aufgabe_faellig' && this.gehoert.push(`${e.daten.titel} ${e.daten.stand}`));
		await this.blick(2);
		await this.pruefen();
	}
	/** Styr zählt wirklich (derselbe Schlüssel bucht nie noch einmal, auch nicht nach einer Rücknahme), Vink merkt sich den letzten Stand, alles andere macht `welt()`. */
	umleiten() {
		const echt = globalThis.fetch;
		const buchungen = new Map<string, { id: string; v: { menge: number }; menge: number; zurueck: boolean }>();
		const j = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } });
		vi.stubGlobal('fetch', async (ziel: string, init: RequestInit = {}) => {
			if (this.langsam?.mal(0.6)) await new Promise((r) => setTimeout(r, this.langsam!.ganz(0, 4)));
			const url = new URL(String(ziel));
			if (this.w.aus.has(url.origin)) throw new TypeError('fetch failed');
			const d = typeof init.body === 'string' ? JSON.parse(init.body) : null;
			if (url.pathname.endsWith('/get_forecasts')) return j({ service_response: { 'weather.home': { forecast: this.wetter.map((t) => ({ datetime: `${t.tag}T11:00:00Z`, templow: t.min, precipitation: 0 })) } } });
			if (url.pathname.endsWith('/vorrat/buchen')) {
				const v = this.vorrat.find((x) => x.id === d.vorrat_id)!;
				if (!buchungen.has(d.schluessel)) {
					if (v.menge <= 0) return j({ fehler: 'leer' }, 409);
					const menge = Math.min(v.menge, d.menge);
					v.menge -= menge;
					buchungen.set(d.schluessel, { id: `b-${buchungen.size + 1}`, v, menge, zurueck: false });
				}
				return j({ buchung_id: buchungen.get(d.schluessel)!.id });
			}
			if (url.pathname.endsWith('/vorrat/rueckgaengig')) {
				const b = [...buchungen.values()].find((x) => x.id === d.buchung_id)!;
				if (b.zurueck) return j({ fehler: 'schon' }, 409);
				b.zurueck = true;
				b.v.menge += b.menge;
				return j({ zurueckgenommen: true });
			}
			if (url.origin === VINK && url.pathname === '/api/v1/alarme') {
				const neu = (d.alarme as { labels: Record<string, string> }[]).map((x) => x.labels.zelltyp ?? `Aufgabe ${x.labels.aufgabe_id}`);
				this.entwarnt.push(...this.vink.filter((x) => !neu.includes(x)));
				this.vink = neu;
				return j({ feuernd: neu.length });
			}
			return echt(ziel, init);
		});
	}
	/** Mit dem Blatt „Aufgabe“ anlegen oder ändern. */
	async sichern(a: Auf) {
		const { id, titel, art, wichtig, wert, einheit, start, monate, wetter, geraet, schwelle, richtung, bezug, tage, menge } = a;
		const felder = { id: id || '', geraet: this.geraet, titel, art, wichtig: wichtig ? 1 : '', wert, einheit, wochentag: a.wochentag, zuletzt: start, monate, wetter, entity: geraet?.entity, schwelle, richtung, bezug: bezug?.id, tage, material: a.material?.name, menge };
		const r = (await aufgabe_sichern_aktion(form(Object.fromEntries(Object.entries(felder).map(([k, v]) => [k, String(v ?? '')]))))) as { ok?: boolean; data?: { fehler: string } };
		if (!r.ok) throw new Widerspruch('nicht gesichert', `„${titel}“: ${r.data?.fehler}`);
		if (id) return;
		[{ n: a.id }] = await db.select({ n: sql<number>`max(${aufgabe.id})::int` }).from(aufgabe);
		this.aufgaben.push(a);
	}

	/* Was draußen passiert. */

	/** Eine Woche Vorhersage, die Nacht in `in_tagen` Tagen mit `tief` Grad. */
	vorhersagen(tief: number, in_tagen = 3) {
		this.wetter = [0, 1, 2, 3, 4, 5, 6].map((i) => ({ tag: tg(nr(this.heute) + i), min: i === in_tagen ? tief : 8 }));
		vergessen('ha:');
	}
	/** Was Home Assistant zeigt; nur Zahlen kommen in den Verlauf. */
	zeigen(z: Zaehler, wert: number | string = z.wahr) {
		this.w.states[z.entity] = String(wert);
		vergessen('ha:');
		const o = z.entity.split('.')[1];
		if (typeof wert === 'number') vm.verlauf.set(o, [...(vm.verlauf.get(o) ?? []), [this.zeit / 1000, wert]]);
	}
	/** Die Spülmaschine läuft, je Lauf ein Tab weniger. */
	async spuelen(mal: number) {
		for (let i = 0; i < mal; i++) {
			await this.vor(130);
			this.spuel.wahr++;
			if (this.tabs.bestand) this.tabs.bestand--;
		}
	}
	/** Es wird fällig, die letzten Schritte langsam: Ein Sturz auf 0 sähe aus wie ein Aussetzer. */
	async faellig_werden(a: Auf) {
		const g = a.geraet!;
		if (a.art === 'laeufe') {
			await this.spuelen(Math.max(0, (letzter(a)?.stand ?? a.basis!) + a.schwelle! - g.wahr));
			this.zeigen(g);
			return this.blick();
		}
		for (const rest of [3, 0]) {
			g.wahr = a.richtung === 'ab' ? Math.min(g.wahr, a.schwelle! + rest) : Math.max(g.wahr, a.schwelle! - rest);
			this.zeigen(g);
			await this.erkennen_lassen();
		}
	}
	/** Entkalkt, Klingen gewechselt: Der Zähler beginnt von vorn. */
	von_vorn(a: Auf) {
		a.geraet!.wahr = a.geraet!.voll;
		this.zeigen(a.geraet!);
	}
	/** Ein Batteriegerät meldet sich. Steigt es um mindestens 25, hält Home Assistant das für einen Wechsel. */
	melden(z: Zelle, stand: number) {
		const vorher = Number(z.sensor.state);
		if (vorher === stand) return;
		[z.sensor.state, z.sensor.last_changed, z.um] = [String(stand), new Date(this.zeit).toISOString(), null];
		vergessen('ha:');
		if (stand - vorher < 25) return;
		z.sensor.attributes.battery_last_replaced = z.sensor.last_changed;
		z.ha = this.heute;
	}

	/* Was Pleje von selbst tut. */

	/** Die Fünf-Minuten-Läufe, so zugleich wie im Betrieb (hooks.server.ts). */
	async blick(mal = 1, minuten = 5) {
		for (let i = 0; i < mal; i++) {
			await this.vor(minuten);
			await Promise.all([staende_nachziehen(), verbrauch_nachziehen(), batterien_uebernehmen()]);
			if (![HA, STYR].some((x) => this.w.aus.has(x)) && this.w.ha.state === 'RUNNING') this.wechsel_uebernehmen();
			if (vm.an && this.zeit - this.erkannt_um >= 60 * MINUTE) {
				this.erkannt_um = this.zeit;
				await erkennen();
			}
			await faellige_melden();
			await alarme_melden();
			for (const a of this.aktive()) {
				const [alt, neu] = [this.stand_zuletzt.get(a.id), soll(a, this.heute, this.wetter).stand];
				const rang = ['ueberfaellig', 'woche', 'bald', 'spaeter', 'unbekannt'];
				if (alt && ['ueberfaellig', 'woche'].includes(neu) && rang.indexOf(neu) < rang.indexOf(alt)) this.erwartet.push(`${a.titel} ${neu}`);
				this.stand_zuletzt.set(a.id, neu);
			}
		}
	}
	/** Mit VictoriaMetrics erkennt Pleje nur stündlich. */
	erkennen_lassen = () => (vm.an ? this.blick(3, 61) : this.blick(2));
	/** Ein neues Datum aus Home Assistant, wenn es nicht derselbe Wechsel wie zuletzt ist (drei Tage) und nicht zwei Wochen alt. */
	wechsel_uebernehmen() {
		for (const z of this.zellen) {
			const seit = (w: Wechsel) => nr(z.ha!) - nr(w.am);
			if (!z.ha || nr(this.heute) - nr(z.ha) > 14 || z.wechsel.some((w) => seit(w) <= (w.weg ? 0 : 3))) continue;
			z.wechsel.push({ am: z.ha, quelle: 'ha', zellen: this.nehmen(z) });
		}
	}
	/** Zellen aus dem Vorrat, so viele da sind. */
	nehmen(z: Zelle): number {
		const da = this.zellen_da.get(z.typ)!;
		const n = this.w.aus.has(STYR) ? 0 : Math.min(da, z.anzahl);
		this.zellen_da.set(z.typ, da - n);
		return n;
	}

	/* Was jemand tut. */

	juengster = async (a: Auf) => (await db.select().from(erledigt).where(eq(erledigt.aufgabeId, a.id))).sort((x, y) => y.id - x.id).at(0);
	/** Den Eintrag ins Modell, mit dem, was er verbraucht oder bestellt. */
	async eintragen(a: Auf, id: number, am: string, quelle: string, stand = 0) {
		const e: Eintrag = { id, am, eingetragen: this.heute, quelle, stand, verschoben: a.verschoben };
		a.verschoben = null;
		if (quelle !== 'uebersprungen') {
			const m = a.art === 'vorlauf' ? a.bezug!.material : a.material;
			const fehlt = m && a.art === 'vorlauf' ? a.bezug!.menge - (m.bestand ?? 0) - summe(m.offen) : 0;
			if (m && fehlt > 0) {
				const [b] = await db.select().from(bestellung).where(eq(bestellung.erledigtId, id));
				m.offen.set((e.bestellung = b?.id ?? -1), fehlt);
			} else if (m && a.art !== 'vorlauf' && m.bestand !== null && m.bestand >= a.menge) {
				m.bestand -= a.menge;
				e.weg = [m, a.menge];
			}
			a.gemacht = nr(this.heute);
		}
		a.eintraege.push(e);
		// Mit VictoriaMetrics sieht Pleje den Sprung weiter und trägt ihn zu Recht wieder ein.
		if (vm.an && a.art === 'zaehler' && quelle === 'hand') return;
		this.zurueck.push({ was: `„${a.titel}“ (${quelle})`, tun: () => zuruecknehmen_aktion(form({ id: String(id) })), modell: () => this.austragen(a, e) });
	}
	austragen(a: Auf, e: Eintrag) {
		a.eintraege = a.eintraege.filter((x) => x !== e);
		if (e.weg && e.weg[0].bestand !== null) e.weg[0].bestand += e.weg[1];
		if (e.bestellung) for (const m of this.material) m.offen.delete(e.bestellung);
		if (!e.verschoben) return;
		// Inzwischen wieder erledigt: „Später“ gilt erst wieder, wenn auch das zurückgenommen wird.
		const danach = a.eintraege.filter((x) => x.id > e.id).sort((x, y) => x.id - y.id)[0];
		if (danach) danach.verschoben ??= e.verschoben;
		else if (e.verschoben > this.heute) a.verschoben ??= e.verschoben;
	}
	async abhaken(a: Auf, { vor = 0, mal = 1, zugleich = async () => {} }: { vor?: number; mal?: number; zugleich?: () => Promise<unknown> } = {}) {
		const am = tg(nr(this.heute) - vor);
		const [r] = (await Promise.all([...Array.from({ length: mal }, () => erledigen_aktion(form({ aufgabe: String(a.id), am }))), zugleich()])) as { erledigt_id?: number }[];
		if (!r.erledigt_id) throw new Widerspruch('nicht abgehakt', `„${a.titel}“: ${JSON.stringify(r)}`);
		await this.eintragen(a, r.erledigt_id, am, 'hand', a.geraet && this.stand_am(a.geraet, am));
	}
	/** „Später“, `bis` null hebt es auf. */
	verschieben = (a: Auf, bis: string | null) => verschieben_aktion(form({ aufgabe: String(a.id), bis: (a.verschoben = bis && bis > this.heute ? bis : null) ?? '' }));
	/** Was ab jetzt feuert, soll ohne Unterbrechung feuern. */
	ab_jetzt() {
		[this.feuerte, this.entwarnt] = [this.vink, []];
	}
	/** Zählerstand am Ende eines Tages: Ohne VictoriaMetrics kennt ihn hier niemand, dann zählt es ab jetzt. */
	stand_am = (z: Zaehler, am: string) => (am < this.heute && vm.an && vm.verlauf.get(z.entity.split('.')[1])!.findLast(([s]) => s <= Date.parse(`${am}T22:59:59Z`) / 1000)?.[1]) || z.wahr;
	/** Home Assistant hat gemerkt, dass jemand dran war: genau ein neuer Eintrag. */
	async erkannt(a: Auf) {
		const z = await this.juengster(a);
		if (z?.quelle !== 'ha' || a.eintraege.some((e) => e.id === z.id)) throw new Widerspruch('nicht erkannt', `„${a.titel}“: ${a.geraet!.entity} sprang auf ${a.geraet!.wahr} (dran bei ${a.schwelle}), eingetragen ist nichts`);
		await this.eintragen(a, z.id, z.am, 'ha');
	}
	/** Jemand wischt „gewechselt“. Derselbe Wechsel zählt einmal. Hielt Home Assistant nur einen Messfehler dafür, ist es jetzt dieser. */
	async wischen(z: Zelle, mal = 1) {
		const [r] = await Promise.all(Array.from({ length: mal }, () => batterie_gewechselt({ id: z.id, am: this.heute, benutzer_id: null })));
		const da = z.wechsel.filter((w) => !w.weg && (w.am === this.heute || (w.quelle === 'ha' && Math.abs(nr(w.am) - nr(this.heute)) <= 3)));
		const irrtum = Number(z.sensor.state) <= 25 ? da.find((w) => w.quelle === 'ha') : undefined;
		if (da.length && (!irrtum || da.some((w) => w.quelle === 'hand'))) return;
		const w = irrtum ?? { am: '', quelle: '', zellen: this.nehmen(z) };
		if (!irrtum) z.wechsel.push(w);
		Object.assign(w, { am: this.heute, quelle: 'hand' });
		this.zurueck.push({ was: `${z.id} gewechselt`, tun: () => batteriewechsel_loeschen(r!.id), modell: () => this.wechsel_weg(z, w, !!irrtum) });
	}
	/** `merken`: Das Datum steht weiter in Home Assistant und darf nicht wiederkommen. */
	wechsel_weg(z: Zelle, w: Wechsel, merken: boolean) {
		this.zellen_da.set(z.typ, this.zellen_da.get(z.typ)! + w.zellen);
		if (merken) w.weg = true;
		else z.wechsel.splice(z.wechsel.indexOf(w), 1);
		if (z.um) [z.wahr, z.um] = [Number(z.sensor.state), null];
	}

	/* Sagt Pleje dasselbe wie das Modell? */

	async pruefen() {
		const h = this.heute;
		const ist = await aufgaben_mit_stand();
		const nach_id = new Map(ist.map((a) => [a.id, a]));
		gleich('aufgaben', [...nach_id.keys()], this.aktive().map((a) => a.id));
		const zeilen = await db.select().from(erledigt);
		const monate = new Map(jahresplan(ist, h).monate.map((m) => [m.monat, m.eintraege.map((e) => e.id)]));
		for (const a of this.aktive()) {
			gleich('eintraege', zeilen.filter((e) => e.aufgabeId === a.id).map((e) => `${e.am} ${e.quelle}`), a.eintraege.map((e) => `${e.am} ${e.quelle}`), `„${a.titel}“ hat die Einträge `);
			const [f, s] = [nach_id.get(a.id)!.faellig, soll(a, h, this.wetter)];
			gleich(`faellig ${a.art}`, [`${f.stand} ${f.faellig_am}`], [`${s.stand} ${s.faellig_am}`], `„${a.titel}“ am ${h} (${f.rechts}): `);
			if (a.geraet || !s.faellig_am || nr(s.faellig_am) > nr(h) + 300 || (a.art === 'vorlauf' && s.stand === 'spaeter')) continue;
			const am = s.faellig_am < h ? h : s.faellig_am;
			gleich('kalender', termine(nach_id.get(a.id)!, nach_id, h, tg(nr(h) + 300)).slice(0, 1), [am], `„${a.titel}“ steht zuerst am `);
			if (a.art === 'saison' && !monate.get(am.slice(0, 7))?.includes(a.id)) throw new Widerspruch('jahresplan', `„${a.titel}“ fehlt im ${am.slice(0, 7)}`);
		}
		gleich('bestand', (await db.select().from(material)).map((m) => `${m.name} ${m.bestand}`), this.material.map((m) => `${m.name} ${m.bestand}`));
		gleich('unterwegs', (await db.select().from(bestellung)).filter((b) => !b.angekommenAm).map((b) => `${b.id}: ${b.menge}`), this.material.flatMap((m) => [...m.offen].map(([id, n]) => `${id}: ${n}`)));
		gleich('zellen in styr', this.vorrat.map((v) => `${v.menge} ${v.name}`), [...this.zellen_da].map(([typ, n]) => `${n} Batterien ${typ}`));
		const wechsel = await db.select().from(batteriewechsel).where(eq(batteriewechsel.verworfen, false));
		gleich('wechsel', wechsel.map((w) => `${w.haGeraetId} ${w.am} ${w.quelle}`), this.zellen.flatMap((z) => z.wechsel.filter((w) => !w.weg).map((w) => `${z.id} ${w.am} ${w.quelle}`)));

		const b = await batterien_mit_stand();
		const klar = this.klare_zellen();
		const leer = klar.filter((z) => z.wahr <= 10);
		for (const z of klar) gleich(leer.includes(z) ? 'leer gilt als voll' : 'voll gilt als leer', [b.liste.find((x) => x.id === z.id)!.leer], [leer.includes(z)], `${z.id} leer: `);
		if (klar.length === this.zellen.length) gleich('vink', this.vink, [...this.aktive().filter((a) => a.wichtig && soll(a, h, this.wetter).stand === 'ueberfaellig').map((a) => `Aufgabe ${a.id}`), ...leer.filter((z) => z.anzahl > this.zellen_da.get(z.typ)!).map((z) => z.typ)]);
		gleich('ereignisse', this.gehoert.splice(0), this.erwartet.splice(0));
	}
	/** Gewechselt, und das Gerät meldet noch die alte: Das glaubt Pleje zwei Wochen, nach einem Neustart von Home Assistant drei Tage. Danach ist beides recht. */
	klare_zellen = () => this.zellen.filter((z) => !z.um || nr(this.heute) - nr(TAG.format(z.um)) <= (z.neustart ? 3 : 14));
	/** Alles, was „Rückgängig“ genau wiederherstellen muss. */
	async abbild() {
		// Ein abgelaufenes „Später“ ist keins mehr.
		const a = await db.select({ id: aufgabe.id, bis: sql`case when ${aufgabe.verschobenBis} > ${this.heute}::date then ${aufgabe.verschobenBis} end` }).from(aufgabe).orderBy(aufgabe.id);
		const e = await db.select({ id: erledigt.id, am: erledigt.am, bis: erledigt.verschobenBis, notiz: erledigt.notiz }).from(erledigt).orderBy(erledigt.id);
		const m = await db.select({ id: material.id, n: material.bestand }).from(material).orderBy(material.id);
		const b = await db.select({ id: bestellung.id, da: bestellung.angekommenAm }).from(bestellung).orderBy(bestellung.id);
		return JSON.stringify({ a, e, m, b });
	}
}

/** Was in einem Haushalt passiert, und wie oft. `a`, `b` und `c` zwischen 0 und 1 wählen aus, was gerade da ist. */
type Handgriff = (h: Haus, a: number, b: number, c: number) => Promise<unknown>;
const HANDGRIFFE: Record<string, [number, Handgriff]> = {
	/** Minuten, Stunden, Tage, selten Monate. */
	zeit: [5, async (h, a, b) => {
		const minuten = a < 0.3 ? zwischen(1, 50, b) : a < 0.65 ? zwischen(1, 20, b) * 60 : (a < 0.92 ? zwischen(1, 8, b) : zwischen(20, 70, b)) * 1440;
		for (let i = 0; i < 2; i++) await h.blick(1, minuten / 2);
	}],
	/** Die Geräte laufen: Die Spülmaschine zählt hoch, die Kaffeemaschine herunter, der Mäher wird stumpf. */
	laufen: [4, async (h, a, b, c) => {
		await h.spuelen(zwischen(1, 5, a));
		h.zeigen(h.spuel);
		h.kaffee.wahr = Math.max(0, h.kaffee.wahr - zwischen(0, Math.ceil(h.kaffee.voll / 4), b));
		h.maeher.wahr = Math.min(100, h.maeher.wahr + zwischen(0, 25, c));
		h.zeigen(h.kaffee);
		h.zeigen(h.maeher);
		await h.blick();
	}],
	abhaken: [5, async (h, a, b, c) => h.abhaken(waehle(h.aktive('intervall', 'saison', 'vorlauf', 'laeufe'), a)!, { vor: b < 0.7 ? 0 : zwischen(1, 3, (b - 0.7) / 0.3), mal: c < 0.7 ? 1 : 2 })],
	/** Jemand entkalkt oder wechselt Klingen: von Hand abgehakt, von Home Assistant erkannt oder beides, in jeder Reihenfolge. */
	drangewesen: [4, async (h, a, b, c) => {
		const x = waehle(h.aktive('zaehler'), a)!;
		if (nr(h.heute) - x.gemacht < 10) return;
		await h.faellig_werden(x);
		const art = waehle(['hand', 'doppelt', 'spaet', 'nachgetragen', 'ha', 'ha, dann hand'], b)!;
		if (art === 'nachgetragen') await h.vor(1440);
		if (!art.startsWith('ha')) await h.abhaken(x, { mal: art === 'doppelt' ? 2 : 1, vor: art === 'nachgetragen' ? 1 : 0 });
		// Manche Maschine zählt erst nach dem nächsten Bezug neu.
		if (art === 'spaet') await h.blick(1, zwischen(1, 47, c) * 60);
		h.von_vorn(x);
		await h.erkennen_lassen();
		if (!art.startsWith('ha')) return;
		await h.erkannt(x);
		// Das Handy zeigte sie noch als fällig.
		if (art !== 'ha') await h.vor(c < 0.5 ? 30 : 1440).then(() => erledigen_aktion(form({ aufgabe: String(x.id) })));
	}],
	/** Dasselbe, während Home Assistant oder Pleje bis zu anderthalb Tage weg ist. */
	verpasst: [1, async (h, a, b, c) => {
		const x = waehle(h.aktive('zaehler'), a)!;
		if (nr(h.heute) - x.gemacht < 10) return;
		await h.faellig_werden(x);
		if (b < 0.5) {
			h.w.aus.add(HA);
			vergessen('');
			await h.blick();
		}
		await h.vor(zwischen(1, 18, c) * 60);
		h.von_vorn(x);
		await h.vor(zwischen(1, 18, c) * 60);
		h.w.aus.delete(HA);
		vergessen('');
		await h.erkennen_lassen();
		await h.erkannt(x);
	}],
	/** Meist gleich, manchmal erst später. */
	zurueck: [3, async (h, a) => {
		const z = h.zurueck.splice(a < 0.7 ? -1 : Math.floor(((a - 0.7) / 0.3) * h.zurueck.length), 1)[0];
		await z?.tun();
		z?.modell();
	}],
	/** Tippen und gleich wieder zurücknehmen: Danach ist alles wie davor. */
	versehen: [3, async (h, a, b, c) => {
		const was = waehle(['abhaken', 'auslassen', 'spaeter', 'auffuellen', 'bestellen', 'angekommen'], a)!;
		// Auch „Später“ gilt danach wieder.
		if (was === 'abhaken' && c < 0.5) await h.verschieben(waehle(h.aktive('intervall', 'saison', 'vorlauf', 'laeufe'), b)!, tg(nr(h.heute) + 9));
		const [vorher, n] = [await h.abbild(), h.zurueck.length];
		await HANDGRIFFE[was][1](h, b, c, 0);
		if (h.zurueck.length === n) return;
		const z = h.zurueck.at(-1)!;
		await HANDGRIFFE.zurueck[1](h, 0, 0, 0);
		gleich('rueckgaengig', [await h.abbild()], [vorher], `${z.was} und zurückgenommen: `);
	}],
	auslassen: [2, async (h, a) => {
		const x = waehle(h.aktive('intervall', 'saison'), a);
		if (!x) return;
		const vorher = ohne_spaeter(x, h.heute, []).faellig_am!;
		await auslassen_aktion(form({ aufgabe: String(x.id) }));
		const z = (await h.juengster(x))!;
		// Zweimal gleich nacheinander ist einmal.
		if (x.eintraege.some((e) => e.id === z.id)) return;
		await h.eintragen(x, z.id, z.am, 'uebersprungen');
		if (x.art === 'saison' && soll(x, h.heute).faellig_am! <= vorher) throw new Widerspruch('auslassen', `„${x.titel}“ ausgelassen, dran bleibt es am ${vorher}`);
	}],
	spaeter: [2, async (h, a, b) => {
		const x = waehle(h.aktive(), a)!;
		const alt = x.verschoben;
		await h.verschieben(x, tg(nr(h.heute) + zwischen(1, x.wichtig ? 28 : 90, b)));
		h.zurueck.push({ was: `„${x.titel}“ verschoben`, tun: () => h.verschieben(x, alt), modell: () => {} });
	}],
	/** Titel, wichtig oder ein anderer Abstand. */
	aendern: [2, async (h, a, b, c) => {
		const x = waehle(h.aktive().filter((y) => !y.bezug || y.bezug.aktiv), a)!;
		if (b < 0.35) x.titel += '!';
		else if (b < 0.7 || x.art !== 'intervall') {
			x.wichtig = !x.wichtig;
			// Wichtiges ruht höchstens einen Monat, auch wenn es erst jetzt wichtig wird.
			const monatsfrist = plus(h.heute, 1, 'monate');
			if (x.wichtig && x.verschoben && x.verschoben > monatsfrist) x.verschoben = monatsfrist;
		} else [x.wert, x.verschoben] = [x.wert! + zwischen(1, 3, c), null];
		await h.sichern(x);
		h.zurueck = [];
	}],
	/** Eine Aufgabe dazu, zuletzt gemacht vor einer Weile. */
	neu: [1, async (h, a, b, c) => {
		if (h.aufgaben.length > 10) return;
		const start = b < 0.5 ? null : tg(nr(h.heute) - zwischen(0, 200, c));
		const leer = { id: 0, titel: `Neu ${h.aufgaben.length}`, wichtig: c < 0.5, angelegt: h.heute, verschoben: null, aktiv: true, eintraege: [], menge: 1, gemacht: -99 };
		const wahl: Auf[] = [
			{ ...leer, art: 'intervall', wert: zwischen(1, 5, c), einheit: waehle(['tage', 'wochen', 'monate', 'jahre'], b), start },
			{ ...leer, art: 'saison', monate: [zwischen(1, 12, b)], wetter: waehle([null, 'frost', 'trocken', 'frostfrei'], c) },
			{ ...leer, art: 'laeufe', geraet: h.spuel, schwelle: zwischen(5, 40, c), start, basis: h.stand_am(h.spuel, start ?? h.heute) }
		];
		await h.sichern(waehle(wahl, a)!);
	}],
	/** Der Verlauf und das Material bleiben. */
	entfernen: [0.3, async (h, a) => {
		const x = waehle(h.aktive('saison'), a);
		if (!x) return;
		await aufgabe_entfernen_aktion(form({ id: String(x.id) }));
		x.aktiv = false;
		h.zurueck = [];
	}],
	auffuellen: [1, async (h, a, b) => {
		const m = waehle(h.material, a)!;
		const [n, alt] = [zwischen(1, 40, b), m.bestand];
		const r = (await auffuellen_aktion(form({ material: String(m.id), menge: String(n) }))) as { bestellung_id: number };
		m.bestand = (alt ?? 0) + n;
		h.zurueck.push({ was: `${m.name} aufgefüllt`, tun: () => auffuellen_zurueck_aktion(form({ bestellung: String(r.bestellung_id), ungezaehlt: alt === null ? '1' : '' })), modell: () => (m.bestand = alt === null || m.bestand === null ? null : Math.max(0, m.bestand - n)) });
	}],
	bestellen: [1, async (h, a, b) => {
		const m = waehle(h.material, a)!;
		const n = zwischen(1, 9, b);
		const { bestellung_id: id } = (await bestellen_aktion(form({ material: String(m.id), menge: String(n) }))) as { bestellung_id: number };
		m.offen.set(id, n);
		h.zurueck.push({ was: `${m.name} bestellt`, tun: () => stornieren_aktion(form({ bestellung: String(id) })), modell: () => m.offen.delete(id) });
	}],
	angekommen: [1, async (h, a) => {
		const m = waehle(h.material.filter((x) => x.offen.size), a);
		if (!m) return;
		const [[id, n], alt] = [[...m.offen][0], m.bestand];
		await angekommen_aktion(form({ bestellung: String(id) }));
		m.offen.delete(id);
		m.bestand = (alt ?? 0) + n;
		const modell = () => {
			m.bestand = alt === null || m.bestand === null ? null : Math.max(0, m.bestand - n);
			m.offen.set(id, n);
		};
		h.zurueck.push({ was: `${m.name} angekommen`, tun: () => angekommen_zurueck_aktion(form({ bestellung: String(id), ungezaehlt: alt === null ? '1' : '' })), modell });
	}],
	zaehlen: [1, async (h, a, b) => {
		const m = waehle(h.material, a)!;
		await bestand_setzen(m.id, (m.bestand = b < 0.15 ? null : zwischen(0, 30, b)));
	}],
	/** Eine Batterie wird leer und meldet es. */
	leer: [2, async (h, a, b) => {
		const z = waehle(h.zellen.filter((x) => x.wahr > 25 && !x.um), a);
		if (!z) return;
		await h.vor(zwischen(0, 40, b) * 1440);
		h.melden(z, (z.wahr = zwischen(1, 10, b)));
	}],
	/** Gewechselt: gewischt, von Home Assistant erkannt oder beides, auch im selben Moment. */
	wechseln: [3, async (h, a, b, c) => {
		const z = waehle(h.zellen.filter((x) => x.wahr <= 10), a);
		if (!z) return;
		[z.wahr, z.um, z.neustart] = [100, h.zeit, false];
		const art = waehle(['gewischt', 'gewischt, dann ha', 'doppelt, dann ha', 'ha', 'ha, dann gewischt', 'zugleich'], b)!;
		if (art === 'zugleich') {
			h.melden(z, 100);
			h.langsam = wuerfel(Math.floor(c * 1e6));
			const [r] = await Promise.all([batterie_gewechselt({ id: z.id, am: h.heute, benutzer_id: null }), batterien_uebernehmen()]);
			h.langsam = null;
			// Wer zuerst kommt, trägt ein.
			const [{ quelle, am }] = await db.select().from(batteriewechsel).where(eq(batteriewechsel.id, r!.id));
			if (!z.wechsel.some((w) => !w.weg && w.am === am && w.quelle === quelle)) z.wechsel.push({ am, quelle, zellen: h.nehmen(z) });
			return;
		}
		if (!art.startsWith('ha')) await h.wischen(z, art.startsWith('doppelt') ? 2 : 1);
		// Das Gerät meldet sich erst später.
		if (art === 'gewischt') return;
		await h.vor(zwischen(0, 30, c) * 60);
		h.melden(z, 100);
		await h.blick();
		if (art === 'ha, dann gewischt') await h.wischen(z);
	}],
	meldet_sich: [1, async (h, a) => {
		const z = waehle(h.zellen.filter((x) => x.um), a);
		if (z) h.melden(z, z.wahr);
	}],
	/** Ein einzelner falscher Wert: Home Assistant hält ihn für einen Wechsel, die Batterie bleibt leer. */
	messfehler: [1, async (h, a, b) => {
		const z = waehle(h.zellen.filter((x) => x.wahr <= 10), a);
		if (!z) return;
		await h.vor(zwischen(0, 5, b) * 1440);
		h.melden(z, 100);
		await h.blick();
		await h.vor(zwischen(1, 300, b));
		h.melden(z, z.wahr);
	}],
	/** Den falschen nimmt jemand zurück. */
	wechsel_weg: [0.3, async (h, a) => {
		const z = waehle(h.zellen.filter((x) => x.wechsel.some((w) => !w.weg && w.quelle === 'ha')), a);
		const w = z?.wechsel.findLast((x) => !x.weg && x.quelle === 'ha');
		if (!z || !w) return;
		const [r] = await db.select().from(batteriewechsel).where(and(eq(batteriewechsel.haGeraetId, z.id), eq(batteriewechsel.am, w.am), eq(batteriewechsel.verworfen, false)));
		await batteriewechsel_loeschen(r.id);
		h.wechsel_weg(z, w, true);
	}],
	/** Die Vorhersage ändert sich: mild oder eine Frostnacht. */
	wetter: [2, async (h, a, b) => h.vorhersagen(a < 0.4 ? 8 : -3, zwischen(0, 6, b))],
	/** Alle Zustände beginnen von vorn, auch die der Geräte, die sich noch nicht gemeldet haben. */
	ha_neustart: [1, async (h) => {
		h.w.ha.state = 'STARTING';
		vergessen('ha:');
		await h.blick();
		h.w.ha.state = 'RUNNING';
		for (const z of h.zellen) [z.sensor.last_changed, z.neustart] = [new Date(h.zeit).toISOString(), true];
		vergessen('ha:');
	}],
	/** Pleje startet neu: Was nur im Speicher stand, ist weg. */
	neustart: [1, async (h) => {
		vergessen('');
		vergessen_alles();
		vink_vergessen(h.zeit);
		h.stand_zuletzt.clear();
	}],
	/** „Überfälliges melden“ aus und wieder an: Dazwischen steht in Vink nichts, auch wenn es beim Ausschalten weg war. */
	melden_schalten: [0.6, async (h, a) => {
		if (a < 0.4) h.w.aus.add(VINK);
		await vink_melden_setzen(false);
		h.w.aus.delete(VINK);
		await h.blick();
		gleich('vink aus', h.vink, []);
		await vink_melden_setzen(true);
	}],
	/** Etwas ist weg, oder ein Zähler schweigt, fehlt oder steht einen Blick lang auf 0, und mitten darin tut jemand etwas. */
	stoerung: [5, async (h, a, b, c) => {
		const z = waehle([h.kaffee, h.maeher, h.spuel], c)!;
		const art = waehle([HA, STYR, VINK, 'startet', 'stumm', 'fehlt', 'null'], a)!;
		const dran = h.aktive('zaehler', 'laeufe').find((x) => x.geraet === z);
		if (dran && b < 0.35) await h.faellig_werden(dran);
		h.ab_jetzt();
		// Kurz vor dem Ende ist eine 0 einfach die nächste Zahl.
		if (art === 'null' && z.wahr <= 5) return;
		if (art === 'startet') h.w.ha.state = 'STARTING';
		else if (art === 'stumm' || art === 'null') h.zeigen(z, art === 'null' ? 0 : 'unavailable');
		else if (art === 'fehlt') delete h.w.states[z.entity];
		else h.w.aus.add(art);
		vergessen('');
		await h.blick(art === 'null' ? 1 : zwischen(1, 3, b));
		// Was fällig war, bleibt es, auch wenn die Maschine aus ist oder spinnt.
		if (dran && art !== 'fehlt') gleich('mitten in der Störung', [(await aufgaben_mit_stand()).find((x) => x.id === dran.id)!.faellig.stand], [soll(dran, h.heute).stand], `„${dran.titel}“ (${art}): `);
		const mitten = ['abhaken', 'zurueck', 'auffuellen', 'spaeter', 'bestellen', 'auslassen', ...([STYR, VINK].includes(art) ? ['wechseln', 'laufen'] : [])];
		if (b > 0.4) await HANDGRIFFE[waehle(mitten, (b - 0.4) / 0.6)!][1](h, c, c, 0);
		if (art !== 'null') await h.blick();
		// Die Maschine läuft auch, wenn gerade niemand hinsieht.
		if (z === h.spuel && [HA, 'stumm', 'fehlt'].includes(art)) await h.spuelen(zwischen(0, 4, c * 3 - 2));
		h.w.aus.clear();
		h.w.ha.state = 'RUNNING';
		h.zeigen(z);
		vergessen('');
		await h.blick(2);
	}],
	/** Die Spülmaschine ist gerade fertig, die Läufe laufen, und jemand tippt. */
	zugleich: [2, async (h, a, b, c) => {
		await h.spuelen(1);
		h.zeigen(h.spuel);
		h.langsam = wuerfel(Math.floor(b * 1e6));
		if (c < 0.4) {
			const x = waehle(h.aktive('intervall', 'saison', 'vorlauf'), a)!;
			await h.abhaken(x, { mal: 2, zugleich: () => h.blick() });
			// Ob der Lauf sie noch offen sah, ist Zufall.
			[h.gehoert, h.erwartet] = [h.gehoert, h.erwartet].map((l) => l.filter((e) => !e.startsWith(x.titel)));
		}
		// Aufgefüllt wird etwas anderes: Ob der Lauf davor oder danach fertig war, weiß bei den Tabs niemand.
		else await Promise.all([h.blick(), HANDGRIFFE[waehle(['auffuellen', 'bestellen', 'zurueck', 'spaeter'], (c - 0.4) / 0.6)!][1](h, a * 0.6, b, 0)]);
		h.langsam = null;
	}],
	/** 19 Uhr: genau eine Mitteilung, wenn noch etwas offen ist, sonst keine. */
	abend: [2, async (h) => {
		await h.vor((19 * 60 - h.uhr + 1440) % 1440 || 1440);
		await h.blick();
		const offen = h.aktive('intervall').filter((x) => nr(plus(h.heute, x.wert!, x.einheit!)) - nr(h.heute) <= 7 && ['woche', 'ueberfaellig'].includes(soll(x, h.heute).stand));
		verschickt.length = 0;
		for (let i = 0; i < 2; i++) await Promise.all([abend_pruefen(), abend_pruefen()]).then(() => h.vor(5));
		gleich('abend', verschickt.map((m) => m.titel), offen.length ? ['Heute noch offen'] : [], `offen [${offen.map((x) => x.titel)}]: `);
	}],
	/** Samstag um neun, manchmal ist Home Assistant gerade weg, und manchmal ist eine Batterie leer. */
	woche: [1, async (h, a, b, c) => {
		if (b < 0.5) await HANDGRIFFE.leer[1](h, c, c, 0);
		while (wochentag(nr(h.heute)) !== 6 || h.uhr > 8 * 60) await h.blick(1, wochentag(nr(h.heute)) === 5 ? 60 : 720);
		await h.vor(9 * 60 - h.uhr);
		verschickt.length = 0;
		if (a < 0.4) h.w.aus.add(HA);
		vergessen('');
		await woche_pruefen();
		h.w.aus.delete(HA);
		vergessen('');
		for (let i = 0; i < 2; i++) await h.blick().then(() => woche_pruefen());
		// Tägliches und Wöchentliches steht nur überfällig darin.
		const kurz = (x: Auf) => x.art === 'intervall' && nr(plus(h.heute, x.wert!, x.einheit!)) - nr(h.heute) <= 7;
		const dran = h.aktive().filter((x) => (kurz(x) ? ['ueberfaellig'] : ['woche', 'ueberfaellig']).includes(soll(x, h.heute, h.wetter).stand));
		if (h.klare_zellen().length < h.zellen.length) return;
		const leer = h.zellen.some((z) => z.wahr <= 10);
		const knapp = h.tabs.bestand !== null && h.tabs.bestand + summe(h.tabs.offen) <= 5;
		gleich('woche', verschickt.map((m) => `${m.titel}${/Batterien? leer/.test(m.text) ? ', leere Batterie' : ''}`), dran.length || leer || knapp ? [`Diese Woche in Pleje${leer ? ', leere Batterie' : ''}`] : [], `dran [${dran.map((x) => x.titel)}]: `);
	}],
	/** Eingaben, die niemand so meint: Sie werden abgelehnt oder treffen nichts. */
	unsinn: [1, async (h, a, b, c) => {
		const id = String(waehle(h.aktive(), a)!.id);
		const wort = waehle(['', 'abc', '0026-12-20', '0000-00-00', '2026-02-30', '-1', '1,5', '99999999999', '\u0000', '💧'.repeat(300), '__proto__', "'; drop table aufgabe; --"], b)!;
		const wege = [aufgabe_sichern_aktion, auslassen_aktion, aufgabe_entfernen_aktion, geraet_entfernen_aktion, bestellen_aktion, erledigen_aktion, verschieben_aktion];
		const weg = waehle(wege, c)!;
		const felder: Record<string, string> = [erledigen_aktion, verschieben_aktion].includes(weg as never) ? { aufgabe: id, am: wort || 'morgen', bis: wort || 'nie' } : { id: wort || '-', aufgabe: wort, titel: 'x', art: wort, material: wort, menge: wort };
		gleich('unsinn', [((await weg(form(felder))) as { status?: number }).status], [400], `„${wort.slice(0, 30)}“: `);
	}]
};
/** Jede Saat hat ein Thema, das öfter drankommt: Sonst trifft sich nie, was zusammengehört. */
const THEMEN = [
	[],
	['leer', 'wechseln', 'messfehler', 'meldet_sich', 'wechsel_weg', 'ha_neustart', 'zurueck', 'zeit'],
	['laufen', 'drangewesen', 'stoerung', 'neustart', 'verpasst', 'zugleich'],
	['abhaken', 'auslassen', 'spaeter', 'zurueck', 'versehen', 'aendern', 'zeit', 'wetter', 'neu'],
	['auffuellen', 'bestellen', 'angekommen', 'zaehlen', 'zurueck', 'versehen', 'laufen', 'abhaken']
];

/* --- Spielen und Eindampfen --------------------------------------------------------- */

type Schritt = [tun: string, a: number, b: number, c: number];
type Fund = { was: string; text: string; bei: number };

function ablauf(saat: number, laenge: number): Schritt[] {
	const w = wuerfel(saat * 7919 + 1);
	const thema = w.aus(THEMEN);
	const namen = Object.entries(HANDGRIFFE).flatMap(([n, [g]]) => Array<string>(Math.ceil(g * (thema.includes(n) ? 24 : 3))).fill(n));
	return Array.from({ length: laenge }, () => [w.aus(namen), w.z(), w.z(), w.z()]);
}
async function spielen(saat: number, schritte: Schritt[]): Promise<Fund | null> {
	const h = new Haus(wuerfel(saat));
	vi.useFakeTimers({ toFake: ['Date'], now: h.zeit });
	let bei = -1;
	try {
		await h.aufbauen();
		for (const [tun, a, b, c] of schritte) {
			bei++;
			h.ab_jetzt();
			await h.vor(3);
			await HANDGRIFFE[tun][1](h, a, b, c);
			await h.blick();
			await h.pruefen();
			// Feuerte es vorher und danach, und niemand tat etwas, gab es dazwischen nichts zu entwarnen.
			if (['zeit', 'laufen', 'neustart', 'ha_neustart', 'stoerung'].includes(tun)) gleich('entwarnt', h.entwarnt.filter((x) => h.feuerte.includes(x) && h.vink.includes(x)), []);
		}
		return null;
	} catch (e) {
		const x = e as Error;
		return e instanceof Widerspruch ? { was: e.was, text: x.message, bei } : { was: `wirft ${x.message.slice(0, 60)}`, text: x.stack!.split('\n').slice(0, 6).join('\n'), bei };
	} finally {
		h.ende();
		vi.unstubAllGlobals();
		vi.useRealTimers();
	}
}
/** Lässt Schritte weg, erst viele, dann einzelne, solange dieselbe Regel verletzt bleibt. */
async function eindampfen(saat: number, alle: Schritt[], fund: Fund, bis: number) {
	let rest = alle.slice(0, fund.bei + 1);
	for (let stueck = Math.ceil(rest.length / 2); stueck; stueck = stueck > 1 ? Math.ceil(stueck / 2) : 0) {
		for (let i = rest.length - stueck; i > -stueck && performance.now() < bis; i -= stueck) {
			const ohne = rest.filter((_, k) => k < i || k >= i + stueck);
			const x = ohne.length < rest.length ? await spielen(saat, ohne) : null;
			if (x?.was === fund.was) [rest, fund] = [ohne.slice(0, x.bei + 1), x];
		}
	}
	return `${fund.was}, Saat ${saat}${vm.an ? ' mit VictoriaMetrics' : ''}:\n${rest.map(([tun, ...z]) => `    ${tun}(${z.map((n) => n.toFixed(3)).join(', ')})`).join('\n')}\n  ${fund.text}`;
}

/** Die Uhr der Datenbank geht mit: `now()` und alle Vorgaben lesen sie aus einer Tabelle. */
async function uhr_stellbar_machen() {
	await db.transaction(async (tx) => {
		const lies = async (q: ReturnType<typeof sql>) => {
			const r = (await tx.execute(q)) as unknown as { rows?: Record<string, string>[] } & Record<string, string>[];
			return r.rows ?? [...r];
		};
		await tx.execute(sql`create schema zeit`);
		await tx.execute(sql`create table zeit.uhr as select now() as jetzt`);
		await tx.execute(sql`create function zeit.now() returns timestamptz language sql stable as 'select jetzt from zeit.uhr'`);
		for (const { t, c } of await lies(sql`select table_name as t, column_name as c from information_schema.columns where table_schema = 'public' and column_default = 'now()'`)) await tx.execute(sql.raw(`alter table "${t}" alter column "${c}" set default zeit.now()`));
		const [{ n }] = await lies(sql`select current_database() as n`);
		await tx.execute(sql.raw(`alter database "${n}" set search_path = zeit, public, pg_catalog`));
		await tx.execute(sql`set search_path = zeit, public, pg_catalog`);
		// Weitere Verbindungen (es gibt sie nur gegen eine echte Postgres) kennen den Pfad erst, wenn sie neu aufgehen.
		await tx.execute(sql`select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()`);
	});
}

const zahl = (name: string, sonst: number) => Number(process.env[name] ?? sonst);
/** Ohne Angabe die, an denen schon einmal etwas scheiterte, jede an etwas anderem. */
const SAATEN = process.env.AB ? Array.from({ length: zahl('SAATEN', 1) }, (_, i) => zahl('AB', 1) + i) : [5209, 119, 143, 5096, 151, 5135, 5179, 120, 5269];

describe('Zufällige Abläufe', () => {
	beforeAll(uhr_stellbar_machen);
	afterAll(() => void vi.restoreAllMocks());
	it('Pleje sagt nach jedem Schritt, was das Modell weiß', { timeout: 3_600_000 }, async () => {
		for (const k of ['log', 'warn'] as const) vi.spyOn(console, k).mockImplementation(() => {});
		// Geht die Uhr für die nächste Saat zurück, rechnet PGlite mit Zeitgebern von Jahren, und Node warnt. Das ist harmlos.
		vi.spyOn(process, 'emitWarning').mockImplementation(() => {});
		const funde = new Map<string, string>();
		const gescheitert: string[] = [];
		const beginn = performance.now();
		let n = 0;
		for (const saat of SAATEN) {
			// Auf einem langsamen Rechner lieber ein paar weniger.
			if (performance.now() - beginn > zahl('SEKUNDEN', 12) * 1000) break;
			n++;
			const schritte = ablauf(saat, zahl('SCHRITTE', 14));
			const fund = await spielen(saat, schritte);
			if (!fund) continue;
			gescheitert.push(`${saat} ${fund.was}`);
			if (!funde.has(fund.was)) funde.set(fund.was, await eindampfen(saat, schritte, fund, performance.now() + zahl('DAMPF', 20) * 1000));
		}
		if (process.env.AB) console.info(`${n} Abläufe in ${Math.round((performance.now() - beginn) / 1000)} s, gescheitert: ${gescheitert.join(', ') || 'keiner'}`);
		expect([...funde.values()].join('\n\n')).toBe('');
	});
});

describe('Zufällige Regeln', () => {
	it('Der Kalender nennt genau die Tage, an denen es dran ist, wenn es jemand immer pünktlich macht', () => {
		const falsch: string[] = [];
		for (let saat = 1; saat <= zahl('REGELN', 3000); saat++) {
			const w = wuerfel(saat);
			const h = plus('2026-01-01', w.ganz(0, 1100), 'tage');
			const einheit = w.aus(['tage', 'wochen', 'monate', 'jahre'] as const);
			const monate = [...new Set([w.ganz(1, 12), w.ganz(1, 12), w.ganz(1, 12)])].sort((x, y) => x - y);
			const regel: AufgabeRegel = {
				angelegtAm: plus(h, -w.ganz(0, 900), 'tage'),
				...(w.mal(0.4) ? { art: 'intervall', intervallWert: w.ganz(1, 12), intervallEinheit: einheit, wochentag: einheit === 'wochen' && w.mal(0.6) ? w.ganz(1, 7) : null, wichtig: w.mal(0.3) } : { art: 'saison', monate, wetter: w.aus([null, 'frost', 'trocken']) }),
				vorhersage: Array.from({ length: 7 }, (_, i) => ({ tag: plus(h, i, 'tage'), min: w.ganz(-5, 12), regen: w.aus([0, 3]) })),
				verschobenBis: w.mal(0.15) ? plus(h, w.ganz(1, 60), 'tage') : null
			};
			const letzte = w.mal(0.8) ? plus(h, -w.ganz(0, w.aus([10, 60, 300])), 'tage') : null;
			const um = (tag: string) => new Date(`${tag}T10:00:00Z`);
			const { art, intervallWert = null, intervallEinheit = null, wochentag: fest = null, wetter = null } = regel;
			const a: JahrAufgabe = { id: 1, titel: 'T', art, geraet: { id: 1, name: 'G', art: 'sonstiges' }, faellig: faelligkeit(regel, letzte, null, um(h)), felder: { intervallWert, intervallEinheit, wochentag: fest, monate: regel.monate ?? null, wetter, pvMinKwh: null, schwelle: null, bezugId: null } };
			const [bis, dran] = [plus(h, 500, 'tage'), [] as string[]];
			// Vorgezogenes und Verschobenes gilt für dieses eine Mal.
			for (let [f, tag] = [a.faellig, h]; dran.length < 200; f = faelligkeit({ ...regel, vorhersage: [], verschobenBis: null }, tag, null, um(tag))) {
				tag = f.faellig_am! < tag ? tag : f.faellig_am!;
				if (tag > bis) break;
				dran.push(tag);
			}
			const plan = termine(a, new Map([[1, a]]), h, bis).slice(0, 200);
			if (plan.join() !== dran.join()) falsch.push(`Regel ${saat} am ${h}, zuletzt ${letzte}: ${JSON.stringify({ ...regel, vorhersage: undefined })} Kalender ${plan.slice(0, 4)}, dran ${dran.slice(0, 4)}`);
		}
		expect(falsch.slice(0, 5)).toEqual([]);
	});
});
