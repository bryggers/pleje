<script lang="ts" module>
	export type Ansicht = 'liste' | 'jahr' | 'verlauf';
</script>

<script lang="ts">
	import { pfad } from '#lib/pfad';

	/** Umschalter oben in „Fällig“: was dran ist, was übers Jahr kommt, was war. */
	let { ansicht = 'liste' }: { ansicht?: Ansicht } = $props();

	const ANSICHTEN: { name: Ansicht; href: string; text: string }[] = [
		{ name: 'liste', href: '/faellig', text: 'Fällig' },
		{ name: 'jahr', href: '/faellig/jahr', text: 'Jahr' },
		{ name: 'verlauf', href: '/faellig/verlauf', text: 'Verlauf' }
	];
</script>

<nav class="segmente" aria-label="Ansicht">
	{#each ANSICHTEN as a (a.name)}
		<a href={pfad(a.href)} aria-current={a.name === ansicht ? 'page' : undefined} data-sveltekit-replacestate>{a.text}</a>
	{/each}
</nav>

<style>
	nav {
		margin-bottom: var(--raum-5);
	}
</style>
