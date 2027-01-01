/** Zähler aus Home Assistant, die aussetzen, zurückfallen oder schwanken: Daraus wird weder ein Erledigen noch ein Alarm (erkennen.ts, staende.ts, quelle.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { aufgabe, erledigt, material, zugang } from '#lib/server/db/schema';
import { vergessen } from '#lib/server/abruf';
import { aufgabe_sichern_aktion, geraet_entfernen_aktion } from '#lib/server/bearbeiten';
import { zuhoeren, type Ereignis } from '#lib/server/ereignisse';
import { aufgaben_mit_stand, batterien_mit_stand, erledigen } from '#lib/server/pflege';
import { staende_nachziehen } from '#lib/server/staende';
import { faellige_melden, vergessen_alles } from '#lib/server/waechter';
import { heute, plus } from '#lib/faellig';
import { aufgabe_neu, geraet_neu, leeren } from './hilfe';
import { HA, TOKEN, welt } from './falsche_welt';

const KAFFEE = 'sensor.kaffee_entkalken';
const KLINGEN = 'sensor.maeher_klingen';
const ZYKLEN = 'sensor.spuelmaschine_zyklen';
let w: ReturnType<typeof welt>;
const setzen = (e: string, wert: string) => {
	w.states[e] = wert;
	vergessen('ha:');
};
const leer = { intervallWert: null, intervallEinheit: null };
const countdown = { ...leer, titel: 'Entkalken', art: 'zaehler', entity: KAFFEE, schwelle: 0, richtung: 'ab', vorwarnung: 20, einheit: 'Getränke' };
const lies = async (id: number) => (await aufgaben_mit_stand()).find((a) => a.id === id)!.faellig;
const eintraege = async () => (await db.select().from(erledigt)).length;
const bestand = async () => (await db.select().from(material))[0].bestand;

beforeEach(async () => {
	await leeren();
	vergessen_alles();
	await db.insert(zugang).values({ dienst: 'ha', url: HA, schluessel: TOKEN });
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	w = welt();
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

/** „Gerät entfernen“ in der App. */
const entfernen = (id: number) => {
	const f = new FormData();
	f.set('id', String(id));
	return geraet_entfernen_aktion({ request: { formData: async () => f } } as never);
};

async function mit_tabs(werte: Partial<typeof aufgabe.$inferInsert>) {
	const [m] = await db.insert(material).values({ name: 'Tabs', bestand: 10 }).returning();
	return aufgabe_neu((await geraet_neu('Kaffeemaschine', 'Küche')).id, { ...werte, materialId: m.id, materialMenge: 1 });
}

describe('Der Zähler steht kurz auf 0 und kommt zurück: Niemand hat etwas gemacht', () => {
	it('Countdown 150 → 0 → 150: kein Entkalken, kein Tab, und zwischendurch nicht überfällig', async () => {
		const a = await mit_tabs(countdown);
		const staende: string[] = [];
		for (const wert of ['150', '0', '150', '149']) {
			setzen(KAFFEE, wert);
			await staende_nachziehen();
			staende.push((await lies(a.id)).stand);
		}
		expect({ eintraege: await eintraege(), tabs: await bestand(), staende }).toEqual({ eintraege: 0, tabs: 10, staende: ['spaeter', 'spaeter', 'spaeter', 'spaeter'] });
	});
	it('bleibt er auf 0, gilt das ab dem zweiten Blick', async () => {
		const a = await mit_tabs(countdown);
		const staende: string[] = [];
		for (const wert of ['150', '0', '0', '0']) {
			setzen(KAFFEE, wert);
			await staende_nachziehen();
			staende.push((await lies(a.id)).stand);
		}
		expect(staende).toEqual(['spaeter', 'spaeter', 'ueberfaellig', 'ueberfaellig']);
		// Läuft er dagegen langsam aus, zählt die 0 sofort.
		setzen(KAFFEE, '3');
		await staende_nachziehen();
		setzen(KAFFEE, '0');
		expect((await lies(a.id)).stand).toBe('ueberfaellig');
	});
	it('Verschleiß 86 → 0 → 86: keine neuen Klingen', async () => {
		const a = await mit_tabs({ ...leer, titel: 'Klingen wechseln', art: 'zaehler', entity: KLINGEN, schwelle: 90, richtung: 'auf', vorwarnung: 80, einheit: '%' });
		for (const wert of ['86', '0', '86', '86']) {
			setzen(KLINGEN, wert);
			await staende_nachziehen();
		}
		expect({ eintraege: await eintraege(), klingen: await bestand(), stand: (await lies(a.id)).stand }).toEqual({ eintraege: 0, klingen: 10, stand: 'woche' });
	});
	it('Läufe: Ein Zähler, der nach einem Absturz von Home Assistant einen Lauf zurückfällt, macht nicht „500 drüber“', async () => {
		const a = await aufgabe_neu((await geraet_neu()).id, { ...leer, art: 'laeufe', entity: ZYKLEN, schwelle: 30, wichtig: true });
		setzen(ZYKLEN, '531');
		await staende_nachziehen();
		await erledigen({ aufgabe_id: a.id, am: heute(), notiz: null, kosten_cent: null, benutzer_id: null });
		expect((await lies(a.id)).rechts).toBe('noch 30\u00a0Läufe');
		setzen(ZYKLEN, '530');
		expect(await lies(a.id)).toMatchObject({ stand: 'spaeter' });
	});
});

