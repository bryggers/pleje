/**
 * Der Kontakt für den Push-Dienst (lib/server/push.ts). `web-push` prüft hier wirklich, nur verschickt wird nichts:
 * Mit einem Kontakt, den es nicht nimmt, scheiterte jede Mitteilung.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { schluessel, umgebung, setVapidDetails, sendNotification } = vi.hoisted(() => {
	const schluessel = { VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '', VAPID_SUBJECT: '' };
	return {
		schluessel,
		umgebung: async (echt: <T>() => Promise<T>) => ({
			...(await echt<object>()),
			get VAPID_PUBLIC_KEY() {
				return schluessel.VAPID_PUBLIC_KEY;
			},
			get VAPID_PRIVATE_KEY() {
				return schluessel.VAPID_PRIVATE_KEY;
			},
			get VAPID_SUBJECT() {
				return schluessel.VAPID_SUBJECT;
			}
		}),
		setVapidDetails: vi.fn(),
		sendNotification: vi.fn(async () => ({ statusCode: 201 }))
	};
});
vi.mock('$app/env/private', umgebung);
vi.mock('$app/env/public', umgebung);
vi.mock('web-push', async (echt) => {
	const w = await echt<typeof import('web-push')>();
	setVapidDetails.mockImplementation(w.setVapidDetails);
	return { ...w, setVapidDetails, sendNotification };
});

import { db } from '#lib/server/db';
import { benutzer, pushAnmeldung } from '#lib/server/db/schema';
import { leeren } from './hilfe';

const PROJEKT = 'https://github.com/bryggers/pleje';
let gemeldet: string[] = [];

beforeEach(async () => {
	await leeren();
	const { generateVAPIDKeys } = await vi.importActual<{ generateVAPIDKeys: () => { publicKey: string; privateKey: string } }>('web-push');
	const paar = generateVAPIDKeys();
	Object.assign(schluessel, { VAPID_PUBLIC_KEY: paar.publicKey, VAPID_PRIVATE_KEY: paar.privateKey, VAPID_SUBJECT: '' });
	const [{ id }] = await db.insert(benutzer).values({ benutzername: 'anna', anzeigename: 'Anna' }).returning({ id: benutzer.id });
	await db.insert(pushAnmeldung).values({ benutzerId: id, endpunkt: 'iphone', p256dh: 'p', auth: 'a' });
	gemeldet = [];
	for (const wie of ['warn', 'error'] as const) vi.spyOn(console, wie).mockImplementation((...t) => void gemeldet.push(t.join(' ')));
	vi.stubEnv('ORIGIN', undefined);
	setVapidDetails.mockClear();
	sendNotification.mockClear();
	// Pleje merkt sich, dass es eingerichtet ist. Jeder Test beginnt wie nach einem Neustart.
	vi.resetModules();
});
afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

/** Zwei Mitteilungen nach einem Start mit diesem Kontakt: was ankam und welcher Kontakt dabei galt. */
async function mit(kontakt: string) {
	schluessel.VAPID_SUBJECT = kontakt;
	const { push_bereit, verschicken } = await import('#lib/server/push');
	const kamen = [await verschicken('woche', { titel: 'Diese Woche' }), await verschicken('woche', { titel: 'Diese Woche' })].map((r) => r.zugestellt);
	return { bereit: push_bereit(), kamen, kontakt: setVapidDetails.mock.calls.at(-1)?.[0] };
}

it.each(['mailto:anna@example.net', 'https://pleje.example.net'])('%s bleibt, wie es ist', async (kontakt) => {
	expect(await mit(kontakt)).toEqual({ bereit: true, kamen: [1, 1], kontakt });
	expect(gemeldet).toEqual([]);
});

it('eine reine E-Mail-Adresse bekommt mailto: davor', async () => {
	expect(await mit('anna@example.net')).toEqual({ bereit: true, kamen: [1, 1], kontakt: 'mailto:anna@example.net' });
	expect(gemeldet).toEqual([]);
});

it.each(['Anna', 'pleje.example.net', 'http://pleje.example.net', 'https://localhost', 'anna@localhost', 'mailto:', 'mailto:Anna <anna@example.net>'])(
	'statt „%s“ gilt die Vorgabe, und das steht einmal im Log',
	async (kontakt) => {
		expect(await mit(kontakt)).toEqual({ bereit: true, kamen: [1, 1], kontakt: PROJEKT });
		expect(gemeldet).toEqual([expect.stringContaining('VAPID_SUBJECT')]);
		expect(gemeldet[0]).toContain(PROJEKT);
	}
);

it('die eigene Adresse geht nie an den Push-Dienst: Apple lehnt Namen ab, die es nur zu Hause gibt', async () => {
	vi.stubEnv('ORIGIN', 'https://nas.local:3100');
	expect((await mit('Anna')).kontakt).toBe(PROJEKT);
	const start = readFileSync(new URL('../start.sh', import.meta.url), 'utf8');
	expect(start).toContain(`export VAPID_SUBJECT=${PROJEKT}\n`);
	expect(start).not.toMatch(/VAPID_SUBJECT=\S*ORIGIN/);
});

it('mit unbrauchbaren Schlüsseln gibt es keine Mitteilungen, aber auch keinen Fehler bei jedem Versuch', async () => {
	schluessel.VAPID_PRIVATE_KEY = 'kaputt';
	expect(await mit('mailto:anna@example.net')).toMatchObject({ bereit: false, kamen: [0, 0] });
	expect(gemeldet).toEqual([expect.stringContaining('VAPID')]);
	expect(sendNotification).not.toHaveBeenCalled();
});
