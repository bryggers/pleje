/** Hinter Home Assistant (ingress.ts, hooks.server.ts): Namen, Kopfzeilen, das erste Konto. Dazu die Anmeldung für Mitteilungen. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '#lib/server/db';
import { benutzer } from '#lib/server/db/schema';
import { konfig_setzen } from '#lib/server/anmeldung_konfig';
import { erstes_konto_anlegen, oidc_zulassen } from '#lib/server/konten';
import { antwort_fuer_ingress, ha_benutzer_lesen, ingress_konfig_setzen } from '#lib/server/ingress';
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