describe('Schwankt der Zähler nahe der Fälligkeit', () => {
	it('±30 Getränke (so steht es im Kommentar) sind kein Entkalken', async () => {
		await mit_tabs(countdown);
		for (const wert of ['30', '12', '38', '20', '9']) {
			setzen(KAFFEE, wert);
			await staende_nachziehen();
		}
		expect({ eintraege: await eintraege(), tabs: await bestand() }).toEqual({ eintraege: 0, tabs: 10 });
	});
});

describe('Ein echter Tausch', () => {
	it('fällt auch bei einem Zähler auf, der schon bei der Hälfte vorwarnt', async () => {
		await mit_tabs({ ...countdown, vorwarnung: 50, einheit: '%' });
		for (const wert of ['12', '9', '100', '99']) {
			setzen(KAFFEE, wert);
			await staende_nachziehen();
		}
		expect({ eintraege: await eintraege(), tabs: await bestand() }).toEqual({ eintraege: 1, tabs: 9 });
	});
	it('und bei einem, der danach wieder bei null anfängt', async () => {
		await mit_tabs({ ...leer, titel: 'Klingen wechseln', art: 'zaehler', entity: KLINGEN, schwelle: 90, richtung: 'auf', vorwarnung: 80, einheit: '%' });
		for (const wert of ['88', '0', '0', '1']) {
			setzen(KLINGEN, wert);
			await staende_nachziehen();
		}
		expect({ eintraege: await eintraege(), klingen: await bestand() }).toEqual({ eintraege: 1, klingen: 9 });
	});
});

describe('Entferntes', () => {
	it('an einem entfernten Gerät trägt Home Assistant nichts mehr ein und nimmt kein Material', async () => {
		const a = await mit_tabs(countdown);
		setzen(KAFFEE, '3');
		await staende_nachziehen();
		await entfernen(a.geraetId);
		setzen(KAFFEE, '200');
		await staende_nachziehen();
		expect({ eintraege: await eintraege(), tabs: await bestand() }).toEqual({ eintraege: 0, tabs: 10 });
	});
	it('Gerät entfernt und neu angelegt: Ein Entkalken kostet einen Tab, nicht zwei', async () => {
		const alt = await mit_tabs(countdown);
		await entfernen(alt.geraetId);
		await aufgabe_neu((await geraet_neu('Kaffeemaschine', 'Küche 2')).id, { ...countdown, materialId: alt.materialId, materialMenge: 1 });
		for (const wert of ['3', '200', '199']) {
			setzen(KAFFEE, wert);
			await staende_nachziehen();
		}
		expect({ eintraege: await eintraege(), tabs: await bestand() }).toEqual({ eintraege: 1, tabs: 9 });
	});
});

