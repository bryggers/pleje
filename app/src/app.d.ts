import type { Benutzer } from '#lib/server/db/schema';
import type { Treffer } from '#lib/server/api_schluessel';

declare global {
	namespace App {
		interface Locals {
			benutzer?: Benutzer;
			/** Angemeldet mit einer eigenen Sitzung, nicht über Home Assistant. Nur die lässt sich hier beenden. */
			sitzung?: boolean;
			/** Anfrage mit einem Schlüssel statt einer Sitzung (`/api/v1/`). */
			schluessel?: Treffer;
			/** `/api/hassio_ingress/<token>` hinter Home Assistant Ingress, sonst leer. */
			ingressPfad?: string;
		}
		interface Error {
			message: string;
			/** Die Anfrage kam nicht durch (hooks.client.ts). */
			netz?: boolean;
		}
		interface PageState {
			/** Einstellungsblatt offen (flaches Routing, EinstellungenBlatt.svelte). */
			einstellungen?: boolean;
		}
	}
	interface Window {
		/** Holt einen Tipp nach, der kam, bevor die App übernommen hatte (app.html). */
		nachholen?: () => Promise<void>;
	}
}

export {};
