/** Kein Alarm bleibt in Vink fälschlich stehen, und keiner endet zu früh (lib/server/vink.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';

const VM = 'http://vm.test:8428';
vi.mock('$app/env/private', async (echt) => ({ ...(await echt<object>()), VM_URL: 'http://vm.test:8428' }));

import { db } from '#lib/server/db';
import { aufgabe, zugang } from '#lib/server/db/schema';
import { vergessen } from '#lib/server/abruf';
import { erledigen } from '#lib/server/pflege';
import { staende_nachziehen } from '#lib/server/staende';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { direkte_origin_setzen } from '#lib/server/ingress';
import { verbund_nachholen } from '#lib/server/verbund';
import { alarme_melden, vink, vink_melden_setzen, vink_vergessen } from '#lib/server/vink';
import { heute } from '#lib/faellig';
import { aufgabe_neu, geraet_neu, leeren, rufen } from './hilfe';
import { HA, TOKEN, VINK, VINK_KEY, welt } from './falsche_welt';

const leer = { intervallWert: null, intervallEinheit: null };
let w: ReturnType<typeof welt>;
beforeEach(async () => {
	await leeren();
	vink_vergessen();
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	await db.insert(zugang).values([{ dienst: 'ha', url: HA, schluessel: TOKEN }, { dienst: 'vink', url: VINK, schluessel: VINK_KEY }]);
	w = welt({ vink: {} });
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});
/** Was Vink der Reihe nach bekam, je Meldung die Zahl der Alarme. */
const gemeldet = () => w.rufe.filter((r) => r.method === 'PUT').map((r) => r.body.alarme.length as number);

describe('Endet zu früh', () => {
	/** VictoriaMetrics antwortet mit diesem Wert; ist es `aus`, gar nicht. */
	function mit_vm(wert: number) {
		const echt = globalThis.fetch;
		vi.stubGlobal('fetch', async (ziel: string, init?: RequestInit) =>
			String(ziel).startsWith(VM) && !w.aus.has(VM) ? new Response(JSON.stringify({ data: { result: [{ metric: {}, value: [0, String(wert)] }] } }), { status: 200 }) : echt(ziel, init)
		);
	}
	it('Neustart des Rechners: Pleje läuft vor VictoriaMetrics, der USV-Alarm gilt nicht als behoben', async () => {
		mit_vm(1);
		await aufgabe_neu((await geraet_neu('USV', 'Technik')).id, { ...leer, titel: 'Akku tauschen', art: 'zaehler', entity: 'vm:usv_tausch', schwelle: 1, richtung: 'auf', wichtig: true });
		await alarme_melden();
		expect(gemeldet()).toEqual([1]);
		vink_vergessen();
		vergessen('');
		w.aus.add(VM);
		await alarme_melden();
		expect(gemeldet().at(-1)).toBe(1);
	});
	it('der Zähler einer überfälligen Aufgabe steht einen Blick lang auf 0: Der Alarm endet nicht und kommt nicht neu', async () => {
		const a = await aufgabe_neu((await geraet_neu('Spülmaschine', 'Küche')).id, { ...leer, titel: 'Sieb', art: 'laeufe', entity: 'sensor.zyklen', schwelle: 30, einheit: 'Läufe', zaehlerBasis: 500, wichtig: true });
		for (const wert of ['531', '0', '531']) {
			w.states['sensor.zyklen'] = wert;
			vergessen('');
			// Wie im Betrieb: erst die Stände, dann die Alarme.
			await staende_nachziehen();
			await alarme_melden();
		}
		expect(a.id).toBeGreaterThan(0);
		expect(gemeldet()).toEqual([1, 1, 1]);
	});
});

