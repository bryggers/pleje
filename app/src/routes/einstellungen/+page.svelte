<script lang="ts">
	/** Einstellungen als eigene Seite – am iPad und Mac und wenn jemand die Adresse öffnet. */
	import { laden } from '#lib/aktualisieren';
	import Seite from '#lib/components/Seite.svelte';
	import EinstellungenInhalt from '#lib/components/EinstellungenInhalt.svelte';

	let { data } = $props();
</script>

<svelte:head><title>Einstellungen – Pleje</title></svelte:head>

<Seite titel="Einstellungen" zurueck={{ href: '/faellig', text: 'Fällig' }}>
	<EinstellungenInhalt {data} neu_laden={laden} />
</Seite>
