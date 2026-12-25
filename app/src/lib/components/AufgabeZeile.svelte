<script lang="ts">
	/**
	 * Eine Aufgabe als Zeile: Art des Geräts, Titel, darunter Gerät und
	 * Rhythmus, rechts wann. Nach links wischen erledigt sie heute, mit
	 * Rückgängig (Wischzeile aus Styr). Ein Tipp öffnet das Gerät.
	 *
	 * Die Farbe rechts trägt nie allein: Der Text sagt dasselbe („seit 6
	 * Tagen“), die Gruppe darüber auch (color.md › Inclusive color).
	 *
	 * Ist sie gerade unterwegs zum Server, wird sie blass, und statt „seit 6
	 * Tagen“ kommt ein Kringel, wenn es dauert.
	 */
	import Wischzeile from './Wischzeile.svelte';
	import ArtSymbol from './ArtSymbol.svelte';
	import Kringel from './Kringel.svelte';
	import Symbol from './Symbol.svelte';
	import { aufgabe_stand } from '#lib/erledigen';
	import type { Faelligkeit } from '#lib/faellig';
	import { pfad } from '#lib/pfad';
	import { fest } from '#lib/umbruch';
	import { vorladen } from '#lib/vorladen';

	let {
		a,
		von,
		mit_geraet = true,
		onerledigen,
		onspaeter
	}: {
		a: {
			id: number;
			titel: string;
			faellig: Faelligkeit;
			geraet: { id: number; name: string; art: string };
			raum: string | null;
		};
		/** Woher man kommt: der Tab bleibt beim Öffnen des Geräts gewählt. */
		von: string;
		/** Auf der Geräteseite steht das Gerät schon oben. */
		mit_geraet?: boolean;
		onerledigen: (schnell: boolean) => unknown;
		onspaeter: () => void;
	} = $props();

	const laeuft = $derived(aufgabe_stand(a.id) !== undefined);
	const unter = $derived(mit_geraet ? `${a.geraet.name}\u00a0· ${a.faellig.rhythmus}` : a.faellig.rhythmus);
</script>

{#snippet wann()}
	<span class="wann {a.faellig.stand}"><span class="worte">{a.faellig.rechts}</span>{#if laeuft}<Kringel />{/if}</span>
{/snippet}

<Wischzeile
	rechts_davor={{
		beschriftung: 'Später',
		vorlesen: `Später: ${a.titel}`,
		farbe: '#5856d6',
		ausfuehren: onspaeter
	}}
	rechts={{
		beschriftung: 'Erledigt',
		vorlesen: `Heute erledigt: ${a.titel}`,
		farbe: 'var(--signal-gut-flaeche)',
		ausfuehren: () => onerledigen(true)
	}}
>
	{#if mit_geraet}
		<a class="zeile" class:laeuft aria-busy={laeuft ? 'true' : undefined} use:vorladen href={pfad(`/geraete/${a.geraet.id}?von=${von}`)}>
			<ArtSymbol schluessel={a.geraet.art} />
			<div class="inhalt">
				<div class="haupt">{fest(a.titel)}</div>
				<div class="neben">{unter}</div>
			</div>
			{@render wann()}
			<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
		</a>
	{:else}
		<button class="zeile" class:laeuft aria-busy={laeuft ? 'true' : undefined} type="button" onclick={() => onerledigen(false)}>
			<div class="inhalt">
				<div class="haupt">{fest(a.titel)}</div>
				<div class="neben">{unter}</div>
			</div>
			{@render wann()}
		</button>
	{/if}
</Wischzeile>

<style>
	/* Unterwegs: blass, bis der Server zugestimmt hat. Der Kringel liegt dort, wo eben noch „seit 6 Tagen“ stand. */
	.zeile > :global(*) {
		transition: opacity 0.15s ease;
	}

	.laeuft > :global(:not(.wann)) {
		opacity: 0.5;
	}

	.worte {
		grid-area: 1 / 1;
	}

	.laeuft .worte {
		animation: weicht 0.5s ease forwards;
	}

	/* Erst blass wie der Rest, dann macht es dem Kringel Platz. */
	@keyframes weicht {
		20%,
		60% {
			opacity: 0.5;
		}
		to {
			opacity: 0;
		}
	}

	.wann :global(.kringel) {
		grid-area: 1 / 1;
	}

	@media (prefers-reduced-motion: reduce) {
		.zeile > :global(*) {
			transition: none;
		}
	}

	.wann {
		display: inline-grid;
		justify-items: end;
		align-items: center;
		flex: none;
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
		text-align: right;
	}

	.wann.ueberfaellig {
		color: var(--schwere-kritisch);
		font-weight: 600;
	}

	.wann.woche {
		color: var(--schwere-warnung);
		font-weight: 600;
	}

	button.zeile {
		cursor: pointer;
		font: inherit;
	}
</style>
