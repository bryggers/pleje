import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { aufgabe, geraet, raum } from '#lib/server/db/schema';
import { vergessen } from '#lib/server/abruf';
import { handle } from '../src/hooks.server';

/** Leert alle Tabellen und den Zwischenspeicher. */
export async function leeren() {
	await db.execute(sql`truncate table benutzer, benutzer_bild, sitzung, einladung, passwort_link, haushalt, einstellung, api_schluessel, raum, geraet,
		material, aufgabe, aufgabe_foto, erledigt, sprung_verworfen, bestellung, batteriewechsel, batterie_stand, push_anmeldung, versand, zugang restart identity cascade`);
	vergessen('');
}

export async function geraet_neu(name = 'Lüftung', raum_name = 'Technik') {
	const [r] = await db.insert(raum).values({ name: raum_name }).returning();
	const [g] = await db.insert(geraet).values({ name, raumId: r.id, art: 'luft' }).returning();
	return g;
}

export async function aufgabe_neu(geraetId: number, werte: Partial<typeof aufgabe.$inferInsert> = {}) {
	const [a] = await db
		.insert(aufgabe)
		.values({ geraetId, titel: 'Filter tauschen', art: 'intervall', intervallWert: 6, intervallEinheit: 'monate', ...werte })
		.returning();
	return a;
}

type Modul = Record<string, unknown>;
/** Alle Wege für Programme, wie SvelteKit sie findet: `[id]` wird ein Parameter. */
const wege = Object.entries(import.meta.glob<Modul>('../src/routes/{api,ha,metrics}/**/+server.ts')).map(([datei, laden]) => {
	const namen: string[] = [];
	const muster = datei
		.replace('../src/routes', '')
		.replace('/+server.ts', '')
		.replace(/\[(\w+)\]/g, (_, n: string) => (namen.push(n), '([^/]+)'));
	return { muster: new RegExp(`^${muster}$`), namen, laden };
});

/** Ein Aufruf durch hooks.server.ts bis zum Handler, mit Schlüssel oder ohne. */
export async function rufen(
	method: string,
	pfad: string,
	/** `daten`: die Antwort von SvelteKit auf einen Seitenwechsel (`__data.json`). `seite`: Kopfzeilen, die eine Seite mitschickt. `html`: ihr Inhalt, bevor hooks.server.ts die Platzhalter ersetzt. */
	o: { token?: string; body?: unknown; kopf?: Record<string, string>; cookies?: Record<string, string>; ip?: string; daten?: object; seite?: Record<string, string>; html?: string } = {}
) {
	const url = new URL(pfad, 'http://pleje.test');
	const headers = new Headers(o.kopf);
	if (o.token) headers.set('authorization', `Bearer ${o.token}`);
	if (o.body !== undefined) headers.set('content-type', 'application/json');
	const request = new Request(url, { method, headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
	const jar = new Map(Object.entries(o.cookies ?? {}));
	const event = {
		request,
		url,
		locals: {} as App.Locals,
		params: {} as Record<string, string>,
		cookies: { get: (n: string) => jar.get(n), set: (n: string, w: string) => jar.set(n, w), delete: (n: string) => jar.delete(n) },
		getClientAddress: () => o.ip ?? '127.0.0.1',
		isDataRequest: o.daten !== undefined
	};
	const antwort = await (async () => handle({
		event: event as never,
		resolve: (async (e: typeof event, wie?: { transformPageChunk?: (x: { html: string }) => string }) => {
			for (const w of wege) {
				const m = e.url.pathname.match(w.muster);
				if (!m) continue;
				const f = (await w.laden())[method] as ((e: unknown) => Promise<Response>) | undefined;
				if (!f) return new Response(null, { status: 405 });
				e.params = Object.fromEntries(w.namen.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
				return f(e);
			}
			if (o.daten) return new Response(JSON.stringify(o.daten), { headers: { 'content-type': 'application/json' } });
			return new Response(o.html === undefined ? 'Seite' : (wie?.transformPageChunk?.({ html: o.html }) ?? o.html), { headers: { 'x-benutzer': encodeURIComponent(e.locals.benutzer?.anzeigename ?? ''), ...o.seite } });
		}) as never
	}))().catch((x: { status?: number; location?: string }) => {
		// `redirect()` wirft; SvelteKit macht daraus die Antwort.
		if (x?.location) return new Response(null, { status: x.status, headers: { location: x.location } });
		throw x;
	});
	const text = antwort.headers.get('content-type')?.includes('json') ? null : '';
	return { status: antwort.status, kopf: antwort.headers, cookies: jar, locals: event.locals, daten: text === null ? ((await antwort.json()) as any) : null, antwort };
}
