import type { RequestHandler } from './$types';
import { heute } from '#lib/faellig';
import { antworten, aufgabe_json } from '#lib/server/api_v1';
import { aufgaben_mit_stand, batterien_mit_stand, material_mit_stand } from '#lib/server/pflege';

/** Alles für eine Kachel oder den Überblick in Home Assistant, in einem Abruf. */
export const GET: RequestHandler = antworten(async ({ locals }) => {
	const [aufgaben, b] = await Promise.all([aufgaben_mit_stand(), batterien_mit_stand()]);
	const material = await material_mit_stand(aufgaben);
	const n = (stand: string) => aufgaben.filter((a) => a.faellig.stand === stand).length;
	const dran = aufgaben.filter((a) => a.faellig.stand === 'ueberfaellig' || a.faellig.stand === 'woche');
	const naechste = aufgaben.filter((a) => a.faellig.faellig_am !== null && !dran.includes(a)).sort((x, y) => (x.faellig.faellig_am! < y.faellig.faellig_am! ? -1 : 1))[0];
	return {
		heute: heute(),
		// Derselbe Abruf liest die Zustände. Ein gespeicherter Zugang allein ist kein Lebenszeichen.
		ha_verbunden: b.ok,
		zahlen: { ueberfaellig: n('ueberfaellig'), woche: n('woche'), bald: n('bald'), spaeter: n('spaeter'), unbekannt: n('unbekannt'), jetzt: dran.length },
		wichtig_ueberfaellig: aufgaben.filter((a) => a.wichtig && a.faellig.stand === 'ueberfaellig').length,
		aufgaben: dran.map((a) => aufgabe_json(a, locals.schluessel?.haFreigaben)),
		naechste: dran[0] ? aufgabe_json(dran[0], locals.schluessel?.haFreigaben) : naechste ? aufgabe_json(naechste, locals.schluessel?.haFreigaben) : null,
		batterien: { bekannt: b.ok, ...b.zahl },
		material: { bestellen: material.filter((p) => p.fehlt > 0).length, unterwegs: material.filter((p) => p.unterwegs.length > 0).length }
	};
});
