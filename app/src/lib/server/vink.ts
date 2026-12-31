/**
 * Vink, die App für Alarme. Pleje meldet dort, was nicht liegen bleiben
 * darf: überfällige *wichtige* Aufgaben und leere Batterien, für die keine
 * Zellen da sind. Vink schickt daraus die Mitteilungen aufs Handy, Pleje
 * selbst nur einmal die Woche (woche.ts).
 *
 * Gemeldet wird immer der ganze Stand (`PUT /api/v1/alarme`): Was fehlt,
 * gilt in Vink als behoben. Deshalb schadet es nicht, ihn alle fünf Minuten
 * zu wiederholen, und ein Neustart auf einer der beiden Seiten macht nichts
 * kaputt. Umgekehrt darf nichts nur deshalb fehlen, weil Home Assistant oder
 * Styr gerade nicht antworten: Dann gilt für diesen Teil der letzte Stand.
 *
 * Wer die Zahlen über METRIK_URL schickt und die Alarme daraus selbst baut,
 * schaltet das Melden in den Einstellungen aus, sonst kommt alles doppelt.
 */
import { einstellung_lesen, einstellung_setzen } from './einstellung';
import { zuhoeren } from './ereignisse';
import { ha } from './ha';
import { direkte_origin_lesen } from './ingress';
import { ohne_ersatz } from './metriken';
import { aufgaben_mit_stand, batterien_mit_stand, type AufgabeMitStand } from './pflege';
import { styr } from './styr';
import { vm_bereit } from './vm';
import { kopf, verbindung, type Zugang } from './zugang';
import { schlicht } from '#lib/umbruch';
import { vink_deuten } from '#lib/zugang';
import { grund } from './log';

export const vink = verbindung({
	dienst: 'vink',
	name: 'Vink',
	schluessel: 'den Schlüssel',
	beispiel: 'https://vink.example.net',
	umgebung: () => ({}),
	pfad: '/api/v1/info',
	deuten: vink_deuten
});

export type Alarm = { labels: Record<string, string>; annotations: Record<string, string>; startsAt?: string };

type Batterien = Pick<Awaited<ReturnType<typeof batterien_mit_stand>>, 'liste' | 'styr' | 'zettel'>;

/** In den Labels nur, was sich nicht ändert: Daran erkennt Vink denselben Alarm wieder. */
export function pflege_alarme(aufgaben: (Pick<AufgabeMitStand, 'id' | 'titel' | 'wichtig' | 'geraet' | 'faellig'> & Partial<Pick<AufgabeMitStand, 'termine'>>)[], adresse: string | null): Alarm[] {
	return aufgaben
		.filter((a) => a.wichtig && a.faellig.stand === 'ueberfaellig')
		.map((a) => ({
			labels: { alertname: 'PflegeUeberfaellig', severity: 'warning', quelle: 'pleje', aufgabe_id: String(a.id) },
			annotations: {
				summary: `${a.geraet.name}: ${a.titel} ist überfällig`,
				description: `${a.titel} (${a.termine?.[0]?.was ?? a.geraet.name}), ${schlicht(a.faellig.rechts)}. In Pleje erledigen oder verschieben.`,
				...(adresse ? { pleje: `${adresse}/geraete/${a.geraet.id}` } : {})
			},
			...(a.faellig.faellig_am ? { startsAt: `${a.faellig.faellig_am}T00:00:00Z` } : {})
		}));
}

export function batterie_alarme(b: Batterien, adresse: string | null): Alarm[] {
	const vorrat = b.styr ? new Map(b.zettel.map((x) => [x.typ, { menge: x.vorrat ?? 0, auf_der_liste: x.auf_der_liste }])) : null;
	return [...(ohne_ersatz(b.liste, vorrat) ?? [])].map(([typ, n]) => ({
		labels: { alertname: 'BatterieOhneErsatz', severity: 'warning', quelle: 'pleje', zelltyp: typ },
		annotations: {
			summary: `${typ}: ${n === 1 ? 'Eine Zelle fehlt' : `${n} Zellen fehlen`}`,
			description: `Für leere Batterien fehlen ${n} × ${typ}. Im Vorrat liegt nicht genug, und auf der Einkaufsliste steht nichts.`,
			...(adresse ? { pleje: `${adresse}/batterien` } : {})
		}
	}));
}

