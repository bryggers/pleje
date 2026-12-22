<script lang="ts">
	/**
	 * Wann ein Material weniger wird, für beide Material-Blätter: trägt man
	 * selbst ein, mit jedem Lauf eines Geräts oder beim Erledigen einer
	 * Aufgabe (nur beim Anlegen, danach steht das an der Aufgabe).
	 */
	import WertSuche from './WertSuche.svelte';
	import type { AufgabenWahl } from '#lib/material';

	let {
		wann = $bindable(),
		entity = $bindable(),
		erinnern_ab = $bindable(),
		menge = $bindable('1'),
		aufgaben = []
	}: {
		/** Leer, `lauf` oder die Kennung einer Aufgabe. */
		wann: string;
		entity: string;
		erinnern_ab: string;
		/** So viel braucht die gewählte Aufgabe je Mal. */
		menge?: string;
		aufgaben?: AufgabenWahl;
	} = $props();

	/** Bei einem Lauf am Tag gut eine Woche, um neue zu besorgen. */
	const VORSCHLAG = '10';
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
		<WertSuche text="Zähler" {entity} platzhalter="etwa Spülmaschine" onwahl={(w) => (entity = w.entity)} />
		<label class="blatt-zeile">
			<span>Erinnern ab</span>
			<input class="blatt-feld" type="text" inputmode="numeric" bind:value={erinnern_ab} placeholder="nie" autocomplete="off" />
		</label>
	{:else if wann}
		<label class="blatt-zeile">
			<span>Je Mal</span>
			<input class="blatt-feld" type="text" inputmode="numeric" bind:value={menge} autocomplete="off" />
		</label>
	{/if}
</div>
<p class="blatt-fussnote">
	{#if wann === 'lauf'}
		Steigt der Zähler um eins, zieht Pleje eins vom Bestand ab.
		{erinnern_ab.trim() ? `Sind nur noch ${erinnern_ab.trim()} da, erinnert es ans Nachkaufen.` : 'Ohne Zahl erinnert es nicht ans Nachkaufen.'}
	{:else if wann}
		Beim Erledigen zieht Pleje die Menge vom Bestand ab. Fehlt etwas, steht es rechtzeitig unter „Bestellen“.
	{:else}
		Pleje merkt sich den Bestand, erinnert aber nicht ans Bestellen.{aufgaben.length ? ' Zur Wahl stehen Aufgaben, die noch kein Material haben.' : ''}
	{/if}
</p>

<style>
	select {
		min-width: 0;
		max-width: 70%;
		text-overflow: ellipsis;
	}
</style>
