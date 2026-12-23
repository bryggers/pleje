/** Tägliches und Wöchentliches von der Eingabe bis zu dem, was Home Assistant für seine Mitteilungen holt. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
vi.mock('$app/env/private', async (original) => ({ ...(await original<object>()), UEBERBLICK_SCHLUESSEL: 'probe' }));

import { db } from '#lib/server/db';
import { aufgabe } from '#lib/server/db/schema';
import { aufgabe_sichern_aktion } from '#lib/server/bearbeiten';
import { aufgaben_mit_stand, erledigen } from '#lib/server/pflege';
import { heute, plus } from '#lib/faellig';
import { aufgabe_neu, geraet_neu, leeren, rufen } from './hilfe';

beforeEach(leeren);

async function sichern(felder: Record<string, string>) {
	const body = new FormData();
	for (const [n, w] of Object.entries(felder)) body.set(n, w);
	return aufgabe_sichern_aktion({ request: new Request('http://pleje.test/', { method: 'POST', body }) } as never);
}
const ueberblick = async () => (await rufen('GET', '/ha/ueberblick', { token: 'probe' })).daten;

describe('Wochentag', () => {
	it('wird gesichert, gelesen und mit einer anderen Einheit wieder leer', async () => {
		const g = await geraet_neu('Aquarium', 'Büro');
		const felder = { geraet: String(g.id), titel: 'Reinigen', art: 'intervall', wert: '1', einheit: 'wochen', wochentag: '6' };
		expect(await sichern(felder)).toEqual({ ok: true });
		const [a] = await aufgaben_mit_stand();
		expect(a).toMatchObject({ felder: { wochentag: 6 }, faellig: { rhythmus: 'samstags' } });
		expect(new Date(`${a.faellig.faellig_am}T00:00:00Z`).getUTCDay()).toBe(6);

		expect(await sichern({ ...felder, id: String(a.id), einheit: 'monate' })).toEqual({ ok: true });
		expect((await db.select({ w: aufgabe.wochentag }).from(aufgabe).where(eq(aufgabe.id, a.id)))[0].w).toBeNull();
	});
});

describe('/ha/ueberblick', () => {
	it('nur mit Schlüssel', async () => {
		expect((await rufen('GET', '/ha/ueberblick')).status).toBe(401);
		expect((await rufen('GET', '/ha/ueberblick', { token: 'falsch' })).status).toBe(401);
	});
	it('abends steht da, was noch offen ist, und nach dem Abhaken nicht mehr', async () => {
		const g = await geraet_neu('Blumen', 'Wohnzimmer');
		const gestern = new Date(Date.now() - 86400e3);
		const a = await aufgabe_neu(g.id, { titel: 'Blumen gießen', intervallWert: 1, intervallEinheit: 'tage', angelegtAm: gestern });
		const b = await aufgabe_neu(g.id, { titel: 'Düngen', intervallWert: 1, intervallEinheit: 'wochen', startAm: plus(heute(), -7, 'tage') });
		await aufgabe_neu(g.id, { titel: 'Umtopfen', intervallWert: 1, intervallEinheit: 'monate', startAm: plus(heute(), -60, 'tage') });
		expect(await ueberblick()).toEqual({
			morgen: 'Heute dran: Düngen (Blumen)',
			abend: [
				{ id: a.id, titel: 'Blumen gießen' },
				{ id: b.id, titel: 'Düngen (Blumen)' }
			]
		});
		for (const x of [a, b]) await erledigen({ aufgabe_id: x.id, am: heute(), notiz: null, kosten_cent: null, benutzer_id: null, ueber: 'Home Assistant' });
		expect(await ueberblick()).toEqual({ morgen: 'keine', abend: [] });
	});
});
