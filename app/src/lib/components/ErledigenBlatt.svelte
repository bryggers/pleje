<script lang="ts">
	/**
	 * „Erledigt“ mit Datum, Kosten und Notiz (Plan, Vorschau „Erledigen“).
	 * Das Datum darf zurückliegen: So trägt man beim Einrichten ein, wann
	 * der Filter zuletzt getauscht wurde, und Pleje rechnet ab dort.
	 * Danach ein Hinweis mit Rückgängig, wie beim Wischen.
	 */
	import Formblatt from './Formblatt.svelte';
	import AnleitungBlatt from './AnleitungBlatt.svelte';
	import { hat_anleitung, schritte, type Anleitung } from '#lib/anleitung';
	import { aktion } from '#lib/aktion';
	import { aufgabe_felder, erledigt_melden, type ErledigtAntwort } from '#lib/erledigen';
	import { heute, plus } from '#lib/faellig';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { bestand_text, fehlmenge, genug, type Material } from '#lib/material';
	import { laden } from '#lib/nachlesen';
	import Schalter from './Schalter.svelte';
	import { fest } from '#lib/umbruch';
	import { EIN_SATZ } from '#lib/vorlesen';
	import { zuletzt as bis_zuletzt } from '#lib/zuletzt.svelte';

	let {
		aufgabe,
		onschliessen,
		onbearbeiten
	}: {
		aufgabe: { id: number; titel: string; geraet: { name: string }; faellig: { rhythmus: string; danach?: string; termin?: string }; anleitung: Anleitung; art: string; material: Material | null } | null;
		onschliessen: () => void;
		/** Auf der Geräteseite: von hier zum Bearbeiten. */
		onbearbeiten?: (id: number) => void;
	} = $props();

	/** Beim Hinausfahren steht noch da, worum es ging. */
	const gezeigt = bis_zuletzt(() => aufgabe);

	let blatt: Formblatt | undefined = $state();
	let anleitung_offen = $state(false);
	let am = $state(heute());
	/** Wer weit Zurückliegendes nachträgt, hat das Material längst verbraucht. Hat jemand den Schalter selbst gestellt, gilt das. */
	let gestellt = $state<boolean | null>(null);
	const ausbuchen = $derived(gestellt ?? am >= plus(heute(), -7, 'tage'));

	let kosten = $state('');
	let notiz = $state('');
	let fehler = $state<string | null>(null);
	let sendet = $state(false);

	// Jedes Öffnen beginnt leer.
	let zuletzt: number | null = null;
	$effect(() => {
		if (aufgabe && aufgabe.id !== zuletzt) {
			am = heute();
			kosten = '';
			notiz = '';
			gestellt = null;
			fehler = null;
		}
		if (!aufgabe) anleitung_offen = false;
		zuletzt = aufgabe?.id ?? null;
	});

	async function sichern(e: SubmitEvent) {
		e.preventDefault();
		if (!aufgabe || sendet) return;
		sendet = true;
		const { id, titel } = aufgabe;
		const r = await aktion<ErledigtAntwort>('/faellig?/erledigen', {
			...aufgabe_felder(aufgabe),
			am,
			kosten,
			notiz,
			ausbuchen: ausbuchen ? '1' : ''
		});
		sendet = false;
		/** Inzwischen kann das Blatt zu sein oder schon eine andere Aufgabe zeigen. */
		const noch_da = aufgabe?.id === id;
		if (!r.ok) {
			if (noch_da) fehler = r.fehler;
			else hinweis_zeigen({ text: `„${titel}“: ${r.fehler}` });
			return;
		}
		if (noch_da) onschliessen();
		erledigt_melden(titel, r.daten);
		await laden();
	}

</script>

