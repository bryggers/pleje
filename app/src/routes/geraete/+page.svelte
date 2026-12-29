<script lang="ts">
	/**
	 * Geräte nach Raum (Plan, „Geräte“). Je Gerät die Art, der Name, darunter
	 * die nächste Aufgabe; rechts eine Zahl, wenn etwas fällig ist. Die
	 * Suche filtert über Name, Raum und Aufgaben; `/` springt hinein.
	 */
	import { afterNavigate, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import Seite from '#lib/components/Seite.svelte';
	import Leer from '#lib/components/Leer.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import ArtSymbol from '#lib/components/ArtSymbol.svelte';
	import EinstellungenKnopf from '#lib/components/EinstellungenKnopf.svelte';
	import GeraetBlatt from '#lib/components/GeraetBlatt.svelte';
	import Gruppenkopf from '#lib/components/Gruppenkopf.svelte';
	import { kreuz, suchfeld } from '#lib/eingabe';
	import { pfad } from '#lib/pfad';
	import { fest } from '#lib/umbruch';

	let { data } = $props();
	// `?neu` kommt von „Eigenes Gerät anlegen“ auf der Startseite.
	let neu = $state(false);
	afterNavigate(() => {
		// Die Adresszeile, nicht `page.url`: Das behält `?neu` auch nach `replaceState`.
		if (!new URLSearchParams(location.search).has('neu')) return;
		neu = true;
		// Sonst ginge das Blatt beim Zurückkommen vom neuen Gerät wieder auf. Erst nach dem Start der Seite, wie auf „Fällig“.
		setTimeout(() => replaceState(pfad('/geraete'), page.state));
	});
	let suche = $state('');

	const klein = (t: string) => t.toLocaleLowerCase('de').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
	const gefiltert = $derived.by(() => {
		const q = klein(suche.trim());
		if (!q) return data.gruppen;
		return data.gruppen
			.map((g) => ({
				raum: g.raum,
				geraete: g.geraete.filter((x) => klein(`${x.name} ${g.raum} ${x.naechste?.titel ?? ''} ${x.notiz ?? ''}`).includes(q))
			}))
			.filter((g) => g.geraete.length > 0);
	});
	const treffer = $derived(gefiltert.reduce((s, g) => s + g.geraete.length, 0));
	const alle = $derived(data.gruppen.reduce((s, g) => s + g.geraete.length, 0));
</script>

<svelte:head><title>Geräte – Pleje</title></svelte:head>

<Seite titel="Geräte">
	{#snippet rechts()}
		<button type="button" class="neu" aria-label="Neues Gerät" onclick={() => (neu = true)}><Symbol name="plus" groesse="1.3em" /></button>
		<EinstellungenKnopf />
	{/snippet}

	<search class="suchfeld">
		<Symbol name="suche" groesse="1.05em" />
		<input
			type="search"
			bind:value={suche}
			placeholder="Suchen"
			aria-label="Geräte suchen"
			autocomplete="off"
			autocorrect="off"
			spellcheck="false"
			autocapitalize="none"
			enterkeyhint="search"
			use:suchfeld={() => (suche = '')}
		/>
		{#if suche}
			<button type="button" class="leeren" aria-label="Suche leeren" use:kreuz onclick={() => (suche = '')}>
				<Symbol name="leeren" groesse="1.05em" />
			</button>
		{/if}
	</search>

	{#if suche && treffer === 0}
		<Leer symbol="suche" titel="Keine Treffer" text="Kein Gerät passt zu „{suche}“." />
	{:else if alle === 0}
		<Leer symbol="geraete" titel="Noch keine Geräte" text={data.ha ? 'Aus Home Assistant oder den Vorlagen übernehmen, oder oben mit ＋ anlegen.' : 'Oben mit ＋ anlegen oder aus den Vorlagen wählen.'} />
	{/if}

	<!-- Nach Stelle, nicht nach Name: Legen zwei zugleich „Keller“ an, gibt es ihn doppelt, und die Seite bräche ab. -->
	{#each gefiltert as g, i (i)}
		<section class="gruppe" aria-label={g.raum}>
			<Gruppenkopf titel={g.raum} zahl={g.geraete.length} worte={['Gerät', 'Geräte']} />
			<ul class="liste" style:--trenner-links="57px">
				{#each g.geraete as x (x.id)}
					<li>
						<a class="zeile" href={pfad(`/geraete/${x.id}?von=/geraete`)}>
							<ArtSymbol schluessel={x.art} />
							<div class="inhalt">
								<div class="haupt">{x.name}</div>
								<div class="neben">
									{#if x.naechste}{fest(x.naechste.titel)}&nbsp;· {x.naechste.faellig.rechts}{:else}Keine Aufgaben{/if}
								</div>
							</div>
							{#if x.faellig > 0}
								<span class="zahl" aria-label="{x.faellig} fällig">{x.faellig}</span>
							{/if}
							<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
						</a>
					</li>
				{/each}
			</ul>
		</section>
	{/each}

	{#if !suche}
		<section class="gruppe">
			<ul class="liste">
				{#if data.ha}
					<li>
						<a class="zeile" href={pfad('/geraete/home-assistant')}>
							<span class="haupt">Aus Home Assistant übernehmen</span>
							<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
						</a>
					</li>
				{/if}
				<li>
					<a class="zeile" href={pfad('/geraete/vorlagen')}>
						<span class="haupt">Aus Vorlagen wählen</span>
						<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
					</a>
				</li>
			</ul>
		</section>
	{/if}
</Seite>

<GeraetBlatt offen={neu} raeume={data.raeume} onschliessen={() => (neu = false)} />

<style>
	.neu {
		display: grid;
		place-items: center;
		width: var(--treffflaeche);
		height: var(--treffflaeche);
		border: none;
		background: none;
		color: var(--akzent);
		cursor: pointer;
	}

	.zahl {
		flex: none;
		min-width: max(22px, 1.6em);
		height: max(22px, 1.6em);
		padding: 0 6px;
		border-radius: var(--radius-rund);
		display: grid;
		place-items: center;
		font-size: min(var(--fussnote), 22px);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		color: var(--text-auf-voll);
		background: var(--akzent-voll);
	}

	/* Unter dem Text, auf seiner Achse. */
	@container style(--ab-ax1: 1px) {
		.zahl {
			margin: 0 auto 0 var(--einzug);
		}
	}
</style>
