<script lang="ts">
	/**
	 * Ein Gerät (Plan, Vorschau „Gerät“): oben Art und Name, darunter die
	 * Pflege mit Stand, das Material dafür, dann Angaben (Kauf, Garantie,
	 * Handbuch) und der Verlauf dieses Geräts. Ein Tipp auf eine Aufgabe öffnet „Erledigt“
	 * mit Datum, Kosten und Notiz; Wischen erledigt heute.
	 */
	import { page } from '$app/state';
	import Seite from '#lib/components/Seite.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import ArtSymbol from '#lib/components/ArtSymbol.svelte';
	import AufgabeZeile from '#lib/components/AufgabeZeile.svelte';
	import MaterialListe from '#lib/components/MaterialListe.svelte';
	import SpaeterBlatt from '#lib/components/SpaeterBlatt.svelte';
	import AufgabeBlatt from '#lib/components/AufgabeBlatt.svelte';
	import GeraetBlatt from '#lib/components/GeraetBlatt.svelte';
	import ErledigenBlatt from '#lib/components/ErledigenBlatt.svelte';
	import Kringel from '#lib/components/Kringel.svelte';
	import ListenEnde from '#lib/components/ListenEnde.svelte';
	import { aufgabe_stand, schnell_erledigen } from '#lib/erledigen';
	import { spuerbar } from '#lib/haptik';
	import { nach_safari } from '#lib/nach_safari';
	import { einzeln } from '#lib/tippen';
	import { art } from '#lib/arten';
	import { datum_lesbar, heute, monat_lesbar } from '#lib/faellig';
	import { euro } from '#lib/geld';
	import { fest } from '#lib/umbruch';
	import { verlauf_liste } from '#lib/verlauf_liste';
	import { EIN_SATZ } from '#lib/vorlesen';

	let { data } = $props();

	const von = $derived(page.url.searchParams.get('von') ?? '/geraete');
	const zurueck = $derived(
		von.startsWith('/faellig/verlauf')
			? { href: '/faellig/verlauf', text: 'Verlauf' }
			: von.startsWith('/faellig')
				? { href: '/faellig', text: 'Fällig' }
				: { href: '/geraete', text: 'Geräte' }
	);

	let offen = $state<number | null>(null);
	let geraet_offen = $state(false);
	let aufgabe_offen = $state(false);
	let bearbeitet = $state<number | null>(null);
	const bearbeitete = $derived(data.aufgaben.find((a) => a.id === bearbeitet) ?? null);
	let spaeter = $state<number | null>(null);
	let spaeter_offen = $state(false);
	const spaeter_aufgabe = $derived(data.aufgaben.find((a) => a.id === spaeter) ?? null);

	function bearbeiten(id: number | null) {
		offen = null;
		bearbeitet = id;
		aufgabe_offen = true;
	}
	// Wer vor dem Gerät steht (QR-Aufkleber), hakt Fälliges direkt ab.
	const dran = $derived(data.aufgaben.filter((a) => a.faellig.stand === 'ueberfaellig' || a.faellig.stand === 'woche'));
	const abhaken = einzeln();
	const blatt_aufgabe = $derived(data.aufgaben.find((a) => a.id === offen) ?? null);

	const angaben = $derived(
		[
			data.raum && { name: 'Raum', wert: data.raum },
			data.geraet.gekauftAm && { name: 'Gekauft', wert: datum_lesbar(data.geraet.gekauftAm, heute()) },
			data.geraet.garantieBis && { name: 'Garantie bis', wert: datum_lesbar(data.geraet.garantieBis, heute()) }
		].filter(Boolean) as { name: string; wert: string }[]
	);
	const verlauf = verlauf_liste(
		() => ({ zeilen: data.verlauf, weiter: data.verlauf_weiter }),
		() => data.geraet.id
	);
</script>

<svelte:head><title>{data.geraet.name} – Pleje</title></svelte:head>

