<script lang="ts">
	/** Nach dem Abmelden: eine Seite mit einem Knopf, statt gleich wieder zur Anmeldung (wie Styr). */
	import Seite from '#lib/components/Seite.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { pfad } from '#lib/pfad';
</script>

<svelte:head><title>Abgemeldet – Pleje</title></svelte:head>

<Seite>
	<div class="mitte">
		<Symbol name="person" groesse="2.6em" />
		<h1>Abgemeldet</h1>
		<p>Pleje ist auf diesem Gerät abgemeldet.</p>
		<a class="haupt" href={pfad('/anmelden')} data-sveltekit-reload>Wieder anmelden</a>
	</div>
</Seite>

<style>
	.mitte {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
		gap: var(--raum-2);
		color: var(--text-dritt);
	}

	h1 {
		font-size: var(--titel-2);
		font-weight: 700;
		color: var(--text);
	}

	p {
		font-size: var(--hinweis);
		color: var(--text-zweit);
		max-width: 24rem;
	}

	.haupt {
		margin-top: var(--raum-3);
		display: inline-flex;
		align-items: center;
		min-height: var(--treffflaeche);
		padding: 0 var(--raum-5);
		border-radius: var(--radius-rund);
		background: var(--akzent);
		color: var(--text-auf-akzent);
		font-weight: 600;
		text-decoration: none;
	}
</style>
