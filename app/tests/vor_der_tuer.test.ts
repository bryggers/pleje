/**
 * Wer nicht hineinkommt, erfährt, woran es liegt: Pleje steht unter einer anderen Adresse als eingestellt
 * (AdressHinweis.svelte), oder das Konto aus Home Assistant hat hier keinen Zugang. Und wer sich in der
 * Seitenleiste mit einem Konto von Pleje angemeldet hat, kommt auch wieder heraus.
 */
import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const umgebung = vi.hoisted(() => ({ slug: undefined as string | undefined }));
vi.mock('$app/env/private', async (echt) => ({
	...(await echt<object>()),
	get HA_APP_SLUG() {
		return umgebung.slug;
	}
}));

import { adresse_eintragen, KEIN_LINK, kein_zugang } from '#lib/ha_app';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { benutzer } from '#lib/server/db/schema';
import { direkte_origin_setzen, einladungs_adresse_bauen, formular_ablehnen, ingress_konfig_setzen } from '#lib/server/ingress';
import { person_entfernen } from '#lib/server/personen';
import { load as anmelden_laden } from '../src/routes/anmelden/+page.server';
import { GET as oidc_beginnen } from '../src/routes/anmelden/oidc/+server';
import { load as einstellungen_laden } from '../src/routes/einstellungen/+page.server';
import { leeren, rufen } from './hilfe';

const BASIS = '/api/hassio_ingress/abc123';
const SUPERVISOR = '172.30.32.2';
const OIDC = { OIDC_ISSUER: 'https://sso.example.net', OIDC_CLIENT_ID: 'pleje' };
const kopf = (id: string) => ({ 'x-ingress-path': BASIS, 'x-remote-user-id': id, 'x-remote-user-name': id, 'x-remote-user-display-name': id });

beforeEach(async () => {
	await leeren();
	konfig_setzen(konfig_bilden({}));
	vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
	umgebung.slug = undefined;
	konfig_setzen(undefined);
	ingress_konfig_setzen(undefined);
	direkte_origin_setzen(undefined);
	vi.restoreAllMocks();
});
const in_ha = (anmeldung: 'eingeladen' | 'alle') => ingress_konfig_setzen({ aktiv: true, vertraut: [SUPERVISOR], anmeldung });

const quelle = (datei: string) => readFileSync(`src/${datei}`, 'utf8');

describe('Falsche Adresse', () => {
	const vorlage = readFileSync('src/app.html', 'utf8');
	/** Was die Seite dem Browser über die Adresse sagt. */
	const auf_der_seite = async (o: Parameters<typeof rufen>[2] = {}) => {
		const html = await (await rufen('GET', '/anmelden', { ...o, html: vorlage })).antwort.text();
		expect(html).not.toContain('%pleje.');
		return [/ data-adresse="([^"]*)"/.exec(html)?.[1], / data-ha-app="([^"]*)"/.exec(html)?.[1]];
	};

	it('jede Seite nennt die Adresse, die Pleje kennt', async () => {
		expect(await auf_der_seite()).toEqual(['http://pleje.test', '']);
	});
	it('steht vor der Anmeldung auf jeder Seite und dort, wo ein abgelehntes Formular landet', () => {
		expect(quelle('lib/components/Anmeldeseite.svelte')).toContain('<AdressHinweis />');
		for (const seite of ['einrichten', 'anmelden', 'einladung/[token]', 'passwort/[token]']) expect(quelle(`routes/${seite}/+page.svelte`), seite).toContain('<Anmeldeseite');
		expect(quelle('routes/+error.svelte')).toContain('{#if abgelehnt}<AdressHinweis />{/if}');
	});
	it('was in der Kopfzeile Host steht, bricht nicht aus dem Attribut aus', async () => {
		const html = await (await rufen('GET', 'http://a"b$&c/anmelden', { html: vorlage })).antwort.text();
		expect(html).toContain('<html lang="de" data-adresse="http://a%22b$%26c" data-ha-app="">');
	});
	it('in der Seitenleiste nicht: Dort gilt die von Home Assistant', async () => {
		in_ha('alle');
		umgebung.slug = '58ade7f9_pleje';
		expect((await auf_der_seite({ ip: SUPERVISOR, kopf: kopf('anna') }))[0]).toBe('');
		// Am offenen Port daneben schon.
		expect((await auf_der_seite())[0]).toBe('http://pleje.test');
	});
	it('auch nicht, wenn man sich nur in der Seitenleiste anmelden kann: Die richtige Adresse hülfe nicht', async () => {
		in_ha('alle');
		konfig_setzen({ lokal: false, oidc: null });
		expect((await auf_der_seite())[0]).toBe('');
	});
	it('die App in Home Assistant sagt dazu, ob dort schon eine eingetragen ist', async () => {
		umgebung.slug = '58ade7f9_pleje';
		direkte_origin_setzen(null);
		expect(await auf_der_seite()).toEqual(['http://pleje.test', 'leer']);
		direkte_origin_setzen('https://pleje.example.net');
		expect(await auf_der_seite()).toEqual(['http://pleje.test', 'eingestellt']);
	});
	it('und schickt dorthin, wo man sie einträgt', () => {
		expect(adresse_eintragen('https://neu.example.net', 'https://pleje.example.net')).toBe(
			'Pleje ist auf https://pleje.example.net eingestellt, du hast https://neu.example.net geöffnet. Unter dieser Adresse klappt das Anmelden nicht. Trag https://neu.example.net in Home Assistant in den Einstellungen der App Pleje unter „Öffentliche Adresse (ORIGIN, optional)“ ein und starte die App neu.'
		);
		expect(adresse_eintragen('http://192.168.1.20:3100', null)).toBe(
			'Unter http://192.168.1.20:3100 klappt das Anmelden noch nicht. Trag diese Adresse in Home Assistant in den Einstellungen der App Pleje unter „Öffentliche Adresse (ORIGIN, optional)“ ein und starte die App neu. Das Feld erscheint dort erst mit „Nicht verwendete optionale Konfigurationsoptionen einblenden“.'
		);
		// Auf HTTPS eingestellt und ohne geöffnet: Wer dann umstellt, macht ohne HTTPS weiter.
		expect(quelle('lib/components/AdressHinweis.svelte')).toMatch(/falsch\.ha_app !== 'leer' && dort_oeffnen\(falsch\.erwartet, falsch\.hier\)[^]*Öffne stattdessen <a href=\{falsch\.erwartet\}>/);
	});
});

