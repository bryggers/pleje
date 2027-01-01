import { PRIVAT } from '#lib/ha_freigaben';
import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { json, redirect } from '@sveltejs/kit';
import { dev } from '$app/env';
import { HA_APP_SLUG, SCHEIN_BENUTZER } from '$app/env/private';
import { SITZUNGS_COOKIE, benutzer_nach_namen, benutzer_uebernehmen, sitzung_pruefen, sitzungs_cookie_setzen } from '#lib/server/auth';
import { anmeldung_konfig } from '#lib/server/anmeldung_konfig';
import { abgleich_wenn_faellig, alle_wenn_faellig } from '#lib/server/abgleich';
import { klopfschluessel_loeschen, schluessel_aufloesen } from '#lib/server/api_schluessel';
import { erkennen } from '#lib/server/erkennen';
import { alle_stroeme_schliessen } from '#lib/server/ereignisse';
import {
	antwort_fuer_ingress,
	browser_ueber_https,
	csrf_erlaubt,
	direkte_origin_lesen,
	formular_ablehnen,
	ha_benutzer_lesen,
	ha_benutzer_zulassen,
	ingress_konfig,
	ingress_pfad_pruefen,
	ist_vertraute_ip,
	peer_ip_lesen,
	pfad_mit_basis
} from '#lib/server/ingress';
import { fuers_log, grund } from '#lib/server/log';
import { verbrauch_nachziehen } from '#lib/server/material';
import { batterien_uebernehmen } from '#lib/server/pflege';
import { db_schliessen } from '#lib/server/db';
import { metriken_starten } from '#lib/server/metriken';
import { push_bereit } from '#lib/server/push';
import { staende_nachziehen } from '#lib/server/staende';
import { zu_gross } from '#lib/server/zu_gross';
import { verbund_nachholen } from '#lib/server/verbund';
import { alarme_melden, vink_starten } from '#lib/server/vink';
import { faellige_melden } from '#lib/server/waechter';
import { abend_pruefen } from '#lib/server/abend';
import { woche_pruefen } from '#lib/server/woche';

const MINUTE = 60_000;

/** Regelmäßig im Hintergrund; ein Fehler steht im Log und hält nichts auf. */
function regelmaessig(was: string, lauf: () => Promise<unknown>, abstand: number, erster = 20_000) {
	const tun = () => void lauf().catch((e) => console.warn(`Pleje: ${was} fehlgeschlagen:`, grund(e)));
	setTimeout(tun, erster).unref();
	setInterval(tun, abstand).unref();
}

/** Zu jeder vollen fünften Minute: Sonst käme „19 Uhr“ irgendwann bis 19:05 Uhr. */
function im_takt(was: string, lauf: () => Promise<unknown>) {
	const planen = () => setTimeout(tun, 5 * MINUTE - (Date.now() % (5 * MINUTE)) + 500).unref();
	const tun = () => {
		void lauf().catch((e) => console.error(`Pleje: ${was} gescheitert:`, fuers_log(e)));
		planen();
	};
	planen();
}

export const init: ServerInit = () => {
	// Wirft mit einer Anleitung, wenn niemand hineinkäme.
	const anmeldung = anmeldung_konfig();
	const ingress = ingress_konfig();
	console.log(
		`Pleje: Anmeldung ${[anmeldung.lokal && 'mit lokalen Konten', anmeldung.oidc && `über ${anmeldung.oidc.name} (${anmeldung.oidc.issuer})`, ingress.aktiv && 'über Home Assistant'].filter(Boolean).join(' und ')}.`
	);
	// Manche Pakete von Node bringen nur Englisch mit, dann hieße es „December“.
	if (new Intl.DateTimeFormat('de-DE', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 11, 1))) !== 'Dezember') {
		console.warn('Pleje: Diesem Node fehlen die deutschen Sprachdaten (ICU). Monate und Tage erscheinen auf Englisch.');
	}
	// Stimmt an den Werten für Mitteilungen etwas nicht, steht es gleich im Log und nicht erst am Samstag.
	push_bereit();
	void klopfschluessel_loeschen().catch((e) => console.warn('Pleje: Schlüssel vom Anklopfen blieben liegen:', grund(e)));
	regelmaessig('Erkennen', erkennen, 60 * MINUTE);
	regelmaessig('Zählerstände lesen', staende_nachziehen, 5 * MINUTE);
	regelmaessig('Verbrauch abziehen', () => verbrauch_nachziehen(), 5 * MINUTE);
	regelmaessig('Batteriewechsel übernehmen', batterien_uebernehmen, 5 * MINUTE);
	regelmaessig('Fälliges melden', () => faellige_melden(), 5 * MINUTE, 30_000);
	regelmaessig('Alarme an Vink melden', () => alarme_melden(), 5 * MINUTE, 35_000);
	regelmaessig('Anmelden bei Styr und Vink', verbund_nachholen, 24 * 60 * MINUTE, 15_000);
	vink_starten();
	metriken_starten();
	im_takt('Wochenmitteilung', () => woche_pruefen());
	im_takt('Abendmitteilung', () => abend_pruefen());
	// Offene Ereignisströme sofort schließen, sonst wartet der Server beim Beenden auf sie.
	process.once('SIGTERM', alle_stroeme_schliessen);
	process.once('SIGINT', alle_stroeme_schliessen);
	// Und wenn die letzte Antwort hinaus ist, die Datenbank. Sonst liefe er weiter, bis Docker ihn nach zehn Sekunden abbricht, und so lange wäre Pleje weg.
	process.once('sveltekit:shutdown', () => void db_schliessen().catch((e) => console.error('Pleje: Fehler beim Beenden:', grund(e))));
};

