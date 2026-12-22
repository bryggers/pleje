<script lang="ts">
	/**
	 * Wann ein Material weniger wird, für beide Material-Blätter: trägt man
	 * selbst ein, mit jedem Lauf eines Geräts oder beim Erledigen einer
	 * Aufgabe (nur beim Anlegen, danach steht das an der Aufgabe).
	 */
	import WertSuche from './WertSuche.svelte';
	import { geraet_zum_wert, type AufgabenWahl, type GeraetWahl } from '#lib/material';

	let {
		wann = $bindable(),
		entity = $bindable(),
		geraet = $bindable(),
		erinnern_ab = $bindable(),
		menge = $bindable('1'),
		geraete,
		aufgaben = []
	}: {
		/** Leer, `lauf` oder die Kennung einer Aufgabe. */
		wann: string;
		entity: string;
		/** Kennung des Geräts, bei dem es steht, oder leer. Mit Aufgabe zählt deren Gerät. */
		geraet: string;
		/** Das Feld steht beim Bestand. Hier nur der Vorschlag, sobald es je Lauf weniger wird. */
		erinnern_ab: string;
		/** So viel braucht die gewählte Aufgabe je Mal. */
		menge?: string;
		geraete: GeraetWahl[];
		aufgaben?: AufgabenWahl;
	} = $props();

	/** Bei einem Lauf am Tag gut eine Woche, um neue zu besorgen. */
	const VORSCHLAG = '10';

	function zaehler_gewaehlt(w: { entity: string; name: string }) {
		entity = w.entity;
		geraet = String(geraet_zum_wert(w.name, geraete)?.id ?? geraet);
	}
</script>

<h3 class="blatt-kopf">Verbrauch</h3>
<div class="blatt-karte">
	<label class="blatt-zeile">
		<span>Wann</span>
		<select bind:value={wann} onchange={() => wann === 'lauf' && (erinnern_ab ||= VORSCHLAG)}>
			<option value="">trage ich selbst ein</option>
			<option value="lauf">mit jedem Lauf</option>
			{#each aufgaben as g (g.id)}
				<optgroup label={g.geraet}>
					{#each g.aufgaben as a (a.id)}<option value={String(a.id)}>{a.titel}</option>{/each}
				</optgroup>
			{/each}
		</select>
	</label>
	{#if wann === 'lauf'}
		<WertSuche text="Zähler" {entity} platzhalter="etwa Spülmaschine" onwahl={zaehler_gewaehlt} />
	{:else if wann}
		<label class="blatt-zeile">
			<span>Je Mal</span>
			<input class="blatt-feld" type="text" inputmode="numeric" bind:value={menge} autocomplete="off" />
		</label>
	{/if}
	{#if !wann || wann === 'lauf'}
		<label class="blatt-zeile">
			<span>Gerät</span>
			<select bind:value={geraet}>
				<option value="">keins</option>
				{#each geraete as g (g.id)}<option value={String(g.id)}>{g.name}</option>{/each}
			</select>
		</label>
	{/if}
</div>
<p class="blatt-fussnote">
	{#if wann === 'lauf'}
		Steigt der Zähler um eins, zieht Pleje eins vom Bestand ab.
	{:else if wann}
		Beim Erledigen zieht Pleje die Menge vom Bestand ab. Fehlt etwas, steht es rechtzeitig unter „Bestellen“.
	{:else}
		Pleje zieht nichts ab, den Bestand änderst du selbst.{aufgaben.length ? ' Zur Wahl stehen Aufgaben, die noch kein Material haben.' : ''}
	{/if}
</p>

<style>
	select {
		min-width: 0;
		max-width: 70%;
		text-overflow: ellipsis;
	}
</style>
