<script lang="ts">
	/**
	 * Aus Home Assistant: was dort steht und Pflege braucht, mit den Aufgaben
	 * dazu. Alles ist ausgewählt, ein Tipp nimmt es heraus, ein Knopf legt den
	 * Rest an. Aufgebaut wie die Vorlagen, damit niemand umlernt.
	 *
	 * Lampen, Steckdosen und Sensoren lässt Pleje aus. Die Suche findet sie
	 * trotzdem, falls doch an einem etwas zu tun ist.
	 */
	import { goto } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import ArtSymbol from '#lib/components/ArtSymbol.svelte';
	import Kringel from '#lib/components/Kringel.svelte';
	import Leer from '#lib/components/Leer.svelte';
	import Seite from '#lib/components/Seite.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { aktion } from '#lib/aktion';
	import { ansagen } from '#lib/ansage';
	import { kreuz, suchfeld } from '#lib/eingabe';
	import { spuerbar } from '#lib/haptik';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { laden } from '#lib/nachlesen';
	import { pfad } from '#lib/pfad';
	import { rueckgaengig } from '#lib/rueckgaengig';
	import { fest, schlicht } from '#lib/umbruch';

	let { data } = $props();

	/** Was jemand anders will als vorgeschlagen: herausgenommen oder über die Suche dazu. */
	let umgelegt = $state<Record<string, boolean>>({});
	let suche = $state('');
	let fehler = $state<string | null>(null);
	let sendet = $state(false);

	const neu = $derived(data.vorschlaege.filter((v) => !v.da));
	const da = $derived(data.vorschlaege.filter((v) => v.da));
	const vorgeschlagen = $derived(new Set(neu.filter((v) => !v.vielleicht).map((v) => v.id)));
	const gewaehlt = (id: string) => umgelegt[id] ?? vorgeschlagen.has(id);
	const auswahl = $derived([...neu, ...data.weitere.filter((w) => !w.da)].filter((x) => gewaehlt(x.id)).map((x) => x.id));

	const klein = (t: string) => schlicht(t).toLocaleLowerCase('de').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
	const frage = $derived(klein(suche.trim()));
	const passt = (...t: (string | null)[]) => klein(t.filter(Boolean).join(' ')).includes(frage);
	const raeume = $derived.by(() => {
		const m = new Map<string, typeof neu>();
		for (const v of frage ? neu.filter((v) => passt(v.name, v.raum, v.text)) : neu) m.set(v.raum, [...(m.get(v.raum) ?? []), v]);
		return [...m];
	});
	/** Mehr liest niemand, und bei „e“ kämen alle Lampen. */
	const HOECHSTENS = 40;
	/** Ohne Suche nur, was jemand daraus gewählt hat: Sonst zählte der Knopf ein Gerät mit, das nirgends steht. Abgewählt bleibt es stehen, damit nichts unter dem Finger wegrutscht. */
	const weitere = $derived(data.weitere.filter((w) => (frage ? passt(w.name, w.raum) : !w.da && w.id in umgelegt)));
	const treffer = $derived(raeume.length + weitere.length + (frage ? da.filter((v) => passt(v.name, v.raum)).length : da.length));

	const umschalten = (id: string) => (umgelegt[id] = !gewaehlt(id));
	/** Wer nur zwei will, tippt sonst sechzehn weg. */
	const alles_weg = $derived(!auswahl.length);
	function alle_umschalten() {
		const an = alles_weg;
		umgelegt = { ...Object.fromEntries(Object.keys(umgelegt).map((id) => [id, false])), ...Object.fromEntries(neu.map((v) => [v.id, an && vorgeschlagen.has(v.id)])) };
		ansagen(an ? 'Alle ausgewählt.' : 'Alle abgewählt.');
	}

	let fragt = $state(false);
	async function nochmal() {
		if (fragt) return;
		fragt = true;
		await laden();
		fragt = false;
	}

	async function anlegen() {
		if (sendet || !auswahl.length) return;
		sendet = true;
		fehler = null;
		const hier = page.url.pathname;
		const r = await aktion<{ geraete: number[]; raeume: number[] }>('/geraete/home-assistant?/anlegen', { geraete: auswahl.join('\n') });
		sendet = false;
		// Kam nur die Antwort nicht an, liest `aktion()` nach, und was entstand, steht dann unter „Schon in Pleje“.
		if (!r.ok) return void (fehler = r.fehler);
		const { geraete, raeume } = r.daten;
		// Wer nicht gewartet hat, bleibt, wo er ist.
		if (page.url.pathname === hier && !navigating.to) await goto(pfad('/geraete'), { replaceState: true, invalidateAll: true });
		else await laden();
		hinweis_zeigen(
			geraete.length
				? {
						text: geraete.length === 1 ? 'Ein Gerät übernommen.' : `${geraete.length}\u00a0Geräte übernommen.`,
						rueckgaengig: rueckgaengig({ ziel: '/geraete/home-assistant?/zuruecknehmen', felder: { geraete: geraete.join(), raeume: raeume.join() } })
					}
				: { text: 'Die Geräte sind schon da.' }
		);
	}