describe('Von Home Assistant erkannt', () => {
	it('beendet ein „Später“ wie das Abhaken von Hand', async () => {
		const a = await mit_tabs(countdown);
		setzen(KAFFEE, '3');
		await staende_nachziehen();
		await db.update(aufgabe).set({ verschobenBis: plus(heute(), 200, 'tage') }).where(eq(aufgabe.id, a.id));
		setzen(KAFFEE, '200');
		expect(await staende_nachziehen()).toBe(1);
		// Drei Monate später ist sie wieder dran.
		await db.update(erledigt).set({ am: plus(heute(), -90, 'tage') });
		for (let i = 0; i < 2; i++) {
			setzen(KAFFEE, '0');
			await staende_nachziehen();
		}
		expect((await lies(a.id)).stand).toBe('ueberfaellig');
	});
});

describe('Mehrere Zähler an einer Aufgabe', () => {
	it('gibt es einen davon in Home Assistant nicht mehr, steht sie auf „kein Wert“, nicht auf dem Wert der anderen', async () => {
		const a = await aufgabe_neu((await geraet_neu('Drucker', 'Büro')).id, { ...leer, titel: 'Patrone', art: 'zaehler', entity: 'sensor.schwarz, sensor.cyan', schwelle: 10, richtung: 'ab', einheit: '%', wichtig: true });
		setzen('sensor.schwarz', '4');
		setzen('sensor.cyan', '80');
		await staende_nachziehen();
		expect((await lies(a.id)).stand).toBe('ueberfaellig');
		// Umbenannt: sensor.schwarz heißt jetzt anders.
		delete w.states['sensor.schwarz'];
		vergessen('ha:');
		await staende_nachziehen();
		expect((await lies(a.id)).stand).toBe('unbekannt');
	});
});

describe('Während Pleje bei Home Assistant nachfragt', () => {
	const sichern = (felder: Record<string, string>) => {
		const f = new FormData();
		for (const [k, v] of Object.entries(felder)) f.set(k, v);
		return aufgabe_sichern_aktion({ request: { formData: async () => f }, locals: {} } as never);
	};
	/** Die Liste der Zustände braucht beim nächsten Abruf so lange. */
	function langsam(ms: number, mitten: () => Promise<unknown>) {
		const echt = globalThis.fetch;
		let einmal = true;
		vi.stubGlobal('fetch', async (ziel: string, init?: RequestInit) => {
			const r = await echt(ziel, init);
			if (einmal && String(ziel).endsWith('/api/states')) {
				einmal = false;
				await mitten();
				await new Promise((f) => setTimeout(f, ms));
			}
			return r;
		});
	}
	it('wählt jemand einen anderen Zähler: Der alte Wert wird ihm nicht untergeschoben, nichts gilt als erledigt', async () => {
		w.states[KAFFEE] = '3';
		w.states['sensor.andere'] = '180';
		const a = await mit_tabs(countdown);
		await staende_nachziehen();
		vergessen('ha:');
		langsam(20, () => sichern({ id: String(a.id), titel: 'Entkalken', art: 'zaehler', entity: 'sensor.andere', schwelle: '0', richtung: 'ab', masseinheit: 'Getränke', material: 'Tabs', menge: '1' }));
		await staende_nachziehen();
		vergessen('ha:');
		await staende_nachziehen();
		expect({ eintraege: await eintraege(), tabs: await bestand() }).toEqual({ eintraege: 0, tabs: 10 });
	});
});

describe('Ereignis „wird fällig“', () => {
	it('kommt nicht noch einmal, wenn Home Assistant kurz weg war (Frost vorgezogen)', async () => {
		vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-20T10:00:00Z') });
		const g = await geraet_neu('Außenhahn', 'Draußen');
		const a = await aufgabe_neu(g.id, { ...leer, titel: 'Abdrehen', art: 'saison', monate: [11], wetter: 'frost' });
		await db.insert(erledigt).values({ aufgabeId: a.id, am: '2025-11-03' });
		w = welt({ states: { 'weather.home': 'sunny' } });
		const echt = globalThis.fetch;
		vi.stubGlobal('fetch', async (ziel: string, init?: RequestInit) =>
			String(ziel).includes('weather/get_forecasts') && !w.aus.has(HA)
				? new Response(JSON.stringify({ service_response: { 'weather.home': { forecast: [{ datetime: '2026-10-22T11:00:00Z', templow: -4, precipitation: 0 }] } } }), { status: 200 })
				: echt(ziel, init)
		);
		const gehoert: Ereignis[] = [];
		const weg = zuhoeren((e) => e.art === 'aufgabe_faellig' && gehoert.push(e));
		await faellige_melden();
		expect((await lies(a.id)).stand).toBe('woche');
		for (const da of [true, false, true]) {
			if (da) w.aus.clear();
			else w.aus.add(HA);
			vergessen('');
			await faellige_melden();
		}
		weg();
		expect(gehoert).toEqual([]);
	});
});

