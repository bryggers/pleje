<script lang="ts">
	/** Tab „Material“: alles mit Bestand, Fehlendes und Bestelltes oben; ein Tipp öffnet es zum Zählen und Bestellen, ＋ legt neues an. */
	import { slide } from 'svelte/transition';
	import Seite from '#lib/components/Seite.svelte';
	import Leer from '#lib/components/Leer.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import MaterialListe from '#lib/components/MaterialListe.svelte';
	import MaterialNeuBlatt from '#lib/components/MaterialNeuBlatt.svelte';
	import EinstellungenKnopf from '#lib/components/EinstellungenKnopf.svelte';
	import Gruppenkopf from '#lib/components/Gruppenkopf.svelte';
	import { gleiten } from '#lib/gleiten';
	import { zu_bestellen } from '#lib/material';

	let { data } = $props();
	let neu = $state(false);

	const dran = $derived(data.material.filter(zu_bestellen));
	const rest = $derived(data.material.filter((p) => !zu_bestellen(p)));
</script>

<svelte:head><title>Material – Pleje</title></svelte:head>

<Seite titel="Material">
	{#snippet rechts()}
		<button type="button" class="neu" aria-label="Neues Material" onclick={() => (neu = true)}><Symbol name="plus" groesse="1.3em" /></button>
		<EinstellungenKnopf />
	{/snippet}

	{#if dran.length}
		<section class="gruppe" aria-label="Bestellen" transition:slide={gleiten()}>
			<Gruppenkopf titel="Bestellen" zahl={dran.length} />
			<MaterialListe posten={dran} geraete={data.geraete} />
		</section>
	{/if}
	{#if rest.length}
		<section class="gruppe" aria-label="Vorhanden" transition:slide={gleiten()}>
			<Gruppenkopf titel={dran.length ? 'Alles andere' : 'Bestand'} zahl={rest.length} />
			<MaterialListe posten={rest} geraete={data.geraete} />
		</section>
	{/if}
	{#if data.material.length}
		<p class="fussnote">Batterien zählt Styr.</p>
	{:else}
		<Leer symbol="material" titel="Noch kein Material" text="Oben mit ＋ anlegen, etwa Filter oder Entkalker." />
	{/if}
</Seite>

<MaterialNeuBlatt offen={neu} aufgaben={data.aufgaben} geraete={data.geraete} onschliessen={() => (neu = false)} />

<style>
	.neu {
		display: grid;
		place-items: center;
		width: var(--treffflaeche);
		height: var(--treffflaeche);
		border: none;
		background: none;
		color: var(--akzent);
		cursor: pointer;
	}

	.fussnote {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		padding: 0 var(--raum-4);
	}
</style>
