<script lang="ts">
	/**
	 * Jahresplan: am iPhone je Monat eine Zeile mit Symbolen, breiter als
	 * Kacheln mit Titeln. Monatliches und Nutzungsabhängiges stehen darunter.
	 */
	import Seite from '#lib/components/Seite.svelte';
	import ArtSymbol from '#lib/components/ArtSymbol.svelte';
	import FaelligAnsicht from '#lib/components/FaelligAnsicht.svelte';
	import EinstellungenKnopf from '#lib/components/EinstellungenKnopf.svelte';
	import Gruppenkopf from '#lib/components/Gruppenkopf.svelte';
	import { pfad } from '#lib/pfad';
	import { fest } from '#lib/umbruch';

	let { data } = $props();

	const NAME = new Intl.DateTimeFormat('de-DE', { month: 'long', timeZone: 'UTC' });
	const KURZ = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
	const name = (m: string) => NAME.format(new Date(`${m}-01T00:00:00Z`));
	const jahre = $derived.by(() => {
		const j = new Map<string, typeof data.monate>();
		for (const m of data.monate) j.set(m.monat.slice(0, 4), [...(j.get(m.monat.slice(0, 4)) ?? []), m]);
		return [...j].map(([jahr, monate]) => ({ jahr, monate }));
	});
	const meiste = $derived(Math.max(...data.monate.map((m) => m.eintraege.length)));
</script>

<svelte:head><title>Jahr – Pleje</title></svelte:head>

<Seite titel="Fällig">
	{#snippet rechts()}<EinstellungenKnopf />{/snippet}

	<FaelligAnsicht ansicht="jahr" />

	<div class="jahre">
		{#each jahre as j (j.jahr)}
			<section class="gruppe" aria-label={j.jahr}>
				<h2 class="kopf">{j.jahr}</h2>
				<ol class="liste monate" style:--trenner-links="calc(var(--raum-4) + 2.4 * var(--unterzeile) + var(--raum-3))">
					{#each j.monate as m, i (m.monat)}
						{@const n = m.eintraege.length}
						<li>
							<svelte:element this={n ? 'a' : 'div'} class="zeile monat" href={n ? pfad(`/faellig/jahr/${m.monat}`) : undefined}>
								<!-- Vorgelesen wird ein Satz statt der Einzelteile. -->
								<span class="nur-vorlesen">{name(m.monat)} {j.jahr}: {n ? `${n} ${n === 1 ? 'Aufgabe' : 'Aufgaben'}` : 'frei'}</span>
								<span class="kurz" aria-hidden="true">{KURZ[Number(m.monat.slice(5)) - 1]}</span>
								<span class="lang" aria-hidden="true">{name(m.monat)}{#if !i}{' '}<span>{j.jahr}</span>{/if}</span>
								<span class="symbole" aria-hidden="true">
									{#each m.eintraege.slice(0, 6) as e (e.id)}<ArtSymbol schluessel={e.geraet.art} groesse={22} />{/each}
									{#if n > 6}<em>+{n - 6}</em>{/if}
									{#if !n}<em>frei</em>{/if}
								</span>
								<span class="titel" aria-hidden="true">
									{#each m.eintraege.slice(0, 4) as e (e.id)}
										<span><ArtSymbol schluessel={e.geraet.art} groesse={18} /><span>{e.titel}</span></span>
									{/each}
									{#if n > 4}<em>{n - 4} weitere</em>{/if}
									{#if !n}<em>frei</em>{/if}
								</span>
								<span class="zahl" aria-hidden="true" class:voll={n > 0 && n === meiste}>{n || ''}</span>
							</svelte:element>
						</li>
					{/each}
				</ol>
			</section>
		{/each}
	</div>

	{#each [{ titel: 'Jeden Monat', liste: data.monatlich }, { titel: 'Nach Nutzung', liste: data.nutzung }] as g (g.titel)}
		{#if g.liste.length}
			<section class="gruppe" aria-label={g.titel}>
				<Gruppenkopf titel={g.titel} zahl={g.liste.length} worte={['Aufgabe', 'Aufgaben']} />
				<ul class="liste" style:--trenner-links="57px">
					{#each g.liste as e (e.id)}
						<li>
							<a class="zeile" href={pfad(`/geraete/${e.geraet.id}?von=/faellig`)}>
								<ArtSymbol schluessel={e.geraet.art} />
								<div class="inhalt">
									<div class="haupt">{fest(e.titel)}</div>
									<div class="neben">{e.geraet.name}</div>
								</div>
							</a>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	{/each}
</Seite>

<style>
	.kurz {
		width: 2.4em;
		font-weight: 600;
		font-size: var(--unterzeile);
	}

	.symbole {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 4px;
		overflow: hidden;
	}

	@container style(--ab-ax1: 1px) {
		.symbole {
			flex-wrap: wrap;
		}
	}

	em {
		font-style: normal;
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	/* In der Liste der Titel, die selbst schon klein ist (nur ab 700 px). */
	.titel em {
		font-size: 0.76em;
	}

	.lang,
	.titel {
		display: none;
	}

	.zahl {
		min-width: 1.6em;
		text-align: right;
		color: var(--text-zweit);
		font-size: var(--unterzeile);
		font-variant-numeric: tabular-nums;
	}

	.zahl.voll {
		color: var(--akzent);
		font-weight: 700;
	}

	/* Breiter: jeder Monat eine eigene Karte, alle zwölf in einem Raster. Das Jahr steht dann am ersten Monat,
	   mit einer Überschrift stünde der Dezember allein in seiner Reihe. */
	@media (min-width: 700px) {
		.jahre {
			display: grid;
			grid-template-columns: repeat(3, minmax(0, 1fr));
			gap: var(--raum-3);
			margin-bottom: var(--raum-5);
		}

		.jahre > section,
		.jahre .monate {
			display: contents;
		}

		.jahre h2 {
			display: none;
		}

		.lang span {
			font-weight: 400;
			color: var(--text-zweit);
		}

		.monate .monat {
			display: grid;
			grid-template-columns: 1fr auto;
			grid-template-rows: auto 1fr;
			align-content: start;
			align-items: start;
			height: 100%;
			min-height: 150px;
			padding: var(--raum-4);
			border-radius: var(--radius);
			background: var(--flaeche);
		}

		.monate a.monat:active {
			background: var(--flaeche-gedrueckt);
		}

		.monate .monat::before {
			display: none;
		}

		.kurz,
		.symbole {
			display: none;
		}

		.lang {
			display: block;
			font-weight: 600;
		}

		.zahl {
			grid-column: 2;
			grid-row: 1;
		}

		.titel {
			display: flex;
			flex-direction: column;
			gap: 4px;
			grid-column: 1 / -1;
			font-size: var(--fussnote);
			min-width: 0;
		}

		.titel > span {
			display: flex;
			align-items: center;
			gap: 6px;
			min-width: 0;
		}

		.titel > span > span:last-child {
			overflow: hidden;
			white-space: nowrap;
			text-overflow: ellipsis;
		}
	}
</style>
