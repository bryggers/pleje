/** Migration 0016 rechnet die Sitzungs-IDs in Hashes um: Wer angemeldet ist, bleibt es. */
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { sitzungs_hash } from '#lib/server/auth';

const { entries } = JSON.parse(readFileSync('drizzle/meta/_journal.json', 'utf8')) as { entries: { idx: number; when: number; tag: string }[] };
const einspielen = async (pg: PGlite, tag: string) => {
	for (const teil of readFileSync(`drizzle/${tag}.sql`, 'utf8').split('--> statement-breakpoint')) if (teil.trim()) await pg.exec(teil);
};

it('eine Sitzung von vorher gilt danach mit demselben Cookie', async () => {
	const pg = new PGlite();
	for (const e of entries.filter((e) => e.idx < 16)) await einspielen(pg, e.tag);
	const id = crypto.randomUUID() + crypto.randomUUID().replaceAll('-', '');
	const { rows } = await pg.query<{ id: string }>(`insert into benutzer (benutzername, anzeigename) values ('anna', 'Anna') returning id`);
	await pg.query(`insert into sitzung (id, benutzer_id, laeuft_ab_am, refresh_token) values ($1, $2, now() + interval '90 days', 'rt')`, [id, rows[0].id]);
	await einspielen(pg, entries[16].tag);
	expect((await pg.query(`select id, refresh_token from sitzung`)).rows).toEqual([{ id: sitzungs_hash(id), refresh_token: 'rt' }]);
});

it('0019: Material mit Zähler steht danach bei dem Gerät, bei dem es vorher auch stand', async () => {
	const pg = new PGlite();
	for (const e of entries.filter((e) => e.idx < 19)) await einspielen(pg, e.tag);
	await pg.exec(`insert into geraet (name, aktiv) values ('Alte Spülmaschine', false), ('Spülmaschine', true), ('Lüftung', true)`);
	await pg.exec(`insert into aufgabe (geraet_id, titel, art, entity) values (1, 'Sieb', 'laeufe', 'sensor.zyklen'), (2, 'Sieb', 'laeufe', 'sensor.zyklen'), (3, 'Filter', 'intervall', null)`);
	await pg.exec(`insert into material (name, entity) values ('Tabs', 'sensor.zyklen'), ('Pods', 'sensor.andere'), ('Filter', null)`);
	await einspielen(pg, entries[19].tag);
	expect((await pg.query(`select name, geraet_id, einheit from material order by id`)).rows).toEqual([
		{ name: 'Tabs', geraet_id: 2, einheit: null },
		{ name: 'Pods', geraet_id: null, einheit: null },
		{ name: 'Filter', geraet_id: null, einheit: null }
	]);
});

it('0023: Wer Battery Notes hatte, sieht weiter nur dessen Batterien, und der Saugroboter bekommt seine Art', async () => {
	for (const zuletzt of ['1 day', '200 days', null]) {
		const pg = new PGlite();
		for (const e of entries.filter((e) => e.idx < 23)) await einspielen(pg, e.tag);
		if (zuletzt) await pg.exec(`insert into batterie_stand (ha_geraet_id, name, stand, am, gesehen_am) values ('tuer', 'Haustür', 40, now(), now() - interval '${zuletzt}')`);
		await pg.exec(`insert into geraet (name, art) values ('Saugroboter', 'sonstiges'), ('Leiter', 'sonstiges'), ('Lüftung', 'luft')`);
		await einspielen(pg, entries[23].tag);
		expect((await pg.query(`select wert from einstellung where schluessel = 'batterien_alle'`)).rows, `zuletzt ${zuletzt}`).toEqual(zuletzt === '1 day' ? [{ wert: 'aus' }] : []);
		expect((await pg.query<{ art: string }>(`select art from geraet order by id`)).rows.map((g) => g.art)).toEqual(['saugroboter', 'sonstiges', 'luft']);
	}
});

/** Drizzle überspringt eine Migration, die älter ist als die letzte eingespielte. */
it('Zeitstempel steigen, und jede Datei steht im Verzeichnis', () => {
	for (let i = 1; i < entries.length; i++) expect(entries[i].when, entries[i].tag).toBeGreaterThan(entries[i - 1].when);
	expect(readdirSync('drizzle').filter((d) => d.endsWith('.sql')).map((d) => d.slice(0, -4)).sort()).toEqual(entries.map((e) => e.tag).sort());
});

it('0024 schützt vorhandene Home-Assistant-Zugänge und erhält die Rechte und andere API-Schlüssel', async () => {
	const pg = new PGlite();
	try {
		for (const e of entries.filter((e) => e.idx < 24)) await einspielen(pg, e.tag);
		await pg.exec(`insert into api_schluessel (name, hash, anfang, bereich) values
			('Home Assistant', 'a', 'a', 'haushalt'), ('Home Assistant (App)', 'b', 'b', 'lesen'), ('Extern', 'c', 'c', 'lesen')`);
		await einspielen(pg, entries[24].tag);
		const privat = { namen: false, kosten: false, notizen: false };
		expect((await pg.query('select bereich, ha_freigaben from api_schluessel order by hash')).rows).toEqual([
			{ bereich: 'haushalt', ha_freigaben: privat },
			{ bereich: 'lesen', ha_freigaben: privat },
			{ bereich: 'lesen', ha_freigaben: null }
		]);
	} finally {
		await pg.close();
	}
});
