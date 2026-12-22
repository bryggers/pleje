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

/** Drizzle überspringt eine Migration, die älter ist als die letzte eingespielte. */
it('Zeitstempel steigen, und jede Datei steht im Verzeichnis', () => {
	for (let i = 1; i < entries.length; i++) expect(entries[i].when, entries[i].tag).toBeGreaterThan(entries[i - 1].when);
	expect(readdirSync('drizzle').filter((d) => d.endsWith('.sql')).map((d) => d.slice(0, -4)).sort()).toEqual(entries.map((e) => e.tag).sort());
});