/** Was niemand abgefangen hat. Ohne die Werte der Abfrage (lib/server/log.ts). */
export const handleError: HandleServerError = ({ kind, error, event }) => {
	// Der Weg, nicht der Pfad: In dem stünden die Token aus /einladung/… und /passwort/….
	if (kind === 'unknown') console.error(`Pleje: ${event.request.method} ${event.route.id ?? '?'}: ${fuers_log(error)}`);
};

/** Wege, die ohne Anmeldung erreichbar sein müssen. */
const offen = [
	'/anmelden',
	'/abmelden',
	'/abgemeldet',
	'/einrichten',
	'/einladung',
	'/passwort',
	'/gesundheit',
	// Styr und Vink von nebenan (lib/server/klopfen.ts).
	'/api/v1/anklopfen',
	'/api/v1/home-assistant',
	// Prüft seinen eigenen Schlüssel.
	'/ha/ueberblick',
	'/manifest.webmanifest',
	// SvelteKit liefert den Service Worker unter diesem Namen aus.
	'/service-worker.js'
];

/** Niemand rahmt Pleje ein, um einen Tipp zu stehlen, und Links mit Token bleiben unter sich. In Home Assistant steht es unter derselben Adresse im Rahmen, das bleibt erlaubt. */
const SCHUTZ = { 'content-security-policy': "frame-ancestors 'self'", 'x-frame-options': 'SAMEORIGIN', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin' };

export const handle: Handle = async ({ event, resolve }) => {
	/*
	 * Home Assistant Ingress (lib/server/ingress.ts): Nur wenn HA_INGRESS=an
	 * UND die Gegenstelle in HA_INGRESS_VERTRAUT steht, gelten X-Ingress-Path
	 * und X-Remote-User-*. Sonst bleiben alle diese Köpfe unbeachtet.
	 */
	const ingress = ingress_konfig();
	const vertraut = ingress.aktiv && ist_vertraute_ip(peer_ip_lesen(event), ingress.vertraut);
	const basis = vertraut ? ingress_pfad_pruefen(event.request.headers.get('x-ingress-path')) : '';
	const ha_nutzer = vertraut ? ha_benutzer_lesen(event.request.headers) : null;
	event.locals.ingressPfad = basis;

	// Ersetzt die statische Prüfung von SvelteKit (vite.config.ts), damit Formulare auch hinter Ingress gehen.
	if (!csrf_erlaubt(event.request, event.url, vertraut, basis)) return formular_ablehnen(event.request, event.url.pathname, basis);

	const pfad = event.url.pathname;
	// `/__data.json` nimmt SvelteKit vorher vom Pfad ab; daran erkennt man den Seitenwechsel also nicht.
	const aktion_oder_daten = event.request.headers.get('x-sveltekit-action') === 'true' || event.isDataRequest;
	const fertigen = (antwort: Response) => {
		for (const [k, w] of Object.entries(SCHUTZ)) if (!antwort.headers.has(k)) antwort.headers.set(k, w);
		return basis ? antwort_fuer_ingress(antwort, basis, aktion_oder_daten, browser_ueber_https(event.request.headers)) : antwort;
	};

	/*
	 * Schnittstelle (docs/api.md): Ein Schlüssel öffnet nur `/api/` und
	 * `/metrics`, keine Seite, und mit Bereich `lesen` nur GET. Ohne Schlüssel
	 * gilt unter `/api/` wie überall die Sitzung.
	 */
	const ist_api = pfad.startsWith('/api/');
	const ist_metrics = pfad === '/metrics';
	const auth = ist_api || ist_metrics ? event.request.headers.get('authorization') : null;
	if (auth && /^Bearer\b/i.test(auth)) {
		const token = auth.match(/^Bearer\s+(\S+)$/i)?.[1];
		const s = token && (await schluessel_aufloesen(token, { probe: pfad === '/api/v1/info' }));
		if (!s) return json({ fehler: 'Dieser Schlüssel gilt nicht (mehr).' }, { status: 401 });
		if (s.bereich === 'klopfen' && !['GET /api/v1/info', 'POST /api/v1/verbund', `DELETE /api/v1/verbund/${s.fuer}`].includes(`${event.request.method} ${pfad}`)) {
			return json({ fehler: 'Dieser Schlüssel taugt nur zum Verbinden.' }, { status: 403 });
		}
		if (s.bereich === 'lesen' && event.request.method !== 'GET' && event.request.method !== 'HEAD') {
			return json({ fehler: 'Dieser Schlüssel darf nur lesen.' }, { status: 403 });
		}
		// Auch selbst angelegte Schlüssel mit beliebigem Namen geben an die Integration nur Freigegebenes zurück.
		event.locals.schluessel = !s.haFreigaben && event.request.headers.get('x-pleje-client') === 'home-assistant'
			? { ...s, haFreigaben: PRIVAT }
			: s;
		return fertigen(await resolve(event));
	}
	// Prometheus soll merken, dass der Schlüssel fehlt, und nicht die Anmeldeseite lesen.
	if (ist_metrics) return json({ fehler: 'Schlüssel fehlt (Authorization: Bearer …).' }, { status: 401, headers: { 'www-authenticate': 'Bearer' } });

	const sitzungs_id = event.cookies.get(SITZUNGS_COOKIE);
	if (dev && SCHEIN_BENUTZER) {
		// Lokal (npm run dev): angemeldet ohne Anmeldung. Im gebauten
		// Server ist `dev` falsch, dort greift das nie.
		event.locals.benutzer =
			(await benutzer_nach_namen(SCHEIN_BENUTZER)) ??
			(await benutzer_uebernehmen({
				sub: `schein:${SCHEIN_BENUTZER}`,
				benutzername: SCHEIN_BENUTZER,
				anzeigename: SCHEIN_BENUTZER.charAt(0).toUpperCase() + SCHEIN_BENUTZER.slice(1),
				email: null,
				bild_url: null
			}));
	} else if (sitzungs_id) {
		const ergebnis = await sitzung_pruefen(sitzungs_id);
		if (ergebnis) {
			event.locals.benutzer = ergebnis.benutzer;
			event.locals.sitzung = true;
			// Profilbild und Name vom Anbieter, einmal am Tag im Hintergrund.
			abgleich_wenn_faellig(ergebnis.benutzer);
			alle_wenn_faellig();
			// Rollierende Verlängerung: wer die App benutzt, bleibt drin.
			if (ergebnis.verlaengert_bis) sitzungs_cookie_setzen(event.cookies, event.url, sitzungs_id);
		} else {
			event.cookies.delete(SITZUNGS_COOKIE, { path: '/' });
		}
	}

	if (!event.locals.benutzer && ha_nutzer) {
		const einladung = event.cookies.get('pleje_einladung') ?? null;
		const b = await ha_benutzer_zulassen(ha_nutzer, einladung, ingress);
		if (b) {
			event.locals.benutzer = b;
			if (einladung) event.cookies.delete('pleje_einladung', { path: '/' });
		}
	}

	const ist_offen = offen.some((o) => pfad === o || pfad.startsWith(`${o}/`));
	if (!event.locals.benutzer && !ist_offen) {
		// Programme und Formular-Aktionen bekommen 401 statt einer Umleitung.
		if (ist_api) return json({ fehler: 'Bitte mit einem Schlüssel aus Pleje › Einstellungen › Schlüssel.' }, { status: 401 });
		if (event.request.headers.get('x-sveltekit-action')) return json({ fehler: 'Nicht angemeldet.' }, { status: 401 });
		redirect(303, pfad_mit_basis(basis, `/anmelden?weiter=${encodeURIComponent(pfad + event.url.search)}`));
	}
	const nein = event.locals.benutzer ? null : await zu_gross(event);
	if (nein) return fertigen(nein);

	/*
	 * Unter welcher Adresse Pleje sich kennt, für AdressHinweis.svelte. Leer, wo keine andere hülfe: in der Seitenleiste, und wenn man
	 * sich nur dort anmelden kann. Bei der App in Home Assistant dazu, ob dort schon eine eingetragen ist. Ohne ORIGIN kommt sie aus
	 * den Kopfzeilen, und dort könnte auch ein Anführungszeichen stehen.
	 */
	const k = anmeldung_konfig();
	const adresse = basis || !(k.lokal || k.oidc) ? '' : event.url.origin.replace(/["&]/g, encodeURIComponent);
	const ha_app = HA_APP_SLUG ? (direkte_origin_lesen() ? 'eingestellt' : 'leer') : '';
	return fertigen(await resolve(event, { transformPageChunk: ({ html }) => html.replace('%pleje.adresse%', () => adresse).replace('%pleje.ha_app%', ha_app) }));
};
