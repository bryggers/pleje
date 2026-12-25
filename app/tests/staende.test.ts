/** Läufe und Zähler ohne VictoriaMetrics (lib/server/staende.ts), und wann etwas fällig wird (waechter.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { aufgabe, erledigt, geraet, material, zugang } from '#lib/server/db/schema';
import { vergessen } from '#lib/server/abruf';
import { aufgabe_sichern_aktion, auslassen } from '#lib/server/bearbeiten';
import { zuhoeren, type Ereignis } from '#lib/server/ereignisse';
import { bestand_setzen } from '#lib/server/material';
import { aufgaben_mit_stand, erledigen, erledigt_loeschen } from '#lib/server/pflege';
import { staende_nachziehen } from '#lib/server/staende';
import { faellige_melden, vergessen_alles, wird_faellig } from '#lib/server/waechter';
import { heute, plus } from '#lib/faellig';
import { aufgabe_neu, geraet_neu, leeren } from './hilfe';
import { HA, TOKEN, welt } from './falsche_welt';

const ZYKLEN = 'sensor.spuelmaschine_zyklen';
let w: ReturnType<typeof welt>;
const setzen = (e: string, wert: string) => {
	w.states[e] = wert;
	vergessen('ha:');
};
const lies = async (id: number) => (await aufgaben_mit_stand()).find((a) => a.id === id)!.faellig;

beforeEach(async () => {
	await leeren();
	vergessen_alles();
	await db.insert(zugang).values({ dienst: 'ha', url: HA, schluessel: TOKEN });
	vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const sichern = (felder: Record<string, string>) => {
	const f = new FormData();
	for (const [k, v] of Object.entries(felder)) f.set(k, v);
	return aufgabe_sichern_aktion({ request: new Request('http://pleje.test/', { method: 'POST', body: f }) } as never);
};

describe('Läufe', () => {
	it('zählen ab dem ersten Blick, nach dem Erledigen ab dann, Rückgängig stellt es zurück', async () => {
		w = welt({ states: { [ZYKLEN]: '500' } });
		const a = await aufgabe_neu((await geraet_neu()).id, { art: 'laeufe', entity: ZYKLEN, schwelle: 30 });
		expect((await lies(a.id)).stand).toBe('unbekannt');
		await staende_nachziehen();
		expect((await lies(a.id)).rechts).toBe('noch 30\u00a0Läufe');
		setzen(ZYKLEN, '531');
		await staende_nachziehen();
		expect(await lies(a.id)).toMatchObject({ stand: 'ueberfaellig', rechts: '1\u00a0Lauf drüber' });
		const r = await erledigen({ aufgabe_id: a.id, am: heute(), notiz: null, kosten_cent: null, benutzer_id: null });
		expect((await lies(a.id)).rechts).toBe('noch 30\u00a0Läufe');
		setzen(ZYKLEN, '535');
		expect((await lies(a.id)).rechts).toBe('noch 26\u00a0Läufe');
		await erledigt_loeschen(r!.id);
		expect((await lies(a.id)).rechts).toBe('5\u00a0Läufe drüber');
	});
	it('Erledigen, während der Zähler schweigt: Es zählt ab dem letzten bekannten Stand', async () => {
		w = welt({ states: { [ZYKLEN]: '500' } });
		const a = await aufgabe_neu((await geraet_neu()).id, { art: 'laeufe', entity: ZYKLEN, schwelle: 30 });
		await staende_nachziehen();
		setzen(ZYKLEN, '531');
		await staende_nachziehen();
		setzen(ZYKLEN, 'unavailable');
		expect((await lies(a.id)).rechts).toBe('1\u00a0Lauf drüber');
		await erledigen({ aufgabe_id: a.id, am: heute(), notiz: null, kosten_cent: null, benutzer_id: null });
		expect((await lies(a.id)).rechts).toBe('noch 30\u00a0Läufe');
		setzen(ZYKLEN, '533');
		await staende_nachziehen();
		expect((await lies(a.id)).rechts).toBe('noch 28\u00a0Läufe');
	});
	it('noch einmal erledigt, bevor Pleje den Zähler wieder gelesen hat: Es fällt nicht hinter das erste zurück', async () => {
		w = welt({ states: { [ZYKLEN]: '500' } });
		const a = await aufgabe_neu((await geraet_neu()).id, { art: 'laeufe', entity: ZYKLEN, schwelle: 30 });
		await staende_nachziehen();
		const fertig = () => erledigen({ aufgabe_id: a.id, am: heute(), notiz: null, kosten_cent: null, benutzer_id: null });
		setzen(ZYKLEN, '531');
		await fertig();
		setzen(ZYKLEN, 'unavailable');
		await fertig();
		setzen(ZYKLEN, '531');
		expect((await lies(a.id)).rechts).toBe('noch 30\u00a0Läufe');
	});
	it('neue Maschine, dann im Schweigen erledigt: Es zählt ab dem neuen Stand, nicht ab dem alten hohen', async () => {
		w = welt({ states: { [ZYKLEN]: '520' }, verlauf: '520' });
		const a = await aufgabe_neu((await geraet_neu()).id, { art: 'laeufe', entity: ZYKLEN, schwelle: 30 });
		await staende_nachziehen();
		const fertig = (am = heute()) => erledigen({ aufgabe_id: a.id, am, notiz: null, kosten_cent: null, benutzer_id: null });
		await fertig(plus(heute(), -1, 'tage'));
		for (const wert of ['5', '31']) {
			setzen(ZYKLEN, wert);
			await staende_nachziehen();
		}
		setzen(ZYKLEN, 'unavailable');
		await fertig();
		setzen(ZYKLEN, '35');
		expect((await lies(a.id)).rechts).toBe('noch 26\u00a0Läufe');
	});
	it('zwei Aufgaben am selben Zähler, am selben Tag erledigt, zählen jede für sich', async () => {
		w = welt({ states: { [ZYKLEN]: '340' } });
		const g = (await geraet_neu()).id;
		const tag = plus(heute(), -20, 'tage');
		const a = await aufgabe_neu(g, { titel: 'Sieb', art: 'laeufe', entity: ZYKLEN, schwelle: 50 });
		const b = await aufgabe_neu(g, { titel: 'Dichtung', art: 'laeufe', entity: ZYKLEN, schwelle: 50 });
		await db.insert(erledigt).values([
			{ aufgabeId: a.id, am: tag, zaehlerStand: 300 },
			{ aufgabeId: b.id, am: tag, zaehlerStand: 335 }
		]);
		expect([(await lies(a.id)).rechts, (await lies(b.id)).rechts]).toEqual(['noch 10\u00a0Läufe', 'noch 45\u00a0Läufe']);
	});
	it('aus Läufen wird ein Zähler und wieder Läufe: Es zählt ab dann', async () => {
		w = welt({ states: { [ZYKLEN]: '100' } });
		const a = await aufgabe_neu((await geraet_neu()).id, { art: 'laeufe', entity: ZYKLEN, schwelle: 50 });
		await staende_nachziehen();
		setzen(ZYKLEN, '400');
		await sichern({ id: String(a.id), titel: 'x', art: 'zaehler', entity: ZYKLEN, schwelle: '500', richtung: 'auf' });
		await sichern({ id: String(a.id), titel: 'x', art: 'laeufe', entity: ZYKLEN, schwelle: '50' });
		setzen(ZYKLEN, '410');
		expect((await lies(a.id)).rechts).toBe('noch 40\u00a0Läufe');
	});
	it('schweigt der Zähler, gilt der letzte Wert zwei Wochen; gibt es ihn nicht mehr, gleich nicht', async () => {
		w = welt({ states: { [ZYKLEN]: '500' } });
		const a = await aufgabe_neu((await geraet_neu()).id, { art: 'laeufe', entity: ZYKLEN, schwelle: 30 });
		await staende_nachziehen();
		w.aus.add(HA);
		vergessen('ha:');
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect((await lies(a.id)).rechts).toBe('noch 30\u00a0Läufe');
		await db.update(aufgabe).set({ letzterWertAm: new Date(Date.now() - 15 * 86_400_000) });
		expect((await lies(a.id)).stand).toBe('unbekannt');
		await db.update(aufgabe).set({ letzterWertAm: new Date() });
		w.aus.clear();
		delete w.states[ZYKLEN];
		vergessen('ha:');
		expect((await lies(a.id)).stand).toBe('unbekannt');
	});
	it('Erledigen an einem vergangenen Tag nimmt den Stand von damals aus dem Verlauf', async () => {
		w = welt({ states: { [ZYKLEN]: '540' }, verlauf: '520' });
		const a = await aufgabe_neu((await geraet_neu()).id, { art: 'laeufe', entity: ZYKLEN, schwelle: 30 });
		await erledigen({ aufgabe_id: a.id, am: plus(heute(), -3, 'tage'), notiz: null, kosten_cent: null, benutzer_id: null });
		expect((await lies(a.id)).rechts).toBe('noch 10\u00a0Läufe');
	});
	it('reicht der Verlauf nicht so weit, zählt es ab jetzt', async () => {
		w = welt({ states: { [ZYKLEN]: '540' }, verlauf: null });
		const a = await aufgabe_neu((await geraet_neu()).id, { art: 'laeufe', entity: ZYKLEN, schwelle: 30 });
		await erledigen({ aufgabe_id: a.id, am: plus(heute(), -40, 'tage'), notiz: null, kosten_cent: null, benutzer_id: null });
		expect((await lies(a.id)).rechts).toBe('noch 30\u00a0Läufe');
	});
	it('neue Maschine: Der Zähler fängt von vorn an', async () => {
		w = welt({ states: { [ZYKLEN]: '500' } });
		const a = await aufgabe_neu((await geraet_neu()).id, { art: 'laeufe', entity: ZYKLEN, schwelle: 30 });
		await staende_nachziehen();
		setzen(ZYKLEN, '4');
		expect((await lies(a.id)).rechts).toBe('noch 26\u00a0Läufe');
	});
});

describe('Zähler springt zurück', () => {
	const KAFFEE = 'sensor.kaffee_entkalken';
	const countdown = { art: 'zaehler', entity: KAFFEE, schwelle: 0, richtung: 'ab', vorwarnung: 20, einheit: 'Getränke' };
	it('trägt das Entkalken ein, einmal', async () => {
		w = welt({ states: { [KAFFEE]: '3' } });
		const a = await aufgabe_neu((await geraet_neu()).id, countdown);
		expect(await staende_nachziehen()).toBe(0);
		setzen(KAFFEE, '200');
		expect(await staende_nachziehen()).toBe(1);
		expect(await staende_nachziehen()).toBe(0);
		expect(await db.select({ am: erledigt.am, quelle: erledigt.quelle }).from(erledigt)).toEqual([{ am: heute(), quelle: 'ha' }]);
		expect((await lies(a.id)).stand).toBe('spaeter');
	});
	// Der dritte Zähler ist immer der größere der beiden anderen und springt deshalb auch bei einem einzelnen
	// Programm. Die Tabs hängen nur an „Reinigen“ und „Entkalken“, Calc’n’Clean stellt beide zurück.
	it.each([
		['Entkalken', [18, 0], [18, 400], [10, 2]],
		['Reinigen', [9, 390], [200, 390], [9, 3]],
		['Calc’n’Clean', [9, 0], [199, 400], [9, 2]]
	])('Kaffeemaschine, Programm %s: je Sorte höchstens ein Tab', async (_, vorher, nachher, da) => {
		const [REINIGEN, BEIDES] = ['sensor.kaffee_reinigen', 'sensor.kaffee_calcnclean'];
		const stand = ([r, e]: number[]) => {
			setzen(REINIGEN, String(r));
			setzen(KAFFEE, String(e));
			setzen(BEIDES, String(Math.max(r, e)));
		};
		w = welt();
		const g = await geraet_neu('Kaffeemaschine', 'Küche');
		const [reinigung, entkalkung] = await db.insert(material).values([{ name: 'Reinigungstabs', bestand: 10 }, { name: 'Entkalkungstabs', bestand: 3 }]).returning();
		await aufgabe_neu(g.id, { ...countdown, titel: 'Reinigen', entity: REINIGEN, materialId: reinigung.id, materialMenge: 1 });
		await aufgabe_neu(g.id, { ...countdown, titel: 'Entkalken', materialId: entkalkung.id, materialMenge: 1 });
		await aufgabe_neu(g.id, { ...countdown, titel: 'Calc’n’Clean', entity: BEIDES });
		for (const s of [vorher, nachher, nachher]) {
			stand(s);
			await staende_nachziehen();
		}
		expect((await db.select().from(material).orderBy(material.id)).map((m) => m.bestand)).toEqual(da);
	});
	it('von Hand schon abgehakt oder nur geschwankt: nichts', async () => {
		w = welt({ states: { [KAFFEE]: '3' } });
		const a = await aufgabe_neu((await geraet_neu()).id, countdown);
		await staende_nachziehen();
		await erledigen({ aufgabe_id: a.id, am: heute(), notiz: null, kosten_cent: null, benutzer_id: null });
		setzen(KAFFEE, '200');
		expect(await staende_nachziehen()).toBe(0);
		setzen(KAFFEE, '150');
		await staende_nachziehen();
		setzen(KAFFEE, '190');
		expect(await staende_nachziehen()).toBe(0);
	});
	it('von Hand abgehakt, die Maschine zählt erst nach drei Tagen neu: einmal gebucht', async () => {
		w = welt({ states: { [KAFFEE]: '3' } });
		const a = await aufgabe_neu((await geraet_neu()).id, countdown);
		await staende_nachziehen();
		await erledigen({ aufgabe_id: a.id, am: plus(heute(), -3, 'tage'), notiz: null, kosten_cent: null, benutzer_id: null });
		setzen(KAFFEE, '200');
		expect(await staende_nachziehen()).toBe(0);
	});
	it('abgehakt, während die Maschine aus ist: Der alte Stand macht sie nicht wieder fällig', async () => {
		w = welt({ states: { [KAFFEE]: '3' } });
		const a = await aufgabe_neu((await geraet_neu()).id, countdown);
		await staende_nachziehen();
		setzen(KAFFEE, 'unavailable');
		expect((await lies(a.id)).stand).toBe('woche');
		await erledigen({ aufgabe_id: a.id, am: plus(heute(), -3, 'tage'), notiz: null, kosten_cent: null, benutzer_id: null });
		expect((await lies(a.id)).stand).toBe('unbekannt');
		setzen(KAFFEE, '200');
		await staende_nachziehen();
		setzen(KAFFEE, 'unavailable');
		expect((await lies(a.id)).rechts).toMatch(/^noch 200/);
	});
	/** Lässt Tage vergehen: Alles Gespeicherte wird um so viel älter. */
	async function vergehen(tage: number) {
		await db.execute(sql`update aufgabe set letzter_wert_am = letzter_wert_am - make_interval(days => ${tage}::int)`);
		await db.execute(sql`update erledigt set am = am - ${tage}::int, angelegt_am = angelegt_am - make_interval(days => ${tage}::int)`);
		vergessen('');
	}
	const abhaken = (id: number) => erledigen({ aufgabe_id: id, am: heute(), notiz: null, kosten_cent: null, benutzer_id: null });
	it('abgehakt, die Maschine meldet noch einmal den alten Stand und geht dann aus: Nach drei Tagen ist sie nicht wieder fällig', async () => {
		w = welt({ states: { [KAFFEE]: '3' } });
		const a = await aufgabe_neu((await geraet_neu()).id, countdown);
		await staende_nachziehen();
		await abhaken(a.id);
		for (const wert of ['3', '2']) {
			setzen(KAFFEE, wert);
			await staende_nachziehen(new Date(Date.now() + 5 * 60_000));
		}
		setzen(KAFFEE, 'unavailable');
		await vergehen(3);
		expect((await lies(a.id)).stand).toBe('unbekannt');
	});
	it('Home Assistant hat den Sprung erkannt, danach geht die Maschine aus: Der neue Stand gilt', async () => {
		w = welt({ states: { [KAFFEE]: '3' } });
		const a = await aufgabe_neu((await geraet_neu()).id, countdown);
		await staende_nachziehen();
		setzen(KAFFEE, '200');
		expect(await staende_nachziehen()).toBe(1);
		setzen(KAFFEE, 'unavailable');
		await vergehen(1);
		expect((await lies(a.id)).rechts).toBe('noch 200\u00a0Getränke');
	});
	it('von mehreren Patronen verstummt gerade die leere: Die Aufgabe bleibt fällig, auch nach dem nächsten Blick', async () => {
		w = welt({ states: { 'sensor.a': '2', 'sensor.b': '80' } });
		const a = await aufgabe_neu((await geraet_neu()).id, { art: 'zaehler', entity: 'sensor.a, sensor.b', schwelle: 5, richtung: 'ab' });
		await staende_nachziehen();
		setzen('sensor.a', 'unavailable');
		await staende_nachziehen();
		expect((await lies(a.id)).stand).toBe('ueberfaellig');
		setzen('sensor.a', '100');
		expect((await lies(a.id)).stand).toBe('spaeter');
	});
	it('Home Assistant fährt gerade hoch: Was noch fehlt, gilt nicht als weg', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		w = welt({ states: { [KAFFEE]: '3' } });
		const a = await aufgabe_neu((await geraet_neu()).id, countdown);
		await staende_nachziehen();
		w.ha.state = 'STARTING';
		delete w.states[KAFFEE];
		vergessen('ha:');
		expect((await lies(a.id)).rechts).toBe('noch 3\u00a0Getränke');
		w.ha.state = 'RUNNING';
		vergessen('ha:');
		expect((await lies(a.id)).stand).toBe('unbekannt');
	});
	it('Home Assistant weg: Der letzte Wert bleibt, danach geht es weiter', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		w = welt({ states: { [KAFFEE]: '3' } });
		const a = await aufgabe_neu((await geraet_neu()).id, countdown);
		await staende_nachziehen();
		setzen(KAFFEE, 'unavailable');
		await staende_nachziehen();
		const [z] = await db.select({ w: aufgabe.letzterWert }).from(aufgabe).where(eq(aufgabe.id, a.id));
		expect(z.w).toBe(3);
		setzen(KAFFEE, '200');
		expect(await staende_nachziehen()).toBe(1);
	});
});