/** Der letzte bekannte Stand, je Aufgabe und für die Batterien; `null` = seit dem Start noch keinen gesehen. */
let aufgaben_zuletzt = new Map<number, { alarm: Alarm; letzte: string | null }>();
let batterien_zuletzt: Alarm[] | null = null;
/** Was Vink zuletzt bekommen hat, und ob es klappte (eine Störung steht nur einmal im Log). */
let geschickt: string | null = null;
let gestoert = false;
/** Unter diesem Zugang steht in Vink etwas von Pleje. Bekommt Pleje einen anderen oder meldet nicht mehr, wird es dort zurückgenommen, notfalls beim nächsten Mal. */
let offen_bei: Zugang | null = null;
/** Eine Antwort auf eine frühere Meldung darf den getrennten Zugang nicht wieder vormerken. */
let verbindungsstand = 0;
/** So lange wartet Pleje nach dem Start auf ein vollständiges Bild, bevor es das Unvollständige meldet. */
const GEDULD_MS = 15 * 60_000;
let seit = Date.now();

/**
 * Überfälliges, dazu was zuletzt überfällig war und gerade keinen Wert hat,
 * solange dessen Quelle noch verbunden ist und es niemand abgehakt hat. Nur
 * für Aufgaben mit einem Wert von außen: Bei allen anderen heißt
 * „unbekannt“, dass es nichts mehr zu tun gibt.
 */
async function aufgaben_jetzt(adresse: string | null): Promise<{ liste: Alarm[]; vollstaendig: boolean }> {
	const [aufgaben, mit_ha] = await Promise.all([aufgaben_mit_stand(), ha.bereit()]);
	const neu: typeof aufgaben_zuletzt = new Map();
	let vollstaendig = true;
	for (const a of aufgaben) {
		const alt = aufgaben_zuletzt.get(a.id);
		const [alarm] = pflege_alarme([a], adresse);
		const quelle_da = a.felder.entity ? (a.felder.entity.startsWith('vm:') ? vm_bereit() : mit_ha) : false;
		if (alarm) neu.set(a.id, { alarm, letzte: a.letzte });
		// Einen Kalender kennt Pleje auch, wenn Home Assistant schweigt. „Kein Wert“ heißt dort, dass es ihn nicht mehr gibt.
		else if (quelle_da && a.wichtig && a.faellig.stand === 'unbekannt' && a.art !== 'kalender') {
			if (alt && a.letzte === alt.letzte) neu.set(a.id, alt);
			else if (!alt) vollstaendig = false;
		}
	}
	aufgaben_zuletzt = neu;
	return { liste: [...neu.values()].map((x) => x.alarm), vollstaendig };
}

/** `null`, solange nach einem Neustart noch nie alles geantwortet hat. */
async function batterien_jetzt(adresse: string | null): Promise<Alarm[] | null> {
	const [b, mit_ha, mit_styr] = await Promise.all([batterien_mit_stand(), ha.bereit(), styr.bereit()]);
	// Ohne Batterien aus HA oder ohne Vorrat aus Styr gibt es diesen Alarm nicht.
	if (!mit_ha || !mit_styr) batterien_zuletzt = [];
	else if (b.ok && b.styr) batterien_zuletzt = batterie_alarme(b, adresse);
	else if (b.ok && batterien_zuletzt) {
		// Styr schweigt: Ob neue Zellen da sind, weiß gerade niemand. Sicher ist nur, was keiner mehr braucht.
		const gebraucht = new Set(b.liste.filter((x) => x.leer).map((x) => x.zelltyp));
		batterien_zuletzt = batterien_zuletzt.filter((a) => gebraucht.has(a.labels.zelltyp));
	}
	return batterien_zuletzt;
}

export const vink_meldet = async () => (await einstellung_lesen('vink_melden')) !== 'aus';

async function schicken(z: Zugang, liste: Alarm[]) {
	const r = await fetch(`${z.url}/api/v1/alarme`, {
		method: 'PUT',
		headers: kopf(z),
		body: JSON.stringify({ alarme: liste }),
		redirect: 'manual',
		signal: AbortSignal.timeout(8000)
	});
	if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { abgelehnt: r.status === 401 || r.status === 403 });
}

/** Eins nach dem anderen: Sonst überholt ein kurzer Lauf einen langen, und Vink bekommt den alten Stand zuletzt. */
let lauf: Promise<unknown> = Promise.resolve();
/** `nur_neues`: nach einer Änderung in Pleje; ohne läuft die Wiederholung alle fünf Minuten. */
export function alarme_melden(o: { nur_neues?: boolean } = {}): Promise<Alarm[] | null> {
	const p = lauf.then(() => melden(o));
	lauf = p.catch(() => undefined);
	return p;
}

