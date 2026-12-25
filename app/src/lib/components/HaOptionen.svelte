<script lang="ts">
	/**
	 * Was Pleje aus Home Assistant benutzt, im Blatt der Verbindung. Jede
	 * Änderung wird sofort gesichert; scheitert es, steht wieder der alte Stand da.
	 */
	import { onMount } from 'svelte';
	import Schalter from './Schalter.svelte';
	import WertSuche from './WertSuche.svelte';
	import { aktion } from '#lib/aktion';
	import { pfad } from '#lib/pfad';
	import type { HaOptionen } from '#lib/server/ha_optionen';

	let o = $state<HaOptionen | null>(null);
	let fehler = $state<string | null>(null);

	async function laden() {
		const r = await fetch(pfad('/einstellungen/ha')).catch(() => null);
		const d = (await r?.json().catch(() => null)) as (HaOptionen & { fehler?: string }) | null;
		if (r?.ok) o = d;
		else fehler = d?.fehler ?? 'Keine Verbindung zu Pleje.';
	}
	onMount(() => void laden());

	async function setzen(was: string, wert: string): Promise<boolean> {
		const r = await aktion('/einstellungen?/ha_option', { was, wert });
		fehler = r.ok ? null : r.fehler;
		await laden();
		return r.ok;
	}
	/** Das Feld merkt sich die Wahl selbst: Ohne Zurückstellen stünde sie noch da, obwohl nichts gesichert ist. */
	async function wetter_setzen(feld: HTMLSelectElement) {
		if (!(await setzen('wetter', feld.value)) && o) feld.value = o.wetter;
	}
	const standard = $derived(o?.wetter_moeglich.find((w) => w.entity === o?.wetter_standard)?.name);
</script>

{#if o}
	<h3 class="blatt-kopf">Was Pleje benutzt</h3>
	<div class="blatt-karte" data-sofort>
		<label class="blatt-zeile">
			<span>Wetter</span>
			<select value={o.wetter} onchange={(e) => void wetter_setzen(e.currentTarget)} disabled={!o.wetter_moeglich.length}>
				<option value="">{standard ? `Automatisch (${standard})` : 'keins gefunden'}</option>
				{#each o.wetter_moeglich as w (w.entity)}<option value={w.entity}>{w.name}</option>{/each}
			</select>
		</label>
		{#if o.battery_notes}
			<Schalter text="Batteriewechsel zurückmelden" checked={o.batterien_melden} onchange={(an) => setzen('batterien_melden', an ? 'an' : 'aus')} />
		{/if}
	</div>
	<div class="blatt-karte" data-sofort>
		<WertSuche text="PV-Prognose" entity={o.pv} platzhalter={o.pv_standard ? 'automatisch' : 'optional'} onwahl={(w) => void setzen('pv', w.entity)} />
	</div>
	<p class="blatt-fussnote">
		Wetter für Aufgaben, die vom Frost oder von trockenen Tagen abhängen, die PV-Prognose (kWh für heute) für solche, die auf Sonne warten.
		{o.battery_notes
			? 'Zurückgemeldet setzt Pleje bei einem Wechsel das Datum in Battery Notes.'
			: 'Batterien zeigt Pleje, sobald in Home Assistant die Integration Battery Notes läuft.'}
	</p>
{/if}
{#if fehler}<p class="blatt-fussnote blatt-fehler" role="alert">{fehler}</p>{/if}
