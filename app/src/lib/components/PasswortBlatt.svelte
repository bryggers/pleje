<script lang="ts">
	/** Eigenes Passwort ändern, nur bei lokalen Konten. */
	import Formblatt from './Formblatt.svelte';
	import { aktion } from '#lib/aktion';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { endpunkt_hier } from '#lib/push';

	let { offen, benutzername, onschliessen }: { offen: boolean; benutzername: string; onschliessen: () => void } = $props();

	let alt = $state('');
	let neu = $state('');
	let fehler = $state<string | null>(null);
	let sendet = $state(false);

	let war_offen = false;
	$effect(() => {
		if (offen && !war_offen) {
			alt = '';
			neu = '';
			fehler = null;
		}
		war_offen = offen;
	});

	async function sichern(e: SubmitEvent) {
		e.preventDefault();
		if (sendet) return;
		sendet = true;
		const r = await aktion<{ beendet: number }>('/einstellungen?/passwort', { alt, neu, endpunkt: await endpunkt_hier() });
		sendet = false;
		if (!r.ok) {
			fehler = r.fehler;
			return;
		}
		onschliessen();
		hinweis_zeigen({ text: 'Passwort geändert. Andere Geräte sind abgemeldet.' });
	}
</script>

<Formblatt {offen} ruht={!alt || !neu} tippen titel="Passwort" klein {onschliessen}>
	{#snippet links()}
		<button type="button" class="kopfknopf" onclick={onschliessen}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="submit" form="passwort" class="kopfknopf fett" aria-disabled={sendet}>Sichern</button>
	{/snippet}

	<form id="passwort" onsubmit={sichern} oninput={() => (fehler = null)} novalidate>
		<!-- Für Passwortmanager: Das neue Passwort gehört zu diesem Konto. -->
		<input type="text" value={benutzername} autocomplete="username" hidden readonly />
		<div class="blatt-karte">
			<label class="blatt-zeile">
				<span>Bisher</span>
				<input class="blatt-feld" type="password" bind:value={alt} autocomplete="current-password" />
			</label>
			<label class="blatt-zeile">
				<span>Neu</span>
				<input class="blatt-feld" type="password" bind:value={neu} autocomplete="new-password" minlength="10" />
			</label>
		</div>
		{#if fehler}
			<p class="blatt-fussnote blatt-fehler" role="alert">{fehler}</p>
		{:else}
			<p class="blatt-fussnote">Mindestens 10&nbsp;Zeichen. Alle anderen Geräte werden dabei abgemeldet und bekommen keine Mitteilungen mehr.</p>
		{/if}
	</form>
</Formblatt>