describe('Bearbeiten', () => {
	const eine = async (id: number) => (await db.select().from(aufgabe).where(eq(aufgabe.id, id)))[0];
	it('andere Richtung: Die alte Vorwarnung gilt nicht mehr', async () => {
		w = welt({ states: { [ZYKLEN]: '50' } });
		const a = await aufgabe_neu((await geraet_neu()).id, { art: 'zaehler', entity: ZYKLEN, schwelle: 0, richtung: 'ab', vorwarnung: 20 });
		await sichern({ id: String(a.id), titel: 'x', art: 'zaehler', entity: ZYKLEN, schwelle: '90', richtung: 'auf' });
		expect((await eine(a.id)).vorwarnung).toBeNull();
		expect((await lies(a.id)).stand).toBe('spaeter');
	});
	it('wonach sich eine andere richtet, wird nicht selbst zum Vorlauf', async () => {
		w = welt();
		const g = (await geraet_neu()).id;
		const ziel = await aufgabe_neu(g, { titel: 'Ziel' });
		const x = await aufgabe_neu(g, { titel: 'Filter tauschen' });
		await aufgabe_neu(g, { titel: 'Filter kaufen', art: 'vorlauf', bezugAufgabeId: x.id, vorlaufTage: 5 });
		expect(await sichern({ id: String(x.id), titel: 'Filter tauschen', art: 'vorlauf', bezug: String(ziel.id), tage: '3' })).toMatchObject({ status: 400, data: { fehler: expect.stringContaining('„Filter kaufen“') } });
		expect((await eine(x.id)).art).toBe('intervall');
	});
	it('Läufe brauchen genau einen Zähler', async () => {
		w = welt();
		const g = (await geraet_neu()).id;
		expect(await sichern({ geraet: String(g), titel: 'x', art: 'laeufe', entity: 'sensor.a, sensor.b', schwelle: '50' })).toMatchObject({ status: 400 });
	});
});

