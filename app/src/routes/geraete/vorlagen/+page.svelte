<script lang="ts">
	/**
	 * Vorlagen: antippen, was es im Haushalt gibt, und alles auf einmal
	 * anlegen. Ein Kreis mit Haken wie in Listen von iOS, die Fläche der
	 * ganzen Zeile ist der Knopf.
	 */
	import { deserialize } from '$app/forms';
	import { goto } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import ArtSymbol from '#lib/components/ArtSymbol.svelte';
	import Seite from '#lib/components/Seite.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { spuerbar } from '#lib/haptik';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { laden } from '#lib/nachlesen';
	import { pfad } from '#lib/pfad';
	import { fest } from '#lib/umbruch';
	import { VORLAGEN, vorlage_text } from '#lib/vorlagen';

	let { data } = $props();
	let gewaehlt = $state<string[]>([]);
	let fehler = $state<string | null>(null);
	let sendet = $state(false);

	const da = (name: string) => data.vorhanden.includes(name.toLocaleLowerCase('de'));
	const umschalten = (n: string) => (gewaehlt = gewaehlt.includes(n) ? gewaehlt.filter((x) => x !== n) : [...gewaehlt, n]);

	async function anlegen() {
		if (sendet || !gewaehlt.length) return;
		sendet = true;
		fehler = null;
		const form = new FormData();
		for (const n of gewaehlt) form.append('geraet', n);
		const hier = page.url.pathname;
		const r = await fetch(pfad('/geraete/vorlagen?/anlegen'), { method: 'POST', body: form, headers: { 'x-sveltekit-action': 'true', accept: 'application/json' } })
			.then(async (a) => deserialize(await a.text()))
			.catch(() => null);
		sendet = false;
		if (r?.type === 'success') {
			const zahl = Number(r.data?.zahl ?? 0);
			// Wer nicht gewartet hat, bleibt, wo er ist.
			if (page.url.pathname === hier && !navigating.to) await goto(pfad('/geraete'), { replaceState: true, invalidateAll: true });
			else await laden();
			hinweis_zeigen({ text: zahl === 1 ? 'Ein Gerät angelegt. Alles zählt ab heute.' : `${zahl}\u00a0Geräte angelegt. Alles zählt ab heute.` });
		} else fehler = r?.type === 'failure' ? String(r.data?.fehler ?? 'Das ging nicht.') : 'Keine Verbindung zu Pleje.';
	}
</script>

<svelte:head><title>Vorlagen – Pleje</title></svelte:head>

<Seite titel="Vorlagen" zurueck={{ href: '/geraete', text: 'Geräte' }}>
	<p class="vorspann">
		Tippe an, was es bei dir gibt. Pleje legt die Geräte mit üblichen Aufgaben an, danach lässt sich alles ändern. Weißt du, wann etwas zuletzt
		gemacht wurde, trag es an der Aufgabe nach.
	</p>

	{#each VORLAGEN as g (g.gruppe)}
		<section class="gruppe" aria-label={g.gruppe}>
			<h2 class="kopf">{g.gruppe}</h2>
			<ul class="liste" style:--trenner-links="57px">
				{#each g.geraete as v (v.name)}
					<li>
						<button type="button" class="zeile wahl" use:spuerbar aria-pressed={gewaehlt.includes(v.name)} disabled={da(v.name)} onclick={() => umschalten(v.name)}>
							<ArtSymbol schluessel={v.art} />
							<span class="inhalt">
								<span class="haupt">{v.name}</span>
								<span class="neben">{da(v.name) ? 'schon angelegt' : fest(vorlage_text(v))}</span>
							</span>
							<span class="kreis" aria-hidden="true">{#if gewaehlt.includes(v.name)}<Symbol name="haken" groesse="14px" />{/if}</span>
						</button>
					</li>
				{/each}
			</ul>
		</section>
	{/each}

	<div class="leiste" data-klebt-unten>
		{#if fehler}<p class="fehler" role="alert">{fehler}</p>{/if}
		<button type="button" class="hauptknopf" disabled={!gewaehlt.length || sendet} onclick={() => void anlegen()}>
			{gewaehlt.length === 0 ? 'Geräte wählen' : gewaehlt.length === 1 ? 'Ein Gerät anlegen' : `${gewaehlt.length}\u00a0Geräte anlegen`}
		</button>
	</div>
</Seite>

<style>
	.vorspann {
		color: var(--text-zweit);
		padding: 0 0 var(--raum-5);
	}

	.wahl {
		width: 100%;
		border: none;
		background: none;
		color: var(--text);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	/* Blass sind Zeichen und Name. Warum die Zeile gesperrt ist, muss zu lesen sein. */
	.wahl:disabled {
		cursor: default;
	}

	.wahl:disabled > :global(.art),
	.wahl:disabled .haupt {
		opacity: 0.5;
	}

	.wahl .inhalt {
		display: flex;
		flex-direction: column;
	}

	.kreis {
		display: grid;
		place-items: center;
		flex: none;
		width: 24px;
		height: 24px;
		border: 1.5px solid var(--text-zweit);
		border-radius: 50%;
	}

	.wahl:disabled .kreis {
		visibility: hidden;
	}

	/* Der Kreis bleibt am Rand stehen, auch wenn der Text über mehrere Zeilen geht. */
	@container style(--ab-ax1: 1px) {
		.zeile.wahl {
			padding-right: calc(24px + 2 * var(--raum-4));
		}

		.wahl .kreis {
			position: absolute;
			inset-block: 0;
			right: var(--raum-4);
			margin-block: auto;
		}
	}

	.wahl[aria-pressed='true'] .kreis {
		border-color: var(--akzent-voll);
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
	}

	/* Bleibt über der Tab-Leiste stehen, die Auswahl ist lang. */
	.leiste {
		position: sticky;
		z-index: 2;
		bottom: calc(var(--kapsel-unten, 0px) + var(--kapsel-hoehe, 0px) + var(--raum-3));
		padding-top: var(--raum-3);
	}

	@media (min-width: 768px) and (min-height: 500px) {
		.leiste {
			bottom: var(--raum-4);
		}
	}

	/* Was die Tastatur mit Tab ins Bild holt, liegt auch nicht unter diesem Knopf (app.css › html). */
	:global(html:has([data-klebt-unten]):not(.blatt-offen, .einstellungen-offen)) {
		scroll-padding-bottom: calc(var(--kapsel-unten, 0px) + var(--kapsel-hoehe, 0px) + var(--zeile) + 2 * var(--raum-4));
	}

	.hauptknopf {
		width: 100%;
		min-height: var(--zeile);
		border: none;
		border-radius: var(--radius-rund);
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		font: inherit;
		font-weight: 600;
		box-shadow: 0 4px 16px rgb(0 0 0 / 0.18);
		cursor: pointer;
	}

	.hauptknopf:disabled {
		background: var(--flaeche);
		color: var(--text-zweit);
		cursor: default;
	}

	.fehler {
		padding: var(--raum-2) var(--raum-4);
		margin-bottom: var(--raum-2);
		border-radius: var(--radius);
		background: var(--flaeche);
		color: var(--schwere-kritisch);
	}
</style>
