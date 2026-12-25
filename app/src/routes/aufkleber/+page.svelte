<script lang="ts">
	/**
	 * QR-Aufkleber: Geräte wählen, A4-Bogen drucken. Der Code führt zur
	 * Geräteseite; dort lässt sich Fälliges mit einem Knopf abhaken.
	 */
	import qrcode from 'qrcode-generator';
	import Seite from '#lib/components/Seite.svelte';
	import Schalter from '#lib/components/Schalter.svelte';

	let { data } = $props();

	let gewaehlt = $state<Record<number, boolean>>({});
	const karten = $derived(
		data.gruppen.flatMap((g) => g.geraete.filter((x) => gewaehlt[x.id]).map((x) => ({ ...x, raum: g.raum })))
	);

	function code(id: number): string {
		const q = qrcode(0, 'M');
		q.addData(`${data.adresse}/geraete/${id}`);
		q.make();
		return q.createSvgTag({ scalable: true, margin: 0 });
	}
</script>

<svelte:head><title>Aufkleber – Pleje</title></svelte:head>

<Seite titel="Aufkleber" zurueck={{ href: '/einstellungen', text: 'Einstellungen' }}>
	<section class="gruppe">
		<div class="liste">
			<button type="button" class="zeile knopf" disabled={!karten.length || !data.adresse} onclick={() => window.print()}>
				{karten.length ? `${karten.length}\u00a0Aufkleber drucken` : 'Erst Geräte wählen'}
			</button>
		</div>
		<p class="fuss">
			{#if data.adresse}A4, zum Ausschneiden. Der Code öffnet {data.adresse.replace(/^https?:\/\//, '')}; das Telefon muss diese Adresse erreichen.{:else}Der Code braucht eine
				eigene Adresse für Pleje, die das Telefon ohne Home Assistant öffnen kann. Sie steht in den App-Einstellungen unter „origin“.{/if}
		</p>
	</section>

	{#each data.gruppen as g, i (i)}
		<section class="gruppe" aria-label={g.raum}>
			<h2>{g.raum}</h2>
			<ul class="liste">
				{#each g.geraete as x (x.id)}
					<li><Schalter text={x.name} bind:checked={() => !!gewaehlt[x.id], (v) => (gewaehlt[x.id] = v)} /></li>
				{/each}
			</ul>
		</section>
	{/each}
</Seite>

<div class="bogen" aria-hidden="true">
	{#each karten as k (k.id)}
		<div class="karte">
			<!-- eslint-disable-next-line svelte/no-at-html-tags -- eigenes SVG -->
			<div class="qr">{@html code(k.id)}</div>
			<div>
				<strong>{k.name}</strong>
				<span>{k.raum}</span>
				<span>Pleje</span>
			</div>
		</div>
	{/each}
</div>

<style>
	button.knopf {
		width: 100%;
		border: none;
		font: inherit;
		color: var(--akzent);
	}

	button.knopf:disabled {
		color: var(--text-zweit);
	}

	.bogen {
		display: none;
	}

	@media print {
		:global(body) {
			background: #fff !important;
		}

		:global(body *) {
			visibility: hidden;
		}

		/* Die Auswahlliste nähme sonst Platz weg und gäbe leere Seiten. */
		section.gruppe {
			display: none;
		}

		.bogen,
		.bogen :global(*) {
			visibility: visible;
		}

		.bogen {
			display: grid;
			grid-template-columns: repeat(2, 86mm);
			gap: 4mm;
			position: absolute;
			inset: 0 auto auto 0;
		}

		.karte {
			display: flex;
			align-items: center;
			gap: 4mm;
			box-sizing: border-box;
			height: 38mm;
			padding: 4mm;
			border: 0.3mm dashed #999;
			color: #000;
			break-inside: avoid;
		}

		.qr {
			width: 28mm;
			height: 28mm;
			flex: none;
		}

		.karte strong,
		.karte span {
			display: block;
		}

		.karte span {
			font-size: 9pt;
			color: #444;
		}
	}
</style>
