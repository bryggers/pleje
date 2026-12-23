/**
 * Was Home Assistant für seine Mitteilungen holt (`/ha/ueberblick`), rein und
 * getestet:
 *
 * - die Zeile für den Morgen-Überblick: Frost-Aufgaben und Sonnen-Aufgaben, die
 *   heute drankommen, Wöchentliches an seinem Tag und Material, das zur Neige
 *   geht. `keine`, wenn es nichts gibt.
 * - für den Abend, was an Täglichem und Wöchentlichem noch offen ist.
 */
import { ist_taeglich } from '#lib/faellig';
import { geht_zur_neige, type Knapp } from '#lib/material';
import type { AufgabeMitStand } from './pflege';

export function morgenzeile(aufgaben: AufgabeMitStand[], material: Knapp[] = []): string {
	// HA nimmt als Zustand höchstens 255 Zeichen.
	const zeile = [frost(aufgaben), sonne(aufgaben), heute_dran(aufgaben), geht_zur_neige(material)].filter(Boolean).join(' · ');
	return !zeile ? 'keine' : zeile.length > 250 ? `${zeile.slice(0, 249)}…` : zeile;
}

const aufzaehlen = (w: string[]) => (w.length < 2 ? (w[0] ?? '') : `${w.slice(0, -1).join(', ')} und ${w.at(-1)}`);

/** „Entkalken (Kaffeemaschine)“, aber „Blumen gießen“, wenn das Gerät schon im Titel steckt. */
const benannt = (a: AufgabeMitStand) =>
	a.titel.toLocaleLowerCase('de').includes(a.geraet.name.toLocaleLowerCase('de')) ? a.titel : `${a.titel} (${a.geraet.name})`;

/** Wöchentliches an seinem Tag. Tägliches nicht: Eine Zeile, die jeden Morgen dasteht, liest niemand. */
function heute_dran(aufgaben: AufgabeMitStand[]): string {
	const dran = aufgaben.filter((a) => a.faellig.kurz && a.faellig.tage === 0 && !a.faellig.verschoben && !ist_taeglich(a.felder.intervallWert, a.felder.intervallEinheit));
	return dran.length ? `Heute dran: ${aufzaehlen(dran.map(benannt))}` : '';
}

/** Tägliches und Wöchentliches, das heute oder schon länger dran ist und noch niemand abgehakt hat. */
export const abends_offen = (aufgaben: AufgabeMitStand[]): { id: number; titel: string }[] =>
	aufgaben.filter((a) => a.faellig.kurz && (a.faellig.stand === 'woche' || a.faellig.stand === 'ueberfaellig')).map((a) => ({ id: a.id, titel: benannt(a) }));

/** Vor dem Frost vorgezogene Aufgaben, in einer Zeile. */
function frost(aufgaben: AufgabeMitStand[]): string {
	const dran = aufgaben.filter((a) => a.faellig.frost && !a.faellig.verschoben);
	if (!dran.length) return '';
	const erste = dran.map((a) => a.faellig.frost!).sort((x, y) => x.ab.localeCompare(y.ab))[0];
	const tag = new Intl.DateTimeFormat('de-DE', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${erste.ab}T00:00:00Z`));
	const geraete = [...new Set(dran.map((a) => a.geraet.name))].sort((x, y) => x.localeCompare(y, 'de'));
	return `Frost ab ${tag} (${Math.round(erste.min)} °C): ${aufzaehlen(geraete)} winterfest machen`;
}

function sonne(aufgaben: AufgabeMitStand[]): string {
	const heute = aufgaben.filter((a) => a.pv !== null && a.faellig.stand === 'woche');
	if (!heute.length) return '';
	const je_titel = new Map<string, string[]>();
	for (const a of heute) je_titel.set(a.titel, [...(je_titel.get(a.titel) ?? []), a.geraet.name].sort((x, y) => x.localeCompare(y, 'de')));
	const teile = [...je_titel].map(([titel, g]) => `${titel} (${aufzaehlen(g)})`);
	return `Genug Sonne (${Math.round(heute[0].pv!)} kWh): heute ${teile.join(', ')}`;
}
