<script lang="ts">
	/** Neues Material mit Bestand, auf Wunsch gleich mit dem Zähler eines Geräts oder an einer Aufgabe. */
	import { laden } from '#lib/nachlesen';
	import Formblatt from './Formblatt.svelte';
	import VerbrauchFelder from './VerbrauchFelder.svelte';
	import { aktion } from '#lib/aktion';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { erinnern_text, type AufgabenWahl, type GeraetWahl } from '#lib/material';

	let { offen, aufgaben, geraete, onschliessen }: { offen: boolean; aufgaben: AufgabenWahl; geraete: GeraetWahl[]; onschliessen: () => void } = $props();

	let name = $state('');
	let bestand = $state('');
	let einheit = $state('');
	let wann = $state('');
	let entity = $state('');
	let geraet = $state('');
	let erinnern_ab = $state('');
	let menge = $state('1');
	let fehler = $state<string | null>(null);
	let sendet = $state(false);

	let war_offen = false;
	$effect(() => {
		if (offen && !war_offen) {
			name = '';
			bestand = '';
			einheit = '';
			wann = '';
			entity = '';
			geraet = '';
			erinnern_ab = '';
			menge = '1';
			fehler = null;
		}
		war_offen = offen;
	});

	async function sichern(e: SubmitEvent) {
		e.preventDefault();
		if (sendet) return;
		sendet = true;
		const wer = name;
		const r = await aktion<{ name: string }>('/material?/neu', { name, bestand, einheit, wann, entity, geraet, erinnern_ab, menge });
		sendet = false;
		if (!r.ok) {
			// Ist das Blatt schon zu, stünde die Meldung nirgends, und es schiene gesichert.
			if (offen) fehler = r.fehler;
			else hinweis_zeigen({ text: `${wer}: ${r.fehler}` });
			return;
		}
		onschliessen();
		await laden();
		hinweis_zeigen({ text: `${r.daten.name} angelegt.` });
	}
</script>

<Formblatt fragt {offen} ruht={!name.trim()} tippen titel="Neues Material" {onschliessen}>
	{#snippet links(weg)}
		<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="submit" form="material-neu" class="kopfknopf fett" aria-disabled={sendet}>Sichern</button>
	{/snippet}

	<form id="material-neu" onsubmit={sichern} oninput={() => (fehler = null)} novalidate>
		{#if fehler}<p class="blatt-fussnote blatt-fehler" role="alert">{fehler}</p>{/if}
		<div class="blatt-karte">
			<label class="blatt-zeile">
				<span>Name</span>
				<input class="blatt-feld" type="text" bind:value={name} maxlength="120" placeholder="etwa Filter G4" autocomplete="off" />
			</label>
			<label class="blatt-zeile">
				<span>Bestand</span>
				<input class="blatt-feld" type="text" inputmode="numeric" bind:value={bestand} placeholder="nicht gezählt" autocomplete="off" />
			</label>
			<label class="blatt-zeile">
				<span>Einheit</span>
				<input class="blatt-feld" type="text" bind:value={einheit} maxlength="40" placeholder="Stück" autocomplete="off" />
			</label>
			<label class="blatt-zeile">
				<span>Erinnern ab</span>
				<input class="blatt-feld" type="text" inputmode="numeric" bind:value={erinnern_ab} placeholder={wann && wann !== 'lauf' ? 'bei Bedarf' : 'nie'} autocomplete="off" />
			</label>
		</div>
		{#if erinnern_text(erinnern_ab)}<p class="blatt-fussnote">{erinnern_text(erinnern_ab, einheit)}</p>{/if}

		<VerbrauchFelder bind:wann bind:entity bind:geraet bind:erinnern_ab bind:menge {geraete} {aufgaben} />
	</form>
</Formblatt>
