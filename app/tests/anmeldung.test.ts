/** Konten, Einladungen und Home Assistant Ingress. Aus Styr übernommen, hier die Regeln, auf die es ankommt. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { benutzer, sitzung } from '#lib/server/db/schema';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { schluessel_anlegen, schluessel_widerrufen } from '#lib/server/api_schluessel';
import { ansprueche_lesen, SITZUNGSDAUER_MS, sitzung_anlegen, sitzung_beenden, sitzung_pruefen, weiter_lesen } from '#lib/server/auth';
import { einladung_anlegen } from '#lib/server/einladung';
import { antwort_fuer_ingress, ingress_konfig_setzen, ingress_pfad_pruefen } from '#lib/server/ingress';
import { erstes_konto_anlegen, konto_mit_einladung, oidc_zulassen, KontoFehler } from '#lib/server/konten';
import { bremse_groesse, bremse_zuruecksetzen, lokal_anmelden, passwort_hashen } from '#lib/server/passwort';
import { passwort_link_anlegen, passwort_link_lesen, passwort_neu_setzen, person_entfernen } from '#lib/server/personen';
import { passwort_aendern } from '#lib/server/profil';
import { load as einladung_laden } from '../src/routes/einladung/[token]/+page.server';
import { leeren, rufen } from './hilfe';

const ANNA = { anzeigename: 'Anna', benutzername: 'anna', passwort: 'ein langes Passwort' };
const BEN = { anzeigename: 'Ben', benutzername: 'ben', passwort: 'noch ein Passwort' };
const oidc = (sub: string) => ({ sub, benutzername: sub, anzeigename: sub, email: null, email_bestaetigt: true, gruppen: [], bild_url: null });
const SUPERVISOR = '172.30.32.2';
const PFAD = '/api/hassio_ingress/abc123';
const kopf = (id = 'ha-1', name = 'Anna') => ({ 'x-ingress-path': PFAD, 'x-remote-user-id': id, 'x-remote-user-name': name.toLowerCase(), 'x-remote-user-display-name': name });

async function zwei() {
	const anna = await erstes_konto_anlegen(ANNA);
	const ben = await konto_mit_einladung((await einladung_anlegen(anna.id)).token, BEN);
	return { anna, ben };
}

beforeEach(async () => {
	await leeren();
	bremse_zuruecksetzen();
	konfig_setzen(konfig_bilden({}));
	vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
	konfig_setzen(undefined);
	ingress_konfig_setzen(undefined);
	vi.restoreAllMocks();
});

describe('Lokale Konten', () => {
	it('das erste Konto, dann keins mehr ohne Einladung', async () => {
		await erstes_konto_anlegen(ANNA);
		await expect(erstes_konto_anlegen({ ...ANNA, benutzername: 'ben' })).rejects.toThrow(KontoFehler);
		expect((await lokal_anmelden('ANNA', ANNA.passwort, '1')).ok).toBe(true);
		expect((await lokal_anmelden('anna', 'falsch', '1')).ok).toBe(false);
	});
	it('zwei gleichzeitige Versuche ergeben genau ein Konto', async () => {
		const r = await Promise.allSettled([erstes_konto_anlegen(ANNA), erstes_konto_anlegen({ ...ANNA, benutzername: 'ben' })]);
		expect(r.filter((x) => x.status === 'fulfilled').length).toBe(1);
		expect((await db.select().from(benutzer)).length).toBe(1);
	});
	it('nach fünf Fehlversuchen ist dort Pause, auch mit dem richtigen Passwort', async () => {
		await erstes_konto_anlegen(ANNA);
		for (let i = 0; i < 5; i++) await lokal_anmelden('anna', 'falsch', '1');
		expect(await lokal_anmelden('anna', ANNA.passwort, '1')).toMatchObject({ ok: false, grund: 'gesperrt' });
	});
	it('kurze Passwörter und doppelte Namen gehen nicht', async () => {
		await expect(erstes_konto_anlegen({ ...ANNA, passwort: 'kurz' })).rejects.toThrow('mindestens 10');
		const a = await erstes_konto_anlegen(ANNA);
		const { token } = await einladung_anlegen(a.id);
		await expect(konto_mit_einladung(token, { ...ANNA, benutzername: 'Anna' })).rejects.toThrow('gibt es schon');
	});
	it('eine Einladung gilt einmal', async () => {
		const a = await erstes_konto_anlegen(ANNA);
		const { token } = await einladung_anlegen(a.id);
		await konto_mit_einladung(token, { ...ANNA, benutzername: 'ben' });
		await expect(konto_mit_einladung(token, { ...ANNA, benutzername: 'carla' })).rejects.toThrow('schon benutzt');
	});
	it('wer entfernt wurde, ist sofort draußen', async () => {
		const a = await erstes_konto_anlegen(ANNA);
		const b = await konto_mit_einladung((await einladung_anlegen(a.id)).token, { ...ANNA, benutzername: 'ben', anzeigename: 'Ben' });
		const { id } = await sitzung_anlegen(b.id);
		expect((await rufen('GET', '/faellig', { cookies: { pleje_sitzung: id } })).kopf.get('x-benutzer')).toBe('Ben');
		await person_entfernen(b.id, a.id);
		expect((await rufen('GET', '/faellig', { cookies: { pleje_sitzung: id } })).status).toBe(303);
		expect((await lokal_anmelden('ben', ANNA.passwort, '1')).ok).toBe(false);
	});
	it('wer entfernt wurde, kommt auch nicht über das zurück, was er vorher ausgestellt hat', async () => {
		const { anna, ben } = await zwei();
		const einladung = (await einladung_anlegen(ben.id)).token;
		const link = (await passwort_link_anlegen(anna.id, ben.id)).token;
		const { klartext } = await schluessel_anlegen({ name: 'Skript', von: ben.id });
		await person_entfernen(ben.id, anna.id);
		await expect(konto_mit_einladung(einladung, { ...BEN, benutzername: 'ben2' })).rejects.toThrow('gibt es nicht');
		await expect(passwort_neu_setzen(link, 'von Ben gewählt')).rejects.toThrow();
		expect((await rufen('GET', '/api/v1/info', { token: klartext })).status).toBe(401);
		expect((await lokal_anmelden('anna', ANNA.passwort, '1')).ok).toBe(true);
	});
	it('was genau während des Entfernens noch entsteht, gilt auch nicht', async () => {
		const { anna, ben } = await zwei();
		const [, einladung, link] = await Promise.all([person_entfernen(ben.id, anna.id), einladung_anlegen(ben.id), passwort_link_anlegen(anna.id, ben.id)]);
		await expect(konto_mit_einladung(einladung.token, { ...BEN, benutzername: 'ben2' })).rejects.toThrow('gibt es nicht');
		expect((await passwort_link_lesen(link.token)).stand).toBe('unbekannt');
		await expect(passwort_neu_setzen(link.token, 'von Ben gewählt')).rejects.toThrow();
	});
	it('entfernen sich zwei gleichzeitig gegenseitig, bleibt eine Person übrig', async () => {
		const { anna, ben } = await zwei();
		const r = await Promise.allSettled([person_entfernen(ben.id, anna.id), person_entfernen(anna.id, ben.id)]);
		expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
		expect((await db.select().from(benutzer)).filter((b) => !b.entferntAm).length).toBe(1);
	});
	it('offene Ereignisströme enden mit dem Entfernen und dem Widerruf', async () => {
		const { anna, ben } = await zwei();
		const { id } = await sitzung_anlegen(ben.id);
		const s = await schluessel_anlegen({ name: 'Skript', bereich: 'lesen', von: anna.id });
		const strom = async (o: object) => (await rufen('GET', '/api/v1/ereignisse', o)).antwort.body!.getReader();
		const von_ben = await strom({ cookies: { pleje_sitzung: id } });
		await von_ben.read();
		await person_entfernen(ben.id, anna.id);
		expect((await von_ben.read()).done).toBe(true);
		const vom_skript = await strom({ token: s.klartext });
		await vom_skript.read();
		await schluessel_widerrufen(s.id);
		expect((await vom_skript.read()).done).toBe(true);
	});
	it('Passwort geändert: Ein offener Link gilt nicht mehr, andere Sitzungen enden, die eigene bleibt', async () => {
		const { anna, ben } = await zwei();
		const { token } = await passwort_link_anlegen(anna.id, ben.id);
		const [hier, dort] = [await sitzung_anlegen(anna.id), await sitzung_anlegen(anna.id)];
		expect(await passwort_aendern(anna, ANNA.passwort, 'ganz neues Passwort', hier.id)).toBe(1);
		expect((await passwort_link_lesen(token)).stand).toBe('unbekannt');
		expect([await sitzung_pruefen(hier.id), await sitzung_pruefen(dort.id)]).toEqual([expect.objectContaining({ benutzer: expect.objectContaining({ id: anna.id }) }), null]);
	});
	it('das bisherige Passwort lässt sich nicht endlos raten, auch nicht gleichzeitig', async () => {
		const { anna } = await zwei();
		for (let i = 0; i < 5; i++) await passwort_aendern(anna, `falsch ${i}`, 'ganz neues Passwort', undefined).catch(() => undefined);
		await expect(passwort_aendern(anna, ANNA.passwort, 'ganz neues Passwort', undefined)).rejects.toThrow('Zu viele Fehlversuche');
		bremse_zuruecksetzen();
		const raten = await Promise.all(Array.from({ length: 30 }, (_, i) => lokal_anmelden('anna', i === 20 ? ANNA.passwort : `falsch ${i}`, '203.0.113.9')));
		expect(raten.some((r) => r.ok)).toBe(false);
	});
	it('ein Ausfall der Datenbank zählt nicht als falsches Passwort', async () => {
		await erstes_konto_anlegen(ANNA);
		const weg = vi.spyOn(db, 'select').mockImplementation(() => {
			throw new Error('Datenbank weg');
		});
		for (let i = 0; i < 6; i++) await expect(lokal_anmelden('anna', ANNA.passwort, '1')).rejects.toThrow('Datenbank weg');
		weg.mockRestore();
		expect((await lokal_anmelden('anna', ANNA.passwort, '1')).ok).toBe(true);
	});
	it('der fünfte Versuch darf noch stimmen', async () => {
		await erstes_konto_anlegen(ANNA);
		for (let i = 0; i < 4; i++) await lokal_anmelden('anna', 'falsch', '1');
		expect((await lokal_anmelden('anna', ANNA.passwort, '1')).ok).toBe(true);
		for (let i = 0; i < 4; i++) await lokal_anmelden('anna', 'falsch', '1');
		expect((await lokal_anmelden('anna', ANNA.passwort, '1')).ok).toBe(true);
	});
	it('Link zum neuen Passwort nur, solange es lokale Konten gibt', async () => {
		const { anna, ben } = await zwei();
		const { token } = await passwort_link_anlegen(anna.id, ben.id);
		konfig_setzen(konfig_bilden({ OIDC_ISSUER: 'https://sso.test', OIDC_CLIENT_ID: 'pleje' }));
		expect((await passwort_link_lesen(token)).stand).toBe('unbekannt');
	});
	it('in der Datenbank steht nur der Hash der Sitzung', async () => {
		const a = await erstes_konto_anlegen(ANNA);
		const { id } = await sitzung_anlegen(a.id);
		const [z] = await db.select().from(sitzung);
		expect(z.id).toMatch(/^[0-9a-f]{64}$/);
		expect((await rufen('GET', '/faellig', { cookies: { pleje_sitzung: z.id } })).status).toBe(303);
		await sitzung_beenden(id);
		expect(await db.select().from(sitzung)).toEqual([]);
	});
	it('die 90 Tage zählen ab dem letzten Öffnen', async () => {
		const a = await erstes_konto_anlegen(ANNA);
		const { id } = await sitzung_anlegen(a.id);
		expect((await sitzung_pruefen(id))?.verlaengert_bis).toBeUndefined();
		await db.update(sitzung).set({ laeuftAbAm: new Date(Date.now() + SITZUNGSDAUER_MS - 2 * 86_400_000) });
		// Lässt sich das gerade nicht eintragen, gilt die Anmeldung trotzdem.
		vi.spyOn(db, 'update').mockImplementationOnce(() => ({ set: () => ({ where: () => Promise.reject(new Error('No space left on device')) }) }) as never);
		expect(await sitzung_pruefen(id)).toEqual({ benutzer: expect.objectContaining({ id: a.id }) });
		expect((await sitzung_pruefen(id))?.verlaengert_bis?.getTime()).toBeGreaterThan(Date.now() + SITZUNGSDAUER_MS - 60_000);
	});

	it('ein leeres Pleje schickt zum Einrichten nur über die Anmeldung, nie an der Sperre vorbei', async () => {
		expect((await rufen('GET', '/geraete')).kopf.get('location')).toBe('/anmelden?weiter=%2Fgeraete');
		expect(['//boese.test', '/\\boese.test', '/\t/boese.test', '/\n/boese.test', 'https://boese.test', '/geraete/7'].map((w) => weiter_lesen(w))).toEqual(['/', '/', '/', '/', '/', '/geraete/7']);
	});
});

describe('Anmeldung über OIDC', () => {
	it('bekannte Personen immer, neue nur wie eingestellt', async () => {
		konfig_setzen(konfig_bilden({ OIDC_ISSUER: 'https://sso.test', OIDC_CLIENT_ID: 'pleje' }));
		await oidc_zulassen(oidc('anna'));
		await oidc_zulassen(oidc('anna'));
		await expect(oidc_zulassen(oidc('ben'))).rejects.toMatchObject({ grund: 'verboten' });
		konfig_setzen(konfig_bilden({ OIDC_ISSUER: 'https://sso.test', OIDC_CLIENT_ID: 'pleje', OIDC_GRUPPEN: ['haushalt'] }));
		await expect(oidc_zulassen(oidc('ben'))).rejects.toMatchObject({ grund: 'verboten' });
		expect((await oidc_zulassen({ ...oidc('ben'), gruppen: ['haushalt'] })).benutzername).toBe('ben');
	});
	it('halb eingerichtet startet Pleje gar nicht erst', () => {
		expect(() => konfig_bilden({ OIDC_ISSUER: 'https://sso.test' })).toThrow('OIDC_CLIENT_ID fehlt');
		expect(() => konfig_bilden({ LOKALE_KONTEN: false })).toThrow('Keine Anmeldung möglich');
		expect(konfig_bilden({ LOKALE_KONTEN: false, HA_INGRESS: 'an' })).toEqual({ oidc: null, lokal: false });
	});
});

describe('Home Assistant Ingress', () => {
	const an = (anmeldung: 'eingeladen' | 'alle' = 'eingeladen') => ingress_konfig_setzen({ aktiv: true, vertraut: [SUPERVISOR], anmeldung });
	it('die erste Person bekommt ihr Konto, weitere nur, wenn alle dürfen', async () => {
		an();
		expect(decodeURIComponent((await rufen('GET', '/faellig', { ip: SUPERVISOR, kopf: kopf() })).kopf.get('x-benutzer')!)).toBe('Anna');
		expect((await rufen('GET', '/faellig', { ip: SUPERVISOR, kopf: kopf('ha-2', 'Ben') })).kopf.get('location')).toBe(`${PFAD}/anmelden?weiter=%2Ffaellig`);
		an('alle');
		expect((await rufen('GET', '/faellig', { ip: SUPERVISOR, kopf: kopf('ha-2', 'Ben') })).kopf.get('x-benutzer')).toBe('Ben');
		expect((await db.select().from(benutzer).where(eq(benutzer.haBenutzerId, 'ha-1'))).length).toBe(1);
	});
	it('eine Einladung, in Home Assistant geöffnet, gilt auch dort', async () => {
		const { anna } = await zwei();
		an();
		const { token } = await einladung_anlegen(anna.id);
		const jar = new Map<string, string>();
		const seite = await einladung_laden({
			params: { token },
			locals: { ingressPfad: PFAD },
			url: new URL('http://pleje.test/'),
			cookies: { set: (n: string, w: string) => jar.set(n, w) }
		} as never);
		expect(seite).toMatchObject({ in_ha: true, meldung: null });
		const r = await rufen('GET', '/faellig', { ip: SUPERVISOR, kopf: kopf('ha-3', 'Carla'), cookies: Object.fromEntries(jar) });
		expect(r.kopf.get('x-benutzer')).toBe('Carla');
	});
	it('beim Seitenwechsel führt eine Umleitung nicht aus Home Assistant heraus', async () => {
		an('alle');
		const r = await rufen('GET', '/faellig', { ip: SUPERVISOR, kopf: kopf(), daten: { type: 'redirect', location: '/geraete' } });
		expect(r.daten).toEqual({ type: 'redirect', location: `${PFAD}/geraete` });
	});
	it('das erste Konto entsteht dort und nicht über den offenen Port', async () => {
		an();
		await expect(erstes_konto_anlegen(ANNA)).rejects.toThrow('Öffne es dort zuerst');
		await expect(oidc_zulassen({ sub: 's', benutzername: 'x', anzeigename: 'X', email: null, email_bestaetigt: true, gruppen: [], bild_url: null })).rejects.toMatchObject({ grund: 'zuerst_in_ha' });
		expect(await db.$count(benutzer)).toBe(0);
		expect((await rufen('GET', '/faellig', { ip: SUPERVISOR, kopf: kopf() })).status).toBe(200);
		expect(await db.$count(benutzer)).toBe(1);
	});
	it('gefälschte Köpfe von anderswo oder ohne Ingress zählen nicht', async () => {
		an('alle');
		expect((await rufen('GET', '/faellig', { ip: '192.0.2.7', kopf: kopf() })).status).toBe(303);
		expect((await rufen('GET', '/faellig', { ip: '192.0.2.7', kopf: { ...kopf(), 'x-forwarded-for': SUPERVISOR } })).status).toBe(303);
		ingress_konfig_setzen(undefined);
		expect((await rufen('GET', '/faellig', { ip: SUPERVISOR, kopf: kopf() })).status).toBe(303);
		expect(await db.select().from(benutzer)).toEqual([]);
	});
	it('Umleitungen und Cookies tragen den Pfad, Unsinn im Pfad fliegt raus', async () => {
		const r = await antwort_fuer_ingress(new Response(null, { status: 303, headers: { location: '/faellig', 'set-cookie': 'a=b; Path=/; HttpOnly' } }), PFAD, false);
		expect([r.headers.get('location'), r.headers.get('set-cookie')]).toEqual([`${PFAD}/faellig`, `a=b; Path=${PFAD}/; HttpOnly`]);
		expect(['//boese.test', '/a/../b', '/a"b', 'https://x', '/ok/'].map(ingress_pfad_pruefen)).toEqual(['', '', '', '', '/ok']);
	});
	it('Formulare: eigene Seite ja, fremde nein', async () => {
		an('alle');
		const senden = (o: { ip?: string; kopf?: Record<string, string> }) =>
			rufen('POST', '/faellig', { ...o, kopf: { 'content-type': 'application/x-www-form-urlencoded', ...o.kopf } }).then((r) => r.status);
		expect(await senden({ kopf: { origin: 'https://boese.test' } })).toBe(403);
		expect(await senden({})).toBe(403);
		expect(await senden({ kopf: { origin: 'http://pleje.test' } })).toBe(303);
		const durch_ha = { ...kopf(), 'x-forwarded-host': 'ha.example.net', 'x-forwarded-proto': 'https' };
		expect(await senden({ ip: SUPERVISOR, kopf: { ...durch_ha, origin: 'https://ha.example.net' } })).toBe(200);
		expect(await senden({ ip: SUPERVISOR, kopf: { ...durch_ha, origin: 'https://boese.test' } })).toBe(403);
	});
});

describe('Härtung', () => {
	it('wer von außen rät, sperrt nicht den, der drinnen sein Passwort ändert', async () => {
		const a = await erstes_konto_anlegen(ANNA);
		for (let i = 0; i < 50; i++) await lokal_anmelden('anna', `geraten-${i}-xxxx`, `10.0.0.${i}`);
		expect(await lokal_anmelden('anna', ANNA.passwort, '10.0.0.99')).toMatchObject({ ok: false, grund: 'gesperrt' });
		expect(await passwort_aendern(a, ANNA.passwort, 'ganz-neues-passwort', undefined)).toBe(0);
	});
	it('erfundene Links und eine schon eingerichtete App kosten keinen Hash', async () => {
		await erstes_konto_anlegen(ANNA);
		const messen = async (tun: () => Promise<unknown>) => {
			const start = performance.now();
			await tun().catch(() => undefined);
			return performance.now() - start;
		};
		const hash = await messen(() => passwort_hashen('ein-langes-passwort'));
		// Zehn auf einmal, damit ein einzelner Ausreißer nichts entscheidet.
		const zehn = (tun: () => Promise<unknown>) => messen(() => Promise.allSettled(Array.from({ length: 10 }, tun)));
		expect(await zehn(() => erstes_konto_anlegen({ ...ANNA, benutzername: 'ben' }))).toBeLessThan(hash * 5);
		expect(await zehn(() => passwort_neu_setzen('x'.repeat(32), 'ein-langes-passwort'))).toBeLessThan(hash * 5);
	});
	it('eine einzelne Gruppe kommt bei manchen Anbietern als Text', () => {
		const g = (groups: unknown) => ansprueche_lesen({ sub: 's', groups }).gruppen;
		expect([g(['a', 'b']), g('a'), g(''), g(undefined), g({ a: 1 }), g(7)]).toEqual([['a', 'b'], ['a'], [], [], [], []]);
	});
});

it('wer nur den Namen kennt, sperrt niemanden zu Hause aus, und wer von überall her rät, hört nach fünfzig auf', async () => {
	await erstes_konto_anlegen(ANNA);
	for (let i = 0; i < 7; i++) await lokal_anmelden('anna', 'geraten-geraten', '203.0.113.9');
	expect(await lokal_anmelden('anna', ANNA.passwort, '203.0.113.9')).toMatchObject({ ok: false, grund: 'gesperrt' });
	expect(await lokal_anmelden('anna', ANNA.passwort, '192.0.2.50')).toMatchObject({ ok: true });
	let geprueft = 0;
	for (let i = 0; i < 60; i++) if (((await lokal_anmelden('anna', 'geraten-geraten', `198.51.100.${i}`)) as { grund?: string }).grund === 'falsch') geprueft++;
	expect(geprueft).toBe(49);
	expect(await lokal_anmelden('anna', ANNA.passwort, '192.0.2.50')).toMatchObject({ ok: false, grund: 'gesperrt' });
});

describe('Die Bremse füllt den Speicher nicht', () => {
	it('ein Benutzername von einem Megabyte ist keiner, und sie merkt ihn sich nicht', async () => {
		for (let i = 0; i < 25; i++) expect(await lokal_anmelden('x'.repeat(1_000_000) + i, 'falsch-falsch', 'fremd')).toEqual({ ok: false, grund: 'falsch' });
		expect(bremse_groesse()).toBe(0);
	});
	it('mit immer neuen Namen und Adressen wächst sie nicht weiter, und eine Sperre überlebt das', async () => {
		const t = Date.now();
		for (let i = 0; i < 5; i++) await lokal_anmelden('berta', 'falsch-falsch', 'drinnen', t);
		// Ohne Datenbank kostet kein Versuch einen Hash. Gemerkt wird er trotzdem.
		vi.spyOn(db, 'select').mockImplementation(() => { throw new Error('Datenbank weg'); });
		for (let i = 0; i < 3400; i++) await lokal_anmelden(`name-${i}`, 'falsch-falsch', `2001:db8:0:${i.toString(16)}::1`, t).catch(() => {});
		expect(bremse_groesse()).toBe(10_000);
		expect(await lokal_anmelden('berta', 'egal-egal-egal', 'drinnen', t)).toMatchObject({ ok: false, grund: 'gesperrt' });
		vi.restoreAllMocks();
	});
	it('wer sich bei IPv6 für jeden Versuch eine neue Adresse nimmt, bleibt derselbe', async () => {
		for (let i = 0; i < 20; i++) await lokal_anmelden(`name-${i}`, 'falsch-falsch', `2001:db8:1:2::${i.toString(16)}`);
		expect(await lokal_anmelden('noch-einer', 'falsch-falsch', '2001:db8:1:2:ffff::1')).toMatchObject({ ok: false, grund: 'gesperrt' });
		expect(await lokal_anmelden('noch-einer', 'falsch-falsch', '2001:db8:1:3::1')).toEqual({ ok: false, grund: 'falsch' });
	});
});
