/**
 * VictoriaMetrics (lesen) und vmalert, freiwillig (docs/monitoring.md).
 * Home Assistant schreibt nur bei Änderung, deshalb
 * immer `last_over_time(...)` mit Fenster; `entity_id` ohne Domain.
 */
import { VMALERT_URL, VM_URL } from '$app/env/private';
import { gemerkt, json_holen } from './abruf';
import { tagesende } from '#lib/faellig';

export const vm_bereit = () => Boolean(VM_URL);
export const vmalert_bereit = () => Boolean(VMALERT_URL);

type Antwort = { data: { result: { metric: Record<string, string>; value: [number, string] }[] } };

/** Erster Wert einer Abfrage, optional zu einem Zeitpunkt (Sekunden). */
export async function vm_wert(abfrage: string, zeit?: number): Promise<number | null> {
	if (!VM_URL) return null;
	const p = new URLSearchParams({ query: abfrage });
	if (zeit) p.set('time', String(Math.floor(zeit)));
	const r = await gemerkt(`vm:${p}`, () => json_holen<Antwort>(`${VM_URL}/api/v1/query?${p}`));
	const w = r.data.result[0]?.value[1];
	return w === undefined || Number.isNaN(Number(w)) ? null : Number(w);
}

/**
 * Metrikname einer HA-Entity (`cycles_value`, `%_value`, `state_value`),
 * aus den Reihen der letzten 40 Tage (HA schreibt nur bei Änderung). Eine Suche über `__name__=~` in
 * einem langen Fenster bricht nach 30 s ab.
 */
export async function metrik_von(objekt: string): Promise<string | null> {
	// Gefundene Namen sechs Stunden merken, fehlende nicht: Die Reihe kann gleich kommen.
	return gemerkt(
		`vm:name:${objekt}`,
		async () => {
			const p = new URLSearchParams({ 'match[]': `{entity_id="${objekt}", __name__=~".*_value"}`, start: String(Math.floor(Date.now() / 1000 - 40 * 86400)) });
			const r = await json_holen<{ data: { __name__: string }[] }>(`${VM_URL}/api/v1/series?${p}`);
			const name = r.data.find((x) => x.__name__ !== 'ha_entity_info')?.__name__;
			if (!name) throw new Error(`keine Reihe für ${objekt}`);
			return name;
		},
		6 * 3600_000
	).catch(() => null);
}

/** Die Reihe einer HA-Entity in VM, als Selektor. */
export async function reihe(objekt: string): Promise<string | null> {
	const name = await metrik_von(objekt);
	return name ? `{__name__="${name}", entity_id="${objekt}"}` : null;
}

/**
 * Stand eines HA-Zählers am Ende eines Tages (Berlin), aus VM. Schaut bis
 * 60 Tage zurück; hat sich der Zähler davor länger nicht bewegt, ist der
 * Stand unbekannt.
 */
export async function zaehler_am(entity: string, tag: string): Promise<number | null> {
	if (!VM_URL) return null;
	const objekt = entity.split('.')[1] ?? entity;
	const r = await reihe(objekt);
	if (!r) return null;
	// Heute: jetzt, nicht Mitternacht – Abfragen in der Zukunft liefern nichts.
	const ende = Math.min(tagesende(tag).getTime(), Date.now()) / 1000;
	return vm_wert(`last_over_time(${r}[60d])`, ende);
}

type Bereich = { data: { result: { values: [number, string][] }[] } };

/** Stündliche Werte einer Abfrage zwischen zwei Zeitpunkten (Sekunden). */
export async function vm_verlauf(abfrage: string, von: number, bis: number): Promise<[number, number][]> {
	if (!VM_URL) return [];
	const p = new URLSearchParams({ query: abfrage, start: String(Math.floor(von)), end: String(Math.floor(bis)), step: '1h' });
	const r = await json_holen<Bereich>(`${VM_URL}/api/v1/query_range?${p}`);
	return (r.data.result[0]?.values ?? []).map(([t, w]) => [t, Number(w)]);
}

type Alarme = { data: { alerts: { labels: Record<string, string>; activeAt: string; state: string }[] } };

/** Geräte ohne Lebenszeichen laut vmalert, nach Gerätename: seit wann. */
export async function stumme_geraete(): Promise<Map<string, string>> {
	const m = new Map<string, string>();
	if (!VMALERT_URL) return m;
	const r = await gemerkt('vmalert:alerts', () => json_holen<Alarme>(`${VMALERT_URL}/api/v1/alerts`));
	for (const a of r.data.alerts) {
		if (!/^(ZigbeeGeraetStumm|HomematicGeraetStumm)$/.test(a.labels.alertname ?? '')) continue;
		const name = a.labels.device;
		if (name && (!m.has(name) || a.activeAt < m.get(name)!)) m.set(name, a.activeAt);
	}
	return m;
}