<Formblatt bind:this={blatt} fragt offen={!!aufgabe} titel="Erledigt" klein {onschliessen} onweg={gezeigt.leeren}>
	{#snippet links(weg)}
		<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="submit" form="erledigen" class="kopfknopf fett" aria-disabled={sendet}>{sendet ? 'Sichert …' : 'Sichern'}</button>
	{/snippet}

	{#if gezeigt.wert}
		{@const x = gezeigt.wert}
		<form id="erledigen" onsubmit={sichern} oninput={() => (fehler = null)} novalidate>
			<p class="blatt-fussnote worum">{fest(x.titel)}&nbsp;· {x.art === 'kalender' ? x.faellig.rhythmus : x.geraet.name}</p>
			{#if hat_anleitung(x.anleitung)}
				{@const a = x.anleitung}
				{#if a.schritte}
					<h3 class="blatt-kopf">So geht’s</h3>
					<div class="blatt-karte">
						<ol class="schritte">
							{#each schritte(a.schritte) as s, i (i)}<li>{fest(s)}</li>{/each}
						</ol>
					</div>
				{/if}
				<div class="blatt-karte">
					<button type="button" class="blatt-knopfzeile" onclick={() => (anleitung_offen = true)}>
						{[a.teilenummer || a.url ? 'Material' : '', a.fotos.length === 1 ? '1\u00a0Foto' : a.fotos.length ? `${a.fotos.length}\u00a0Fotos` : '']
							.filter(Boolean)
							.join(' und ') || 'Anleitung'} zeigen
					</button>
				</div>
			{/if}
			{#if x.material}
				{@const m = x.material}
				<h3 class="blatt-kopf">Material</h3>
				<div class="blatt-karte">
					<div class="blatt-zeile" {...EIN_SATZ}>
						<span>{m.name}</span>
						<span class="bestand">{[bestand_text(m.bestand), m.unterwegs ? `${m.unterwegs}\u00a0unterwegs` : ''].filter(Boolean).join(', ')}</span>
					</div>
					{#if x.art === 'vorlauf'}
						{#if fehlmenge(m)}<Schalter text="{fehlmenge(m)}&nbsp;Stück als bestellt eintragen" bind:checked={() => ausbuchen, (an) => (gestellt = an)} />{/if}
					{:else if genug(m)}
						<Schalter text="{m.menge}&nbsp;Stück abziehen" bind:checked={() => ausbuchen, (an) => (gestellt = an)} />
					{/if}
				</div>
			{/if}
			<div class="blatt-karte">
				<label class="blatt-zeile">
					<span>Datum</span>
					<input type="date" bind:value={am} max={heute()} required />
				</label>
				<label class="blatt-zeile">
					<span>Kosten</span>
					<input class="blatt-feld" type="text" inputmode="decimal" bind:value={kosten} maxlength="16" placeholder="optional, in €" autocomplete="off" />
				</label>
			</div>
			<h3 class="blatt-kopf">Notiz</h3>
			<div class="blatt-karte">
				<label class="blatt-zeile block">
					<span class="nur-vorlesen">Notiz</span>
					<textarea class="blatt-feld links" rows="3" bind:value={notiz} maxlength="2000" placeholder="Was war, was fehlt fürs nächste Mal"></textarea>
				</label>
			</div>
			{#if fehler}
				<p class="blatt-fussnote blatt-fehler" role="alert">{fehler}</p>
			{:else}
				<p class="blatt-fussnote">{x.faellig.danach ?? `Danach wieder ${x.faellig.rhythmus}, gerechnet ab diesem Tag.`}</p>
			{/if}
			{#if onbearbeiten || !hat_anleitung(x.anleitung)}
				<div class="blatt-karte">
					{#if !hat_anleitung(x.anleitung)}
						<button type="button" class="blatt-knopfzeile" onclick={() => (anleitung_offen = true)}>Anleitung anlegen</button>
					{/if}
					{#if onbearbeiten}
						<button type="button" class="blatt-knopfzeile" onclick={() => blatt?.weg(() => onbearbeiten(x.id))}>Aufgabe bearbeiten</button>
					{/if}
				</div>
			{/if}
		</form>
	{/if}
</Formblatt>

<AnleitungBlatt offen={anleitung_offen} {aufgabe} onschliessen={() => (anleitung_offen = false)} />

<style>
	.bestand {
		margin-left: auto;
		color: var(--text-zweit);
		text-align: right;
	}

	.schritte {
		margin: 0;
		padding: var(--raum-3) var(--raum-4) var(--raum-3) calc(var(--raum-4) + 1.4em);
	}

	.schritte li {
		padding: 3px 0;
	}

	.worum {
		margin-top: 0;
	}

	textarea {
		width: 100%;
		resize: vertical;
		font: inherit;
	}
</style>