<Seite {zurueck}>
	{#snippet rechts()}
		<button type="button" class="textknopf" onclick={() => (geraet_offen = true)}>Bearbeiten</button>
	{/snippet}
	<header class="kopfbereich">
		<ArtSymbol schluessel={data.geraet.art} groesse={56} />
		<div>
			<h1>{data.geraet.name}</h1>
			<p class="unter">{[...new Set([art(data.geraet.art).name, data.raum].filter(Boolean))].join('\u00a0· ')}</p>
		</div>
	</header>

	{#if data.geraet.notiz}
		<p class="notiz">{fest(data.geraet.notiz)}</p>
	{/if}

	<section class="gruppe" aria-label="Pflege">
		<h2>Pflege</h2>
		{#if data.aufgaben.length}
			<ul class="liste">
				{#each data.aufgaben as a (a.id)}
					<li>
						<AufgabeZeile
							{a}
							von="/geraete"
							mit_geraet={false}
							onerledigen={(schnell) => (schnell ? schnell_erledigen(a) : (offen = a.id))}
							onspaeter={() => ((spaeter = a.id), (spaeter_offen = true))}
						/>
					</li>
				{/each}
			</ul>
		{/if}
		{#if dran.length}
			<ul class="liste plus">
				{#each dran as a (a.id)}
					{@const laeuft = aufgabe_stand(a.id) !== undefined}
					<li><button type="button" class="zeile knopf abhaken" class:laeuft aria-busy={laeuft ? 'true' : undefined} use:spuerbar onclick={() => void abhaken(a.id, () => schnell_erledigen(a))}>„{fest(a.titel)}“ erledigt{#if laeuft}<Kringel />{/if}</button></li>
				{/each}
			</ul>
		{/if}
		<ul class="liste plus">
			<li><button type="button" class="zeile knopf" onclick={() => bearbeiten(null)}>Neue Aufgabe</button></li>
		</ul>
		{#if data.aufgaben.length}
			<p class="fuss">Tippen trägt ein und führt zum Bearbeiten. Nach links wischen: „Später“ oder „Erledigt“.</p>
		{/if}
	</section>

	{#if data.material.length}
		<section class="gruppe" aria-label="Material">
			<h2>Material</h2>
			<MaterialListe posten={data.material} geraete={data.geraete} geraet={data.geraet.name} />
		</section>
	{/if}

	{#if angaben.length || data.geraet.handbuchUrl || data.paperless}
		<section class="gruppe" aria-label="Angaben">
			<h2>Angaben</h2>
			<ul class="liste">
				{#each angaben as z (z.name)}
					<li>
						<div class="zeile" {...EIN_SATZ}><span class="haupt">{z.name}</span> <span class="wert">{z.wert}</span></div>
					</li>
				{/each}
				{#if data.geraet.handbuchUrl}
					<li>
						<a class="zeile" href={data.geraet.handbuchUrl} target="_blank" rel="noopener">
							<span class="haupt">Handbuch</span>
							<span class="winkel"><Symbol name="extern" groesse="1em" /></span>
						</a>
					</li>
				{/if}
				{#if data.paperless}
					<li>
						<a class="zeile" href={data.paperless} target="_blank" rel="noopener" onclick={nach_safari}>
							<span class="haupt">Beleg in Paperless</span>
							<span class="winkel"><Symbol name="extern" groesse="1em" /></span>
						</a>
					</li>
				{/if}
			</ul>
		</section>
	{/if}

	<section class="gruppe" aria-label="Verlauf">
		<h2>Verlauf</h2>
		{#if verlauf.zeilen.length}
			<ul class="liste">
				{#each verlauf.zeilen as e (e.schluessel)}
					{@const neben = [(e.mal ?? 1) > 1 ? `${e.mal}-mal im ${monat_lesbar(e.am, heute())}` : null, e.wer, e.quelle === 'ha' ? 'aus Home Assistant' : null, e.quelle === 'uebersprungen' ? 'Übersprungen' : null, e.kosten_cent ? euro(e.kosten_cent) : null].filter(Boolean).join('\u00a0· ')}
					<li>
						<div class="zeile" {...EIN_SATZ}>
							<div class="inhalt">
								<div class="haupt">{fest(e.titel)}</div>
								<div class="neben">
									{neben}
									{#if e.notiz}<span class="block">{fest(e.notiz)}</span>{/if}
								</div>
							</div>
							<span class="wert klein" class:oben={neben || e.notiz}>{datum_lesbar(e.am, heute())}</span>
						</div>
					</li>
				{/each}
			</ul>
			<ListenEnde liste={verlauf} />
			{#if !verlauf.mehr && data.kosten > 0}<p class="fuss">Zusammen {euro(data.kosten)}.</p>{/if}
		{:else}
			<p class="fuss">Noch nichts eingetragen.</p>
		{/if}
	</section>
</Seite>

<ErledigenBlatt aufgabe={blatt_aufgabe} onschliessen={() => (offen = null)} onbearbeiten={bearbeiten} />
<SpaeterBlatt aufgabe={spaeter_aufgabe} offen={spaeter_offen} onschliessen={() => (spaeter_offen = false)} />
<AufgabeBlatt material_namen={data.material_namen} offen={aufgabe_offen} geraet_id={data.geraet.id} aufgabe={bearbeitete} onschliessen={() => (aufgabe_offen = false)} 	bezuege={data.bezuege}
/>
<GeraetBlatt offen={geraet_offen} raeume={data.raeume} geraet={data.geraet} onschliessen={() => (geraet_offen = false)} />

<style>
	.plus {
		margin-top: var(--raum-3);
	}

	button.knopf {
		width: 100%;
		border: none;
		font: inherit;
	}

	button.abhaken {
		color: var(--akzent);
		font-weight: 600;
		transition: color 0.15s ease;
	}

	/* Unterwegs zum Server. Der Kringel liegt am Rand, damit der Text nicht verrutscht. */
	button.laeuft {
		color: color-mix(in srgb, var(--akzent) 50%, transparent);
	}

	button.laeuft :global(.kringel) {
		position: absolute;
		right: var(--raum-4);
	}

	.textknopf {
		min-height: var(--treffflaeche);
		border: none;
		background: none;
		color: var(--akzent);
		font: inherit;
		cursor: pointer;
	}

	.kopfbereich {
		display: flex;
		align-items: center;
		gap: var(--raum-4);
		margin: var(--raum-2) 0 var(--raum-5);
	}

	.kopfbereich > div {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	h1 {
		font-size: var(--titel-1);
		font-weight: 700;
		margin: 0;
	}

	.unter {
		color: var(--text-zweit);
		font-size: var(--unterzeile);
	}

	.notiz {
		color: var(--text-zweit);
		font-size: var(--hinweis);
		margin: calc(-1 * var(--raum-3)) var(--raum-1) var(--raum-5);
		overflow-wrap: anywhere;
	}

	.block {
		display: block;
		color: var(--text);
		margin-top: 2px;
	}

	.wert.klein {
		font-size: var(--unterzeile);
	}

	/* Steht unter der Aufgabe noch etwas, gehört das Datum auf die Höhe der ersten Zeile. */
	.wert.klein.oben {
		align-self: flex-start;
	}
</style>
