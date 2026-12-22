<script lang="ts">
	/**
	 * Eine Aufgabe als Zeile: Art des Geräts, Titel, darunter Gerät und
	 * Rhythmus, rechts wann. Nach links wischen erledigt sie heute, mit
	 * Rückgängig (Wischzeile aus Styr). Ein Tipp öffnet das Gerät.
	 *
	 * Die Farbe rechts trägt nie allein: Der Text sagt dasselbe („seit 6
	 * Tagen“), die Gruppe darüber auch (color.md › Inclusive color).
	 */
	import Wischzeile from './Wischzeile.svelte';
	import ArtSymbol from './ArtSymbol.svelte';
	import Symbol from './Symbol.svelte';
	import type { Faelligkeit } from '#lib/faellig';
	import { pfad } from '#lib/pfad';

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
		onerledigen: (schnell: boolean) => void;
		onspaeter: () => void;
	} = $props();

	const unter = $derived(mit_geraet ? `${a.geraet.name} · ${a.faellig.rhythmus}` : a.faellig.rhythmus);
</script>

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
		<a class="zeile" href={pfad(`/geraete/${a.geraet.id}?von=${von}`)}>
			<ArtSymbol schluessel={a.geraet.art} />
			<div class="inhalt">
				<div class="haupt">{a.titel}</div>
				<div class="neben">{unter}</div>
			</div>
			<span class="wann {a.faellig.stand}">{a.faellig.rechts}</span>
			<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
		</a>
	{:else}
		<button class="zeile" type="button" onclick={() => onerledigen(false)}>
			<div class="inhalt">
				<div class="haupt">{a.titel}</div>
				<div class="neben">{unter}</div>
			</div>
			<span class="wann {a.faellig.stand}">{a.faellig.rechts}</span>
		</button>
	{/if}
</Wischzeile>

<style>
	.wann {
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
