/**
 * Was Pleje nach außen gibt, behält Wortlaut und gewöhnliche Leerzeichen, auch wenn es auf dem
 * Schirm anders steht (lib/umbruch.ts): Dort lesen Home Assistant, Vink und Skripte mit.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { vergessen } from '#lib/server/abruf';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { db } from '#lib/server/db';
import { zugang } from '#lib/server/db/schema';
import { zuhoeren } from '#lib/server/ereignisse';
import { aufgaben_mit_stand } from '#lib/server/pflege';
import { staende_nachziehen } from '#lib/server/staende';
import { pflege_alarme } from '#lib/server/vink';
import { faellige_melden, vergessen_alles } from '#lib/server/waechter';
import { wochentext } from '#lib/server/woche';
import { heute, plus } from '#lib/faellig';
import { aufgabe_neu, geraet_neu, leeren, rufen } from './hilfe';
import { HA, TOKEN, welt } from './falsche_welt';

const KAFFEE = 'sensor.kaffee_entkalken';
const ZYKLEN = 'sensor.spuelmaschine_zyklen';
let token = '';
let w: ReturnType<typeof welt>;

beforeEach(async () => {
	await leeren();
	vergessen_alles();
	vi.spyOn(console, 'log').mockImplementation(() => {});
	w = welt({ states: { [KAFFEE]: '34', [ZYKLEN]: '500' } });
	await db.insert(zugang).values({ dienst: 'ha', url: HA, schluessel: TOKEN });
	token = (await schluessel_anlegen({ name: 'Home Assistant' })).klartext;
	const g = await geraet_neu();
	await aufgabe_neu(g.id, { titel: 'Entkalken', art: 'zaehler', entity: KAFFEE, schwelle: 0, einheit: 'Getränke' });
	await aufgabe_neu(g.id, { titel: 'Sieb reinigen', art: 'laeufe', entity: ZYKLEN, schwelle: 60 });
	await aufgabe_neu(g.id, { titel: 'Filter tauschen', intervallWert: 2, startAm: plus(plus(heute(), -2, 'monate'), -6, 'tage'), wichtig: true });
	await aufgabe_neu(g.id, { titel: 'Luftdruck prüfen', intervallWert: 20, intervallEinheit: 'tage', startAm: heute() });
	await aufgabe_neu(g.id, { titel: 'Warten lassen', intervallWert: 1, intervallEinheit: 'jahre', startAm: heute() });
	await staende_nachziehen();
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const GESCHUETZT = '\u00a0';

it('an der Schnittstelle', async () => {
	const { aufgaben } = (await rufen('GET', '/api/v1/aufgaben', { token })).daten;
	const sagt = Object.fromEntries(aufgaben.map((a: { titel: string; text: string; rhythmus: string }) => [a.titel, [a.text, a.rhythmus]]));
	expect(sagt).toMatchObject({
		Entkalken: ['noch 34 Getränke', 'Zähler aus HA'],
		'Sieb reinigen': ['noch 60 Läufe', 'alle 60 Läufe'],
		'Luftdruck prüfen': ['in 20 Tagen', 'alle 20 Tage']
	});
	expect(sagt['Filter tauschen']).toEqual([expect.stringMatching(/^seit \d Tagen$/), 'alle 2 Monate']);
	expect(sagt['Warten lassen'][0]).toMatch(/^\d+\. \p{L}+ \d{4}$/u);
	for (const pfad of ['heute', 'geraete', `kalender?von=${heute()}&bis=${plus(heute(), 60, 'tage')}`]) expect(JSON.stringify((await rufen('GET', `/api/v1/${pfad}`, { token })).daten), pfad).not.toContain(GESCHUETZT);
});

it('im Kalender', async () => {
	const { eintraege } = (await rufen('GET', `/api/v1/kalender?von=${heute()}&bis=${plus(heute(), 30, 'tage')}`, { token })).daten;
	expect(eintraege.find((e: { titel: string }) => e.titel === 'Luftdruck prüfen').beschreibung).toBe('alle 20 Tage');
});

it('im Ereignis „wird fällig“', async () => {
	await faellige_melden();
	const texte: unknown[] = [];
	const weg = zuhoeren((e) => e.art === 'aufgabe_faellig' && texte.push(e.daten.text));
	w.states[ZYKLEN] = '555';
	vergessen('ha:');
	await staende_nachziehen();
	await faellige_melden();
	weg();
	expect(texte).toEqual(['noch 5 Läufe']);
});

it('im Alarm an Vink und in der Wochenmitteilung', async () => {
	const aufgaben = await aufgaben_mit_stand();
	expect(pflege_alarme(aufgaben, null)[0].annotations.description).toMatch(/^Filter tauschen \(Lüftung\), seit \d Tagen\. In Pleje erledigen oder verschieben\.$/);
	const knapp = [{ name: 'Kaffee', bestand: 38, einheit: 'Tassen', knapp: true, auf_der_liste: null }];
	expect(wochentext([], { ok: false, styr: false, liste: [], zettel: [] }, knapp)?.text).toBe('Geht zur Neige: Kaffee (noch 38 Tassen).');
});
