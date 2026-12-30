/** Hinter Home Assistant (ingress.ts, hooks.server.ts): Namen, Kopfzeilen, das erste Konto. Dazu die Anmeldung für Mitteilungen. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '#lib/server/db';
import { benutzer } from '#lib/server/db/schema';
import { konfig_setzen } from '#lib/server/anmeldung_konfig';
import { erstes_konto_anlegen, oidc_zulassen } from '#lib/server/konten';
import { antwort_fuer_ingress, browser_ueber_https, csrf_erlaubt, ha_benutzer_lesen, ingress_konfig_setzen, peer_ip_lesen } from '#lib/server/ingress';
import { POST as push_abmelden } from '../src/routes/push/abmelden/+server';
import { POST as push_anmelden } from '../src/routes/push/anmelden/+server';
import { leeren, rufen } from './hilfe';

const BASIS = '/api/hassio_ingress/abc123';
const SUPERVISOR = '172.30.32.2';
const kopf = (mehr = {}) => ({ 'x-ingress-path': BASIS, 'x-remote-user-id': 'ha-1', 'x-remote-user-name': 'anna', 'x-remote-user-display-name': 'Anna', ...mehr });
beforeEach(async () => {
	await leeren();
	vi.spyOn(console, 'log').mockImplementation(() => {});
	ingress_konfig_setzen({ aktiv: true, vertraut: [SUPERVISOR], anmeldung: 'eingeladen' });
});
afterEach(() => {
	ingress_konfig_setzen(undefined);
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});

describe('Name aus Home Assistant', () => {
	it('Umlaute: Home Assistant schickt UTF-8, Node liest Latin-1', async () => {
		const wie_node = (t: string) => Buffer.from(t, 'utf8').toString('latin1');
		const name = (t: string) => ha_benutzer_lesen(new Headers(kopf({ 'x-remote-user-display-name': t })))!.anzeigename;
		expect([wie_node('Jörg Müller'), wie_node('Łukasz 🐈'), 'Anna', 'J\u00f6rg'].map(name)).toEqual(['Jörg Müller', 'Łukasz 🐈', 'Anna', 'Jörg']);
	});
});

describe('Formulare aus der Seitenleiste', () => {
	const erlaubt = (kopf: Record<string, string>, { vertraut = true, basis = '/api/hassio_ingress/abc123' } = {}) => {
		const url = new URL('https://pleje.example.net/x');
		const headers = { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-host': 'haus.example.com', 'x-forwarded-proto': 'https', ...kopf };
		return csrf_erlaubt(new Request(url, { method: 'POST', headers, body: 'a=1' }), url, vertraut, basis);
	};
	it('gehen auch, bevor das Skript da ist: Wegen Home Assistant nennt der Browser dann keine Herkunft', () => {
		expect([erlaubt({ origin: 'null' }), erlaubt({ origin: 'null', 'sec-fetch-site': 'same-origin' })]).toEqual([true, true]);
		// Von einer fremden Seite, nicht über den Supervisor oder ohne Sitzungspfad gilt das nicht.
		expect([erlaubt({ origin: 'null', 'sec-fetch-site': 'cross-site' }), erlaubt({ origin: 'null' }, { vertraut: false }), erlaubt({ origin: 'null' }, { basis: '' })]).toEqual([false, false, false]);
	});
	it('kommen von keiner fremden Seite, auch nicht über einen Verweis mit `ping`', () => {
		const fremd = { origin: 'https://boese.example' };
		for (const art of ['application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', 'text/plain', 'text/ping', 'Text/Ping; charset=utf-8']) expect(erlaubt({ ...fremd, 'content-type': art }), art).toBe(false);
	});
	it('gehen auch hinter einem Proxy, der den Namen ohne Port weiterreicht', () => {
		expect(erlaubt({ origin: 'https://haus.example.com:8443' })).toBe(true);
		expect(erlaubt({ origin: 'https://[fd00::1]:8443', 'x-forwarded-host': '[fd00::1]' })).toBe(true);
		expect(erlaubt({ origin: 'https://haus.example.com', 'x-forwarded-host': 'haus.example.com:8123' })).toBe(true);
		const fremd: Record<string, string>[] = [
			{ origin: 'https://boese.example:8443' },
			{ origin: 'https://haus.example.com.boese.example' },
			{ origin: 'http://haus.example.com:8443' },
			// Dieselbe Maschine, ein anderer Dienst. Sagt der Browser das, gilt es.
			{ origin: 'https://haus.example.com:9000', 'sec-fetch-site': 'same-site' }
		];
		expect(fremd.map((kopf) => erlaubt(kopf))).toEqual(fremd.map(() => false));
	});
	it('gehen auch hinter einem Proxy, der nur den inneren Namen nennt, wenn der Browser sagt, dass es dieselbe Seite ist', () => {
		const innen = { origin: 'https://haus.example.com', 'x-forwarded-host': 'homeassistant:8123' };
		expect(erlaubt({ ...innen, 'sec-fetch-site': 'same-origin' })).toBe(true);
		expect([erlaubt(innen), erlaubt({ ...innen, 'sec-fetch-site': 'cross-site' }), erlaubt({ ...innen, 'sec-fetch-site': 'same-origin' }, { vertraut: false })]).toEqual([false, false, false]);
	});
});

describe('Kopfzeilen und Einlass hinter Ingress', () => {
	it('jede Antwort trägt den Schutz und bleibt im selben Rahmen', async () => {
		const r = await rufen('GET', '/faellig', { ip: SUPERVISOR, kopf: kopf() });
		expect(r.status).toBe(200);
		expect([r.kopf.get('x-frame-options'), r.kopf.get('content-security-policy')]).toEqual(['SAMEORIGIN', "frame-ancestors 'self'"]);
		const d = await rufen('GET', '/faellig', { ip: SUPERVISOR, kopf: kopf(), daten: { type: 'redirect', location: '/anmelden' } });
		expect([d.daten.location, d.kopf.get('x-frame-options')]).toEqual([`${BASIS}/anmelden`, 'SAMEORIGIN']);
		const c = await antwort_fuer_ingress(new Response(null, { status: 303, headers: { location: '/x', 'set-cookie': 'a=1; Path=/', 'x-frame-options': 'SAMEORIGIN' } }), BASIS, false);
		expect([c.headers.get('location'), c.headers.getSetCookie(), c.headers.get('x-frame-options')]).toEqual([`${BASIS}/x`, [`a=1; Path=${BASIS}/`], 'SAMEORIGIN']);
	});
	it('lässt das Cookie auch ohne HTTPS vor Home Assistant durch, wenn ORIGIN mit https beginnt', async () => {
		const cookie = async (proto: string | null) => {
			const antwort = new Response(null, { status: 303, headers: { location: '/faellig', 'set-cookie': 'pleje_sitzung=abc; Path=/; HttpOnly; Secure; SameSite=Lax' } });
			return (await antwort_fuer_ingress(antwort, BASIS, false, browser_ueber_https(new Headers(proto ? { 'x-forwarded-proto': proto } : {})))).headers.get('set-cookie');
		};
		// Ein Browser wirft ein Secure-Cookie weg, das über http kommt. Dann führte jede Anmeldung zurück zur Anmeldung.
		const ohne = `pleje_sitzung=abc; Path=${BASIS}/; HttpOnly; SameSite=Lax`;
		expect([await cookie('http'), await cookie(null), await cookie('https')]).toEqual([ohne, ohne, ohne.replace('HttpOnly;', 'HttpOnly; Secure;')]);
		const r = await rufen('GET', '/faellig', { ip: SUPERVISOR, kopf: kopf({ 'x-forwarded-proto': 'http' }), seite: { 'set-cookie': 'a=1; Path=/; Secure' } });
		expect(r.kopf.get('set-cookie')).toBe(`a=1; Path=${BASIS}/`);
	});
	it('von einer anderen Adresse gelten die Köpfe nicht', async () => {
		for (const ip of ['172.30.32.3', '127.0.0.1', '::ffff:10.0.0.1']) {
			const r = await rufen('GET', '/faellig', { ip, kopf: kopf() });
			expect([ip, r.status, r.kopf.get('location')]).toEqual([ip, 303, '/anmelden?weiter=%2Ffaellig']);
		}
		expect(await db.select().from(benutzer)).toEqual([]);
	});
	it('das erste Konto entsteht nur in Home Assistant, auch bei OIDC, danach geht es überall', async () => {
		konfig_setzen({ lokal: true, oidc: { issuer: 'https://sso.example.net', client_id: 'p', name: 'SSO', anmeldung: 'alle', gruppen: [], emails: [] } });
		const ben = { sub: 's1', benutzername: 'ben', anzeigename: 'Ben', email: null, email_bestaetigt: true, gruppen: [], bild_url: null };
		await expect(erstes_konto_anlegen({ anzeigename: 'X', benutzername: 'xx', passwort: 'x'.repeat(12) })).rejects.toThrow('in Home Assistant');
		await expect(oidc_zulassen(ben)).rejects.toMatchObject({ grund: 'zuerst_in_ha' });
		expect((await rufen('GET', '/faellig', { ip: SUPERVISOR, kopf: kopf() })).status).toBe(200);
		expect(await oidc_zulassen(ben)).toMatchObject({ benutzername: 'ben' });
		// Die zweite Person aus Home Assistant bleibt draußen, solange niemand sie einlädt.
		expect((await rufen('GET', '/faellig', { ip: SUPERVISOR, kopf: kopf({ 'x-remote-user-id': 'ha-2' }) })).status).toBe(303);
	});
	it('fünf erste Aufrufe zugleich ergeben ein Konto', async () => {
		await Promise.all(Array.from({ length: 5 }, (_, i) => rufen('GET', '/faellig', { ip: SUPERVISOR, kopf: kopf({ 'x-remote-user-id': `ha-${i}` }) })));
		expect(await db.select().from(benutzer)).toHaveLength(1);
	});
	it('ein seltsamer Pfad im Kopf wird nicht übernommen', async () => {
		for (const p of ['//boese.example', 'https://boese.example', '/a/../b', '/a"b', '/a b', '\\\\x']) {
			const r = await rufen('GET', '/faellig', { ip: SUPERVISOR, kopf: kopf({ 'x-ingress-path': p, 'x-remote-user-id': '' }) });
			expect([p, r.kopf.get('location')]).toEqual([p, '/anmelden?weiter=%2Ffaellig']);
		}
	});
});

describe('Push-Anmeldung', () => {
	const senden = async (weg: typeof push_anmelden | typeof push_abmelden, koerper: unknown) => {
		const [b] = await db.select().from(benutzer);
		try {
			return (await weg({ request: new Request('http://pleje.test/', { method: 'POST', body: JSON.stringify(koerper) }), locals: { benutzer: b } } as never)).status;
		} catch (x) {
			return (x as { status?: number }).status ?? 500;
		}
	};
	it('Schlüssel oder Endpunkt, die kein Text sind, lassen den Weg nicht scheitern', async () => {
		await db.insert(benutzer).values({ benutzername: 'anna', anzeigename: 'Anna' });
		const e = 'https://push.example.net/1';
		const status = [
			await senden(push_anmelden, { anmeldung: { endpoint: e, keys: { p256dh: 7, auth: 'a' } } }),
			await senden(push_anmelden, { anmeldung: { endpoint: e, keys: { p256dh: 'p', auth: { x: 1 } } } }),
			await senden(push_anmelden, { anmeldung: { endpoint: [e], keys: { p256dh: 'p', auth: 'a' } } }),
			await senden(push_abmelden, { endpunkt: { x: 1 } }),
			await senden(push_abmelden, { endpunkt: 7 })
		];
		expect(status.filter((x) => x >= 500)).toEqual([]);
	});
});

describe('Wer am anderen Ende sitzt', () => {
	const kopfzeile = () => '172.30.32.2';
	it('sagt der Socket. Hat er keine Adresse mehr, ist es niemand Vertrautes, auch wenn eine Kopfzeile das behauptet', () => {
		expect(peer_ip_lesen({ platform: { req: { socket: { remoteAddress: '192.0.2.7' } } }, getClientAddress: kopfzeile })).toBe('192.0.2.7');
		for (const req of [{ socket: { remoteAddress: undefined } }, { socket: undefined }, {}]) expect(peer_ip_lesen({ platform: { req }, getClientAddress: kopfzeile })).toBeNull();
	});
	it('ohne Socket, in der Entwicklung und in Tests, sagt es SvelteKit', () => expect(peer_ip_lesen({ getClientAddress: kopfzeile })).toBe('172.30.32.2'));
});
