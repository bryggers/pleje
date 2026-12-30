import type { Actions, PageServerLoad } from './$types';
import type { RequestEvent } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { EIGENE_ADRESSE, PROBEDATEN } from '$app/env/private';
import { VAPID_PUBLIC_KEY } from '$app/env/public';
import { anmeldung_konfig } from '#lib/server/anmeldung_konfig';
import { ist_bereich, schluessel_anlegen, schluessel_liste, schluessel_widerrufen } from '#lib/server/api_schluessel';
import { SITZUNGS_COOKIE } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { benutzer, pushAnmeldung } from '#lib/server/db/schema';
import { einladung_anlegen, einladung_widerrufen, einladungen_offen } from '#lib/server/einladung';
import { EingabeFehler, als_aktion } from '#lib/server/fehler';
import { text_feld } from '#lib/server/formular';
import { ha } from '#lib/server/ha';
import { ha_option_setzen } from '#lib/server/ha_optionen';
import { VERSION } from '#lib/server/haushalt';
import { direkte_origin_lesen, einladungs_adresse_bauen } from '#lib/server/ingress';
import { ablehnen, erlauben, ist_partner, klopfen, zuruecknehmen } from '#lib/server/klopfen';
import { passwort_link_anlegen, person_entfernen, person_zurueckholen } from '#lib/server/personen';
import { passwort_aendern } from '#lib/server/profil';
import { push_bereit } from '#lib/server/push';
import { styr } from '#lib/server/styr';
import { anmelden_bei, stand_beidseitig, trennen } from '#lib/server/verbund';
import { alarme_melden, vink, vink_melden_setzen, vink_meldet } from '#lib/server/vink';
import { adresse_glatt } from '#lib/zugang';
import { ist_uuid } from '#lib/uuid';

/** Dort steht Pleje weiter drin, bis jemand auch dort trennt. */
const allein_getrennt = (name: string) => `Getrennt. ${name} hat es nicht bestätigt. Trenne dort auch.`;

export const load: PageServerLoad = async ({ locals, url }) => {
	const k = anmeldung_konfig();
	// Der Supervisor-Name ist meist nur innerhalb von Home Assistant erreichbar.
	const adresse = direkte_origin_lesen() ?? (locals.ingressPfad ? null : url.origin);
	const intern = adresse_glatt(EIGENE_ADRESSE ?? '');
	const [ha_stand, styr_stand, vink_stand, vink_melden, schluessel, personen, einladungen, push_geraete] = await Promise.all([
		ha.stand(),
		stand_beidseitig('styr'),
		stand_beidseitig('vink'),
		vink_meldet(),
		schluessel_liste(),
		db.select().from(benutzer).orderBy(asc(benutzer.angelegtAm)),
		einladungen_offen(),
		locals.benutzer
			? db.select({ endpunkt: pushAnmeldung.endpunkt, woche: pushAnmeldung.woche, abend: pushAnmeldung.abend }).from(pushAnmeldung).where(eq(pushAnmeldung.benutzerId, locals.benutzer.id))
			: []
	]);
	const zeile = (p: (typeof personen)[number]) => ({
		id: p.id,
		anzeigename: p.anzeigename,
		benutzername: p.benutzername,
		art: p.passwortHash ? 'Passwort' : p.oidcSub ? (k.oidc?.name ?? 'SSO') : p.haBenutzerId ? 'Home Assistant' : null,
		/** Ein Link zum neuen Passwort nützt nur, wenn lokale Konten an sind. */
		passwort: !!p.passwortHash && k.lokal
	});
	return {
		/** Werte kommen aus lib/server/probedaten.ts, nicht aus HA. */
		probe: PROBEDATEN,
		ha: ha_stand,
		styr: styr_stand,
		vink: vink_stand,
		/** Meldet Pleje Überfälliges an Vink? */
		vink_melden,
		fassung: VERSION,
		push_bereit: push_bereit(),
		push_schluessel: VAPID_PUBLIC_KEY ?? null,
		/** Die eigenen Geräte; welches davon dieses hier ist, weiß nur der Browser. */
		push_geraete,
		im_ingress: !!locals.ingressPfad,
		/** In der Seitenleiste nur, wer sich mit einem Konto von Pleje angemeldet hat. Die Anmeldung von Home Assistant endet hier nicht. */
		abmelden: !locals.ingressPfad || !!locals.sitzung,
		adresse,
		interne_adresse: intern === adresse ? null : intern,
		schluessel: schluessel.map((s) => ({
			...s,
			angelegtAm: s.angelegtAm.toISOString(),
			zuletztBenutztAm: s.zuletztBenutztAm?.toISOString() ?? null
		})),
		ich: { id: locals.benutzer?.id ?? null, lokal: !!locals.benutzer?.passwortHash, anbieter: locals.benutzer?.oidcSub ? (k.oidc?.name ?? null) : null },
		personen: personen.filter((p) => !p.entferntAm).map(zeile),
		entfernt: personen.filter((p) => p.entferntAm).map(zeile),
		einladungen: einladungen.map((e) => ({ id: e.id, von: e.von, bis: e.laeuftAbAm.toISOString() })),
		/** Über Ingress lässt sich ohne ORIGIN kein Link teilen: Die Adresse gälte nur für die eigene Sitzung. */
		links: !locals.ingressPfad || direkte_origin_lesen() !== null
	};
};

