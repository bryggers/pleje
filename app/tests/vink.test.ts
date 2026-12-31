/** Alarme an Vink (lib/server/vink.ts) und Vink im Verbund. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { aufgabe, batterieStand, geraet, raum, zugang } from '#lib/server/db/schema';
import { vergessen } from '#lib/server/abruf';
import { batterie_gewechselt, erledigen } from '#lib/server/pflege';
import { staende_nachziehen } from '#lib/server/staende';
import { heute } from '#lib/faellig';
import { schluessel_anlegen, schluessel_liste } from '#lib/server/api_schluessel';
import { einstellung_lesen } from '#lib/server/einstellung';
import { direkte_origin_setzen } from '#lib/server/ingress';
import { anmelden_bei, trennen } from '#lib/server/verbund';
import { alarme_melden, batterie_alarme, pflege_alarme, vink, vink_melden_setzen, vink_vergessen } from '#lib/server/vink';
import { vink_deuten } from '#lib/zugang';
import { leeren, rufen } from './hilfe';
import { HA, STYR, STYR_KEY, TOKEN, VINK, VINK_KEY, welt } from './falsche_welt';

const PLEJE = 'https://pleje.example.net';

beforeEach(async () => {
	await leeren();
	vink_vergessen();
	direkte_origin_setzen(PLEJE);
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
	direkte_origin_setzen(undefined);
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

/** Zwei überfällige Aufgaben, nur eine davon wichtig. */
async function haus() {
	const [r] = await db.insert(raum).values({ name: 'Keller' }).returning();
	const [g] = await db.insert(geraet).values({ name: 'Lüftung', art: 'luft', raumId: r.id }).returning();
	const [w] = await db
		.insert(aufgabe)
		.values([
			{ geraetId: g.id, titel: 'Filter tauschen', art: 'intervall', intervallWert: 30, intervallEinheit: 'tage', wichtig: true, startAm: '2026-01-01' },
			{ geraetId: g.id, titel: 'Gitter reinigen', art: 'intervall', intervallWert: 30, intervallEinheit: 'tage', wichtig: false, startAm: '2026-01-01' }
		])
		.returning();
	return { g, w };
}
const verbinden = () => vink.verbinden({ url: VINK, schluessel: VINK_KEY });
const gemeldet = (rufe: { method: string; url: string; body: any }[]) => rufe.filter((r) => r.method === 'PUT').map((r) => r.body.alarme as { labels: Record<string, string>; annotations: Record<string, string>; startsAt?: string }[]);

describe('Was gemeldet wird', () => {
	it('nur wichtige überfällige Aufgaben, in den Labels nur Festes', async () => {
		const { g, w } = await haus();
		const { rufe } = welt({ vink: {} });
		await verbinden();
		await alarme_melden();
		const [alarme] = gemeldet(rufe);
		expect(alarme).toHaveLength(1);
		expect(alarme[0].labels).toEqual({ alertname: 'PflegeUeberfaellig', severity: 'warning', quelle: 'pleje', aufgabe_id: String(w.id) });
		expect(alarme[0].annotations).toMatchObject({ summary: 'Lüftung: Filter tauschen ist überfällig', pleje: `${PLEJE}/geraete/${g.id}` });
		expect(alarme[0].startsAt).toMatch(/^2026-\d\d-\d\dT00:00:00Z$/);
	});

	it('leere Batterien nur, wenn weder Zellen noch ein Eintrag auf der Liste da sind', () => {
		const leer = (typ: string, n = 1) => ({ leer: true, zelltyp: typ, anzahl: n }) as never;
		const zettel = (typ: string, vorrat: number, auf_der_liste = false) => ({ typ, menge: 1, vorrat, fehlt: 1, auf_der_liste }) as never;
		const b = { liste: [leer('CR2032', 2), leer('AAA'), leer('AA')], styr: true, zettel: [zettel('CR2032', 0), zettel('AAA', 0, true), zettel('AA', 4)] };
		expect(batterie_alarme(b, null)).toEqual([
			{
				labels: { alertname: 'BatterieOhneErsatz', severity: 'warning', quelle: 'pleje', zelltyp: 'CR2032' },
				annotations: { summary: 'CR2032: 2 Zellen fehlen', description: expect.stringContaining('2 × CR2032') }
			}
		]);
		expect(batterie_alarme({ ...b, styr: false }, null)).toEqual([]);
	});

	it('ohne eigene Adresse fehlt nur der Link', () => {
		const a = { id: 1, titel: 'X', wichtig: true, geraet: { id: 2, name: 'Y' }, faellig: { stand: 'ueberfaellig', rechts: 'seit 2 Tagen', faellig_am: null } } as never;
		expect(pflege_alarme([a], null)[0].annotations).not.toHaveProperty('pleje');
		expect(pflege_alarme([a], null)[0]).not.toHaveProperty('startsAt');
	});
});