async function melden({ nur_neues = false }: { nur_neues?: boolean }): Promise<Alarm[] | null> {
	const stand = verbindungsstand;
	const jetzt_z = (await vink_meldet()) ? await vink.lesen() : null;
	if (offen_bei && (offen_bei.url !== jetzt_z?.url || offen_bei.schluessel !== jetzt_z.schluessel)) await alarme_zuruecknehmen(offen_bei);
	if (!jetzt_z) return null;
	const adresse = direkte_origin_lesen();
	const [aufgaben, batterien] = await Promise.all([aufgaben_jetzt(adresse), batterien_jetzt(adresse)]);
	// Vink behält, was es hat. Ein halber Stand hieße dort: Der Rest ist behoben.
	if ((batterien === null || !aufgaben.vollstaendig) && Date.now() - seit < GEDULD_MS) return null;
	const liste = [...aufgaben.liste, ...(batterien ?? [])];
	const jetzt = JSON.stringify(liste);
	if (nur_neues && jetzt === geschickt) return liste;
	// Das Sammeln kann dauern. Hat inzwischen jemand getrennt oder ausgeschaltet, ist in Vink schon alles zurückgenommen.
	const z = await vink.lesen();
	if (!z || !(await vink_meldet()) || stand !== verbindungsstand) return null;
	try {
		await schicken(z, liste);
		if (stand !== verbindungsstand) return null;
		geschickt = jetzt;
		offen_bei = liste.length ? z : null;
		if (gestoert) console.log('Pleje: Vink nimmt wieder an.');
		gestoert = false;
	} catch (e) {
		if (stand !== verbindungsstand) return null;
		if (!gestoert) console.warn('Pleje: Vink nimmt die Alarme nicht an:', grund(e));
		gestoert = true;
	}
	return liste;
}

/** Trennt Vink selbst, hat es seine Alarme schon beendet und den Schlüssel widerrufen. */
export async function vink_getrennt(z: Zugang, von_vink: boolean) {
	verbindungsstand++;
	if (!von_vink && (await vink_meldet())) return alarme_zuruecknehmen(z);
	if (von_vink && offen_bei?.url === z.url && offen_bei.schluessel === z.schluessel) offen_bei = null;
	geschickt = null;
}

/** Nach dem Trennen oder Ausschalten: Was Pleje gemeldet hat, soll in Vink nicht stehen bleiben. */
async function alarme_zuruecknehmen(z: Zugang | null) {
	if (z) {
		try {
			await schicken(z, []);
			if (offen_bei?.url === z.url && offen_bei.schluessel === z.schluessel) offen_bei = null;
		} catch (e) {
			console.warn('Pleje: Vink hat die Rücknahme nicht bekommen:', grund(e));
			// Der Schlüssel gilt dort nicht mehr, und mit ihm endeten seine Alarme: nicht alle fünf Minuten wieder anklopfen.
			if ((e as { abgelehnt?: boolean }).abgelehnt && offen_bei?.schluessel === z.schluessel) offen_bei = null;
		}
	}
	geschickt = null;
}

export async function vink_melden_setzen(an: boolean) {
	const vorher = await vink_meldet();
	await einstellung_setzen('vink_melden', an ? null : 'aus');
	if (an) await alarme_melden();
	else if (vorher) await alarme_zuruecknehmen(await vink.lesen());
}

let abgemeldet: (() => void) | null = null;
/** Erledigt jemand etwas, soll der Alarm nicht noch fünf Minuten stehen: gleich melden, gebündelt. */
export function vink_starten() {
	if (abgemeldet) return;
	let warten: ReturnType<typeof setTimeout> | undefined;
	abgemeldet = zuhoeren((e) => {
		if (e.art !== 'pflege' && e.art !== 'batterien') return;
		clearTimeout(warten);
		warten = setTimeout(() => void alarme_melden({ nur_neues: true }).catch((f) => console.warn('Pleje: Alarme an Vink:', grund(f))), 1500);
		warten.unref();
	});
}

/** Für Tests: wie frisch gestartet. */
export function vink_vergessen(start = Date.now()) {
	aufgaben_zuletzt = new Map();
	batterien_zuletzt = null;
	geschickt = null;
	gestoert = false;
	offen_bei = null;
	seit = start;
}
