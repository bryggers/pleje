/** `/api/v1/`: Schlüssel, Aufgaben, Kalender, Material, Batterien, Ereignisse (docs/api.md). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '#lib/server/db';
import { benutzer, erledigt, material, zugang } from '#lib/server/db/schema';
import { ha_freigaben_setzen, schluessel_anlegen, schluessel_liste, schluessel_widerrufen } from '#lib/server/api_schluessel';
import { einstellung_setzen } from '#lib/server/einstellung';
import { ha_option_setzen, ha_optionen } from '#lib/server/ha_optionen';
import { batterien_melden } from '#lib/server/pflege';
import { ha, ha_vorhersage } from '#lib/server/ha';
import { antworten } from '#lib/server/api_v1';
import { zuhoeren, type Ereignis } from '#lib/server/ereignisse';
import { heute, plus } from '#lib/faellig';
import { sitzung_anlegen } from '#lib/server/auth';
import { aufgabe_neu, geraet_neu, leeren, rufen } from './hilfe';
import { HA, STYR, STYR_KEY, TOKEN, welt } from './falsche_welt';

let token = '';
beforeEach(async () => {
	await leeren();
	token = (await schluessel_anlegen({ name: 'Werkstatt' })).klartext;
});
afterEach(() => vi.unstubAllGlobals());

const lauschen = () => {
	const gehoert: Ereignis[] = [];
	const weg = zuhoeren((e) => gehoert.push(e));
	return { gehoert, weg };
};

describe('Einlass', () => {
	it('ohne, mit falschem und mit widerrufenem Schlüssel 401 als JSON', async () => {
		for (const t of [undefined, 'pleje_falsch', 'pleje_' + 'x'.repeat(32)]) {
			const r = await rufen('GET', '/api/v1/info', { token: t });
			expect([r.status, typeof r.daten.fehler]).toEqual([401, 'string']);
		}
		const [s] = await schluessel_liste();
		await schluessel_widerrufen(s.id);
		expect((await rufen('GET', '/api/v1/info', { token })).status).toBe(401);
	});
	it('ein ungültiger Bearer fällt auch mit gültiger Sitzung nicht auf die Person zurück', async () => {
		const [b] = await db.insert(benutzer).values({ benutzername: 'anna', anzeigename: 'Anna' }).returning();
		const cookies = { pleje_sitzung: (await sitzung_anlegen(b.id)).id };
		for (const authorization of ['Bearer', 'Bearer zwei Teile', 'Bearer pleje_falsch']) {
			expect((await rufen('GET', '/api/v1/info', { cookies, kopf: { authorization } })).status).toBe(401);
		}
	});
	it('„lesen“ darf nur GET', async () => {
		const lesen = (await schluessel_anlegen({ name: 'Anzeige', bereich: 'lesen' })).klartext;
		expect((await rufen('GET', '/api/v1/heute', { token: lesen })).status).toBe(200);
		expect((await rufen('POST', '/api/v1/aufgaben/1/erledigen', { token: lesen, body: {} })).status).toBe(403);
		expect((await rufen('DELETE', '/api/v1/erledigt/1', { token: lesen })).status).toBe(403);
	});
	it('ein Schlüssel öffnet keine Seite, eine Sitzung auch die Schnittstelle', async () => {
		const seite = await rufen('GET', '/faellig', { token });
		expect([seite.status, seite.kopf.get('location')]).toEqual([303, '/anmelden?weiter=%2Ffaellig']);
		const [b] = await db.insert(benutzer).values({ benutzername: 'anna', anzeigename: 'Anna Beispiel' }).returning();
		const { id } = await sitzung_anlegen(b.id);
		expect((await rufen('GET', '/api/v1/info', { cookies: { pleje_sitzung: id } })).status).toBe(200);
	});
	it('merkt sich nur den Hash und wann der Schlüssel benutzt wurde', async () => {
		await rufen('GET', '/api/v1/info', { token });
		const [s] = await schluessel_liste();
		expect(JSON.stringify(s)).not.toContain(token);
		expect(token.startsWith(s.anfang)).toBe(true);
		expect(s.zuletztBenutztAm).toBeInstanceOf(Date);
	});
});

describe('/metrics für Prometheus', () => {
	const lesen = async () => (await schluessel_anlegen({ name: 'Prometheus', bereich: 'lesen' })).klartext;

	it('ohne Schlüssel 401 statt der Anmeldeseite, auch mit Sitzung', async () => {
		const [b] = await db.insert(benutzer).values({ benutzername: 'anna', anzeigename: 'Anna Beispiel' }).returning();
		const { id } = await sitzung_anlegen(b.id);
		for (const o of [{}, { token: 'pleje_' + 'x'.repeat(32) }, { cookies: { pleje_sitzung: id } }]) {
			const r = await rufen('GET', '/metrics', o);
			expect([r.status, typeof r.daten.fehler]).toEqual([401, 'string']);
		}
		expect((await rufen('GET', '/metrics')).kopf.get('www-authenticate')).toBe('Bearer');
	});
	it('mit „nur lesen“ die Zahlen als Text, schreiben geht nicht', async () => {
		const g = await geraet_neu('USV');
		await aufgabe_neu(g.id, { titel: 'Akku tauschen', startAm: '2020-01-01', wichtig: true });
		const key = await lesen();
		const r = await rufen('GET', '/metrics', { token: key });
		expect([r.status, r.kopf.get('content-type')]).toEqual([200, 'text/plain; version=0.0.4; charset=utf-8']);
		const text = await r.antwort.text();
		expect(text).toContain('# TYPE pleje_aufgaben gauge\npleje_aufgaben{stand="ueberfaellig"} 1\n');
		expect(text).toContain('aufgabe="Akku tauschen",geraet="USV"} 1\n');
		expect((await rufen('POST', '/metrics', { token: key, body: {} })).status).toBe(403);
		expect((await rufen('GET', '/metrics', { token })).status).toBe(200);
	});
	it('fragt Home Assistant höchstens einmal je Minute', async () => {
		const { rufe } = welt({ states: { 'sensor.probe': '1' } });
		await db.insert(zugang).values({ dienst: 'ha', url: HA, schluessel: TOKEN });
		const key = await lesen();
		const zustaende = () => rufe.filter((r) => r.url.endsWith('/api/states')).length;
		vi.useFakeTimers({ toFake: ['Date'] });
		try {
			await rufen('GET', '/metrics', { token: key });
			const erstes = zustaende();
			expect(erstes).toBeGreaterThan(0);
			vi.setSystemTime(Date.now() + 45_000);
			await rufen('GET', '/metrics', { token: key });
			expect(zustaende()).toBe(erstes);
			vi.setSystemTime(Date.now() + 20_000);
			await rufen('GET', '/metrics', { token: key });
			expect(zustaende()).toBeGreaterThan(erstes);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('Aufgaben', () => {
	it('info: feste Kennung, was eingerichtet ist', async () => {
		const a = (await rufen('GET', '/api/v1/info', { token })).daten;
		const b = (await rufen('GET', '/api/v1/info', { token })).daten;
		expect(a.app).toBe('pleje');
		expect(a.instanz_id).toBe(b.instanz_id);
		expect(a.funktionen).toMatchObject({ home_assistant: false, styr: false });
	});
	it('heute und Liste, dringend zuerst, nach Stand gefiltert', async () => {
		const g = await geraet_neu();
		await aufgabe_neu(g.id, { titel: 'Später', startAm: heute() });
		await aufgabe_neu(g.id, { titel: 'Längst', startAm: '2020-01-01', wichtig: true });
		await aufgabe_neu(g.id, { titel: 'Entfernt', startAm: '2020-01-01', aktiv: false });
		const h = (await rufen('GET', '/api/v1/heute', { token })).daten;
		expect(h.zahlen).toEqual({ ueberfaellig: 1, woche: 0, bald: 0, spaeter: 1, unbekannt: 0, jetzt: 1 });
		expect([h.wichtig_ueberfaellig, h.naechste.titel, h.aufgaben.length, h.batterien.bekannt]).toEqual([1, 'Längst', 1, false]);
		const alle = (await rufen('GET', '/api/v1/aufgaben', { token })).daten.aufgaben;
		expect(alle.map((a: { titel: string }) => a.titel)).toEqual(['Längst', 'Später']);
		expect(alle[0]).toMatchObject({ stand: 'ueberfaellig', raum: 'Technik', geraet: { name: 'Lüftung' }, rhythmus: 'halbjährlich', auslassbar: true, material: null, pfad: `/geraete/${g.id}` });
		expect((await rufen('GET', '/api/v1/aufgaben?stand=spaeter', { token })).daten.aufgaben.length).toBe(1);
		expect((await rufen('GET', '/api/v1/aufgaben?stand=quatsch', { token })).status).toBe(400);
	});
	it('erledigen, mit Namen des Schlüssels, und zurücknehmen', async () => {
		const a = await aufgabe_neu((await geraet_neu()).id, { startAm: '2020-01-01' });
		const { gehoert, weg } = lauschen();
		const r = await rufen('POST', `/api/v1/aufgaben/${a.id}/erledigen`, { token, body: { kosten: 38.9, notiz: 'neu' } });
		weg();
		expect(r.status).toBe(200);
		expect(r.daten).toMatchObject({ titel: 'Filter tauschen', am: heute(), naechste: { stand: 'spaeter', faellig_am: plus(heute(), 6, 'monate') } });
		expect(gehoert.map((e) => e.art)).toEqual(['aufgabe_erledigt', 'pflege', 'material']);
		expect(gehoert[0].daten).toMatchObject({ titel: 'Filter tauschen', geraet: 'Lüftung', wer: 'Werkstatt', quelle: 'hand' });
		const v = (await rufen('GET', '/api/v1/erledigt', { token })).daten.eintraege;
		expect(v).toEqual([expect.objectContaining({ id: r.daten.erledigt_id, kosten: 38.9, wer: 'Werkstatt', aufgabe_id: a.id, notiz: 'neu' })]);
		expect((await rufen('DELETE', `/api/v1/erledigt/${r.daten.erledigt_id}`, { token })).daten.zurueckgenommen).toBe(true);
		expect((await rufen('DELETE', `/api/v1/erledigt/${r.daten.erledigt_id}`, { token })).status).toBe(404);
	});
	it('erledigen ohne Körper geht, Unsinn nicht', async () => {
		const a = await aufgabe_neu((await geraet_neu()).id);
		expect((await rufen('POST', `/api/v1/aufgaben/${a.id}/erledigen`, { token })).status).toBe(200);
		const falsch = async (body: unknown) => (await rufen('POST', `/api/v1/aufgaben/${a.id}/erledigen`, { token, body })).status;
		expect(await Promise.all([{ am: plus(heute(), 1, 'tage') }, { am: 'gestern' }, { kosten: '5' }, { kosten: -1 }, { ausbuchen: 'ja' }, { notiz: 5 }, []].map(falsch))).toEqual([400, 400, 400, 400, 400, 400, 400]);
		expect((await rufen('POST', '/api/v1/aufgaben/999/erledigen', { token, body: {} })).status).toBe(404);
		expect((await rufen('POST', '/api/v1/aufgaben/abc/erledigen', { token, body: {} })).status).toBe(400);
	});
	it('einen Tag, den es nicht gibt, weist es ab, bevor es etwas ändert', async () => {
		const a = await aufgabe_neu((await geraet_neu()).id, { verschobenBis: plus(heute(), 10, 'tage') });
		for (const am of ['2026-02-30', '2026-13-01', '2026-2-3']) expect((await rufen('POST', `/api/v1/aufgaben/${a.id}/erledigen`, { token, body: { am } })).status).toBe(400);
		expect((await rufen('GET', '/api/v1/kalender?von=2026-02-30&bis=2026-03-02', { token })).status).toBe(400);
		expect((await rufen('GET', `/api/v1/aufgaben/${a.id}`, { token })).daten.aufgabe.verschoben).toBe(true);
	});
	it('verschieben, aufheben und auslassen', async () => {
		const g = await geraet_neu();
		const a = await aufgabe_neu(g.id, { startAm: '2020-01-01' });
		const bis = plus(heute(), 10, 'tage');
		expect((await rufen('POST', `/api/v1/aufgaben/${a.id}/verschieben`, { token, body: { bis } })).daten.aufgabe).toMatchObject({ verschoben: true, faellig_am: bis, stand: 'spaeter' });
		expect((await rufen('POST', `/api/v1/aufgaben/${a.id}/verschieben`, { token, body: { bis: null } })).daten.aufgabe.stand).toBe('ueberfaellig');
		expect((await rufen('POST', `/api/v1/aufgaben/${a.id}/verschieben`, { token, body: {} })).status).toBe(400);
		expect((await rufen('POST', `/api/v1/aufgaben/${a.id}/verschieben`, { token, body: { bis: heute() } })).status).toBe(400);
		expect((await rufen('POST', `/api/v1/aufgaben/${a.id}/auslassen`, { token })).daten.aufgabe.stand).toBe('spaeter');
		const z = await aufgabe_neu(g.id, { art: 'zaehler', entity: 'sensor.x', schwelle: 0 });
		expect((await rufen('POST', `/api/v1/aufgaben/${z.id}/auslassen`, { token })).status).toBe(409);
	});
	it('Kalender: Künftiges fortgeschrieben, Vergangenes erledigt', async () => {
		const a = await aufgabe_neu((await geraet_neu()).id, { intervallWert: 1, startAm: heute() });
		await db.insert(erledigt).values({ aufgabeId: a.id, am: heute(), notiz: 'fertig' });
		const r = (await rufen('GET', `/api/v1/kalender?von=${heute()}&bis=${plus(heute(), 70, 'tage')}`, { token })).daten.eintraege;
		expect(r.map((e: { art: string; datum: string }) => [e.art, e.datum])).toEqual([
			['erledigt', heute()],
			['faellig', plus(heute(), 1, 'monate')],
			['faellig', plus(plus(heute(), 1, 'monate'), 1, 'monate')]
		]);
		expect((await rufen('GET', '/api/v1/kalender?von=2026-01-01&bis=2028-01-01', { token })).status).toBe(400);
		expect((await rufen('GET', '/api/v1/kalender?von=2026-02-01&bis=2026-01-01', { token })).status).toBe(400);
	});
	it('Geräte mit der nächsten Aufgabe', async () => {
		const g = await geraet_neu();
		await aufgabe_neu(g.id, { startAm: '2020-01-01' });
		expect((await rufen('GET', '/api/v1/geraete', { token })).daten.geraete).toEqual([expect.objectContaining({ id: g.id, raum: 'Technik', aufgaben: 1, faellig: 1, naechste: expect.objectContaining({ titel: 'Filter tauschen' }) })]);
	});
});

describe('Material', () => {
	it('fehlt, bestellen, ankommen, zählen, beim Erledigen abziehen', async () => {
		const [m] = await db.insert(material).values({ name: 'Filterset', bestand: 0 }).returning();
		const a = await aufgabe_neu((await geraet_neu()).id, { startAm: '2020-01-01', materialId: m.id, materialMenge: 1 });
		const lies = async () => (await rufen('GET', '/api/v1/material', { token })).daten.material[0];
		expect(await lies()).toMatchObject({ name: 'Filterset', bestand: 0, fehlt: 1, fehlt_insgesamt: 1 });
		const b = (await rufen('POST', `/api/v1/material/${m.id}/bestellen`, { token })).daten.bestellung_id;
		expect(await lies()).toMatchObject({ fehlt: 0, fehlt_insgesamt: 1, unterwegs: [{ id: b, menge: 1, bestellt_am: heute() }] });
		expect((await rufen('POST', `/api/v1/bestellungen/${b}/angekommen`, { token })).daten).toEqual({ id: b, angekommen: true });
		expect((await rufen('POST', `/api/v1/bestellungen/${b}/angekommen`, { token })).status).toBe(409);
		expect((await rufen('POST', '/api/v1/bestellungen/999/angekommen', { token })).status).toBe(404);
		expect(await lies()).toMatchObject({ bestand: 1, fehlt_insgesamt: 0, unterwegs: [] });
		expect((await rufen('POST', `/api/v1/aufgaben/${a.id}/erledigen`, { token, body: {} })).daten.material).toContain('abgezogen');
		expect((await rufen('PATCH', `/api/v1/material/${m.id}`, { token, body: { bestand: 5 } })).daten).toEqual({ id: m.id, name: 'Filterset', bestand: 5 });
		expect((await rufen('PATCH', `/api/v1/material/${m.id}`, { token, body: { bestand: 1.5 } })).status).toBe(400);
		expect((await rufen('PATCH', '/api/v1/material/999', { token, body: { bestand: 1 } })).status).toBe(404);
	});
	it('mit Zähler: knapp heißt zu bestellen, auch in „heute“', async () => {
		const [m] = await db.insert(material).values({ name: 'Spülmaschinentabs', bestand: 20, entity: 'sensor.zyklen', erinnernAb: 10 }).returning();
		const lies = async () => [(await rufen('GET', '/api/v1/material', { token })).daten.material[0], (await rufen('GET', '/api/v1/heute', { token })).daten.material.bestellen];
		expect(await lies()).toEqual([expect.objectContaining({ zaehler: 'sensor.zyklen', erinnern_ab: 10, bestand: 20, fehlt: 0 }), 0]);
		await rufen('PATCH', `/api/v1/material/${m.id}`, { token, body: { bestand: 9 } });
		expect(await lies()).toEqual([expect.objectContaining({ bestand: 9, fehlt: 2 }), 1]);
	});
});

describe('Batterien', () => {
	const notiz = (stand: string) => ({
		entity_id: 'sensor.tuer_battery_plus',
		state: stand,
		last_changed: '2026-12-01T10:00:00Z',
		attributes: { device_id: 'd1', device_name: 'Türkontakt', battery_type: 'CR2032', battery_quantity: 1 }
	});
	beforeEach(async () => {
		await db.insert(zugang).values([
			{ dienst: 'ha', url: HA, schluessel: TOKEN },
			{ dienst: 'styr', url: STYR, schluessel: STYR_KEY }
		]);
	});
	it('bucht auch ab, was in Styr gerade erst eingeräumt wurde', async () => {
		const vorrat: object[] = [];
		const { rufe } = welt({ mehr: [{ entity_id: 'sensor.tuer_battery_plus', state: '6', last_changed: '2026-12-01T10:00:00Z', attributes: { device_id: 'd9', device_name: 'Tür', battery_type: 'CR2032', battery_quantity: 1 } }], styr: { vorrat } });
		expect((await rufen('GET', '/api/v1/batterien', { token })).daten.batterien[0]).toMatchObject({ vorrat: 0 });
		vorrat.push({ id: 'v1', name: 'Batterien CR2032', menge: 4, einheit: 'Stück', steht_auf_der_liste: false });
		await rufen('POST', '/api/v1/batterien/gewechselt', { token, body: { id: 'd9' } });
		expect(rufe.find((r) => r.url.endsWith('/vorrat/buchen'))?.body).toMatchObject({ vorrat_id: 'v1', menge: 1, aktion: 'entnehmen' });
	});

	it('leer, fehlt im Vorrat, auf die Liste, gewechselt und zurück', async () => {
		const { rufe } = welt({ mehr: [notiz('6')] });
		const b = (await rufen('GET', '/api/v1/batterien', { token })).daten;
		expect(b).toMatchObject({ bekannt: true, styr: true, zahlen: { alle: 1, leer: 1 }, zettel: [{ typ: 'CR2032', menge: 1, vorrat: 0, fehlt: 1 }] });
		expect((await rufen('POST', '/api/v1/batterien/auf-die-liste', { token })).daten.eingetragen).toEqual([{ typ: 'CR2032', menge: 1 }]);
		expect(rufe.find((r) => r.method === 'POST' && r.url === `${STYR}/api/v1/liste`)?.body).toMatchObject({ name: 'Batterien CR2032', menge: 1 });
		const { gehoert, weg } = lauschen();
		const w = (await rufen('POST', '/api/v1/batterien/gewechselt', { token, body: { id: 'd1' } })).daten;
		weg();
		expect(gehoert.map((e) => e.art)).toEqual(['batterie_gewechselt', 'batterien']);
		expect((await rufen('GET', '/api/v1/batterien', { token })).daten.zahlen.leer).toBe(0);
		expect((await rufen('DELETE', `/api/v1/batteriewechsel/${w.wechsel_id}`, { token })).status).toBe(200);
		expect((await rufen('POST', '/api/v1/batterien/gewechselt', { token, body: { id: 'fremd' } })).status).toBe(404);
	});
	it('sagt nur „keine im Vorrat“, wenn Styr das auch gesagt hat', async () => {
		const da = [{ id: 'v1', name: 'Batterien CR2032', menge: 4, einheit: 'Stück', steht_auf_der_liste: false }];
		const hinweise = async (styr: { vorrat?: object[]; buchen?: number }, weg = false) => {
			const { aus } = welt({ mehr: [notiz('6')], styr });
			if (weg) aus.add(STYR);
			const { wechsel_id, hinweise } = (await rufen('POST', '/api/v1/batterien/gewechselt', { token, body: { id: 'd1' } })).daten;
			await rufen('DELETE', `/api/v1/batteriewechsel/${wechsel_id}`, { token });
			return hinweise;
		};
		expect(await hinweise({ vorrat: da })).toEqual([]);
		expect(await hinweise({ vorrat: [] })).toEqual(['Laut Styr ist keine CR2032 im Vorrat.']);
		expect(await hinweise({ vorrat: da, buchen: 409 })).toEqual(['Laut Styr ist keine CR2032 im Vorrat.']);
		// Keine Antwort: Vielleicht liegt eine da. Und kam schon die Buchung nicht zurück, ist sie vielleicht trotzdem geschehen.
		expect(await hinweise({ vorrat: da }, true)).toEqual(['Styr antwortet nicht. Im Vorrat ist nichts abgebucht.']);
		expect(await hinweise({ vorrat: da, buchen: 500 })).toEqual(['Styr hat das Abbuchen nicht bestätigt. Sieh dort im Vorrat nach.']);
	});
	it('ohne Styr 409, ohne Home Assistant „nicht bekannt“', async () => {
		await db.delete(zugang);
		welt();
		expect((await rufen('POST', '/api/v1/batterien/auf-die-liste', { token })).status).toBe(409);
		expect((await rufen('GET', '/api/v1/batterien', { token })).daten.bekannt).toBe(false);
	});
});

describe('Ereignisse', () => {
	it('kommen als Server-Sent Events an', async () => {
		const a = await aufgabe_neu((await geraet_neu()).id);
		const r = await rufen('GET', '/api/v1/ereignisse', { token });
		expect(r.kopf.get('content-type')).toContain('text/event-stream');
		const leser = r.antwort.body!.pipeThrough(new TextDecoderStream()).getReader();
		expect((await leser.read()).value).toContain('retry: 3000');
		await rufen('POST', `/api/v1/aufgaben/${a.id}/erledigen`, { token });
		expect((await leser.read()).value).toMatch(/^event: aufgabe_erledigt\ndata: \{.*"titel":"Filter tauschen".*\}\n\n$/);
		await leser.cancel();
	});
});

it('ein Fehler im Inneren verrät nichts nach außen', async () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	const r = await antworten(async () => {
		throw new Error('geheime Verbindungsdaten');
	})({ request: new Request('http://x.test/'), url: new URL('http://x.test/') } as never);
	expect([r.status, (await r.text()).includes('geheim'), log.mock.calls.length]).toEqual([500, false, 1]);
	log.mockRestore();
});

describe('Freigaben der Home-Assistant-Integration', () => {
	it('schützt Notizen auch bei Kalender, Übersicht, Einzelabfrage und Aktionen', async () => {
		const a = await aufgabe_neu((await geraet_neu()).id, { startAm: heute(), notiz: 'Vertraulicher Hinweis' });
		const kopf = { 'X-Pleje-Client': 'home-assistant' };
		for (const pfad of ['heute', 'aufgaben', 'geraete', 'aufgaben/' + a.id, 'kalender']) {
			const r = await rufen('GET', '/api/v1/' + pfad, { token, kopf });
			expect(r.status).toBe(200);
			expect(JSON.stringify(r.daten)).not.toContain('Vertraulicher Hinweis');
		}
		const r = await rufen('POST', '/api/v1/aufgaben/' + a.id + '/verschieben', { token, kopf, body: { bis: plus(heute(), 2, 'tage') } });
		expect(r.status).toBe(200);
		expect(r.daten.aufgabe.notiz).toBeNull();
	});
	it('sendet ohne Freigabe weder Personen noch Kosten oder Notizen, auch über den Ereigniskanal', async () => {
		const a = await aufgabe_neu((await geraet_neu()).id);
		const kopf = { 'X-Pleje-Client': 'home-assistant' };
		const strom = (await rufen('GET', '/api/v1/ereignisse', { token, kopf })).antwort.body!.pipeThrough(new TextDecoderStream()).getReader();
		try {
			await strom.read();
			await rufen('POST', '/api/v1/aufgaben/' + a.id + '/erledigen', { token, body: { notiz: 'Privat', kosten: 21.25 } });
			expect((await strom.read()).value).toContain('"wer":null');
			expect((await rufen('GET','/api/v1/erledigt',{token, kopf})).daten.eintraege[0]).toMatchObject({ kosten: null, notiz: null, wer: null });
			expect(JSON.stringify((await rufen('GET','/api/v1/kalender',{token, kopf})).daten)).not.toContain('Privat');
		} finally { await strom.cancel(); }
	});
});

it('die Freigaben gelten je Schlüssel und unabhängig voneinander, auch nach Entzug und bei offenem Ereigniskanal', async () => {
	const a = await aufgabe_neu((await geraet_neu()).id, { notiz: 'Filter F7' });
	await rufen('POST', '/api/v1/aufgaben/' + a.id + '/erledigen', { token, body: { notiz: 'Nicht weitergeben', kosten: 12.35 } });
	const s = await schluessel_anlegen({ name: 'Leser', bereich: 'lesen', haFreigaben: { namen: false, kosten: false, notizen: false } });
	const eintrag = async (wer: string) => (await rufen('GET', '/api/v1/erledigt', { token: wer })).daten.eintraege[0];
	const alle = { notiz: 'Nicht weitergeben', kosten: 12.35, wer: 'Werkstatt' };
	expect(await eintrag(s.klartext)).toMatchObject({ notiz: null, kosten: null, wer: null });
	for (const feld of ['namen', 'kosten', 'notizen']) {
		const f = { namen: feld === 'namen', kosten: feld === 'kosten', notizen: feld === 'notizen' };
		expect(await ha_freigaben_setzen(s.id, false, f)).toBe(true);
		expect(await eintrag(s.klartext)).toMatchObject({ notiz: f.notizen ? alle.notiz : null, kosten: f.kosten ? alle.kosten : null, wer: f.namen ? alle.wer : null });
	}
	const strom = (await rufen('GET', '/api/v1/ereignisse', { token: s.klartext })).antwort.body!.getReader();
	await strom.read();
	expect(await ha_freigaben_setzen(s.id, false, { namen: false, kosten: false, notizen: false })).toBe(true);
	expect((await strom.read()).done).toBe(true);
	expect(await eintrag(s.klartext)).toMatchObject({ notiz: null, kosten: null, wer: null });
	expect(await eintrag(token)).toMatchObject(alle);
	expect((await rufen('POST', '/api/v1/aufgaben/' + a.id + '/erledigen', { token: s.klartext })).status).toBe(403);
	const partner = await schluessel_anlegen({ name: 'Vink', fuer: 'vink' });
	expect(await ha_freigaben_setzen(partner.id, true, { namen: true, kosten: true, notizen: true })).toBe(false);
	await schluessel_widerrufen(s.id);
	expect(await ha_freigaben_setzen(s.id, true, { namen: true, kosten: true, notizen: true })).toBe(false);
});

it('das vermittelte Lesekonto empfängt die Vorhersage als Abo und meldet den Verbindungsstand', async () => {
	const { ws, rufe } = welt();
	const [s] = await schluessel_liste();
	const stand = async () => (await rufen('GET', '/api/v1/heute', { token })).daten.ha_verbunden;
	expect(await stand()).toBe(false);
	await db.insert(zugang).values({ dienst: 'ha', url: HA, schluessel: TOKEN, ueberId: s.id });
	expect(await ha_vorhersage('weather.home')).toEqual([{ datetime: '2027-01-03T11:00:00Z', templow: -2 }]);
	expect(ws.fragen).toContain('weather/subscribe_forecast');
	expect(rufe.some((r) => r.method === 'POST')).toBe(false);
	expect(await stand()).toBe(true);
});

it('eine Änderung der Freigaben unterbricht nur den betroffenen Zugang', async () => {
	const s = await schluessel_anlegen({ name: 'Leser' });
	const strom = (await rufen('GET', '/api/v1/ereignisse', { token })).antwort.body!.getReader();
	try {
		await strom.read();
		await ha_freigaben_setzen(s.id, false, { namen: false, kosten: false, notizen: false });
		const a = await aufgabe_neu((await geraet_neu()).id);
		await rufen('POST', '/api/v1/aufgaben/' + a.id + '/erledigen', { token, body: {} });
		expect((await strom.read()).done).toBe(false);
	} finally {
		await strom.cancel();
	}
});

it('das Lesekonto meldet auch mit einer früheren Freigabe keine Batteriewechsel zurück', async () => {
	welt();
	const [s] = await schluessel_liste();
	await einstellung_setzen('batterien_melden', 'an');
	await ha.sichern({ url: HA, schluessel: TOKEN }, { ueber: s.id });
	expect(await batterien_melden()).toBe(false);
	expect(await ha_optionen()).toMatchObject({ lesekonto: true, batterien_melden: false });
	await expect(ha_option_setzen('batterien_melden', 'an')).rejects.toThrow('Lesekonto');
});

it('der Widerruf in Pleje trennt nur die über genau diesen Schlüssel eingerichtete Rückverbindung', async () => {
	welt();
	const [s] = await schluessel_liste();
	const anderer = await schluessel_anlegen({ name: 'Anderer' });
	await ha.sichern({ url: HA, schluessel: TOKEN }, { ueber: s.id });
	await ha.verbinden({ url: HA, schluessel: null });
	expect((await ha.zeile())?.ueberId).toBe(s.id);
	await schluessel_widerrufen(anderer.id);
	expect(await ha.bereit()).toBe(true);
	await schluessel_widerrufen(s.id);
	expect(await ha.bereit()).toBe(false);
});