describe('Ohne Anmeldung', () => {
	it.each(['/anmelden', '/einrichten', '/passwort/abc', '/api/v1/anklopfen'])('nimmt %s nur kurze Anfragen an', async (weg) => {
		const status = async (laenge: number) => (await rufen('POST', weg, { body: { name: 'x'.repeat(laenge) } })).status;
		expect(await status(200)).not.toBe(413);
		expect(await status(200_000)).toBe(413);
	});
	it('wer aus Home Assistant kommt, ist angemeldet und darf mehr schicken', async () => {
		in_ha('alle');
		expect((await rufen('POST', '/geraete', { ip: SUPERVISOR, kopf: kopf('anna'), body: { name: 'x'.repeat(200_000) } })).status).toBe(200);
	});
});

describe('Ein abgelehntes Formular', () => {
	const antwort = (kopf: Record<string, string> = {}, pfad = '/faellig', basis = '') =>
		formular_ablehnen(new Request(`http://nas.local:3100${pfad}`, { method: 'POST', headers: { origin: 'http://nas.local:3100', ...kopf } }), pfad, basis);
	/** Was die Seite daraus liest (SvelteKit, `deserialize`). */
	const satz = async (r: Response) => {
		const d = await r.json();
		return d.type === 'failure' ? [d.status, JSON.parse(d.data)[JSON.parse(d.data)[0].fehler], d.fehler === JSON.parse(d.data)[1]] : d;
	};
	const OEFFNEN = 'Unter dieser Adresse nimmt Pleje nichts an. Öffne https://pleje.example.net.';

	it('sagt, unter welcher Adresse es weitergeht: Nach einem Umzug ist man unter der alten noch angemeldet', async () => {
		direkte_origin_setzen('https://pleje.example.net');
		expect(await satz(antwort())).toEqual([403, OEFFNEN, true]);
		// Bevor das Skript da ist, schickt der Browser selbst.
		const roh = antwort({ accept: 'text/html,application/xhtml+xml' });
		expect([roh.status, roh.headers.get('content-type'), await roh.text()]).toEqual([403, 'text/plain; charset=utf-8', OEFFNEN]);
		// Vor der Anmeldung steht auf der Seite schon, was fehlt (AdressHinweis.svelte).
		for (const pfad of ['/einrichten', '/anmelden', '/einladung/abc', '/passwort/abc']) expect(await satz(antwort({}, pfad))).toEqual([403, 'Unter dieser Adresse nimmt Pleje nichts an.', true]);
	});
	it('kommt so auch aus dem Einlass', async () => {
		direkte_origin_setzen('https://pleje.example.net');
		const r = await rufen('POST', '/faellig?/erledigen', { kopf: { origin: 'http://nas.local:3100', 'content-type': 'application/x-www-form-urlencoded' } });
		expect([r.status, r.daten.fehler]).toEqual([403, OEFFNEN]);
	});
	it('sagt es nicht, wenn es daran nicht liegt', async () => {
		direkte_origin_setzen('https://pleje.example.net');
		const fremd = { fehler: 'Diese Anfrage kommt von einer fremden Seite.' };
		const anders: Record<string, string>[] = [{ origin: 'null' }, { origin: 'https://boese.example', 'sec-fetch-site': 'cross-site' }, { origin: 'https://pleje.example.net' }];
		for (const kopf of anders) expect(await satz(antwort(kopf)), JSON.stringify(kopf)).toEqual(fremd);
		// In der Seitenleiste gehört die Adresse zu Home Assistant.
		expect(await satz(antwort({}, '/faellig', BASIS))).toEqual(fremd);
	});
	it('schickt niemanden ins Leere: ohne eigene Adresse oder mit localhost aus der Vorlage gehört diese hier eingetragen', async () => {
		for (const eigene of [null, 'http://localhost:3100']) {
			direkte_origin_setzen(eigene);
			expect(await satz(antwort())).toEqual([403, 'Unter dieser Adresse nimmt Pleje nichts an. Trag sie auf dem Server als ORIGIN ein.', true]);
		}
		// Am Server selbst führt localhost ans Ziel.
		expect((await satz(antwort({ origin: 'http://127.0.0.1:3100' })))[1]).toBe('Unter dieser Adresse nimmt Pleje nichts an. Öffne http://localhost:3100.');
		umgebung.slug = '58ade7f9_pleje';
		expect((await satz(antwort()))[1]).toBe('Unter dieser Adresse nimmt Pleje nichts an. Trag sie in Home Assistant in den Einstellungen der App Pleje unter „Öffentliche Adresse (ORIGIN, optional)“ ein und starte die App neu.');
	});
});

