/**
 * Was schiefgehen kann, während Pleje arbeitet: zweimal getippt, zwei
 * zugleich, Home Assistant antwortet spät oder gar nicht, Unsinn in der
 * Adresse. Danach muss trotzdem alles stimmen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { aufgabe, batteriewechsel, benutzer, erledigt, geraet, material, pushAnmeldung, versand } from '#lib/server/db/schema';
import { abend_pruefen } from '#lib/server/abend';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { aufgabe_sichern_aktion } from '#lib/server/bearbeiten';
import { aufgaben_mit_stand, batterie_gewechselt, batterien_uebernehmen, erledigen, erledigt_loeschen } from '#lib/server/pflege';
import { einstellung_setzen } from '#lib/server/einstellung';
import { ha } from '#lib/server/ha';
import { woche_pruefen } from '#lib/server/woche';
import { heute, plus } from '#lib/faellig';
import { load as geraet_laden } from '../src/routes/geraete/[id]/+page.server';
import { POST as push_abmelden } from '../src/routes/push/abmelden/+server';
import { POST as push_anmelden } from '../src/routes/push/anmelden/+server';
import { HA, TOKEN, welt } from './falsche_welt';
import { aufgabe_neu, geraet_neu, leeren, rufen } from './hilfe';

const { schluessel, sendNotification } = vi.hoisted(() => ({
	schluessel: { VAPID_PUBLIC_KEY: 'oeffentlich', VAPID_PRIVATE_KEY: 'privat', VAPID_SUBJECT: 'mailto:pleje@example.net' },
	sendNotification: vi.fn(async (..._a: unknown[]) => ({}))
}));
vi.mock('web-push', () => ({ sendNotification, setVapidDetails: () => undefined, WebPushError: class extends Error {} }));
// Beide zeigen auf dieselbe Datei (vitest.config.ts), deshalb in beiden alles.
vi.mock('$app/env/public', async (echt) => ({ ...(await echt<object>()), ...schluessel }));
vi.mock('$app/env/private', async (echt) => ({ ...(await echt<object>()), ...schluessel }));

beforeEach(async () => {
	await leeren();
	sendNotification.mockClear();
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const abhaken = (aufgabe_id: number, mehr = {}) => erledigen({ aufgabe_id, am: heute(), notiz: null, kosten_cent: null, benutzer_id: null, ...mehr });

describe('Zweimal getippt', () => {
	it('ist einmal erledigt, und das Material geht einmal ab', async () => {
		const [m] = await db.insert(material).values({ name: 'Filter G4', bestand: 5 }).returning();
		const a = await aufgabe_neu((await geraet_neu()).id, { materialId: m.id, materialMenge: 2 });
		const r = await Promise.all([1, 2, 3].map(() => abhaken(a.id, { ausbuchen: true })));
		expect(new Set(r.map((x) => x!.id)).size).toBe(1);
		expect(await db.select().from(erledigt)).toHaveLength(1);
		expect((await db.select().from(material))[0].bestand).toBe(3);
		expect(await erledigt_loeschen(r[0]!.id)).toBe(true);
		expect((await db.select().from(material))[0].bestand).toBe(5);
	});

	it('eine Notiz oder ein Preis vom zweiten Mal bleibt', async () => {
		const a = await aufgabe_neu((await geraet_neu()).id);
		await abhaken(a.id);
		await abhaken(a.id, { notiz: 'Dichtung war spröde', kosten_cent: 1290 });
		await abhaken(a.id);
		expect(await db.select({ notiz: erledigt.notiz, kosten: erledigt.kostenCent }).from(erledigt)).toEqual([{ notiz: 'Dichtung war spröde', kosten: 1290 }]);
	});

	it('an einem anderen Tag, nach dem Zurücknehmen oder später am Tag ist es ein eigenes Mal', async () => {
		const a = await aufgabe_neu((await geraet_neu()).id);
		const erstes = await abhaken(a.id);
		await abhaken(a.id, { am: plus(heute(), -30, 'tage') });
		expect(await db.select().from(erledigt)).toHaveLength(2);
		await erledigt_loeschen(erstes!.id);
		const neu = await abhaken(a.id);
		expect(neu!.id).not.toBe(erstes!.id);
		await db.update(erledigt).set({ angelegtAm: new Date(Date.now() - 3 * 60_000) });
		expect((await abhaken(a.id))!.id).not.toBe(neu!.id);
	});

	it('auch über die Schnittstelle', async () => {
		const a = await aufgabe_neu((await geraet_neu()).id);
		const { klartext: token } = await schluessel_anlegen({ name: 'Home Assistant' });
		const r = await Promise.all([1, 2].map(() => rufen('POST', `/api/v1/aufgaben/${a.id}/erledigen`, { token, body: {} })));
		expect(r.map((x) => x.status)).toEqual([200, 200]);
		expect(r[0].daten.erledigt_id).toBe(r[1].daten.erledigt_id);
	});
});

describe('Entfernt', () => {
	it('lässt sich auf einer alten Ansicht nicht mehr abhaken, und kein Material geht ab', async () => {
		const [m] = await db.insert(material).values({ name: 'Filter G4', bestand: 5 }).returning();
		const g = await geraet_neu();
		const [weg, mit_geraet] = [await aufgabe_neu(g.id, { materialId: m.id }), await aufgabe_neu((await geraet_neu('Dusche', 'Bad')).id, { materialId: m.id })];
		await db.update(aufgabe).set({ aktiv: false }).where(eq(aufgabe.id, weg.id));
		await db.update(geraet).set({ aktiv: false }).where(eq(geraet.id, mit_geraet.geraetId));
		for (const a of [weg, mit_geraet]) expect(await abhaken(a.id, { ausbuchen: true })).toBeNull();
		expect([await db.select().from(erledigt), (await db.select().from(material))[0].bestand]).toEqual([[], 5]);
	});
	it('was vor einer Aufgabe zu kaufen war, ist mit deren Gerät hinfällig', async () => {
		const [lueftung, werkstatt] = [await geraet_neu(), await geraet_neu('Werkstatt', 'Keller')];
		const tausch = await aufgabe_neu(lueftung.id, { startAm: plus(heute(), -200, 'tage') });
		await aufgabe_neu(werkstatt.id, { titel: 'Filter kaufen', art: 'vorlauf', bezugAufgabeId: tausch.id, vorlaufTage: 14 });
		const kaufen = async () => (await aufgaben_mit_stand()).find((a) => a.titel === 'Filter kaufen')!.faellig;
		expect((await kaufen()).stand).toBe('ueberfaellig');
		await db.update(geraet).set({ aktiv: false }).where(eq(geraet.id, lueftung.id));
		expect(await kaufen()).toMatchObject({ stand: 'unbekannt', rhythmus: 'ohne Bezug' });
	});
});

describe('Aufgabe ändern', () => {
	const sichern = (felder: Record<string, string>) => {
		const f = new FormData();
		for (const [k, w] of Object.entries(felder)) f.set(k, w);
		return aufgabe_sichern_aktion({ request: { formData: async () => f }, locals: {} } as never) as Promise<unknown>;
	};
	const lies = async (id: number) => (await db.select().from(aufgabe).where(eq(aufgabe.id, id)))[0];
	const RHYTHMUS = { art: 'intervall', wert: '6', einheit: 'monate' };

	it('eine neue Notiz hebt „Später“ nicht auf, ein anderer Rhythmus schon', async () => {
		const bis = plus(heute(), 10, 'tage');
		const a = await aufgabe_neu((await geraet_neu()).id, { verschobenBis: bis });
		await sichern({ id: String(a.id), titel: 'Filter wechseln', notiz: 'Leiter mitnehmen', ...RHYTHMUS });
		expect(await lies(a.id)).toMatchObject({ titel: 'Filter wechseln', notiz: 'Leiter mitnehmen', verschobenBis: bis });
		await sichern({ id: String(a.id), titel: 'Filter wechseln', ...RHYTHMUS, wert: '3' });
		expect(await lies(a.id)).toMatchObject({ intervallWert: 3, verschobenBis: null });
	});

	it('gilt für jede Art, auch für Monate und Zähler', async () => {
		const g = await geraet_neu();
		const bis = plus(heute(), 10, 'tage');
		const arten: { db: NonNullable<Parameters<typeof aufgabe_neu>[1]>; form: Record<string, string>; anders: Record<string, string> }[] = [
			{ db: { art: 'saison', intervallWert: null, intervallEinheit: null, monate: [4, 10] }, form: { art: 'saison', monate: '10,4' }, anders: { monate: '4' } },
			{ db: { art: 'zaehler', intervallWert: null, intervallEinheit: null, entity: 'sensor.x', schwelle: 5, richtung: 'ab', einheit: 'Tassen' }, form: { art: 'zaehler', entity: 'sensor.x', schwelle: '5', richtung: 'ab', masseinheit: 'Tassen' }, anders: { schwelle: '7' } }
		];
		for (const x of arten) {
			const a = await aufgabe_neu(g.id, { ...x.db, verschobenBis: bis });
			await sichern({ id: String(a.id), titel: 'Neu', ...x.form });
			expect((await lies(a.id)).verschobenBis, x.db.art).toBe(bis);
			await sichern({ id: String(a.id), titel: 'Neu', ...x.form, ...x.anders });
			expect((await lies(a.id)).verschobenBis, x.db.art).toBeNull();
		}
	});

	it('eine entfernte lässt sich nicht mehr ändern', async () => {
		const a = await aufgabe_neu((await geraet_neu()).id, { aktiv: false });
		expect(await sichern({ id: String(a.id), titel: 'Zu spät', ...RHYTHMUS })).toMatchObject({ status: 400 });
		expect((await lies(a.id)).titel).toBe('Filter tauschen');
	});
});

describe('Batteriewechsel und Übernahme zugleich', () => {
	it('ergibt einen Eintrag, nicht zwei', async () => {
		const tuer = { entity_id: 'sensor.tuer_battery_plus', state: '5', last_changed: '2026-12-01T10:00:00Z', attributes: { device_id: 'd1', device_name: 'Haustür', battery_type: 'AAA', battery_quantity: 2, battery_last_replaced: '2026-01-01T12:00:00Z' } };
		// Das Datum steht schon in Battery Notes, Pleje ist aber noch nicht fertig: Genau dann sieht die Übernahme nach.
		let uebernahme: Promise<number> | undefined;
		welt({
			mehr: [tuer],
			nach_dienst: (dienst, d) => {
				if (dienst !== 'battery_notes/set_battery_replaced' || uebernahme) return;
				tuer.attributes.battery_last_replaced = d.datetime_replaced;
				uebernahme = batterien_uebernehmen();
				return new Promise((r) => setTimeout(r, 60));
			}
		});
		await ha.sichern({ url: HA, schluessel: TOKEN });
		await einstellung_setzen('batterien_melden', 'an');
		expect(await batterie_gewechselt({ id: 'd1', am: heute(), benutzer_id: null })).toMatchObject({ name: 'Haustür' });
		expect(uebernahme).toBeDefined();
		await uebernahme;
		await batterien_uebernehmen();
		expect((await db.select().from(batteriewechsel)).map((z) => z.quelle)).toEqual(['hand']);
	});
});

describe('Mitteilungen', () => {
	const winter = (uhr: string, tag = '2026-12-26') => new Date(`${tag}T${uhr}:00+01:00`);
	async function person() {
		const [b] = await db.insert(benutzer).values({ benutzername: 'anna', anzeigename: 'Anna' }).returning();
		await db.insert(pushAnmeldung).values({ benutzerId: b.id, endpunkt: 'https://push.example.net/1', p256dh: 'p', auth: 'a' });
	}

	it('scheitert das Nachsehen, kommt sie beim nächsten Blick, statt ganz auszufallen', async () => {
		await person();
		const g = await geraet_neu('Katzen', 'Küche');
		await aufgabe_neu(g.id, { titel: 'Futter', intervallWert: 1, intervallEinheit: 'tage', startAm: '2026-12-01' });
		await aufgabe_neu(g.id, { titel: 'Brunnen putzen', intervallWert: 1, intervallEinheit: 'monate', startAm: '2026-01-01' });
		// Die Datenbank hakt genau beim Lesen der Aufgaben.
		const select = db.select.bind(db);
		let kaputt = true;
		vi.spyOn(db, 'select').mockImplementation(((felder: Record<string, unknown> | undefined) => {
			if (kaputt && felder && 'a' in felder && 'r' in felder) throw new Error('Verbindung weg');
			return (select as (f?: unknown) => unknown)(felder);
		}) as never);
		await expect(abend_pruefen(winter('19:00'))).rejects.toThrow('Verbindung weg');
		await expect(woche_pruefen(winter('09:00'))).rejects.toThrow('Verbindung weg');
		expect(await db.select().from(versand)).toEqual([]);
		kaputt = false;
		await abend_pruefen(winter('19:05'));
		await woche_pruefen(winter('09:05'));
		expect(sendNotification).toHaveBeenCalledTimes(2);
		await abend_pruefen(winter('19:10'));
		await woche_pruefen(winter('09:10'));
		expect(sendNotification).toHaveBeenCalledTimes(2);
	});

	it('gehen nur an einen Push-Dienst über https', async () => {
		await person();
		const [b] = await db.select().from(benutzer);
		const senden = async (weg: typeof push_anmelden | typeof push_abmelden, koerper: string) => {
			try {
				return (await weg({ request: new Request('http://pleje.test/', { method: 'POST', body: koerper }), locals: { benutzer: b } } as never)).status;
			} catch (x) {
				return (x as { status: number }).status;
			}
		};
		const abo = (endpoint: unknown, mehr = {}) => JSON.stringify({ anmeldung: { endpoint, keys: { p256dh: 'p', auth: 'a' } }, ...mehr });
		for (const e of ['http://192.0.2.1/admin', 'file:///etc/passwd', 'unsinn', 7]) expect(await senden(push_anmelden, abo(e)), String(e)).toBe(400);
		for (const k of ['null', '', '[]', '"x"']) {
			expect(await senden(push_anmelden, k), k).toBe(400);
			expect(await senden(push_abmelden, k), k).toBe(400);
		}
		expect(await senden(push_anmelden, abo('https://push.example.net/2', { geraetename: 12 }))).toBe(200);
	});
});

describe('Unsinn in der Adresse', () => {
	it('ein Gerät mit unmöglicher Nummer gibt es nicht, mehr passiert nicht', async () => {
		for (const id of ['abc', '-1', '1.5', '1e3', '99999999999', '2147483648', '']) {
			await expect(geraet_laden({ params: { id }, depends: () => {} } as never), id).rejects.toMatchObject({ status: 404 });
		}
	});

	it('jede Antwort trägt die Schutz-Kopfzeilen, auch die der Schnittstelle', async () => {
		const { klartext: token } = await schluessel_anlegen({ name: 'Probe' });
		for (const r of [await rufen('GET', '/anmelden'), await rufen('GET', '/api/v1/info', { token })]) {
			expect(r.kopf.get('x-frame-options')).toBe('SAMEORIGIN');
			expect(r.kopf.get('content-security-policy')).toBe("frame-ancestors 'self'");
			expect(r.kopf.get('referrer-policy')).toBe('same-origin');
			expect(r.kopf.get('x-content-type-options')).toBe('nosniff');
		}
	});
});
