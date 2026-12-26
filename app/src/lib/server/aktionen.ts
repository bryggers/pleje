/**
 * Die Formular-Aktionen, die mehrere Seiten teilen: Erledigen und
 * Zurücknehmen. Fällig und Gerät hängen sie unter denselben Namen ein.
 */
import type { RequestEvent } from '@sveltejs/kit';
import { erledigen, erledigt_loeschen } from './pflege';
import { datum_feld, falsch, kosten_feld, termin_feld, text_feld, zahl_feld } from './formular';
import { heute } from '#lib/faellig';

export async function erledigen_aktion({ request, locals }: RequestEvent) {
	const form = await request.formData();
	const id = zahl_feld(form, 'aufgabe');
	if (id === null) return falsch('Welche Aufgabe?');
	const am = datum_feld(form, 'am');
	if (!am) return falsch('Das Datum stimmt nicht.');
	if (am > heute()) return falsch('Erledigt in der Zukunft geht nicht.');
	const kosten = kosten_feld(form, 'kosten');
	if (kosten === undefined) return falsch('Kosten bitte als Zahl, etwa 38,90.');
	const r = await erledigen({
		aufgabe_id: id,
		am,
		notiz: text_feld(form, 'notiz'),
		kosten_cent: kosten,
		benutzer_id: locals.benutzer?.id ?? null,
		termin: termin_feld(form),
		// Beim Wischen fehlt das Feld: ausbuchen. Das Blatt schickt "" für nein.
		ausbuchen: form.get('ausbuchen') !== ''
	});
	if (!r) return falsch('Diese Aufgabe gibt es nicht mehr.');
	return { erledigt_id: r.id, material: r.material, titel: r.titel, naechste: r.naechste.faellig_am ?? r.naechste.rechts };
}

export { verschieben_aktion, auslassen_aktion } from './bearbeiten';

export async function zuruecknehmen_aktion({ request }: RequestEvent) {
	const form = await request.formData();
	const id = zahl_feld(form, 'id');
	if (id === null || !(await erledigt_loeschen(id))) return falsch('Das war schon weg.');
	return { ok: true };
}
