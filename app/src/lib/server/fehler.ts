/**
 * Was eine Person oder ein Programm falsch eingegeben hat. Die Regeln
 * stehen einmal in lib/server; die Seiten machen daraus eine Meldung im
 * Blatt (`als_aktion`), die Schnittstelle eine Antwort mit Status
 * (api_v1.ts › `antworten`).
 */
import type { RequestEvent } from '@sveltejs/kit';
import { falsch } from './formular';

export class EingabeFehler extends Error {
	constructor(
		text: string,
		readonly status: 400 | 403 | 404 | 409 | 422 | 429 = 400
	) {
		super(text);
		this.name = 'EingabeFehler';
	}
}

export const als_aktion =
	<T>(f: (e: RequestEvent) => Promise<T>) =>
	async (e: RequestEvent) => {
		try {
			return await f(e);
		} catch (x) {
			if (x instanceof EingabeFehler) return falsch(x.message);
			throw x;
		}
	};
