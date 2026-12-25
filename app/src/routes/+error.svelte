<script lang="ts">
	/**
	 * Fehlerseite im Rahmen der App, mit Seitenleiste bzw. Tab-Kapsel und
	 * einem klaren Weg (2026-12-20, nach Styr `+error.svelte`).
	 * feedback.md / writing.md: sagen, was los ist, und einen Weg anbieten,
	 * ohne Fachbegriffe; der Statuscode nur klein darunter.
	 *
	 * Die Texte der erwarteten Fehler (404 „Dieses Gerät gibt es nicht
	 * (mehr).“) schreibt Pleje selbst und
	 * zeigt sie. Unerwartete (500) bekommen einen eigenen Satz statt des
	 * englischen „Internal Error“ von SvelteKit.
	 */
	import { page } from '$app/state';
	import Seite from '#lib/components/Seite.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { ohne_basis, pfad } from '#lib/pfad';

	const nicht_da = $derived(page.status === 404);
	const titel = $derived(nicht_da ? 'Das gibt es nicht mehr' : 'Das hat nicht geklappt');
	const eigener_text = $derived(page.status < 500 || page.status === 503 || page.status === 502);
	const text = $derived(
		eigener_text && page.error?.message
			? page.error.message
			: 'Pleje kommt gerade nicht an seine Daten. Gleich erneut versuchen.'
	);

	/** Der Weg zurück passt zur Stelle, an der man war. */
	const ziel = $derived(
		ohne_basis(page.url.pathname).startsWith('/geraete')
			? { href: '/geraete', text: 'Zu den Geräten' }
			: { href: '/faellig', text: 'Zu den fälligen Aufgaben' }
	);
</script>

<svelte:head><title>{titel} – Pleje</title></svelte:head>

<Seite>
	<div class="fehler">
		<span class="fehler-symbol"><Symbol name="warnung" groesse="2.6em" /></span>
		<h1>{titel}</h1>
		<p>{text}</p>
		<div class="wege">
			{#if !nicht_da}
				<button type="button" class="haupt" onclick={() => location.reload()}>Neu laden</button>
			{/if}
			<a class:haupt={nicht_da} href={pfad(ziel.href)}>{ziel.text}</a>
		</div>
		<p class="code">Fehler {page.status}</p>
	</div>
</Seite>

<style>
	.fehler-symbol {
		color: var(--schwere-warnung);
	}

	.fehler {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
		gap: var(--raum-2);
		padding: var(--raum-6) 0 var(--raum-7);
	}

	h1 {
		font-size: var(--titel-2);
		font-weight: 700;
	}

	p {
		color: var(--text-zweit);
		max-width: 24rem;
	}

	.wege {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		align-items: center;
		gap: var(--raum-2) var(--raum-4);
		margin-top: var(--raum-3);
	}

	.wege a,
	.wege button {
		display: inline-flex;
		align-items: center;
		min-height: var(--treffflaeche);
		padding: 0 var(--raum-2);
		border: 0;
		background: none;
		color: var(--akzent);
		font: inherit;
		font-weight: 500;
		text-decoration: none;
		cursor: pointer;
	}

	.wege .haupt {
		min-height: var(--zeile);
		padding: 0 var(--raum-5);
		border-radius: var(--radius-rund);
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		font-weight: 600;
	}

	.code {
		margin-top: var(--raum-2);
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}
</style>