describe('Rückgängig', () => {
	it('„Später“ gilt wieder, wenn das Erledigen ein Versehen war', async () => {
		w = welt();
		const bis = plus(heute(), 40, 'tage');
		const a = await aufgabe_neu((await geraet_neu()).id, { startAm: plus(heute(), -300, 'tage'), verschobenBis: bis });
		const r = await erledigen({ aufgabe_id: a.id, am: heute(), notiz: null, kosten_cent: null, benutzer_id: null });
		expect((await lies(a.id)).verschoben).toBeUndefined();
		await erledigt_loeschen(r!.id);
		expect(await lies(a.id)).toMatchObject({ verschoben: true, faellig_am: bis });
	});
	it('ein alter Eintrag, danach längst wieder erledigt: Die Aufgabe ruht nicht plötzlich', async () => {
		w = welt();
		const bis = plus(heute(), 60, 'tage');
		const a = await aufgabe_neu((await geraet_neu()).id, { verschobenBis: bis });
		const fertig = async (vor: number) => (await erledigen({ aufgabe_id: a.id, am: plus(heute(), -vor, 'tage'), notiz: null, kosten_cent: null, benutzer_id: null }))!.id;
		const [eins, zwei] = [await fertig(20), await fertig(9)];
		await erledigt_loeschen(eins);
		expect((await lies(a.id)).verschoben).toBeUndefined();
		// Erst wenn auch das spätere ein Versehen war, gilt „Später“ wieder.
		await erledigt_loeschen(zwei);
		expect(await lies(a.id)).toMatchObject({ verschoben: true, faellig_am: bis });
	});
	it('„nicht gezählt“ bleibt nicht gezählt', async () => {
		w = welt();
		const [m] = await db.insert(material).values({ name: 'Entkalker', bestand: 1 }).returning();
		const a = await aufgabe_neu((await geraet_neu()).id, { materialId: m.id, materialMenge: 1 });
		const r = await erledigen({ aufgabe_id: a.id, am: heute(), notiz: null, kosten_cent: null, benutzer_id: null, ausbuchen: true });
		await bestand_setzen(m.id, null);
		await erledigt_loeschen(r!.id);
		expect((await db.select().from(material))[0].bestand).toBeNull();
	});
	it('ein entferntes Gerät nimmt nichts mehr an', async () => {
		w = welt();
		const g = await geraet_neu();
		const a = await aufgabe_neu(g.id);
		await db.update(geraet).set({ aktiv: false }).where(eq(geraet.id, g.id));
		await expect(auslassen(a.id, { benutzer_id: null })).rejects.toThrow('gibt es nicht mehr');
	});
});