async function zugangsdaten({ request }: RequestEvent) {
	const form = await request.formData();
	return { url: text_feld(form, 'url', 300), schluessel: text_feld(form, 'schluessel', 1000) };
}

/** Styr und Vink bekommen dabei gleich einen Schlüssel für Pleje; `grund` sagt, wenn das nicht ging. */
async function partner_verbinden(e: RequestEvent, app: 'styr' | 'vink') {
	const { url, info } = await (app === 'styr' ? styr : vink).verbinden(await zugangsdaten(e), { von: ich(e).id });
	const m = await anmelden_bei(app, { vorschlag: e.locals.ingressPfad ? null : e.url.origin });
	return { url, version: info.version, name: info.name, gegenseitig: m.gegenseitig, grund: m.gegenseitig ? null : m.grund };
}

function ich({ locals }: RequestEvent) {
	if (!locals.benutzer) throw new EingabeFehler('Nicht angemeldet.');
	return locals.benutzer;
}

async function klopfzettel({ request }: RequestEvent) {
	const form = await request.formData();
	const app = form.get('app');
	if (!ist_partner(app)) throw new EingabeFehler('Diese App kennt Pleje nicht.');
	return { app, nr: Number(form.get('nr')), url: String(form.get('url') ?? '') };
}

async function kennung({ request }: RequestEvent) {
	const id = String((await request.formData()).get('id') ?? '');
	if (!ist_uuid(id)) throw new EingabeFehler('Das gibt es nicht mehr.', 404);
	return id;
}

/** Adresse eines Links für eine andere Person, die sie auch öffnen kann. */
function link(e: RequestEvent, token: string, art: 'einladung' | 'passwort') {
	const a = einladungs_adresse_bauen(token, e.url.origin, e.locals.ingressPfad ?? '', art);
	if (a.adresse === null) throw new EingabeFehler(a.hinweis);
	return a.adresse;
}

