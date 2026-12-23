/** Auslassen, zweimal tippen, von Home Assistant erkannt und von Hand abgehakt: Was zugleich oder kurz nacheinander passiert, zählt einmal. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { aufgabe, batteriewechsel, benutzer, erledigt, material, pushAnmeldung, versand, zugang } from '#lib/server/db/schema';
import { vergessen } from '#lib/server/abruf';
import { aufgabe_sichern_aktion, auslassen, verschieben } from '#lib/server/bearbeiten';
import { aufgaben_mit_stand, batterie_gewechselt, batterien_uebernehmen, batteriewechsel_loeschen, erledigen, erledigt_loeschen } from '#lib/server/pflege';
import { einstellung_setzen } from '#lib/server/einstellung';
import { staende_nachziehen } from '#lib/server/staende';
import { woche_pruefen } from '#lib/server/woche';
import { faelligkeit, heute, plus } from '#lib/faellig';
import { aufgabe_neu, geraet_neu, leeren } from './hilfe';
import { HA, TOKEN, welt } from './falsche_welt';

const { schluessel, sendNotification } = vi.hoisted(() => ({
	schluessel: { VAPID_PUBLIC_KEY: 'oeffentlich', VAPID_PRIVATE_KEY: 'privat', VAPID_SUBJECT: 'mailto:pleje@example.net' },
	sendNotification: vi.fn(async (..._a: unknown[]) => ({}))
}));
vi.mock('web-push', () => ({ sendNotification, setVapidDetails: () => undefined, WebPushError: class extends Error {} }));
vi.mock('$app/env/public', async (echt) => ({ ...(await echt<object>()), ...schluessel }));
vi.mock('$app/env/private', async (echt) => ({ ...(await echt<object>()), ...schluessel }));

beforeEach(async () => {
	await leeren();
	sendNotification.mockClear();
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const abhaken = (aufgabe_id: number, mehr = {}) => erledigen({ aufgabe_id, am: heute(), notiz: null, kosten_cent: null, benutzer_id: null, ...mehr });
const sichern = (felder: Record<string, string>) => {
	const f = new FormData();
	for (const [k, w] of Object.entries(felder)) f.set(k, w);
	return aufgabe_sichern_aktion({ request: { formData: async () => f }, locals: {} } as never) as Promise<unknown>;
};
const lies = async (id: number) => (await aufgaben_mit_stand()).find((a) => a.id === id)!.faellig;

describe('naechste_saison()', () => {
	const saison = (monate: number[], letzte: string, h: string) => faelligkeit({ art: 'saison', monate, angelegtAm: '2025-01-01' }, letzte, null, new Date(`${h}T10:00:00Z`)).faellig_am;

	it('Referenz: jeder Tag eines Jahres, viele Monatsmengen, nach der Regel aus dem Kommentar', () => {
		// Unabhängig gerechnet: Ein Erledigen im Monat zählt für ihn, dazwischen für den näheren, nach vorn höchstens 45 Tage.
		const tag = (d: string) => Date.parse(`${d}T00:00:00Z`) / 864e5;
		const mengen = [[4], [10], [12], [1], [4, 10], [4, 6, 8], [5, 8], [1, 12], [11, 12], [3, 4], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [2, 7, 9]];
		const falsch: string[] = [];
		for (const monate of mengen) {
			for (let i = 0; i < 366; i++) {
				const letzte = plus('2027-12-31', i, 'tage');
				const [j, m] = [Number(letzte.slice(0, 4)), Number(letzte.slice(5, 7))];
				const erste = [j - 1, j, j + 1, j + 2].flatMap((x) => monate.map((y) => `${x}-${String(y).padStart(2, '0')}-01`));
				const danach = erste.filter((e) => e > letzte);
				let soll = danach[0];
				if (!monate.includes(m)) {
					const vorher = erste.filter((e) => e <= letzte).at(-1)!;
					const ende = plus(plus(vorher, 1, 'monate'), -1, 'tage');
					const [bis, seit] = [tag(danach[0]) - tag(letzte), tag(letzte) - tag(ende)];
					if (bis <= 45 && bis < seit) soll = danach[1];
				}
				const ist = saison(monate, letzte, letzte);
				if (ist !== soll) falsch.push(`${monate} ${letzte}: ${ist} statt ${soll}`);
			}
		}
		expect(falsch).toEqual([]);
	});

	it('„Diesmal auslassen“ vor dem Monat lässt den kommenden Termin aus', async () => {
		vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-05-05T10:00:00Z') });
		const a = await aufgabe_neu((await geraet_neu()).id, { titel: 'Klingen wechseln', art: 'saison', intervallWert: null, intervallEinheit: null, monate: [4, 6, 8], angelegtAm: new Date('2026-01-01') });
		await db.insert(erledigt).values({ aufgabeId: a.id, am: '2026-04-20' });
		// Steht unter „Demnächst“: 1. Juni in 27 Tagen. Genau dort bietet „Später“ das Auslassen an.
		expect(await lies(a.id)).toMatchObject({ stand: 'bald', faellig_am: '2026-06-01' });
		await auslassen(a.id, { benutzer_id: null });
		expect((await lies(a.id)).faellig_am).toBe('2026-08-01');
	});

	it('dasselbe an jedem Tag, an dem die Aufgabe unter „Demnächst“ steht', async () => {
		const falsch: string[] = [];
		const g = await geraet_neu();
		for (const [monate, letzte, von] of [[[4, 6, 8], '2026-04-20', '2026-05-02'], [[5, 8], '2026-05-10', '2026-07-02'], [[4, 10], '2026-04-10', '2026-09-01']] as const) {
			for (let i = 0; i < 30; i += 3) {
				const h = plus(von, i, 'tage');
				vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${h}T10:00:00Z`) });
				const a = await aufgabe_neu(g.id, { art: 'saison', intervallWert: null, intervallEinheit: null, monate: [...monate], angelegtAm: new Date('2026-01-01') });
				await db.insert(erledigt).values({ aufgabeId: a.id, am: letzte });
				const vorher = await lies(a.id);
				if (vorher.stand !== 'bald') continue;
				await auslassen(a.id, { benutzer_id: null });
				const nachher = await lies(a.id);
				if (nachher.faellig_am === vorher.faellig_am) falsch.push(`${monate} am ${h}: bleibt ${nachher.faellig_am}`);
			}
		}
		expect(falsch).toEqual([]);
	});
});

describe('Doppelt-Regel beim Erledigen', () => {
	const KAFFEE = 'sensor.kaffee_entkalken';
	const countdown = { titel: 'Entkalken', art: 'zaehler', intervallWert: null, intervallEinheit: null, entity: KAFFEE, schwelle: 0, richtung: 'ab', vorwarnung: 20, einheit: 'Getränke' };

	it('erst erkennt Home Assistant das Entkalken, dann hakt jemand es ab: einmal erledigt, ein Tab weniger', async () => {
		await db.insert(zugang).values({ dienst: 'ha', url: HA, schluessel: TOKEN });
		const w = welt({ states: { [KAFFEE]: '3' } });
		const [m] = await db.insert(material).values({ name: 'Entkalkungstabs', bestand: 10 }).returning();
		const a = await aufgabe_neu((await geraet_neu('Kaffeemaschine', 'Küche')).id, { ...countdown, materialId: m.id, materialMenge: 1 });
		await staende_nachziehen();
		w.states[KAFFEE] = '200';
		vergessen('ha:');
		expect(await staende_nachziehen()).toBe(1);
		// Das Handy zeigte die Aufgabe noch als fällig.
		await abhaken(a.id, { ausbuchen: true });
		expect({ eintraege: (await db.select().from(erledigt)).length, tabs: (await db.select().from(material))[0].bestand }).toEqual({ eintraege: 1, tabs: 9 });
	});

	it('beides im selben Moment, in jeder Reihenfolge', async () => {
		await db.insert(zugang).values({ dienst: 'ha', url: HA, schluessel: TOKEN });
		const w = welt({ states: { [KAFFEE]: '3' } });
		const g = await geraet_neu('Kaffeemaschine', 'Küche');
		const zuviel: number[] = [];
		for (let i = 0; i < 12; i++) {
			await db.delete(aufgabe);
			await db.delete(material);
			w.states[KAFFEE] = '3';
			vergessen('ha:');
			const [m] = await db.insert(material).values({ name: 'Entkalkungstabs', bestand: 10 }).returning();
			const a = await aufgabe_neu(g.id, { ...countdown, materialId: m.id, materialMenge: 1 });
			await staende_nachziehen();
			w.states[KAFFEE] = '200';
			vergessen('ha:');
			await Promise.all([staende_nachziehen(), new Promise((r) => setTimeout(r, i)).then(() => abhaken(a.id, { ausbuchen: true }))]);
			const n = (await db.select().from(erledigt)).length;
			if (n !== 1) zuviel.push(n);
		}
		expect(zuviel).toEqual([]);
	});

	it('„Auslassen“ zweimal getippt, dann Rückgängig: Die Aufgabe ist wieder dran', async () => {
		const a = await aufgabe_neu((await geraet_neu()).id, { startAm: plus(heute(), -300, 'tage') });
		expect((await lies(a.id)).stand).toBe('ueberfaellig');
		const [, zweites] = await Promise.all([auslassen(a.id, { benutzer_id: null }), auslassen(a.id, { benutzer_id: null })]);
		await erledigt_loeschen(zweites);
		expect((await lies(a.id)).stand).toBe('ueberfaellig');
	});

	it('scheiterte beim ersten Mal nur das Abziehen, holt der zweite Tipp es nach', async () => {
		const [m] = await db.insert(material).values({ name: 'Filter G4', bestand: 5 }).returning();
		const a = await aufgabe_neu((await geraet_neu()).id, { materialId: m.id, materialMenge: 1 });
		const transaktion = db.transaction.bind(db);
		let n = 0;
		// Die erste schreibt „erledigt“, die zweite zieht das Material ab: Genau da ist die Verbindung weg.
		const spion = vi.spyOn(db, 'transaction').mockImplementation(((f: never) => (++n === 2 ? Promise.reject(new Error('Verbindung weg')) : transaktion(f))) as never);
		await abhaken(a.id, { ausbuchen: true }).catch(() => undefined);
		spion.mockRestore();
		await abhaken(a.id, { ausbuchen: true });
		expect({ eintraege: (await db.select().from(erledigt)).length, filter: (await db.select().from(material))[0].bestand }).toEqual({ eintraege: 1, filter: 4 });
	});

	it('Notiz nachreichen und Rückgängig zugleich: Keins von beiden scheitert an der Datenbank', async () => {
		const g = await geraet_neu();
		const gescheitert: string[] = [];
		for (let i = 0; i < 8; i++) {
			const a = await aufgabe_neu(g.id, { verschobenBis: plus(heute(), 10, 'tage') });
			const r = (await abhaken(a.id))!;
			await db.update(aufgabe).set({ verschobenBis: null }).where(eq(aufgabe.id, a.id));
			for (const x of await Promise.allSettled([abhaken(a.id, { notiz: 'Dichtung' }), erledigt_loeschen(r.id)])) if (x.status === 'rejected') gescheitert.push(String((x.reason as { cause?: Error }).cause?.message ?? x.reason));
		}
		expect(gescheitert).toEqual([]);
	});

	it('nach „Später“ und zweitem Tipp gibt Rückgängig das „Später“ zurück', async () => {
		const bis = plus(heute(), 20, 'tage');
		const a = await aufgabe_neu((await geraet_neu()).id, { verschobenBis: bis });
		const [r] = await Promise.all([abhaken(a.id), abhaken(a.id)]);
		await erledigt_loeschen(r!.id);
		expect(await lies(a.id)).toMatchObject({ verschoben: true, faellig_am: bis });
	});
});

describe('Aufgabe ändern', () => {
	it('wird sie wichtig, gilt auch für ein altes „Später“ höchstens ein Monat', async () => {
		const a = await aufgabe_neu((await geraet_neu()).id, { startAm: plus(heute(), -300, 'tage') });
		await verschieben(a.id, plus(heute(), 18, 'monate'));
		await sichern({ id: String(a.id), titel: 'Filter tauschen', art: 'intervall', wert: '6', einheit: 'monate', zuletzt: plus(heute(), -300, 'tage'), wichtig: '1' });
		const [z] = await db.select().from(aufgabe).where(eq(aufgabe.id, a.id));
		expect(z.wichtig).toBe(true);
		expect(z.verschobenBis === null || z.verschobenBis <= plus(heute(), 1, 'monate')).toBe(true);
	});

	it('ein Tippfehler in der Schwelle mit Nachkommastellen zählt nicht als neuer Rhythmus', async () => {
		const bis = plus(heute(), 10, 'tage');
		const g = await geraet_neu();
		for (const s of ['12,5', '0,1', '99,999', '250000']) {
			const a = await aufgabe_neu(g.id, { art: 'zaehler', intervallWert: null, intervallEinheit: null, entity: 'sensor.x', schwelle: Number(s.replace(',', '.')), richtung: 'ab', einheit: null, verschobenBis: bis });
			await sichern({ id: String(a.id), titel: 'Neu', art: 'zaehler', entity: 'sensor.x', schwelle: s, richtung: 'ab', masseinheit: '' });
			expect((await db.select().from(aufgabe).where(eq(aufgabe.id, a.id)))[0].verschobenBis, s).toBe(bis);
		}
	});
});

describe('Batteriewechsel nacheinander', () => {
	const am = heute();
	const tuer = () => ({ entity_id: 'sensor.tuer_battery_plus', state: '100', last_changed: '2026-12-01T10:00:00Z', attributes: { device_id: 'd1', device_name: 'Haustür', battery_type: 'AAA', battery_quantity: 2, battery_last_replaced: '2026-01-01T12:00:00Z' } });

	it('auch das Zurücknehmen: Sieht die Übernahme genau dazwischen nach, kommt der Wechsel nicht wieder', async () => {
		const t = tuer();
		let uebernahme: Promise<number> | undefined;
		const w = welt({ mehr: [t] });
		await db.insert(zugang).values({ dienst: 'ha', url: HA, schluessel: TOKEN });
		await einstellung_setzen('batterien_melden', 'an');
		t.attributes.battery_last_replaced = `${am}T12:00:00`;
		const [z] = await db.insert(batteriewechsel).values({ haGeraetId: 'd1', name: 'Haustür', am, vorherAm: '2026-01-01', inHa: true }).returning();
		// Home Assistant schickt der Übernahme noch die Liste mit dem neuen Datum, dann setzt es das alte.
		const echt = globalThis.fetch;
		let liste_unterwegs = () => {};
		const abgeschickt = new Promise<void>((r) => (liste_unterwegs = r));
		vi.stubGlobal('fetch', async (ziel: string, init: RequestInit = {}) => {
			const url = String(ziel);
			if (url.endsWith('/api/states')) {
				const antwort = await echt(ziel, init);
				liste_unterwegs();
				await new Promise((r) => setTimeout(r, 80));
				return antwort;
			}
			if (url.includes('set_battery_replaced')) {
				await abgeschickt;
				t.attributes.battery_last_replaced = JSON.parse(String(init.body)).datetime_replaced;
			}
			return echt(ziel, init);
		});
		uebernahme = batterien_uebernehmen();
		expect(await batteriewechsel_loeschen(z.id)).toBe(true);
		await uebernahme;
		expect(w.rufe.length).toBeGreaterThan(0);
		expect((await db.select().from(batteriewechsel)).filter((x) => !x.verworfen)).toEqual([]);
	});

	it('hängt oder scheitert einer, geht der nächste trotzdem', async () => {
		welt({ mehr: [tuer()] });
		await db.insert(zugang).values({ dienst: 'ha', url: HA, schluessel: TOKEN });
		const select = db.select.bind(db);
		let kaputt = true;
		const spion = vi.spyOn(db, 'select').mockImplementation(((f: Record<string, unknown> | undefined) => {
			if (kaputt && f && 'id' in f && Object.keys(f).length === 1) {
				kaputt = false;
				throw new Error('Verbindung weg');
			}
			return (select as (f?: unknown) => unknown)(f);
		}) as never);
		await expect(batterie_gewechselt({ id: 'd1', am, benutzer_id: null })).rejects.toThrow('Verbindung weg');
		spion.mockRestore();
		expect(await batterie_gewechselt({ id: 'd1', am, benutzer_id: null })).toMatchObject({ name: 'Haustür' });
	});
});

describe('Wochenmitteilung', () => {
	const samstag = (uhr: string) => new Date(`2026-12-26T${uhr}:00+01:00`);
	async function person() {
		const [b] = await db.insert(benutzer).values({ benutzername: 'anna', anzeigename: 'Anna' }).returning();
		await db.insert(pushAnmeldung).values({ benutzerId: b.id, endpunkt: 'https://push.example.net/1', p256dh: 'p', auth: 'a' });
	}
	it('ist Home Assistant um 9 Uhr gerade weg, kommt die leere Batterie beim nächsten Blick', async () => {
		await person();
		await db.insert(zugang).values({ dienst: 'ha', url: HA, schluessel: TOKEN });
		const w = welt({ mehr: [{ entity_id: 'sensor.tuer_battery_plus', state: '3', last_changed: '2026-12-01T10:00:00Z', attributes: { device_id: 'd1', device_name: 'Haustür', battery_type: 'AAA', battery_quantity: 2 } }] });
		w.aus.add(HA);
		await woche_pruefen(samstag('09:00'));
		w.aus.clear();
		vergessen('');
		await woche_pruefen(samstag('09:05'));
		expect((await db.select().from(versand)).map((v) => v.ergebnis)).toEqual([expect.stringContaining('1 Batterie leer (Haustür)')]);
		expect(sendNotification).toHaveBeenCalledTimes(1);
	});
});
