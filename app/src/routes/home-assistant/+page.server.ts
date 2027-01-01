import { ha_freigaben_setzen, schluessel_liste } from '#lib/server/api_schluessel';
import { freigaben_aus } from '#lib/ha_freigaben';
import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { serveradresse } from '#lib/server/ha_kopplung';
import { integration } from '#lib/server/ha_integration';

export const load: PageServerLoad = async ({ url, locals, setHeaders }) => {
	if (!locals.benutzer) error(401, 'Melde dich zuerst an.');
	setHeaders({ 'cache-control': 'private, no-store' });
	const code = url.searchParams.get('code');
	const id = url.searchParams.get('zugang');
	const s = id && (await schluessel_liste()).find((k) => k.id === id && !k.fuer);
	if (id && !s) error(404, 'Diesen Zugang gibt es nicht mehr. Öffne in Pleje die Einstellungen und wähle „Schlüssel“.');
	const zugang = s ? { id: s.id, name: s.name, aendern: s.bereich === 'haushalt', daten: s.haFreigaben } : null;
	return { adresse: serveradresse(url), zugang, anfrage: !zugang && code ? integration.ansehen(code) : null, mitCode: code !== null };
};

export const actions: Actions = {
	default: async (e) => {
		const von = e.locals.benutzer;
		if (!von) return fail(401, { fehler: 'Melde dich zuerst an.' });
		const form = await e.request.formData();
		const wahl = form.get('wahl');
		const id = String(form.get('id'));
		const zahl = String(form.get('zahl'));
		const aendern = form.get('aendern') === 'an';
		const daten = freigaben_aus(form);
		if (wahl === 'speichern') {
			if (e.url.searchParams.get('zugang') !== id || !await ha_freigaben_setzen(id, aendern, daten)) {
				return fail(404, { fehler: 'Dieser Zugang ist nicht mehr verfügbar. Öffne die Einstellungen erneut.' });
			}
			return { gespeichert: true };
		}
		if (wahl !== 'ja' && wahl !== 'nein') return fail(400, { fehler: 'Bitte wähle Erlauben oder Ablehnen.' });
		if (!integration.entscheiden(id, zahl, wahl === 'ja' ? von.id : null, { aendern, daten })) {
			return fail(410, { fehler: 'Diese Anfrage gilt nicht mehr. Beginne in Home Assistant noch einmal.' });
		}
		return { erlaubt: wahl === 'ja' };
	}
};
