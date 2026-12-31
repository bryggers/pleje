/** Anklopfen (lib/server/klopfen.ts): die gemeinsamen Abläufe, und was es nur in Pleje gibt, weil hier zwei klopfen können. */
import { describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { vergessen } from '#lib/server/abruf';
import { klopfschluessel_loeschen, schluessel_liste, schluessel_widerrufen } from '#lib/server/api_schluessel';
import { db } from '#lib/server/db';
import { apiSchluessel, benutzer, zugang } from '#lib/server/db/schema';
import { direkte_origin_setzen } from '#lib/server/ingress';
import { ablehnen, erlauben, gaeste, kann_klopfen } from '#lib/server/klopfen';
import { styr } from '#lib/server/styr';
import { vink } from '#lib/server/vink';
import { leeren, rufen } from './hilfe';
import { klopf_tests, nebenan, seine } from './klopfen_gemeinsam';

const umgebung = vi.hoisted(() => ({ eigene: undefined as string | undefined }));
vi.mock('$app/env/private', async (echt) => ({
	...((await echt()) as object),
	get EIGENE_ADRESSE() {
		return umgebung.eigene;
	}
}));
const verschickt = vi.hoisted(() => vi.fn(async (_art: string, _m: { titel: string; text?: string }, _wem?: string) => ({ geraete: 1 })));
vi.mock('#lib/server/push', async (echt) => ({ ...((await echt()) as object), verschicken: verschickt }));

klopf_tests({
	er: 'vink',
	rufen,
	async anfang() {
		await leeren();
		vergessen('');
		verschickt.mockClear();
		return (await db.insert(benutzer).values({ benutzername: 'anna', anzeigename: 'Anna' }).returning())[0];
	},
	adressen(origin, eigene) {
		umgebung.eigene = eigene;
		direkte_origin_setzen(origin);
	},
	eintragen: (v) => vink.sichern(v),
	verbindung: async () => ((await db.select().from(zugang)).find((z) => z.dienst === 'vink' && z.url) as never) ?? null,
	schluessel: () => db.select().from(apiSchluessel).where(eq(apiSchluessel.fuer, 'vink')),
	altern: (ms) => db.update(apiSchluessel).set({ angelegtAm: new Date(Date.now() - ms) }),
	widerrufen: schluessel_widerrufen,
	beim_start: klopfschluessel_loeschen,
	liste: schluessel_liste,
	bereich: 'haushalt',
	zu: [['GET', '/api/v1/verbund'], ['GET', '/api/v1/heute'], ['GET', '/api/v1/material'], ['POST', '/api/v1/batterien/wechsel'], ['DELETE', '/api/v1/verbund/styr'], ['GET', '/api/v1/ereignisse'], ['GET', '/metrics']]
});

describe('Nur in Pleje', () => {
	const [PLEJE, STYR, VINK] = ['https://pleje.example.net', 'https://styr.example.net', 'https://vink.example.net'];
	const klopft = (app: 'styr' | 'vink', zahl: string, mehr: object = {}) => rufen('POST', '/api/v1/anklopfen', { body: { app, url: `https://${app}.example.net`, schluessel: seine(app).KLOPF, zahl, ...mehr } });
	it('erkennt die Vink-App auf demselben Home Assistant ohne freigegebenen Pleje-Port', async () => {
		direkte_origin_setzen(null);
		umgebung.eigene = 'http://58ade7f9-pleje:3000';
		const karte = async (von: string) => (await rufen('GET', `/api/v1/anklopfen?von=${encodeURIComponent(von)}`)).daten;
		expect(await karte('http://fd31855b-vink:3000')).toEqual({ app: 'pleje', nachbar: true });
		expect(await karte('http://58ade7f9-vink:3000')).toEqual({ app: 'pleje', nachbar: false });
	});
	it('Klopfen Styr und Vink, stehen beide da, eine Antwort gilt nur der einen, und jede hat ihre eigenen zehn Versuche', async () => {
		nebenan();
		const [anna] = await db.select().from(benutzer);
		await klopft('vink', '47');
		await klopft('styr', '12');
		const da = await gaeste();
		expect(da.map((g) => [g.app, g.zahl])).toEqual([['styr', '12'], ['vink', '47']]);
		await expect(erlauben('vink', da[0].nr, anna)).rejects.toThrow('klopft nicht mehr');
		await ablehnen('styr', da[0].nr);
		expect((await gaeste()).map((g) => g.app)).toEqual(['vink']);
		await erlauben('vink', da[1].nr, anna);
		expect((await db.select().from(zugang)).filter((z) => z.url).map((z) => z.dienst)).toEqual(['vink']);
		for (let i = 0; i < 9; i++) await klopft('styr', '12');
		expect([(await klopft('styr', '12')).status, (await klopft('vink', '47')).status]).toEqual([429, 200]);
	});
	it('Die Mitteilung geht an die Person, die drüben getippt hat, und heißt hier niemand so, an alle', async () => {
		nebenan();
		const [anna] = await db.select().from(benutzer);
		await klopft('vink', '47', { wer: 'ANNA' });
		await vi.waitFor(() => expect(verschickt).toHaveBeenCalledTimes(1));
		await klopft('vink', '48', { wer: 'niemand' });
		await vi.waitFor(() => expect(verschickt).toHaveBeenCalledTimes(2));
		expect(verschickt.mock.calls.map(([art, m, wem]) => [art, m.titel, m.text, wem])).toEqual([['alle', 'Vink möchte sich verbinden', 'Zahl 47. Antippen zum Erlauben.', anna.id], ['alle', 'Vink möchte sich verbinden', 'Zahl 48. Antippen zum Erlauben.', undefined]]);
	});
	it('Eine Seite hält nur eine Leitung offen, solange noch jemand klopfen könnte', async () => {
		expect(await kann_klopfen()).toBe(true);
		direkte_origin_setzen('http://192.168.1.5:3000');
		expect(await kann_klopfen()).toBe(false);
		direkte_origin_setzen(PLEJE);
		await vink.sichern({ url: VINK, schluessel: 'vink_x' });
		expect(await kann_klopfen()).toBe(true);
		await styr.sichern({ url: STYR, schluessel: 'styr_x' });
		expect(await kann_klopfen()).toBe(false);
		// Vink hat Pleje vergessen und klopft: Die Frage soll auch von selbst wieder gehen.
		nebenan();
		await klopft('vink', '47');
		expect(await kann_klopfen()).toBe(true);
		await ablehnen('vink', (await gaeste())[0].nr);
		expect(await kann_klopfen()).toBe(false);
	});
});
