/**
 * Ersetzt die Datenbank durch PGlite im Speicher: dieselben Migrationen wie
 * im Betrieb, je Testdatei eine frische Datenbank. Angelegt wird sie erst,
 * wenn ein Test sie anfasst.
 */
import { vi } from 'vitest';

vi.mock('../src/lib/server/db/index.ts', async () => {
	const { PGlite } = await import('@electric-sql/pglite');
	const { drizzle } = await import('drizzle-orm/pglite');
	const { migrate } = await import('drizzle-orm/pglite/migrator');
	const schema = await import('../src/lib/server/db/schema');
	const db = drizzle(new PGlite(), { schema });
	await migrate(db, { migrationsFolder: './drizzle' });
	return { db, schema, db_schliessen: vi.fn(async () => {}) };
});