describe('Kein Zugang in der Seitenleiste', () => {
	const laden = async (o: { ha?: string; proto?: string; https?: boolean } = {}) =>
		(async () => anmelden_laden({ url: new URL('https://pleje.example.net/anmelden'), locals: { ingressPfad: o.ha ? BASIS : '' }, request: new Request('https://pleje.example.net/anmelden', { headers: { ...(o.ha ? kopf(o.ha) : {}), ...(o.proto ? { 'x-forwarded-proto': o.proto } : {}), ...(o.https ? { 'sec-fetch-mode': 'navigate' } : {}) } }) } as never))().catch(
			(x: { location?: string }) => x.location
		);
	beforeEach(async () => {
		in_ha('eingeladen');
		// Anna war zuerst da, sonst ginge es ans Einrichten.
		await rufen('GET', '/faellig', { ip: SUPERVISOR, kopf: kopf('anna') });
	});

	it('dort geht es nicht zum Anbieter: Der Rückruf käme an einer Adresse an, an der die Cookies fehlen', async () => {
		konfig_setzen(konfig_bilden(OIDC));
		expect(await laden({ ha: 'ben' })).toMatchObject({ lokal: false, oidc: null, nurIngress: true, imIngress: true });
		konfig_setzen(konfig_bilden({ ...OIDC, LOKALE_KONTEN: true }));
		expect(await laden({ ha: 'ben' })).toMatchObject({ lokal: true, oidc: null, nurIngress: false, imIngress: true });
		// Auch nicht über einen Verweis, der noch von früher offen steht.
		await expect((async () => oidc_beginnen({ url: new URL('https://pleje.example.net/anmelden/oidc'), locals: { ingressPfad: BASIS }, cookies: {} } as never))()).rejects.toMatchObject({ location: '/anmelden' });
	});
	it('unter der eigenen Adresse bleibt alles, wie es war', async () => {
		konfig_setzen(konfig_bilden(OIDC));
		expect(await laden()).toBe('/anmelden/oidc');
		konfig_setzen(konfig_bilden({ ...OIDC, LOKALE_KONTEN: true }));
		expect(await laden()).toMatchObject({ lokal: true, oidc: { name: 'SSO', weg: '/anmelden/oidc' }, nurIngress: false, imIngress: false, entfernt: false });
	});
	it('wartet in der App auf einen Tipp, solange die Adresse nicht eingetragen ist: Sonst läse niemand, dass sie fehlt', async () => {
		umgebung.slug = '58ade7f9_pleje';
		direkte_origin_setzen(null);
		konfig_setzen(konfig_bilden(OIDC));
		expect(await laden()).toMatchObject({ lokal: false, oidc: { name: 'SSO', weg: '/anmelden/oidc' }, nurIngress: false });
		// Sagt der Proxy davor, dass es https ist, stimmt die Adresse auch so.
		expect(await laden({ proto: 'https' })).toBe('/anmelden/oidc');
		// Sagt er nichts, verrät es der Browser: Diesen Kopf schickt er nur über https.
		expect(await laden({ https: true })).toBe('/anmelden/oidc');
		direkte_origin_setzen('https://pleje.example.net');
		expect(await laden()).toBe('/anmelden/oidc');
	});
	it('wer aus dem Haushalt entfernt wurde, dem hilft keine Einstellung', async () => {
		in_ha('alle');
		await rufen('GET', '/faellig', { ip: SUPERVISOR, kopf: kopf('ben') });
		const [anna] = await db.select().from(benutzer).where(eq(benutzer.haBenutzerId, 'anna'));
		const [ben] = await db.select().from(benutzer).where(eq(benutzer.haBenutzerId, 'ben'));
		await person_entfernen(ben.id, anna.id);
		expect((await rufen('GET', '/faellig', { ip: SUPERVISOR, kopf: kopf('ben') })).status).toBe(303);
		expect(await laden({ ha: 'ben' })).toMatchObject({ entfernt: true });
		expect(await laden({ ha: 'carla' })).toMatchObject({ entfernt: false });
	});

	const OPTION = '„Konten aus Home Assistant“ (ha_ingress_registration)';
	it('der Satz dazu nennt die Einstellung, wie sie in Home Assistant heißt', () => {
		const satz = `Dein Konto aus Home Assistant ist hier nicht freigeschaltet. Das geht in Home Assistant in den Einstellungen der App Pleje unter ${OPTION} mit „all“.`;
		expect(kein_zugang({ entfernt: false, lokal: false })).toEqual({ titel: 'Noch kein Zugang', text: satz });
		expect(kein_zugang({ entfernt: false, lokal: true }).text).toBe(`${satz} Oder melde dich mit einem Konto von Pleje an.`);
		expect(kein_zugang({ entfernt: true, lokal: false })).toEqual({ titel: 'Nicht mehr im Haushalt', text: 'Dieses Konto wurde aus Pleje entfernt. Wer noch dabei ist, kann dich unter Einstellungen › Personen zurückholen.' });
	});
	it('niemand soll um eine Einladung bitten, die hier nichts öffnet', () => {
		expect([true, false].flatMap((entfernt) => [true, false].map((lokal) => kein_zugang({ entfernt, lokal }).text)).join(' ')).not.toMatch(/Einladung/);
		expect(readFileSync('src/routes/anmelden/+page.svelte', 'utf8')).not.toMatch(/Einladung/);
	});
	it('wer hier jemanden einladen will, liest denselben Namen', () => {
		direkte_origin_setzen(null);
		expect(einladungs_adresse_bauen('t', 'https://ha.example.net', BASIS)).toEqual({ adresse: null, hinweis: KEIN_LINK });
		expect(KEIN_LINK).toContain(`${OPTION} auf „all“`);
	});
});