describe('Wann gemeldet wird', () => {
	it('ohne Vink gar nicht', async () => {
		const { rufe } = welt({ vink: {} });
		expect(await alarme_melden()).toBeNull();
		expect(rufe).toEqual([]);
	});

	it('nach einer Änderung nur, wenn sich etwas geändert hat, sonst regelmäßig alles', async () => {
		const { w } = await haus();
		const { rufe } = welt({ vink: {} });
		await verbinden();
		await alarme_melden();
		await alarme_melden({ nur_neues: true });
		expect(gemeldet(rufe)).toHaveLength(1);
		await alarme_melden();
		expect(gemeldet(rufe)).toHaveLength(2);
		const { klartext } = await schluessel_anlegen({ name: 'X' });
		await rufen('POST', `/api/v1/aufgaben/${w.id}/erledigen`, { token: klartext, body: {}, params: { id: String(w.id) } } as never);
		await alarme_melden({ nur_neues: true });
		expect(gemeldet(rufe).at(-1)).toEqual([]);
	});

	describe('nichts gilt als behoben, nur weil gerade jemand nicht antwortet', () => {
		let leer: { entity_id: string; state: string; last_changed: string; attributes: object };
		beforeEach(() => {
			leer = {
				entity_id: 'sensor.tuer_battery_plus',
				state: '3',
				last_changed: '2026-12-01T10:00:00Z',
				attributes: { device_id: 'd1', device_name: 'Tür', battery_type: 'CR2032', battery_quantity: 1 }
			};
		});
		const namen = (rufe: Parameters<typeof gemeldet>[0]) => gemeldet(rufe).map((l) => l.map((a) => a.labels.alertname));
		/** Alle verbunden, eine leere Batterie, ein voller Filter. */
		async function alles() {
			await db.insert(zugang).values([
				{ dienst: 'ha', url: HA, schluessel: TOKEN },
				{ dienst: 'styr', url: STYR, schluessel: STYR_KEY },
				{ dienst: 'vink', url: VINK, schluessel: VINK_KEY }
			]);
			const [g] = await db.insert(geraet).values({ name: 'Lüftung', art: 'luft' }).returning();
			await db.insert(aufgabe).values({ geraetId: g.id, titel: 'Filter tauschen', art: 'zaehler', entity: 'sensor.filter', schwelle: 90, richtung: 'auf', einheit: '%', wichtig: true });
			return welt({ states: { 'sensor.filter': '95' }, mehr: [leer], styr: {}, vink: {} });
		}
		const beides = ['PflegeUeberfaellig', 'BatterieOhneErsatz'];
		it('Home Assistant oder Styr starten neu', async () => {
			const w = await alles();
			await staende_nachziehen();
			for (const weg of [null, STYR, HA, null]) {
				w.aus.clear();
				if (weg) w.aus.add(weg);
				vergessen('');
				await alarme_melden();
			}
			expect(namen(w.rufe)).toEqual([beides, beides, beides, beides]);
		});
		it('ohne gemerkten Wert gilt der letzte Alarm', async () => {
			const w = await alles();
			await alarme_melden();
			w.states['sensor.filter'] = 'unavailable';
			vergessen('');
			await alarme_melden();
			expect(namen(w.rufe)).toEqual([beides, beides]);
		});
		it('abgehakt, während der Zähler schweigt: Dann verschwindet er', async () => {
			const w = await alles();
			await staende_nachziehen();
			await alarme_melden();
			w.states['sensor.filter'] = 'unavailable';
			vergessen('');
			const [a] = await db.select().from(aufgabe);
			await erledigen({ aufgabe_id: a.id, am: heute(), notiz: null, kosten_cent: null, benutzer_id: null });
			await alarme_melden();
			expect(namen(w.rufe)).toEqual([beides, ['BatterieOhneErsatz']]);
		});
		it('die leere Batterie verstummt ganz, auch über einen Neustart von Pleje: Sie bleibt leer', async () => {
			const w = await alles();
			await alarme_melden();
			leer.state = 'unavailable';
			vergessen('');
			vink_vergessen();
			await alarme_melden();
			expect(namen(w.rufe)).toEqual([beides, beides]);
		});
		it('Battery Notes lädt neu, die Batterie fehlt eine Weile: Sie bleibt leer, gibt es sie nicht mehr, endet er', async () => {
			const w = await alles();
			await alarme_melden();
			leer.entity_id = 'sensor.etwas_anderes';
			vergessen('');
			await alarme_melden();
			await db.update(batterieStand).set({ gesehenAm: new Date(Date.now() - 2 * 3600_000) });
			vergessen('');
			await alarme_melden();
			expect(namen(w.rufe)).toEqual([beides, beides, ['PflegeUeberfaellig']]);
		});
		it('gewechselt, während Styr nicht antwortet: Dann verschwindet er trotzdem', async () => {
			const w = await alles();
			await alarme_melden();
			w.aus.add(STYR);
			vergessen('');
			await batterie_gewechselt({ id: 'd1', am: heute(), benutzer_id: null });
			vergessen('');
			await alarme_melden();
			expect(namen(w.rufe)).toEqual([beides, ['PflegeUeberfaellig']]);
		});
		it('„Filter kaufen“ hängt an einer Aufgabe, die es nicht mehr gibt: Da ist nichts mehr fällig', async () => {
			const w = await alles();
			const [g] = await db.select().from(geraet);
			const [t] = await db.insert(aufgabe).values({ geraetId: g.id, titel: 'Filter tauschen', art: 'intervall', intervallWert: 1, intervallEinheit: 'monate', startAm: '2026-01-01' }).returning();
			await db.insert(aufgabe).values({ geraetId: g.id, titel: 'Filter kaufen', art: 'vorlauf', bezugAufgabeId: t.id, vorlaufTage: 14, wichtig: true });
			await alarme_melden();
			await db.update(aufgabe).set({ aktiv: false }).where(eq(aufgabe.id, t.id));
			await alarme_melden();
			expect(namen(w.rufe)).toEqual([['PflegeUeberfaellig', ...beides], beides]);
		});
		it('frisch gestartet und Styr antwortet nicht: erst einmal nichts melden, nach einer Viertelstunde doch', async () => {
			const w = await alles();
			w.aus.add(STYR);
			expect(await alarme_melden()).toBeNull();
			expect(namen(w.rufe)).toEqual([]);
			vink_vergessen(Date.now() - 16 * 60_000);
			await alarme_melden();
			expect(namen(w.rufe)).toEqual([['PflegeUeberfaellig']]);
		});
		it('getrennt ist etwas anderes: Dann verschwindet er', async () => {
			const w = await alles();
			await alarme_melden();
			await db.delete(zugang).where(eq(zugang.dienst, 'ha'));
			vergessen('');
			await alarme_melden();
			expect(namen(w.rufe)).toEqual([beides, []]);
		});
	});

	it('ausgeschaltet nimmt es Gemeldetes zurück und bleibt still', async () => {
		await haus();
		const { rufe } = welt({ vink: {} });
		await verbinden();
		await alarme_melden();
		await vink_melden_setzen(false);
		expect(gemeldet(rufe).at(-1)).toEqual([]);
		const n = rufe.length;
		expect(await alarme_melden()).toBeNull();
		expect(rufe.length).toBe(n);
		await vink_melden_setzen(true);
		expect(gemeldet(rufe).at(-1)).toHaveLength(1);
	});

	it('eine Störung steht einmal im Log, nicht alle fünf Minuten', async () => {
		await haus();
		welt({ vink: {} });
		await verbinden();
		welt({ vink: { stoerung: 503 } });
		const warnen = vi.mocked(console.warn);
		warnen.mockClear();
		await alarme_melden();
		await alarme_melden();
		expect(warnen).toHaveBeenCalledTimes(1);
	});
});