describe('Bleibt stehen oder kommt wieder', () => {
	it('abgehakt, während der große Lauf noch sammelt: Zuletzt bekommt Vink den neuen Stand, nicht den alten', async () => {
		const a = await aufgabe_neu((await geraet_neu()).id, { startAm: '2026-01-01', intervallWert: 1, wichtig: true });
		await aufgabe_neu((await geraet_neu('Spülmaschine', 'Küche')).id, { ...leer, art: 'zaehler', entity: 'sensor.x', schwelle: 1, richtung: 'ab' });
		w.states['sensor.x'] = '50';
		const echt = globalThis.fetch;
		let ersten_bremsen = true;
		let unterwegs = () => {};
		const los = new Promise<void>((r) => (unterwegs = r));
		vi.stubGlobal('fetch', async (ziel: string, init?: RequestInit) => {
			const r = await echt(ziel, init);
			if (ersten_bremsen && String(ziel).endsWith('/api/states')) {
				ersten_bremsen = false;
				unterwegs();
				await new Promise((f) => setTimeout(f, 150));
			}
			return r;
		});
		const alt = alarme_melden();
		await los;
		await erledigen({ aufgabe_id: a.id, am: heute(), notiz: null, kosten_cent: null, benutzer_id: null });
		// Die Übernahme der Batterien vergisst alle fünf Minuten, was Home Assistant sagte (pflege.ts › wechsel_uebernehmen).
		vergessen('ha:');
		await alarme_melden({ nur_neues: true });
		await alt;
		expect(gemeldet().at(-1)).toBe(0);
	});
	it('„Überfälliges melden“ aus, während Vink nicht antwortet: Der Alarm wird zurückgenommen, sobald Vink wieder da ist', async () => {
		await aufgabe_neu((await geraet_neu()).id, { startAm: '2026-01-01', intervallWert: 1, wichtig: true });
		await alarme_melden();
		w.aus.add(VINK);
		await vink_melden_setzen(false);
		w.aus.clear();
		await alarme_melden();
		expect(gemeldet()).toEqual([1, 0]);
	});
	/** Der letzte Stand je Schlüssel: So führt Vink die Alarme (dort eingang.ts › Absender). */
	const je_schluessel = () => Object.fromEntries(w.rufe.filter((r) => r.method === 'PUT').map((r) => [r.auth!.slice(-3), r.body.alarme.length as number]));
	it('Pleje bekommt in Vink einen neuen Schlüssel: Unter dem alten bleibt nichts stehen', async () => {
		direkte_origin_setzen('https://pleje.example.net');
		await db.delete(zugang).where(eq(zugang.dienst, 'vink'));
		await aufgabe_neu((await geraet_neu()).id, { startAm: '2026-01-01', intervallWert: 1, wichtig: true });
		// Home Assistant vermittelt mit seinem Schlüssel, Vink erreicht Pleje noch nicht: Der geliehene gilt vorerst.
		const echt = globalThis.fetch;
		let erreichbar = false;
		vi.stubGlobal('fetch', async (ziel: string, init: RequestInit = {}) => (!erreichbar && String(ziel) === `${VINK}/api/v1/verbund` && init.method === 'POST' ? new Response('{"fehler":"erreicht Pleje nicht"}', { status: 422 }) : echt(ziel, init)));
		const { klartext } = await schluessel_anlegen({ name: 'Home Assistant' });
		expect((await rufen('POST', '/api/v1/verbund', { token: klartext, body: { app: 'vink', url: VINK, schluessel: VINK_KEY, leihweise: true } })).daten.gegenseitig).toBe(false);
		await alarme_melden();
		expect(je_schluessel()).toEqual({ aaa: 1 });
		// Am nächsten Tag klappt der Tausch.
		erreichbar = true;
		await verbund_nachholen();
		await alarme_melden();
		direkte_origin_setzen(undefined);
		expect((await vink.lesen())!.schluessel).not.toBe(VINK_KEY);
		expect(je_schluessel()).toEqual({ aaa: 0, bbb: 1 });
	});
	it('getrennt, und der Schlüssel gilt in Vink nicht mehr: Pleje klopft dort nicht alle fünf Minuten weiter an', async () => {
		await aufgabe_neu((await geraet_neu()).id, { startAm: '2026-01-01', intervallWert: 1, wichtig: true });
		await alarme_melden();
		expect(gemeldet()).toEqual([1]);
		// In Vink getrennt: Dort endeten die Alarme mit dem Schlüssel, und Pleje kennt Vink nicht mehr.
		await db.delete(zugang).where(eq(zugang.dienst, 'vink'));
		vink.geschrieben();
		let angeklopft = 0;
		const echt = globalThis.fetch;
		vi.stubGlobal('fetch', async (ziel: string, init?: RequestInit) => (String(ziel).startsWith(VINK) ? (angeklopft++, new Response('{"fehler":"nein"}', { status: 401 })) : echt(ziel, init)));
		for (let i = 0; i < 5; i++) await alarme_melden();
		expect(angeklopft).toBeLessThanOrEqual(1);
	});
	it('eine kaputte Aufgabe hält nicht alle Alarme an', async () => {
		const g = await geraet_neu();
		await aufgabe_neu(g.id, { startAm: '2026-01-01', intervallWert: 1, wichtig: true });
		const b = await aufgabe_neu(g.id, { ...leer, titel: 'Hahn', art: 'saison', monate: [4] });
		await erledigen({ aufgabe_id: b.id, am: '0026-12-20', notiz: null, kosten_cent: null, benutzer_id: null }).catch(() => undefined);
		await alarme_melden().catch(() => undefined);
		expect(gemeldet()).toEqual([1]);
	});
});

describe('Gilt weiter', () => {
	it('verschoben, nicht mehr wichtig, entfernt, Gerät entfernt: Der Alarm endet', async () => {
		const g = await geraet_neu();
		for (const anders of [{ verschobenBis: '2099-01-01' }, { wichtig: false }, { aktiv: false }]) {
			const a = await aufgabe_neu(g.id, { startAm: '2026-01-01', intervallWert: 1, wichtig: true });
			await alarme_melden();
			await db.update(aufgabe).set(anders).where(eq(aufgabe.id, a.id));
			await alarme_melden();
			expect(gemeldet().slice(-2), JSON.stringify(anders)).toEqual([1, 0]);
		}
	});
});
