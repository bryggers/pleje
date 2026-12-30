<script lang="ts">
	/**
	 * Batterien (Plan, „Batterien“): oben der Einkaufszettel, dann was ohne
	 * Lebenszeichen ist, was leer oder bald leer ist, dann der Rest. Die
	 * Stände kommen aus Battery Notes, ohne das aus den Sensoren von Home
	 * Assistant. Dann fehlt meist der Zelltyp, und was keine Batterie zum
	 * Wechseln ist, lässt sich mit demselben Wisch ausblenden.
	 *
	 * Wischen „Gewechselt“ trägt den Wechsel heute ein, mit Rückgängig;
	 * mit Styr bucht das die Zellen aus dem Vorrat. Der Zettel vergleicht
	 * mit dem Vorrat; Fehlendes kommt per Knopf auf die Einkaufsliste
	 * (nie von selbst, damit die Liste nicht vollläuft).
	 */
	import { slide } from 'svelte/transition';
	import Leer from '#lib/components/Leer.svelte';
	import Seite from '#lib/components/Seite.svelte';
	import Wischzeile from '#lib/components/Wischzeile.svelte';
	import EinstellungenKnopf from '#lib/components/EinstellungenKnopf.svelte';
	import Gruppenkopf from '#lib/components/Gruppenkopf.svelte';
	import Kringel from '#lib/components/Kringel.svelte';
	import { aktion } from '#lib/aktion';
	import { auftrag, auftragsstand } from '#lib/auftrag';
	import { gleiten } from '#lib/gleiten';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { heute } from '#lib/faellig';
	import { auffrischen, rueckgaengig } from '#lib/rueckgaengig';
	import { EIN_SATZ } from '#lib/vorlesen';

	let { data } = $props();

	/*
	 * Wechselt eine Batterie die Gruppe, gleitet die Zeile hinaus und dort hinein.
	 * Ohne animate:flip: Das nimmt die gehende Zeile sofort aus dem Fluss, und
	 * die Gruppe darunter springt.
	 */

	const BATTERIEN: [string, string] = ['Batterie', 'Batterien'];

	type B = (typeof data.liste)[number];
	const still = $derived(data.liste.filter((b) => b.still));
	const knapp = $derived(data.liste.filter((b) => !b.still && (b.leer || b.bald)));
	const rest = $derived(data.liste.filter((b) => !b.still && !b.leer && !b.bald));
	/** Kennt Home Assistant keinen einzigen Zelltyp, gibt es keinen Zettel, und er bliebe immer leer. */
	const mit_zettel = $derived(data.liste.some((b) => b.zelltyp));
	const knapp_ohne_typ = $derived(data.liste.filter((b) => (b.leer || b.bald) && !b.zelltyp).length);

	/** Hat ein Gerät zwei Batterien, nennt Home Assistant für beide dieselbe Kennung. */
	const schluessel = (b: B) => b.entity ?? b.id;
	const zellen = (b: B) => (b.zelltyp ? (b.anzahl && b.anzahl > 1 ? `${b.zelltyp}\u00a0× ${b.anzahl}` : b.zelltyp) : b.sensor ? null : 'Zelle unbekannt');
	/** „Bewegungsmelder Flur“ sagt schon, wo er ist, auch wenn der Raum „Flur EG“ heißt. */
	const raum = (b: B) => (b.bereich && !b.name.toLocaleLowerCase('de').includes(b.bereich.toLocaleLowerCase('de').split(' ')[0]) ? b.bereich : null);
	const seit = (tage: number | null) => (!tage ? 'heute' : tage === 1 ? 'gestern' : `${tage}\u00a0Tagen`);
	const monate = (tage: number | null) =>
		tage === null ? null : tage < 45 ? `gewechselt vor\u00a0${tage}\u00a0Tagen` : `gewechselt vor\u00a0${Math.round(tage / 30.44)}\u00a0Monaten`;

	const sache = (b: B) => `batterie ${schluessel(b)}`;
	/** Als Auftrag (lib/auftrag.ts): Der Hinweis kommt auch an, wenn man inzwischen woanders ist. */
	const gewechselt = (b: B) =>
		auftrag([{ ...b }], sache, async ([b]) => {
			const r = await aktion<{ wechsel_id: number; name: string; hinweise: string[] }>('/batterien?/gewechselt', { id: b.id, am: heute() });
			hinweis_zeigen(
				r.ok
					? {
							text: [`${b.name}: Wechsel eingetragen.`, ...r.daten.hinweise].join(' '),
							rueckgaengig: rueckgaengig({ ziel: '/batterien?/zuruecknehmen', felder: { id: String(r.daten.wechsel_id) } })
						}
					: { text: `${b.name}: ${r.fehler}` }
			);
			await auffrischen(r);
		});

	const ausblenden = (b: B) =>
		auftrag([{ ...b }], sache, async ([b]) => {
			const r = await aktion('/batterien?/ausblenden', { id: b.id });
			hinweis_zeigen(r.ok ? { text: `${b.name} ausgeblendet.`, rueckgaengig: rueckgaengig({ ziel: '/batterien?/einblenden', felder: { id: b.id } }) } : { text: `${b.name}: ${r.fehler}` });
			await auffrischen(r);
		});

	let zeigt = $state(false);
	async function alle_zeigen() {
		if (zeigt) return;
		zeigt = true;
		const r = await aktion('/batterien?/einblenden', {});
		if (!r.ok) hinweis_zeigen({ text: r.fehler });
		await auffrischen(r);
		zeigt = false;
	}

	let sendet = $state<string | null>(null);
	async function auf_liste(z: { typ: string; fehlt: number }) {
		if (sendet === z.typ) return;
		sendet = z.typ;
		const r = await aktion<{ schon_drauf: boolean }>('/batterien?/liste', { typ: z.typ, menge: String(z.fehlt) });
		sendet = null;
		if (!r.ok) {
			hinweis_zeigen({ text: r.fehler });
			return;
		}
		hinweis_zeigen({ text: r.daten.schon_drauf ? `${z.typ} stand schon auf der Einkaufsliste.` : `${z.typ}\u00a0× ${z.fehlt} steht auf der Einkaufsliste.` });
		await auffrischen(r);
	}