describe('Abmelden in der Seitenleiste', () => {
	const knopf = async (o: Parameters<typeof rufen>[2]) => {
		const { locals } = await rufen('GET', '/einstellungen', o);
		return ((await einstellungen_laden({ locals, url: new URL('https://pleje.example.net/einstellungen') } as never)) as { abmelden: boolean }).abmelden;
	};

	it('gibt es nur mit einer eigenen Sitzung, die von Home Assistant endet hier nicht', async () => {
		in_ha('alle');
		expect(await knopf({ ip: SUPERVISOR, kopf: kopf('ben') })).toBe(false);
		const [ben] = await db.select().from(benutzer);
		// Mit einem Passwort allein ist er noch nicht damit angemeldet, der Knopf täte nichts.
		await db.update(benutzer).set({ passwortHash: 'x' }).where(eq(benutzer.id, ben.id));
		expect(await knopf({ ip: SUPERVISOR, kopf: kopf('ben') })).toBe(false);
		const [anna] = await db.insert(benutzer).values({ benutzername: 'anna', anzeigename: 'Anna', passwortHash: 'x' }).returning();
		const { id } = await sitzung_anlegen(anna.id);
		expect(await knopf({ ip: SUPERVISOR, kopf: kopf('ben'), cookies: { pleje_sitzung: id } })).toBe(true);
		// Eine abgelaufene zählt nicht: Dann gilt schon wieder das Konto aus Home Assistant.
		expect(await knopf({ ip: SUPERVISOR, kopf: kopf('ben'), cookies: { pleje_sitzung: 'gibt es nicht' } })).toBe(false);
	});
	it('unter der eigenen Adresse steht er immer da', async () => {
		const [anna] = await db.insert(benutzer).values({ benutzername: 'anna', anzeigename: 'Anna' }).returning();
		expect(await knopf({ cookies: { pleje_sitzung: (await sitzung_anlegen(anna.id)).id } })).toBe(true);
	});
});
