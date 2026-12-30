import { defineEnvVars } from '@sveltejs/kit/env';

/**
 * Alle Umgebungsvariablen von Pleje an einer Stelle, mit Prüfung beim
 * Start (Muster aus Styr). Fährt der Server hoch, ohne dass etwas fehlt,
 * stimmt die Konfiguration. Pflicht ist nur DATABASE_URL.
 *
 * Was von mehreren Variablen zusammen abhängt (OIDC halb eingerichtet, gar
 * keine Anmeldung möglich), prüft `anmeldung_konfig()` in
 * lib/server/anmeldung_konfig.ts beim Start.
 */

/** Pflichtwert: muss gesetzt und nicht leer sein. */
const pflicht = (name: string) => (wert: string | undefined) => {
	if (!wert) throw new Error(`${name} fehlt. Siehe app/.env.example`);
	return wert;
};

/** Darf fehlen – dann ist die zugehörige Funktion schlicht aus. */
const freiwillig = (wert: string | undefined) => wert?.trim() || undefined;

/** Adresse ohne Schrägstrich am Ende. */
const adresse = (wert: string | undefined) => freiwillig(wert)?.replace(/\/+$/, '') || undefined;

/** Ein Schlüssel, der in eine Kopfzeile geht. Ein Zeilenumbruch darin fiele sonst erst beim Verbinden auf, mit dem Schlüssel in der Meldung. */
const kopfwert = (name: string) => (wert: string | undefined) => {
	const w = freiwillig(wert);
	if (w && !/^[\x21-\x7e]+$/.test(w)) throw new Error(`${name} enthält ein Leerzeichen, einen Umbruch oder ein Sonderzeichen. Bitte neu kopieren.`);
	return w;
};

/** Kommaliste, leer = keine Einträge. */
const liste = (wert: string | undefined) =>
	(wert ?? '')
		.split(',')
		.map((t) => t.trim())
		.filter(Boolean);

/** Einer aus einer festen Auswahl, sonst Fehler mit den erlaubten Werten. */
const auswahl =
	<T extends string>(name: string, werte: readonly T[], standard?: T) =>
	(wert: string | undefined): T | undefined => {
		const w = wert?.trim().toLowerCase();
		if (!w) return standard;
		if (!(werte as readonly string[]).includes(w)) {
			throw new Error(`${name} kennt nur ${werte.map((x) => `"${x}"`).join(' oder ')}, nicht "${wert}".`);
		}
		return w as T;
	};

