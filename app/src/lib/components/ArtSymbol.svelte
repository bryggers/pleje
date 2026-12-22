<script lang="ts">
	/**
	 * Farbiges Quadrat mit Symbol, wie in den iOS-Einstellungen: zeigt die
	 * Art eines Geräts (lib/arten.ts). Rein dekorativ, der Name steht daneben.
	 */
	import { art } from '#lib/arten';
	import Symbol from './Symbol.svelte';

	let { schluessel, groesse = 29 }: { schluessel: string | null | undefined; groesse?: number } = $props();
	const a = $derived(art(schluessel));
</script>

<span class="art" style:--farbe={a.farbe} style:--g="{groesse}px" aria-hidden="true">
	<Symbol name={a.symbol} gefuellt groesse="{Math.round(groesse * 0.62)}px" />
</span>

<style>
	.art {
		flex: none;
		display: grid;
		place-items: center;
		width: var(--g);
		height: var(--g);
		border-radius: calc(var(--g) * 0.235);
		background: var(--farbe);
		color: #fff;
	}
</style>
