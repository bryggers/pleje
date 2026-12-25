<script lang="ts">
	import Seite from '#lib/components/Seite.svelte';
	import ArtSymbol from '#lib/components/ArtSymbol.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { pfad } from '#lib/pfad';
	import { fest } from '#lib/umbruch';

	let { data } = $props();

	const titel = $derived(
		new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${data.monat}-01T00:00:00Z`))
	);
	const n = $derived(data.eintraege.length);
</script>

<svelte:head><title>{titel} – Pleje</title></svelte:head>

<Seite {titel} zurueck={{ href: '/faellig/jahr', text: 'Jahr' }}>
	<p class="unter">
		{n === 1 ? '1\u00a0Aufgabe' : `${n}\u00a0Aufgaben`}{data.monatlich ? `, dazu ${data.monatlich}\u00a0monatliche` : ''}
	</p>
	<ul class="liste" style:--trenner-links="57px">
		{#each data.eintraege as e (e.id)}
			<li>
				<a class="zeile" href={pfad(`/geraete/${e.geraet.id}?von=/faellig`)}>
					<ArtSymbol schluessel={e.geraet.art} />
					<div class="inhalt">
						<div class="haupt">{fest(e.titel)}</div>
						<div class="neben">{e.geraet.name}{e.wie === 'bei Sonne' ? '\u00a0· bei Sonne' : ''}</div>
					</div>
					<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
				</a>
			</li>
		{/each}
	</ul>
</Seite>

<style>
	.unter {
		margin: calc(-1 * var(--raum-3)) 0 var(--raum-4);
		color: var(--text-zweit);
		font-size: var(--unterzeile);
	}
</style>
