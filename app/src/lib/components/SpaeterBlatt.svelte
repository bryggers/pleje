<script lang="ts">
	/**
	 * „Später“: um eine Woche, einen Monat oder auf ein Datum verschieben,
	 * oder diesmal auslassen (nur wo es einen Termin gibt).
	 */
	import Formblatt from './Formblatt.svelte';
	import { auslassen, verschieben } from '#lib/erledigen';
	import { datum_lesbar, heute, plus, type Faelligkeit } from '#lib/faellig';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { auslassbar, NACH_HEUTE } from '#lib/aufgabe_form';
	import { fest } from '#lib/umbruch';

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
	/** Beim Öffnen frisch: Das Fenster kann seit Tagen offen sein. */
	let tag = $state(heute());
	let fehler = $state<string | null>(null);
	let sendet = $state(false);

	$effect(() => {
		if (offen) {
			datum = '';
			tag = heute();
			fehler = null;
		}
	});

	const vorher = $derived(aufgabe?.faellig.verschoben ? (aufgabe.faellig.faellig_am ?? '') : '');

	async function tun(f: () => Promise<string | null>) {
		if (sendet || !aufgabe) return;
		sendet = true;
		const { id, titel } = aufgabe;
		const nein = await f();
		sendet = false;
		// Ist das Blatt schon zu oder zeigt eine andere Aufgabe, gehört die Meldung nicht hinein.
		if (!offen || aufgabe?.id !== id) return void (nein && hinweis_zeigen({ text: `„${titel}“: ${nein}` }));
		fehler = nein;
		if (!nein) onschliessen();
	}
	/** iOS trägt beim Öffnen des Kalenders sofort heute ein und meldet jeden angetippten Tag. Dort zählt, was dasteht, wenn er zugeht. */
	const kalender = () => matchMedia('(pointer: coarse)').matches;
	function kalender_zu() {
		if (!kalender() || !datum) return;
		if (datum > tag) auf(datum);
		else datum = '';
	}
	const auf = (bis: string) => aufgabe && void tun(() => verschieben(aufgabe, bis, vorher));

	let gedrueckt = false;
	/**
	 * Chromium meldet das Datum mit jeder Ziffer und jedem Pfeil, erst „0002“, dann „0020“: Bis es nach heute
	 * liegt, ist noch jemand dabei. Safari meldet es mit Enter oder wenn das Feld den Fokus verliert. Nimmt ihm
	 * den ein Klick, gilt erst, was der tut: „Abbrechen“ verschöbe sonst trotzdem.
	 */
	function getippt(e: Event) {
		if (kalender() || datum < morgen) return;
		const jetzt = () => offen && !sendet && auf(datum);
		if (gedrueckt && document.activeElement !== e.currentTarget) window.addEventListener('pointerup', () => setTimeout(jetzt), { once: true });
		else jetzt();
	}

	/** Wer es mit Enter abschickt, ist fertig und soll erfahren, warum nichts geschieht. */
	function eingabetaste(e: KeyboardEvent) {
		if (e.key === 'Enter' && datum && datum < morgen) fehler = NACH_HEUTE;
	}

	/** Nach einem Kalender nur bis zum Termin: Danach ist der Müll weg, und der nächste fiele still aus. */
	const termin = $derived(aufgabe?.faellig.termin ?? null);
	const morgen = $derived(plus(tag, 1, 'tage'));
	const wahl = $derived(
		(termin ? [['Morgen', morgen], ['In 1\u00a0Woche', plus(tag, 1, 'wochen')]] : [['In 1\u00a0Woche', plus(tag, 1, 'wochen')], ['In 1\u00a0Monat', plus(tag, 1, 'monate')]]).filter(([, bis]) => !termin || bis <= termin)
	);
	const spaetestens = $derived([plus(tag, aufgabe?.wichtig ? 1 : 24, 'monate'), ...(termin ? [termin] : [])].sort()[0]);
</script>

<svelte:window onpointerdowncapture={() => (gedrueckt = true)} onpointerupcapture={() => (gedrueckt = false)} onpointercancelcapture={() => (gedrueckt = false)} />

<Formblatt {offen} titel="Später" klein {onschliessen}>
	{#snippet links()}
		<button type="button" class="kopfknopf" onclick={onschliessen}>Abbrechen</button>
	{/snippet}

	{#if aufgabe}
		<p class="blatt-fussnote worum">{fest(aufgabe.titel)}&nbsp;· {termin ? aufgabe.faellig.rhythmus : aufgabe.geraet.name}</p>
		{#if morgen <= spaetestens}
			<div class="blatt-karte" class:laeuft={sendet} inert={sendet}>
				{#each wahl as [text, bis] (text)}
					<button type="button" class="blatt-zeile knopfzeile" onclick={() => auf(bis)}>
						<span>{text}</span><span class="neben">{datum_lesbar(bis, tag)}</span>
					</button>
				{/each}
				<!-- Bleibt nur ein Tag, steht er schon darüber. -->
				{#if morgen < spaetestens}
					<label class="blatt-zeile">
						<span>Bis</span>
						<input
							type="date"
							bind:value={datum}
							min={morgen}
							max={spaetestens}
							oninput={() => (fehler = null)}
							onchange={getippt}
							onkeydown={eingabetaste}
							onblur={kalender_zu}
						/>
					</label>
				{/if}
			</div>
		{/if}
		{#if auslassbar(aufgabe.art) || aufgabe.faellig.verschoben}
			<div class="blatt-karte" class:laeuft={sendet} inert={sendet}>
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
		{#if fehler}
			<p class="blatt-fussnote blatt-fehler" role="alert">{fehler}</p>
		{:else}
			<p class="blatt-fussnote">{aufgabe.wichtig ? 'Wichtig: höchstens um einen Monat.' : auslassbar(aufgabe.art) ? 'Auslassen zählt nicht als erledigt und steht als „Übersprungen“ im Verlauf.' : ''}</p>
		{/if}
	{/if}
</Formblatt>

<style>
	.worum {
		margin-top: 0;
	}

	/* Unterwegs zum Server. */
	.laeuft {
		opacity: 0.5;
	}

	.knopfzeile {
		display: flex;
		/* Passt das Datum nicht mehr daneben, steht es darunter. */
		flex-wrap: wrap;
		row-gap: 2px;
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