export const actions: Actions = {
	ha_verbinden: als_aktion(async (e) => {
		const { url, info } = await ha.verbinden(await zugangsdaten(e), { von: ich(e).id });
		return { url, version: info.version, name: info.name };
	}),
	ha_trennen: als_aktion(async () => (await trennen('home_assistant'), { ok: true })),
	ha_option: als_aktion(async ({ request }) => {
		const form = await request.formData();
		await ha_option_setzen(String(form.get('was') ?? ''), text_feld(form, 'wert', 255) ?? '');
		return { ok: true };
	}),
	styr_verbinden: als_aktion((e) => partner_verbinden(e, 'styr')),
	styr_trennen: als_aktion(async () => ({ ok: true, grund: (await trennen('styr')) ? null : allein_getrennt('Styr') })),
	vink_verbinden: als_aktion(async (e) => {
		const r = await partner_verbinden(e, 'vink');
		void alarme_melden().catch(() => undefined);
		return r;
	}),
	vink_trennen: als_aktion(async () => ({ ok: true, grund: (await trennen('vink')) ? null : allein_getrennt('Vink') })),
	/** Anklopfen statt Schlüssel kopieren (lib/server/klopfen.ts): bei uns nebenan, und wenn dort jemand bei uns klopft. */
	klopfen: als_aktion(async (e) => {
		const { app, url } = await klopfzettel(e);
		return klopfen(app, url, ich(e));
	}),
	klopfen_zurueck: als_aktion(async (e) => {
		ich(e);
		await zuruecknehmen((await klopfzettel(e)).app);
		return { ok: true };
	}),
	klopfen_erlauben: als_aktion(async (e) => {
		const { app, nr } = await klopfzettel(e);
		await erlauben(app, nr, ich(e));
		return { ok: true };
	}),
	klopfen_ablehnen: als_aktion(async (e) => {
		const { app, nr } = await klopfzettel(e);
		ich(e);
		await ablehnen(app, nr);
		return { ok: true };
	}),
	vink_melden: als_aktion(async (e) => {
		const an = (await e.request.formData()).get('an') === 'an';
		await vink_melden_setzen(an);
		return { an };
	}),

	/** Der Klartext kommt genau einmal zurück und steht danach nirgends mehr. */
	schluessel_neu: als_aktion(async (e) => {
		const form = await e.request.formData();
		const bereich = form.get('bereich');
		if (!ist_bereich(bereich)) throw new EingabeFehler('Bitte wählen, was der Schlüssel darf.');
		const name = text_feld(form, 'name', 80) ?? '';
		const { klartext } = await schluessel_anlegen({ name, bereich, von: ich(e).id });
		return { klartext, name };
	}),
	schluessel_weg: als_aktion(async (e) => {
		if (!(await schluessel_widerrufen(await kennung(e)))) throw new EingabeFehler('Diesen Schlüssel gibt es nicht mehr.', 404);
		return { ok: true };
	}),

	person_einladen: als_aktion(async (e) => {
		link(e, 'probe', 'einladung');
		const { token, bis } = await einladung_anlegen(ich(e).id);
		return { adresse: link(e, token, 'einladung'), bis: bis.toISOString() };
	}),
	einladung_weg: als_aktion(async (e) => {
		if (!(await einladung_widerrufen(await kennung(e)))) throw new EingabeFehler('Diese Einladung gibt es nicht mehr.', 404);
		return { ok: true };
	}),
	person_entfernen: als_aktion(async (e) => {
		const von = ich(e).id;
		return { name: (await person_entfernen(await kennung(e), von)).anzeigename };
	}),
	person_zurueck: als_aktion(async (e) => {
		const von = ich(e).id;
		return { name: (await person_zurueckholen(await kennung(e), von)).anzeigename };
	}),
	/** Link zum neuen Passwort für ein lokales Konto: einmal, 24 Stunden. */
	person_passwort: als_aktion(async (e) => {
		link(e, 'probe', 'passwort');
		const von = ich(e).id;
		const { token, bis, anzeigename } = await passwort_link_anlegen(await kennung(e), von);
		return { adresse: link(e, token, 'passwort'), bis: bis.toISOString(), name: anzeigename };
	}),
	passwort: als_aktion(async (e) => {
		const form = await e.request.formData();
		const feld = (name: string) => String(form.get(name) ?? '');
		const beendet = await passwort_aendern(ich(e), feld('alt'), feld('neu'), e.cookies.get(SITZUNGS_COOKIE), feld('endpunkt'));
		return { beendet };
	})
};