describe('Home Assistant startet neu, und seine Integration fragt sofort nach', () => {
	const MINUTE = 60_000;
	const echte_uhr = setTimeout;
	let gehoert: string[], still: () => void;
	beforeEach(async () => {
		// Was ein Test davor offen ließ, zählt hier nicht.
		await batterien_mit_stand();
		vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
		gehoert = [];
		still = zuhoeren((e) => gehoert.push(e.art));
	});
	afterEach(() => still());
	/** Wie die Integration: liest beides, Batterien und Aufgaben. */
	const fragen = async () => (vergessen('ha:'), await aufgaben_mit_stand(), (await batterien_mit_stand()).ok);
	/** Die Datenbank rechnet in echter Zeit, also nach jeder halben Minute kurz warten. */
	const warten = async (minuten: number) => {
		for (let i = 0; i < minuten * 2; i++) {
			await vi.advanceTimersByTimeAsync(MINUTE / 2);
			await new Promise((r) => echte_uhr(r, 10));
		}
	};

	it('sie hört, sobald Pleje es wieder lesen kann, und kurz darauf noch einmal', async () => {
		w.ha.state = 'STARTING';
		expect(await fragen()).toBe(false);
		await warten(2);
		expect(gehoert.splice(0)).toEqual(['verbund']);
		w.ha.state = 'RUNNING';
		await warten(0.5);
		expect(gehoert).toEqual(['pflege', 'batterien']);
		expect(await fragen()).toBe(true);
		await warten(2);
		expect(gehoert).toEqual(['pflege', 'batterien', 'pflege', 'batterien']);
		for (let i = 0; i < 6; i++) {
			await warten(5);
			await fragen();
		}
		expect(gehoert).toHaveLength(4);
	});
	it('ist es lange weg, fragt Pleje nicht alle halbe Minute, und sagt trotzdem Bescheid', async () => {
		w.aus.add(HA);
		expect(await fragen()).toBe(false);
		await warten(11);
		expect(vi.getTimerCount()).toBe(0);
		w.aus.clear();
		await warten(20);
		expect(gehoert.splice(0)).toEqual(['verbund']);
		expect(await fragen()).toBe(true);
		expect(gehoert).toEqual(['pflege', 'batterien']);
	});
	it('war es nie weg oder ist es gar nicht verbunden, bleibt es still', async () => {
		expect(await fragen()).toBe(true);
		await db.delete(zugang);
		expect(await fragen()).toBe(false);
		expect({ gehoert, uhren: vi.getTimerCount() }).toEqual({ gehoert: [], uhren: 0 });
	});
});

describe('Gilt weiter', () => {
	it('ein Neustart von Home Assistant mit unavailable, unknown und fehlender Liste trägt nichts ein', async () => {
		const a = await mit_tabs(countdown);
		for (const wert of ['3', 'unavailable', 'unknown', '3', '2']) {
			setzen(KAFFEE, wert);
			await staende_nachziehen();
		}
		w.ha.state = 'STARTING';
		vergessen('ha:');
		await staende_nachziehen();
		w.ha.state = 'RUNNING';
		w.aus.add(HA);
		vergessen('ha:');
		await staende_nachziehen();
		w.aus.clear();
		setzen(KAFFEE, '2');
		await staende_nachziehen();
		expect({ eintraege: await eintraege(), tabs: await bestand(), stand: (await lies(a.id)).rechts }).toEqual({ eintraege: 0, tabs: 10, stand: 'noch 2\u00a0Getränke' });
	});
});