</script>

<svelte:head><title>Batterien – Pleje</title></svelte:head>

{#snippet zeile(b: B)}
	{@const laeuft = auftragsstand(sache(b)) !== undefined}
	{@const neben = [zellen(b), raum(b), b.nie_gesehen ? 'hat noch nichts gemeldet' : b.still ? `seit ${seit(b.still_seit_tagen)} still` : monate(b.alter_tage)].filter(Boolean).join('\u00a0· ')}
	<Wischzeile
		rechts_davor={b.sensor ? { beschriftung: 'Ausblenden', vorlesen: `${b.name} ausblenden`, farbe: 'var(--stumm)', ausfuehren: () => ausblenden(b) } : null}
		rechts={{ beschriftung: 'Gewechselt', vorlesen: `Batterie gewechselt: ${b.name}`, farbe: 'var(--signal-gut-flaeche)', ausfuehren: () => gewechselt(b) }}
	>
		<!-- Mit `tabindex`: Ist die Zeile darüber abgehakt, bekommt diese den Fokus (lib/fokus.ts). -->
		<div class="zeile" class:laeuft aria-busy={laeuft ? 'true' : undefined} tabindex="-1" {...EIN_SATZ}>
			<div class="inhalt">
				<div class="haupt">{b.name}</div>
				{#if neben}<div class="neben">{neben}</div>{/if}
			</div>
			<span class="rechts">
				{#if b.stand !== null}
					<span class="stand" class:leer={b.leer} class:bald={b.bald}>
						<span class="balken" aria-hidden="true"><span style:width="{Math.max(4, b.stand)}%"></span></span>
						{b.stand}&nbsp;%
					</span>
				{:else if b.meldet && !b.still}
					<span class="stand" class:leer={b.leer}>{b.meldet}</span>
				{:else}
					<span class="stand">–</span>
				{/if}
				{#if laeuft}<Kringel />{/if}
			</span>
		</div>
	</Wischzeile>
{/snippet}

{#snippet wieder_zeigen()}
	<button class="kapselknopf" type="button" aria-disabled={zeigt} onclick={() => void alle_zeigen()}>Wieder zeigen</button>
{/snippet}

<Seite titel="Batterien">
	{#snippet rechts()}<EinstellungenKnopf />{/snippet}

	{#if !data.verbunden && !data.liste.length}
		<Leer symbol="batterien" titel="Keine Batterien" text="Wie voll sie sind, weiß Pleje aus Home Assistant. Verbinden lässt es sich unter Einstellungen." />
	{:else if !data.ok || (data.unklar && !data.liste.length)}
		<p class="band">Home Assistant liefert gerade keine Batteriestände.</p>
	{:else if !data.liste.length}
		<Leer symbol="batterien" titel="Keine Batterien" text={data.ausgeblendet ? 'Alle sind ausgeblendet.' : 'In Home Assistant meldet kein Gerät, wie voll seine Batterie ist.'}>
			{#if data.ausgeblendet}{@render wieder_zeigen()}{/if}
		</Leer>
	{:else}
		{#if mit_zettel}
		<section class="gruppe" aria-label="Einkaufszettel">
			<h2 class="kopf">Besorgen</h2>
			{#if !data.zettel.length}
				<div class="zettel"><span class="nichts">{knapp_ohne_typ ? 'Was leer ist, steht unten. Welche Zelle hineingehört, ist dort nicht bekannt.' : 'Nichts, alle Batterien sind noch gut.'}</span></div>
			{:else if !data.styr}
				<div class="zettel">
					{#each data.zettel as z (z.typ)}
						<span class="zelle"><strong>{z.typ}</strong>&nbsp;× {z.n}</span>
					{/each}
				</div>
			{:else}
				<ul class="liste">
					{#each data.zettel as z (z.typ)}
						<li>
							<div class="zeile">
								<div class="inhalt" {...EIN_SATZ}>
									<div class="haupt"><strong>{z.typ}</strong>&nbsp;× {z.n}</div>
									<div class="neben">
										{z.vorrat ? `${z.vorrat}\u00a0im Vorrat` : 'Keine im Vorrat'}{z.fehlt === 0 ? ', reicht' : `, fehlen\u00a0${z.fehlt}`}
									</div>
								</div>
								{#if z.fehlt > 0}
									{#if z.auf_der_liste}
										<span class="wert">auf der Liste</span>
									{:else}
										<button class="kapselknopf" type="button" aria-disabled={sendet === z.typ} aria-label="{z.typ} auf die Liste" onclick={() => void auf_liste(z)}>
											Auf die Liste
										</button>
									{/if}
								{/if}
							</div>
						</li>
					{/each}
				</ul>
			{/if}
			<p class="fuss">
				Für alles unter 25&nbsp;%.{' '}{#if data.styr}
					Im Vorrat liegen {data.lager.length ? data.lager.map((l) => `${l.typ}\u00a0× ${l.menge}`).join(', ') : 'keine Batterien'} (Styr).
				{:else}
					Ohne Styr: kein Abgleich mit dem Vorrat.
				{/if}
				{#if data.zettel.length && knapp_ohne_typ}{knapp_ohne_typ === 1 ? 'Bei einer weiteren ist die Zelle' : `Bei ${knapp_ohne_typ}\u00a0weiteren ist die Zelle`} unbekannt.{/if}
			</p>
		</section>
		{/if}

		{#if still.length}
			<section class="gruppe" aria-label="Ohne Lebenszeichen" transition:slide={gleiten()}>
				<Gruppenkopf titel="Ohne Lebenszeichen" zahl={still.length} worte={BATTERIEN} />
				<ul class="liste">
					{#each still as b (schluessel(b))}<li transition:slide={gleiten()}>{@render zeile(b)}</li>{/each}
				</ul>
				<p class="fuss">In Home Assistant nicht erreichbar oder seit Tagen stumm. Oft ist die Batterie leer, obwohl der letzte Stand gut aussah.</p>
			</section>
		{/if}

		{#if knapp.length}
			<section class="gruppe" aria-label="Leer oder bald leer" transition:slide={gleiten()}>
				<Gruppenkopf titel="Leer oder bald" zahl={knapp.length} worte={BATTERIEN} />
				<ul class="liste">
					{#each knapp as b (schluessel(b))}<li transition:slide={gleiten()}>{@render zeile(b)}</li>{/each}
				</ul>
			</section>
		{/if}

		{#if rest.length}
			<section class="gruppe" aria-label="Alle anderen" transition:slide={gleiten()}>
				<Gruppenkopf titel="Alle anderen" zahl={rest.length} worte={BATTERIEN} />
				<ul class="liste">
					{#each rest as b (schluessel(b))}<li transition:slide={gleiten()}>{@render zeile(b)}</li>{/each}
				</ul>
				{#if data.alter_mittel_monate !== null}
					<p class="fuss">Im Mittel halten die Batterien hier seit {data.alter_mittel_monate}&nbsp;Monaten.</p>
				{/if}
			</section>
		{/if}

		{#if data.ausgeblendet}
			<section class="gruppe" aria-label="Ausgeblendet">
				<ul class="liste">
					<li><div class="zeile"><span class="haupt">{data.ausgeblendet}&nbsp;ausgeblendet</span>{@render wieder_zeigen()}</div></li>
				</ul>
			</section>
		{/if}

		{#if !mit_zettel}
			<p class="fussnote">
				Die Stände kommen von den Geräten selbst. Welche Zelle hineingehört, weiß die Integration Battery Notes. Läuft sie in Home Assistant, steht hier
				auch, was zu besorgen ist.
			</p>
		{/if}
	{/if}
</Seite>

<style>
	.zettel {
		display: flex;
		flex-wrap: wrap;
		gap: var(--raum-2);
		padding: var(--raum-3) var(--raum-4);
		background: var(--flaeche);
		border-radius: var(--radius);
	}

	.zelle {
		padding: 4px 12px;
		border-radius: var(--radius-rund);
		background: var(--akzent-leise);
		color: var(--akzent);
		font-variant-numeric: tabular-nums;
	}

	.nichts {
		color: var(--text-zweit);
	}

	.fussnote {
		padding: 0 var(--raum-4);
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	/* Unterwegs zum Server: blass, und wenn es dauert, dreht sich dort, wo eben der Stand war, ein Kringel. */
	.rechts {
		flex: none;
		display: inline-grid;
		justify-items: end;
		align-items: center;
	}

	.rechts > :global(*) {
		grid-area: 1 / 1;
	}

	.zeile .inhalt {
		transition: opacity 0.15s ease;
	}

	.laeuft .inhalt {
		opacity: 0.5;
	}

	.laeuft .stand {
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

	@media (prefers-reduced-motion: reduce) {
		.zeile .inhalt {
			transition: none;
		}
	}

	.stand {
		flex: none;
		display: flex;
		align-items: center;
		gap: var(--raum-2);
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
		min-width: 5.5em;
		justify-content: flex-end;
	}

	.balken {
		width: 28px;
		height: 10px;
		border-radius: 3px;
		border: 1px solid var(--text-dritt);
		padding: 1px;
		display: flex;
	}

	.balken span {
		border-radius: 1.5px;
		background: var(--signal-gut-flaeche);
	}

	.stand.bald {
		color: var(--schwere-warnung);
		font-weight: 600;
	}

	.stand.bald .balken span {
		background: var(--schwere-warnung);
	}

	.stand.leer {
		color: var(--schwere-kritisch);
		font-weight: 600;
	}

	.stand.leer .balken span {
		background: var(--schwere-kritisch);
	}
</style>
