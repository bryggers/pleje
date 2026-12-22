/**
 * Die Zeile für den Morgen-Überblick in HA: Frost-Aufgaben und
 * Sonnen-Aufgaben, die heute drankommen, und Material, das zur Neige geht.
 * `keine`, wenn es nichts gibt. Rein, getestet.
 */
import { nachkaufen, type Posten } from '#lib/material';
import type { AufgabeMitStand } from './pflege';

export function morgenzeile(aufgaben: AufgabeMitStand[], material: Pick<Posten, 'name' | 'bestand' | 'knapp'>[] = []): string {
	// HA nimmt als Zustand höchstens 255 Zeichen.
	const zeile = [frost(aufgaben), sonne(aufgaben), nachkaufen(material)].filter(Boolean).join(' · ');
	return !zeile ? 'keine' : zeile.length > 250 ? `${zeile.slice(0, 249)}…` : zeile;
}

const aufzaehlen = (w: string[]) => (w.length < 2 ? (w[0] ?? '') : `${w.slice(0, -1).join(', ')} und ${w.at(-1)}`);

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