describe('Vink im Verbund', () => {
	it('Pleje trägt Vink ein, beide kennen sich', async () => {
		const { rufe } = welt({ vink: {} });
		await verbinden();
		expect(await anmelden_bei('vink')).toEqual({ gegenseitig: true });
		const b = rufe.find((r) => r.url === `${VINK}/api/v1/verbund`)!.body;
		expect(b).toMatchObject({ app: 'pleje', url: PLEJE });
		expect((await schluessel_liste()).filter((s) => s.fuer === 'vink')).toMatchObject([{ name: 'Vink', bereich: 'haushalt' }]);
	});

	it('Vink meldet sich mit melden=false: verbunden, aber still', async () => {
		await haus();
		const { rufe } = welt({ vink: {} });
		const { klartext } = await schluessel_anlegen({ name: 'Vink' });
		const r = await rufen('POST', '/api/v1/verbund', { token: klartext, body: { app: 'vink', url: VINK, schluessel: VINK_KEY, melden: false } });
		expect(r.daten).toMatchObject({ app: 'pleje', gegenseitig: true });
		expect(r.daten.schluessel).toBeUndefined();
		expect(await einstellung_lesen('vink_melden')).toBe('aus');
		await alarme_melden();
		expect(gemeldet(rufe)).toEqual([]);
		expect((await rufen('GET', '/api/v1/verbund', { token: klartext })).daten.vink).toEqual({ stand: 'verbunden', url: VINK, gegenseitig: true, melden: false, instanz_id: 'vink-1' });
	});

	it('mit geliehenem Schlüssel angemeldet: Vink bekommt einen eigenen, der gilt', async () => {
		const { rufe } = welt({ vink: {} });
		const geliehen = await schluessel_anlegen({ name: 'Home Assistant' });
		const r = await rufen('POST', '/api/v1/verbund', { token: geliehen.klartext, body: { app: 'vink', url: VINK, schluessel: VINK_KEY, brauche_schluessel: true } });
		expect((await rufen('GET', '/api/v1/info', { token: r.daten.schluessel })).daten.app).toBe('pleje');
		// Kein Rückruf, sonst riefen sich beide im Kreis.
		expect(rufe.some((x) => x.method === 'POST')).toBe(false);
	});

	it('Home Assistant vermittelt: Pleje tauscht den geliehenen Schlüssel', async () => {
		const { rufe } = welt({ vink: {} });
		const { klartext } = await schluessel_anlegen({ name: 'Home Assistant' });
		await rufen('POST', '/api/v1/verbund', { token: klartext, body: { app: 'vink', url: VINK, schluessel: VINK_KEY, leihweise: true, deine_url: 'http://pleje:3000' } });
		expect(rufe.find((x) => x.method === 'POST')!.body).toMatchObject({ url: 'http://pleje:3000', brauche_schluessel: true });
		const [z] = await db.select().from(zugang);
		expect(z.schluessel).not.toBe(VINK_KEY);
	});

	it('Trennen nimmt die Alarme zurück und sagt Vink Bescheid', async () => {
		await haus();
		const { rufe } = welt({ vink: {} });
		await verbinden();
		await anmelden_bei('vink');
		await alarme_melden();
		await trennen('vink');
		expect(rufe.at(-2)).toMatchObject({ method: 'PUT', body: { alarme: [] } });
		expect(rufe.at(-1)).toMatchObject({ method: 'DELETE', url: `${VINK}/api/v1/verbund/pleje` });
		expect(await vink.bereit()).toBe(false);
		expect((await schluessel_liste()).filter((s) => s.fuer === 'vink')).toEqual([]);
	});

	it.each(['Verbund', 'von Hand'])('trennt Vink selbst, meldet Pleje keine Alarme mehr mit dem alten Schlüssel (%s)', async (art) => {
		await haus();
		const { rufe } = welt({ vink: {} });
		await verbinden();
		await anmelden_bei('vink');
		await alarme_melden();
		expect(gemeldet(rufe).at(-1)).toHaveLength(1);
		const token = art === 'Verbund'
			? rufe.find((r) => r.url === `${VINK}/api/v1/verbund`)!.body.schluessel
			: (await schluessel_anlegen({ name: 'Vink' })).klartext;
		const vorher = gemeldet(rufe).length;
		const r = await rufen('DELETE', '/api/v1/verbund/vink', { token, kopf: { 'x-instanz': 'vink-1' } });
		expect(r.daten.getrennt).toBe(true);
		expect(await alarme_melden()).toBeNull();
		expect(gemeldet(rufe)).toHaveLength(vorher);
	});

	it('eine späte Antwort von Vink löst nach dem Trennen keine weitere Meldung aus', async () => {
		await haus();
		const { rufe } = welt({ vink: {} });
		await verbinden();
		await anmelden_bei('vink');
		const token = rufe.find((r) => r.url === `${VINK}/api/v1/verbund`)!.body.schluessel;
		const senden = fetch;
		const antwort = Promise.withResolvers<void>();
		vi.stubGlobal('fetch', async (ziel: string, init?: RequestInit) => {
			const r = await senden(ziel, init);
			if (init?.method === 'PUT') await antwort.promise;
			return r;
		});
		const laeuft = alarme_melden();
		await vi.waitFor(() => expect(gemeldet(rufe)).toHaveLength(1));
		try {
			await rufen('DELETE', '/api/v1/verbund/vink', { token });
		} finally {
			antwort.resolve();
		}
		await laeuft;
		await alarme_melden();
		expect(gemeldet(rufe)).toHaveLength(1);
	});

	it('trennt Home Assistant, nimmt Pleje die Alarme in Vink zurück', async () => {
		await haus();
		const { rufe } = welt({ vink: {} });
		await verbinden();
		await alarme_melden();
		const { klartext } = await schluessel_anlegen({ name: 'Home Assistant' });
		await rufen('DELETE', '/api/v1/verbund/vink', { token: klartext });
		expect(gemeldet(rufe).at(-1)).toEqual([]);
	});

	it('sagt, was mit Adresse oder Schlüssel nicht stimmt', () => {
		expect(vink_deuten(401, null)).toMatchObject({ fehler: expect.stringContaining('kennt diesen Schlüssel nicht') });
		expect(vink_deuten(200, { app: 'styr' })).toMatchObject({ fehler: 'Unter dieser Adresse antwortet kein Vink.' });
		expect(vink_deuten(200, { app: 'vink', version: '0.2.0' })).toMatchObject({ stand: 'verbunden', instanz_id: null });
	});
});
