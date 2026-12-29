<script lang="ts">
	/**
	 * Fällig: was jetzt dran ist (Plan, Vorschau „Fällig“). Gruppen
	 * Überfällig, Diese Woche, Demnächst (30 Tage). Darunter die Kachel
	 * Bestellen (nur, wenn etwas fehlt oder unterwegs ist; alles Material
	 * steht im Tab „Material“) und die Kachel
	 * Batterien mit dem Einkaufszettel. Ist nichts fällig, grüßt die Seite.
	 *
	 * Nach links wischen erledigt heute, mit Rückgängig; ein Tipp öffnet
	 * das Gerät, dort gibt es „Erledigt …“ mit Datum, Kosten und Notiz.
	 * `?offen` kommt vom Tipp auf die Abendmitteilung und öffnet, was heute
	 * noch abzuhaken ist.
	 */
	import { afterNavigate, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { slide } from 'svelte/transition';
	import Seite from '#lib/components/Seite.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import ArtSymbol from '#lib/components/ArtSymbol.svelte';
	import MaterialListe from '#lib/components/MaterialListe.svelte';
	import AufgabeZeile from '#lib/components/AufgabeZeile.svelte';
	import EinstellungenKnopf from '#lib/components/EinstellungenKnopf.svelte';
	import { die_ersten, mit_rest } from '#lib/aufzaehlen';
	import { aufgabe_stand, schnell_erledigen } from '#lib/erledigen';
	import { noch_offen } from '#lib/faellig';
	import { gleiten } from '#lib/gleiten';
	import { hinweis_weg, hinweis_zeigen } from '#lib/hinweis.svelte';
	import FaelligAnsicht from '#lib/components/FaelligAnsicht.svelte';
	import Gruppenkopf from '#lib/components/Gruppenkopf.svelte';
	import OffenBlatt from '#lib/components/OffenBlatt.svelte';
	import SpaeterBlatt from '#lib/components/SpaeterBlatt.svelte';
	import { gruss } from '#lib/zeit';
	import { pfad } from '#lib/pfad';

	let { data } = $props();

	let spaeter = $state<(typeof data.ueberfaellig)[number] | null>(null);
	let spaeter_offen = $state(false);

	let abends = $state.raw<typeof data.woche>([]);
	let abends_offen = $state(false);
	afterNavigate(() => {
		// Die Adresszeile, nicht `page.url`: Das behält `?offen` auch nach `replaceState`, und das Blatt ginge bei jedem Zurückkommen wieder auf.
		if (!new URLSearchParams(location.search).has('offen')) return;
		abends = [...data.ueberfaellig, ...data.woche].filter((a) => noch_offen(a.faellig));
		// Ein alter Hinweis läge hinter dem Blatt und schiene durch.
		hinweis_weg();
		if (abends.length) abends_offen = true;
		else hinweis_zeigen({ text: 'Schon alles abgehakt.' });
		// Erst nach dem Start der Seite, vorher kennt SvelteKit den Verlauf noch nicht.
		setTimeout(() => replaceState(pfad('/faellig'), page.state));
	});

	/** Ohne das, was eben erledigt ist: Der Server hat zugestimmt, die frischen Daten sind noch unterwegs. */
	const noch_da = (l: typeof data.woche) => l.filter((a) => aufgabe_stand(a.id) !== 'weg');
	const ueberfaellig = $derived(noch_da(data.ueberfaellig));
	const woche = $derived(noch_da(data.woche));
	const bald = $derived(noch_da(data.bald));

	const zahl_jetzt = $derived(ueberfaellig.length + woche.length);
	/** Tägliches und Wöchentliches steht bis zum Tag selbst unter „Demnächst“. */
	const bald_diese_woche = $derived(bald.some((a) => (a.faellig.tage ?? 99) <= 7));
	const vorname = $derived((data.benutzer?.anzeigename ?? '').split(' ')[0]);
	// Ohne animate:flip: Das nimmt die gehende Zeile sofort aus dem Fluss, und alles darunter springt.

	const gruppen = $derived([
		{ titel: 'Überfällig', liste: ueberfaellig },
		{ titel: 'Diese Woche', liste: woche },
		{ titel: 'Demnächst', liste: bald }
	].filter((g) => g.liste.length > 0));

	function zusammenfassung(): string {
		const teile: string[] = [];
		if (ueberfaellig.length) teile.push(`${ueberfaellig.length}\u00a0überfällig`);
		if (woche.length) teile.push(`${woche.length}\u00a0diese Woche`);
		if (!teile.length && bald.length) teile.push(`${bald.length}\u00a0in den nächsten 30\u00a0Tagen`);
		return teile.join(', ') + '.';
	}

	const gefunden = $derived(data.anfang?.gefunden);

	const zettel = $derived(data.batterien.zettel.map((z) => (z.n > 1 ? `${z.typ}\u00a0× ${z.n}` : z.typ)).join(', '));
</script>

<svelte:head><title>Fällig – Pleje</title></svelte:head>

<Seite titel="Fällig">
	{#snippet rechts()}<EinstellungenKnopf />{/snippet}

	<FaelligAnsicht />

	{#if data.anfang}
		<div class="ruhig anfang">
			<h2>{gruss()}{vorname ? `, ${vorname}` : ''}</h2>
			<p>Pleje erinnert an alles, was im Haus ab und zu gemacht werden muss. Womit fangen wir an?</p>
		</div>
		<section class="gruppe" aria-label="Erste Schritte">
			<ul class="liste" style:--trenner-links="57px">
				{#if data.anfang.ha}
					<li>
						<a class="zeile" href={pfad('/geraete/home-assistant')}>
							<ArtSymbol schluessel="funk" />
							<div class="inhalt">
								<div class="haupt">Aus Home Assistant übernehmen</div>
								<div class="neben">
									{#if gefunden?.zahl}{mit_rest(gefunden.namen, gefunden.weitere)}{:else if gefunden}Pleje erkennt dort keins, das Pflege braucht{:else}Geräte mit den Aufgaben dazu{/if}
								</div>
							</div>
							<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
						</a>
					</li>
				{/if}
				<li>
					<a class="zeile" href={pfad('/geraete/vorlagen')}>
						<ArtSymbol schluessel="spuelmaschine" />
						<div class="inhalt">
							<div class="haupt">Aus Vorlagen wählen</div>
							<div class="neben">Spülmaschine, Rauchmelder, Heizung … mit üblichen Aufgaben</div>
						</div>
						<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
					</a>
				</li>
				<li>
					<a class="zeile" href={pfad('/geraete?neu')}>
						<ArtSymbol schluessel="werkzeug" />
						<div class="inhalt">
							<div class="haupt">Eigenes Gerät anlegen</div>
							<div class="neben">Name, Raum und was daran zu tun ist</div>
						</div>
						<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
					</a>
				</li>
				{#if !data.anfang.ha}
					<li>
						<a class="zeile" href={pfad('/einstellungen')}>
							<ArtSymbol schluessel="funk" />
							<div class="inhalt">
								<div class="haupt">Home Assistant verbinden</div>
								<div class="neben">für Geräte, Batterien und Zählerstände, freiwillig</div>
							</div>
							<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
						</a>
					</li>
				{/if}
			</ul>
		</section>
	{:else if zahl_jetzt === 0}
		<div class="ruhig">
			<svg class="haken" viewBox="0 0 64 64" aria-hidden="true">
				<circle cx="32" cy="32" r="29" />
				<path d="M19 33.5l9 9 18-20" />
			</svg>
			<h2>Alles gepflegt</h2>
			<p>
				{gruss()}{vorname ? `, ${vorname}` : ''}. {bald_diese_woche ? 'Heute' : 'Diese Woche'} ist nichts dran{bald.length ? `, demnächst ${bald.length === 1 ? 'eine Aufgabe' : `${bald.length}\u00a0Aufgaben`}` : ''}.
			</p>
		</div>
	{:else}
		<p class="zusammenfassung">{zusammenfassung()}</p>
	{/if}

	{#each gruppen as g (g.titel)}
		<section class="gruppe" aria-label={g.titel} transition:slide={gleiten()}>
			<Gruppenkopf titel={g.titel} zahl={g.liste.length} worte={['Aufgabe', 'Aufgaben']} />
			<ul class="liste" style:--trenner-links="57px">
				{#each g.liste as a (a.id)}
					<li transition:slide={gleiten()}>
						<AufgabeZeile
							{a}
							von="/faellig"
							onerledigen={() => schnell_erledigen(a)}
							onspaeter={() => ((spaeter = a), (spaeter_offen = true))}
						/>
					</li>
				{/each}
			</ul>
		</section>
	{/each}

	{#if data.bestellen.length}
		<section class="gruppe" aria-label="Bestellen">
			<Gruppenkopf titel="Bestellen" zahl={data.bestellen.length} />
			<MaterialListe posten={data.bestellen} geraete={data.geraete} />
		</section>
	{/if}

	{#if data.batterien.ok && data.batterien.zahl.alle > 0}
		<section class="gruppe">
			<Gruppenkopf
				titel="Batterien"
				zahl={[data.batterien.zahl.leer && `${data.batterien.zahl.leer}\u00a0leer`, data.batterien.zahl.bald && `${data.batterien.zahl.bald}\u00a0bald`, data.batterien.zahl.still && `${data.batterien.zahl.still}\u00a0ohne Lebenszeichen`].filter(Boolean).join('\u00a0· ') || 'alles voll'}
			/>
			<ul class="liste" style:--trenner-links="57px">
				<li>
					<a class="zeile" href={pfad('/batterien')}>
						<ArtSymbol schluessel="batterie" />
						<div class="inhalt">
							<div class="haupt">{zettel ? `Besorgen: ${zettel}` : data.batterien.ohne_typ.length ? `Wechseln: ${die_ersten(data.batterien.ohne_typ)}` : 'Kein Ersatz nötig'}</div>
							<div class="neben">
								{#if data.batterien.still.length}{data.batterien.still[0]}{data.batterien.still.length > 1 ? ` und ${data.batterien.still.length - 1}\u00a0weitere` : ''} ohne Lebenszeichen{:else}{data.batterien.zahl.alle}&nbsp;Geräte mit Batterie{/if}
							</div>
						</div>
						<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
					</a>
				</li>
			</ul>
		</section>
	{/if}

	{#if data.ohne_wert > 0}
		<p class="fussnote">
			{data.ohne_wert === 1 ? 'Eine Aufgabe hat' : `${data.ohne_wert}\u00a0Aufgaben haben`} noch keinen Wert aus Home Assistant. Sie stehen bei den
			<a href={pfad('/geraete')}>Geräten</a>.
		</p>
	{/if}
</Seite>

<OffenBlatt aufgaben={abends} offen={abends_offen} onschliessen={() => (abends_offen = false)} />
<SpaeterBlatt aufgabe={spaeter} offen={spaeter_offen} onschliessen={() => (spaeter_offen = false)} />

<style>
	.zusammenfassung {
		margin: calc(-1 * var(--raum-2)) 0 var(--raum-4);
		color: var(--text-zweit);
		font-size: var(--unterzeile);
	}

	.fussnote {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		padding: 0 var(--raum-4);
	}

	.ruhig {
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		gap: var(--raum-2);
		padding: var(--raum-6) var(--raum-4) var(--raum-5);
	}

	.ruhig h2 {
		font-size: var(--titel-2);
		font-weight: 700;
		margin-top: var(--raum-2);
	}

	.ruhig p {
		color: var(--text-zweit);
		font-size: var(--hinweis);
	}

	.haken {
		width: 72px;
		height: 72px;
		fill: none;
		stroke: var(--akzent);
		stroke-width: 3.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.haken circle {
		stroke-dasharray: 183;
		stroke-dashoffset: 183;
		animation: zeichnen 0.7s cubic-bezier(0.65, 0, 0.35, 1) 0.1s forwards;
	}

	.haken path {
		stroke-width: 4.5;
		stroke-dasharray: 48;
		stroke-dashoffset: 48;
		animation: zeichnen 0.4s cubic-bezier(0.65, 0, 0.35, 1) 0.65s forwards;
	}

	@keyframes zeichnen {
		to {
			stroke-dashoffset: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.haken circle,
		.haken path {
			animation: none;
			stroke-dashoffset: 0;
		}
	}
</style>
