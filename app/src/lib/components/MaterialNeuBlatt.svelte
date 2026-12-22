<script lang="ts">
	/**
	 * Neues Material mit Bestand, auf Wunsch gleich an einer Aufgabe. Ohne
	 * Aufgabe weiß Pleje nicht, wann es fehlt; das sagt die Fußnote.
	 */
	import { invalidate } from '$app/navigation';
	import Formblatt from './Formblatt.svelte';
	import { aktion } from '#lib/aktion';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import type { AufgabenWahl } from '#lib/material';

	let { offen, aufgaben, onschliessen }: { offen: boolean; aufgaben: AufgabenWahl; onschliessen: () => void } = $props();

	let name = $state('');
	let bestand = $state('');
	let aufgabe = $state('');
	let menge = $state('1');
	let fehler = $state<string | null>(null);
	let sendet = $state(false);

	let war_offen = false;
	$effect(() => {
		if (offen && !war_offen) {
			name = '';
			bestand = '';
			aufgabe = '';
			menge = '1';
			fehler = null;
		}
		war_offen = offen;
	});

	async function sichern(e: SubmitEvent) {
		e.preventDefault();
		if (sendet) return;
		sendet = true;
		const r = await aktion<{ name: string }>('/material?/neu', { name, bestand, aufgabe, menge });
		sendet = false;
		if (!r.ok) {
			fehler = r.fehler;
			return;
		}
		onschliessen();
		await invalidate('app:pflege');
		hinweis_zeigen({ text: `${r.daten.name} angelegt.` });
	}
</script>

<Formblatt {offen} titel="Neues Material" {onschliessen}>
	{#snippet links()}
		<button type="button" class="kopfknopf" onclick={onschliessen}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="submit" form="material-neu" class="kopfknopf fett" disabled={sendet}>Sichern</button>
	{/snippet}

	<form id="material-neu" onsubmit={sichern} novalidate>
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
		</div>

		<h3 class="blatt-kopf">Wofür</h3>
		<div class="blatt-karte">
			<label class="blatt-zeile">
				<span>Aufgabe</span>
				<select bind:value={aufgabe}>
					<option value="">Keine</option>
					{#each aufgaben as g (g.id)}
						<optgroup label={g.geraet}>
							{#each g.aufgaben as a (a.id)}<option value={String(a.id)}>{a.titel}</option>{/each}
						</optgroup>
					{/each}
				</select>
			</label>
			{#if aufgabe}
				<label class="blatt-zeile">
					<span>Je Mal</span>
					<input class="blatt-feld" type="text" inputmode="numeric" bind:value={menge} autocomplete="off" />
				</label>
			{/if}
		</div>
		<p class="blatt-fussnote">
			{aufgabe
				? 'Beim Erledigen zieht Pleje die Menge vom Bestand ab. Fehlt etwas, steht es rechtzeitig unter „Bestellen“.'
				: 'Ohne Aufgabe zählt Pleje nur den Bestand und erinnert nicht ans Bestellen. Zur Wahl stehen Aufgaben, die noch kein Material haben.'}
		</p>
	</form>
</Formblatt>

<style>
	select {
		min-width: 0;
		max-width: 70%;
		text-overflow: ellipsis;
	}
</style>
