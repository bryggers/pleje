<script lang="ts">
	/**
	 * Verlauf, die dritte Ansicht in „Fällig“ (bis 2026-12-22 ein Tab): was wann gemacht wurde, nach Monat, neueste
	 * zuerst; Batteriewechsel stehen mit drin, Tägliches je Monat in einer Zeile. Oben die Kosten des Jahres.
	 * Ein Tipp auf eine Pflege öffnet das Gerät.
	 */
	import Seite from '#lib/components/Seite.svelte';
	import Leer from '#lib/components/Leer.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import ArtSymbol from '#lib/components/ArtSymbol.svelte';
	import FaelligAnsicht from '#lib/components/FaelligAnsicht.svelte';
	import EinstellungenKnopf from '#lib/components/EinstellungenKnopf.svelte';
	import Gruppenkopf from '#lib/components/Gruppenkopf.svelte';
	import ListenEnde from '#lib/components/ListenEnde.svelte';
	import { heute } from '#lib/faellig';
	import { euro } from '#lib/geld';
	import { jahressummen } from '#lib/jahressumme';
	import { pfad } from '#lib/pfad';
	import { fest } from '#lib/umbruch';
	import { verlauf_liste } from '#lib/verlauf_liste';
	import { EIN_SATZ } from '#lib/vorlesen';

	let { data } = $props();

	type E = (typeof data.eintraege)[number];
	const liste = verlauf_liste(() => ({ zeilen: data.eintraege, weiter: data.weiter }));
	const MONAT = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' });
	const TAG = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' });

	const monate = $derived.by(() => {
		const m = new Map<string, E[]>();
		for (const e of liste.zeilen) {
			const k = e.am.slice(0, 7);
			const darin = m.get(k);
			if (darin) darin.push(e);
			else m.set(k, [e]);
		}
		return [...m.entries()].map(([k, liste]) => ({
			schluessel: k,
			titel: MONAT.format(new Date(`${k}-01T00:00:00Z`)),
			liste,
			kosten: liste.reduce((s, e) => s + (e.kosten_cent ?? 0), 0)
		}));
	});

	// Mit den Daten neu gerechnet: Bleibt die Seite über Silvester offen, zählt danach das neue Jahr.
	const jahre = $derived(jahressummen(data.jahre, heute()));
</script>

<svelte:head><title>Verlauf – Pleje</title></svelte:head>

{#snippet inhalt(e: E)}
	<ArtSymbol schluessel={e.geraet_art} />
	<div class="inhalt">
		<div class="haupt">{fest(e.titel)}</div>
		<div class="neben">
			{[e.quelle === 'uebersprungen' ? 'Übersprungen' : null, e.neben, (e.mal ?? 1) > 1 ? `${e.mal}-mal` : null, e.wer, e.kosten_cent ? euro(e.kosten_cent) : null].filter(Boolean).join('\u00a0· ')}
		</div>
		{#if e.notiz}<div class="notiz">{fest(e.notiz)}</div>{/if}
	</div>
	<span class="tag">{TAG.format(new Date(`${e.am}T00:00:00Z`))}</span>
{/snippet}

<Seite titel="Fällig">
	{#snippet rechts()}<EinstellungenKnopf />{/snippet}

	<FaelligAnsicht ansicht="verlauf" />

	{#if liste.zeilen.length === 0}
		<Leer symbol="erledigt" titel="Noch nichts erledigt" text="Was hier landet, steht auch beim Gerät." />
	{:else if jahre.length}
		<div class="jahre">
			{#each jahre as j (j.jahr)}
				<p>{j.jahr}: {j.zahl === 1 ? 'ein Eintrag' : `${j.zahl.toLocaleString('de-DE')}\u00a0Einträge`}{j.kosten ? `, zusammen ${euro(j.kosten)}` : ''}.</p>
			{/each}
		</div>
	{/if}

	{#each monate as m (m.schluessel)}
		<section class="gruppe" aria-label={m.titel}>
			<Gruppenkopf titel={m.titel} zahl={m.kosten ? euro(m.kosten) : null} />
			<ul class="liste" style:--trenner-links="57px">
				{#each m.liste as e (e.schluessel)}
					<li>
						{#if e.geraet_id}
							<a class="zeile" href={pfad(`/geraete/${e.geraet_id}?von=/faellig/verlauf`)}>
								{@render inhalt(e)}
								<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
							</a>
						{:else}
							<div class="zeile" {...EIN_SATZ}>{@render inhalt(e)}</div>
						{/if}
					</li>
				{/each}
			</ul>
		</section>
	{/each}
	<ListenEnde {liste} />
</Seite>

<style>
	.jahre {
		margin: calc(-1 * var(--raum-3)) 0 var(--raum-4);
		color: var(--text-zweit);
		font-size: var(--unterzeile);
	}

	.notiz {
		font-size: var(--unterzeile);
		margin-top: 2px;
		overflow-wrap: anywhere;
	}

	.tag {
		flex: none;
		align-self: flex-start;
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}
</style>
