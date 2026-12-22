<script lang="ts">
	/**
	 * „Später“: um eine Woche, einen Monat oder auf ein Datum verschieben,
	 * oder diesmal auslassen (nur wo es einen Termin gibt).
	 */
	import Formblatt from './Formblatt.svelte';
	import { auslassen, verschieben } from '#lib/erledigen';
	import { datum_lesbar, heute, plus, type Faelligkeit } from '#lib/faellig';
	import { auslassbar } from '#lib/aufgabe_form';

	let {
		aufgabe,
		offen,
		onschliessen
	}: {
		aufgabe: { id: number; titel: string; art: string; wichtig: boolean; geraet: { name: string }; faellig: Faelligkeit } | null;
		offen: boolean;
		onschliessen: () => void;
	} = $props();

	let datum = $state('');
	let fehler = $state<string | null>(null);
	let sendet = false;

	$effect(() => {
		if (offen) {
			datum = '';
			fehler = null;
		}
	});

	const vorher = $derived(aufgabe?.faellig.verschoben ? (aufgabe.faellig.faellig_am ?? '') : '');

	async function tun(f: () => Promise<string | null>) {
		if (sendet) return;
		sendet = true;
		fehler = await f();
		sendet = false;
		if (!fehler) onschliessen();
	}
	const auf = (bis: string) => aufgabe && void tun(() => verschieben(aufgabe, bis, vorher));
</script>

<Formblatt {offen} titel="Später" klein {onschliessen}>
	{#snippet links()}
		<button type="button" class="kopfknopf" onclick={onschliessen}>Abbrechen</button>
	{/snippet}

	{#if aufgabe}
		<p class="blatt-fussnote worum">{aufgabe.titel} · {aufgabe.geraet.name}</p>
		<div class="blatt-karte">
			{#each [['In 1 Woche', plus(heute(), 1, 'wochen')], ['In 1 Monat', plus(heute(), 1, 'monate')]] as [text, bis] (text)}
				<button type="button" class="blatt-zeile knopfzeile" onclick={() => auf(bis)}>
					<span>{text}</span><span class="neben">{datum_lesbar(bis, heute())}</span>
				</button>
			{/each}
			<label class="blatt-zeile">
				<span>Bis</span>
				<input
					type="date"
					bind:value={datum}
					min={plus(heute(), 1, 'tage')}
					max={plus(heute(), aufgabe.wichtig ? 1 : 24, 'monate')}
					onchange={() => datum && auf(datum)}
				/>
			</label>
		</div>
		{#if auslassbar(aufgabe.art) || aufgabe.faellig.verschoben}
			<div class="blatt-karte">
				{#if aufgabe.faellig.verschoben}
					<button type="button" class="blatt-zeile knopfzeile" onclick={() => auf('')}>Verschiebung aufheben</button>
				{/if}
				{#if auslassbar(aufgabe.art)}
					<button type="button" class="blatt-zeile knopfzeile" onclick={() => aufgabe && void tun(() => auslassen(aufgabe))}>
						Diesmal auslassen
					</button>
				{/if}
			</div>
		{/if}
		<p class="blatt-fussnote" class:blatt-fehler={!!fehler} aria-live="polite">
			{fehler ?? (aufgabe.wichtig ? 'Wichtig: höchstens um einen Monat.' : auslassbar(aufgabe.art) ? 'Auslassen zählt nicht als erledigt und steht als „Übersprungen“ im Verlauf.' : '')}
		</p>
	{/if}
</Formblatt>

<style>
	.worum {
		margin-top: 0;
	}

	.knopfzeile {
		display: flex;
		justify-content: space-between;
		width: 100%;
		border: none;
		background: none;
		color: var(--text);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.neben {
		color: var(--text-zweit);
	}
</style>