</script>

<svelte:head><title>Aus Home Assistant – Pleje</title></svelte:head>

{#snippet zeile(id: string, art: string, name: string, neben: string)}
	<li>
		<button type="button" class="zeile wahl" use:spuerbar aria-pressed={gewaehlt(id)} onclick={() => umschalten(id)}>
			<ArtSymbol schluessel={art} />
			<span class="inhalt">
				<span class="haupt">{name}</span>
				<span class="neben">{fest(neben)}</span>
			</span>
			<span class="kreis" aria-hidden="true">{#if gewaehlt(id)}<Symbol name="haken" groesse="14px" />{/if}</span>
		</button>
	</li>
{/snippet}

<Seite titel="Aus Home Assistant" zurueck={{ href: '/geraete', text: 'Geräte' }}>
	{#snippet rechts()}
		{#if neu.length > 2}<button type="button" class="textknopf" onclick={alle_umschalten}>{alles_weg ? 'Alle auswählen' : 'Alle abwählen'}</button>{/if}
	{/snippet}
	{#if data.fehler}
		<Leer symbol="geraete" titel={data.fehler.replace(/\.$/, '')} text={data.verbunden ? 'Deshalb fehlt hier die Liste der Geräte.' : 'Verbinden lässt sich Home Assistant in den Einstellungen.'}>
			{#if data.verbunden}<button type="button" class="kapselknopf nochmal" aria-disabled={fragt} onclick={() => void nochmal()}>Erneut versuchen</button>{/if}
		</Leer>
	{:else}
		<p class="vorspann">
			{#if neu.length}
				An diesen Geräten gibt es ab und zu etwas zu tun. Tippe an, was Pleje auslassen soll. Danach lässt sich alles ändern.
			{:else if da.length}
				Alles, was Pleje erkennt, ist schon übernommen. Über die Suche findest du auch die übrigen Geräte.
			{:else}
				Pleje erkennt hier kein Gerät, das Pflege braucht. Über die Suche findest du trotzdem jedes.
			{/if}
		</p>

		<search class="suchfeld">
			<Symbol name="suche" groesse="1.05em" />
			<input type="search" bind:value={suche} placeholder="Alle Geräte durchsuchen" aria-label="Alle Geräte durchsuchen" autocomplete="off" autocorrect="off" spellcheck="false" autocapitalize="none" enterkeyhint="search" use:suchfeld={() => (suche = '')} />
			{#if suche}
				<button type="button" class="leeren" aria-label="Suche leeren" use:kreuz onclick={() => (suche = '')}><Symbol name="leeren" groesse="1.05em" /></button>
			{/if}
		</search>

		{#if frage && !treffer}<Leer symbol="suche" titel="Keine Treffer" text="Kein Gerät in Home Assistant passt zu „{suche}“." />{/if}

		{#each raeume as [raum, geraete] (raum)}
			<section class="gruppe" aria-label={raum}>
				<h2 class="kopf">{raum}</h2>
				<ul class="liste" style:--trenner-links="57px">
					{#each geraete as v (v.id)}{@render zeile(v.id, v.art, v.name, v.vielleicht ? `Vielleicht schon da: „${v.vielleicht}“` : v.text)}{/each}
				</ul>
			</section>
		{/each}

		{#if weitere.length}
			<section class="gruppe" aria-label="Weitere Geräte">
				<h2 class="kopf">Weitere Geräte</h2>
				<ul class="liste" style:--trenner-links="57px">
					{#each weitere.slice(0, HOECHSTENS) as w (w.id)}
						{#if w.da}
							<li><div class="zeile schon"><ArtSymbol schluessel="sonstiges" /><span class="inhalt"><span class="haupt">{w.name}</span><span class="neben">schon übernommen</span></span></div></li>
						{:else}
							{@render zeile(w.id, 'sonstiges', w.name, [w.raum, 'ohne Aufgaben'].filter(Boolean).join('\u00a0· '))}
						{/if}
					{/each}
				</ul>
				{#if weitere.length > HOECHSTENS}<p class="fuss">Und {weitere.length === HOECHSTENS + 1 ? 'ein weiteres' : `${weitere.length - HOECHSTENS}\u00a0weitere`}. Tippe mehr ein, dann werden es weniger.</p>{/if}
			</section>
		{/if}

		{#if da.length}
			{@const liste = frage ? da.filter((v) => passt(v.name, v.raum)) : da}
			{#if liste.length}
				<section class="gruppe" aria-label="Schon in Pleje">
					<h2 class="kopf">Schon in Pleje</h2>
					<ul class="liste" style:--trenner-links="57px">
						{#each liste as v (v.id)}
							<li><div class="zeile schon"><ArtSymbol schluessel={v.art} /><span class="inhalt"><span class="haupt">{v.name}</span><span class="neben">{v.raum}</span></span></div></li>
						{/each}
					</ul>
				</section>
			{/if}
		{/if}

		<!-- Ist alles übernommen, gibt es hier erst wieder etwas zu wählen, wenn jemand sucht. -->
		{#if neu.length || auswahl.length || weitere.some((w) => !w.da)}
			<div class="leiste" data-klebt-unten>
				{#if fehler}<p class="fehler" role="alert">{fehler}</p>{/if}
				<button type="button" class="hauptknopf" disabled={!auswahl.length} aria-disabled={sendet} onclick={() => void anlegen()}>
					{auswahl.length === 0 ? 'Geräte wählen' : auswahl.length === 1 ? 'Ein Gerät übernehmen' : `${auswahl.length}\u00a0Geräte übernehmen`}
					{#if sendet}<Kringel />{/if}
				</button>
			</div>
		{/if}
	{/if}
</Seite>

<style>
	.nochmal {
		margin-top: var(--raum-3);
	}

	.vorspann {
		color: var(--text-zweit);
		padding: 0 0 var(--raum-4);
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

	.zeile .inhalt {
		display: flex;
		flex-direction: column;
	}

	/* Blass ist nur das Zeichen, der Name bleibt lesbar: Ist alles übernommen, besteht die Seite nur noch aus diesen Zeilen. */
	.schon > :global(.art) {
		opacity: 0.5;
	}

	.schon .haupt {
		color: var(--text-zweit);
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

	/* Der Kreis bleibt am Rand stehen, auch neben „waschmaschine_steckdose_keller“ und wenn der Text über mehrere Zeilen geht. */
	.zeile.wahl {
		padding-right: calc(24px + 2 * var(--raum-4));
	}

	.wahl .kreis {
		position: absolute;
		inset-block: 0;
		right: var(--raum-4);
		margin-block: auto;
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
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--raum-2);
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

	.hauptknopf > :global(.kringel) {
		fill: currentColor;
	}

	.hauptknopf:is(:disabled, [aria-disabled='true']) {
		background: var(--ruhend);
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
