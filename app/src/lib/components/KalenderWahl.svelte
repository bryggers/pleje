<script lang="ts">
	/** Einen Kalender aus Home Assistant wählen. Den gespeicherten gibt es auch dann in der Liste, wenn Home Assistant gerade schweigt. */
	import { onMount } from 'svelte';
	import { pfad } from '#lib/pfad';

	let { entity = $bindable() }: { entity: string } = $props();
	let liste = $state<{ entity: string; name: string }[]>([]);
	let hinweis = $state<string | null>(null);
	const fehlt = $derived(!!entity && !liste.some((k) => k.entity === entity));

	onMount(async () => {
		const r = await fetch(pfad('/geraete/kalender')).catch(() => null);
		const d = (await r?.json().catch(() => null)) as { verbunden?: boolean; kalender?: { entity: string; name: string }[]; fehler?: string } | null;
		liste = d?.kalender ?? [];
		hinweis = !r?.ok
			? (d?.fehler ?? 'Keine Verbindung zu Pleje.')
			: d?.verbunden === false
				? 'Dafür unter Einstellungen › Verbindungen Home Assistant verbinden.'
				: liste.length
					? null
					: 'In Home Assistant gibt es noch keinen Kalender.';
	});
</script>

<label class="blatt-zeile">
	<span>Kalender</span>
	<select bind:value={entity}>
		<option value="" disabled>wählen</option>
		{#if fehlt}<option value={entity}>{entity}</option>{/if}
		{#each liste as k (k.entity)}<option value={k.entity}>{k.name}</option>{/each}
	</select>
</label>
{#if hinweis}<p class="blatt-zeile klein">{hinweis}</p>{/if}

<style>
	.klein {
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}
</style>
