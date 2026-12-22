import type { RequestHandler } from './$types';
import { metriken_abholen } from '#lib/server/metriken';

/** Zahlen über Pleje für Prometheus (docs/monitoring.md). Verlangt einen Schlüssel (hooks.server.ts). */
export const GET: RequestHandler = async () =>
	new Response(await metriken_abholen(), { headers: { 'content-type': 'text/plain; version=0.0.4; charset=utf-8', 'cache-control': 'no-store' } });
