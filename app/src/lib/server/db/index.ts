import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { DATABASE_URL, DB_VERBINDUNGEN } from '$app/env/private';
import * as schema from './schema';

/**
 * Die Verbindung entsteht beim ersten Zugriff, nicht beim Import.
 * Sonst braeuchte schon `npm run build` eine laufende Datenbank.
 * Dass DATABASE_URL gesetzt ist, prueft src/env.ts beim Start.
 */
let client: ReturnType<typeof postgres> | undefined;
let instanz: PostgresJsDatabase<typeof schema> | undefined;

function verbinden(): PostgresJsDatabase<typeof schema> {
	if (instanz) return instanz;
	client = postgres(DATABASE_URL, { max: DB_VERBINDUNGEN });
	instanz = drizzle(client, { schema });
	return instanz;
}

/** Beim Beenden: Offene Verbindungen hielten den Server sonst am Leben. */
export async function db_schliessen(): Promise<void> {
	const aktiv = client;
	client = instanz = undefined;
	await aktiv?.end({ timeout: 2 });
}

export const db = new Proxy({} as PostgresJsDatabase<typeof schema>, {
	get: (_, eigenschaft) => Reflect.get(verbinden(), eigenschaft)
});

export { schema };