describe('Wird fällig', () => {
	it('nur beim Übergang, nicht nach einem Neustart und nicht aus „kein Wert“', () => {
		expect([wird_faellig('spaeter', 'woche'), wird_faellig('woche', 'ueberfaellig'), wird_faellig('bald', 'ueberfaellig')]).toEqual([true, true, true]);
		expect([wird_faellig(undefined, 'woche'), wird_faellig('unbekannt', 'ueberfaellig'), wird_faellig('ueberfaellig', 'woche'), wird_faellig('spaeter', 'bald')]).toEqual([false, false, false, false]);
	});
	it('meldet einmal, auch wenn Home Assistant zwischendurch weg war', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		w = welt({ states: { [ZYKLEN]: '500' } });
		await aufgabe_neu((await geraet_neu()).id, { titel: 'Sieb reinigen', art: 'laeufe', entity: ZYKLEN, schwelle: 30, wichtig: true });
		await staende_nachziehen();
		const gehoert: Ereignis[] = [];
		const weg = zuhoeren((e) => gehoert.push(e));
		// Wie im Betrieb: erst die Stände, dann der Vergleich.
		const lauf = async (stand: string) => (setzen(ZYKLEN, stand), await staende_nachziehen(), faellige_melden());
		expect([await lauf('500'), await lauf('526'), await lauf('526'), await lauf('unavailable'), await lauf('527'), await lauf('531')]).toEqual([0, 1, 0, 0, 0, 1]);
		weg();
		const f = gehoert.filter((e) => e.art === 'aufgabe_faellig');
		expect(f.map((e) => e.daten)).toEqual([expect.objectContaining({ titel: 'Sieb reinigen', stand: 'woche', wichtig: true, raum: 'Technik' }), expect.objectContaining({ stand: 'ueberfaellig' })]);
	});
});