export const variables = defineEnvVars({
	DATABASE_URL: {
		description: 'Postgres-Verbindung, z. B. postgres://pleje:passwort@db:5432/pleje',
		schema: pflicht('DATABASE_URL')
	},
	DB_VERBINDUNGEN: {
		description: 'Höchstzahl gleichzeitiger Datenbankverbindungen. Standard 10; mit PGlite in der Entwicklung 1.',
		schema: (wert) => Number(wert) || 10
	},
	SCHEIN_BENUTZER: {
		description: 'Nur in `npm run dev`: ohne Anmeldung als dieser Benutzername angemeldet. Im gebauten Server ohne Wirkung.',
		schema: freiwillig
	},
	HAUSHALT_NAME: {
		description: 'Name des Haushalts, etwa für die Anzeige in Home Assistant. Leer = keiner.',
		schema: freiwillig
	},
	EIGENE_ADRESSE: {
		description:
			'Unter dieser Adresse erreichen andere Server Pleje (Styr, Home Assistant), wenn es eine andere ist als ORIGIN, z. B. http://pleje:3000. Leer = ORIGIN.',
		schema: adresse
	},

	/* --- Anmeldung über OpenID Connect (freiwillig) ------------------- */
	OIDC_ISSUER: {
		description:
			'Adresse des OpenID-Connect-Anbieters (Issuer), z. B. https://sso.example.net/realms/haushalt. Leer = keine Anmeldung über OIDC. Braucht OIDC_CLIENT_ID.',
		schema: (wert) => {
			const w = freiwillig(wert);
			if (!w) return undefined;
			try {
				const url = new URL(w);
				if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error();
			} catch {
				throw new Error(`OIDC_ISSUER ist keine http(s)-Adresse: "${w}".`);
			}
			return w;
		}
	},
	OIDC_CLIENT_ID: { description: 'Client-ID von Pleje beim Anbieter. Braucht OIDC_ISSUER.', schema: freiwillig },
	OIDC_CLIENT_SECRET: {
		description: 'Client-Secret. Leer = öffentlicher Client: Pleje meldet sich dann nur mit PKCE an.',
		schema: freiwillig
	},
	OIDC_NAME: { description: 'Beschriftung des Knopfs „Mit … anmelden“. Standard: SSO.', schema: (wert) => wert?.trim() || 'SSO' },
	OIDC_SCOPES: {
		description: 'Scopes, durch Leerzeichen getrennt. Leer = "openid profile email", dazu offline_access und bei OIDC_GRUPPEN groups, wenn der Anbieter es anbietet.',
		schema: (wert) => {
			const teile = (wert ?? '').split(/[\s,]+/).filter(Boolean);
			if (teile.length === 0) return undefined;
			if (!teile.includes('openid')) throw new Error('OIDC_SCOPES muss "openid" enthalten.');
			return teile;
		}
	},
	OIDC_ANMELDUNG: {
		description:
			'Wer sich über OIDC ein neues Konto anlegen darf. "eingeladen" (Standard): nur mit Einladung oder wer zu OIDC_GRUPPEN oder OIDC_EMAILS passt. "alle": jede Person, die der Anbieter durchlässt. Die erste Anmeldung in einem leeren Pleje legt immer das erste Konto an.',
		schema: auswahl('OIDC_ANMELDUNG', ['eingeladen', 'alle'] as const, 'eingeladen')
	},
	OIDC_GRUPPEN: { description: 'Kommaliste von Gruppen aus dem Anspruch `groups`, die ein Konto anlegen dürfen.', schema: liste },
	OIDC_EMAILS: {
		description: 'Kommaliste von E-Mail-Adressen oder Domains ("@example.net"), die ein Konto anlegen dürfen.',
		schema: (wert) => liste(wert).map((e) => e.toLowerCase())
	},
	LOKALE_KONTEN: {
		description: '"an" oder "aus": Anmeldung mit Benutzername und Passwort. Standard: an, wenn OIDC nicht eingerichtet ist, sonst aus.',
		schema: (wert) => {
			const w = auswahl('LOKALE_KONTEN', ['an', 'aus'] as const)(wert);
			return w === undefined ? undefined : w === 'an';
		}
	},

	/* --- Home Assistant ------------------------------------------------ */
	HA_URL: {
		description: 'Adresse von Home Assistant, z. B. http://homeassistant.local:8123. Nur Startwert: Was in den Einstellungen steht, geht vor.',
		schema: adresse
	},
	HA_TOKEN: { description: 'Langlebiges Zugriffstoken für Home Assistant. Nur Startwert, wie HA_URL.', schema: kopfwert('HA_TOKEN') },
	HA_SCHREIBEN: {
		description: '`1` = Batteriewechsel an Battery Notes in Home Assistant zurückgeben. Nur Startwert, wie HA_URL.',
		schema: (wert) => wert === '1'
	},
	HA_INGRESS: {
		description:
			'"an" oder "aus": Betrieb hinter Home Assistant Ingress. Wertet `X-Ingress-Path` und `X-Remote-User-*` nur von HA_INGRESS_VERTRAUT aus. Standard: aus.',
		schema: auswahl('HA_INGRESS', ['an', 'aus'] as const, 'aus')
	},
	HA_INGRESS_VERTRAUT: {
		description: 'Kommaliste vertrauenswürdiger Proxy-Adressen für Ingress. Standard: 172.30.32.2 (Supervisor).',
		schema: (wert) => {
			const eintraege = liste(wert);
			return eintraege.length > 0 ? eintraege : ['172.30.32.2'];
		}
	},
	HA_INGRESS_ANMELDUNG: {
		description:
			'Wer über Ingress ohne bestehendes Konto hineindarf. "eingeladen" (Standard): nur das erste Konto. Ein Einladungslink an der direkten Adresse legt ein eigenes Konto an und schaltet das aus Home Assistant nicht frei. "alle": jede in Home Assistant angemeldete Person.',
		schema: auswahl('HA_INGRESS_ANMELDUNG', ['eingeladen', 'alle'] as const, 'eingeladen')
	},
	HA_APP_SLUG: { description: 'Kennung der App in Home Assistant. Setzt die App selbst.', schema: freiwillig },
	UEBERBLICK_SCHLUESSEL: {
		description: 'Eigener Schlüssel für /ha/ueberblick, eine fertige Zeile für einen REST-Sensor. Leer = aus.',
		schema: freiwillig
	},

	/* --- Styr ---------------------------------------------------------- */
	STYR_URL: {
		description: 'Adresse von Styr für den Vorrat an Batterien. Nur Startwert: Was in den Einstellungen steht, geht vor.',
		schema: adresse
	},
	STYR_SCHLUESSEL: { description: 'Schlüssel aus Styr mit Bereich „Haushalt“. Nur Startwert, wie STYR_URL.', schema: kopfwert('STYR_SCHLUESSEL') },

	/* --- Web Push. Fehlt einer, gibt es keine Wochenmitteilung. --------- */
	VAPID_PUBLIC_KEY: { description: 'Öffentlicher VAPID-Schlüssel. Erzeugen mit `npx web-push generate-vapid-keys`.', public: true, schema: freiwillig },
	VAPID_PRIVATE_KEY: { description: 'Privater VAPID-Schlüssel. Leer = keine Mitteilungen.', schema: freiwillig },
	VAPID_SUBJECT: {
		description:
			'Kontakt für den Push-Dienst: eine E-Mail-Adresse, z. B. mailto:admin@example.net, oder eine Adresse mit https. Fehlt er oder taugt er nicht, nimmt das Abbild die Projektseite. Ohne Docker gibt es ohne ihn keine Mitteilungen.',
		schema: freiwillig
	},

	/* --- Für Haushalte mit eigenem Monitoring (freiwillig) -------------- */
	VM_URL: {
		description: 'VictoriaMetrics (oder Prometheus) zum Lesen: Aufgaben mit `vm:<Abfrage>` und Zählerstände aus der Vergangenheit. Leer = Pleje merkt sich die Stände selbst.',
		schema: adresse
	},
	VMALERT_URL: { description: 'vmalert: Alarme für stumme Funkgeräte werden zu „ohne Lebenszeichen“. Leer = nur, was Home Assistant als nicht verfügbar meldet.', schema: adresse },
	METRIK_URL: {
		description: 'Zahlen alle fünf Minuten im Prometheus-Textformat dorthin schicken, z. B. http://victoriametrics:8428/api/v1/import/prometheus. Leer = aus. Dieselben Zahlen holt sich Prometheus unter /metrics.',
		schema: freiwillig
	},
	PAPERLESS_URL: { description: 'Paperless für die Links auf Belege, z. B. https://paperless.example.net. Leer = kein Link.', schema: adresse },

	/* --- Entwicklung ---------------------------------------------------- */
	PROBEDATEN: { description: '`1` = ausgedachte Werte statt Home Assistant (lib/server/probedaten.ts).', schema: (wert) => wert === '1' }
});
