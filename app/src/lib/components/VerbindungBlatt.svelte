<script lang="ts">
	/**
	 * Verbindung zu Home Assistant, Styr oder Vink: Adresse und Schlüssel,
	 * „Verbinden“ prüft und sichert nur, wenn die Gegenseite antwortet. Der
	 * gesicherte Schlüssel kommt nie zurück in den Browser. Darunter die
	 * Anleitung, wie man an den Schlüssel kommt; ausführlich steht sie in
	 * docs/verbindungen.md.
	 *
	 * Die Namen der Menüs sind wörtlich aus den Oberflächen von Home
	 * Assistant (2026-12, deutsch), Styr und Vink übernommen.
	 */
	import Formblatt from './Formblatt.svelte';
	import HaOptionen from './HaOptionen.svelte';
	import Schalter from './Schalter.svelte';
	import { aktion, kam_an } from '#lib/aktion';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { pfad } from '#lib/pfad';
	import { nach_safari } from '#lib/nach_safari';
	import { gelesen, nachfragen } from '#lib/tippen';
	import { adresse_glatt, host_glatt, im_browser_erreichbar, type Dienst } from '#lib/zugang';

	let {
		dienst,
		offen,
		url,
		vorschlag = null,
		gegenseitig,
		einseitig,
		meldet,
		fest,
		onschliessen,
		ongeaendert
	}: { dienst: Dienst; offen: boolean; url: string | null; /** Dort antwortet sie, nur verbunden ist sie noch nicht. */ vorschlag?: string | null; gegenseitig: boolean; einseitig: boolean; meldet: boolean; fest: boolean; onschliessen: () => void; ongeaendert: () => Promise<unknown> } = $props();

	const DIENSTE = {
		ha: { name: 'Home Assistant', schluessel: 'Token', beispiel: 'https://homeassistant.example.net', muster: 'eyJ…', seite: '/profile/security', wo: 'Seite „Sicherheit“' },
		styr: { name: 'Styr', schluessel: 'Schlüssel', beispiel: 'https://styr.example.net', muster: 'styr_…', seite: '/einstellungen/kurzbefehle', wo: 'Seite „Kurzbefehle“' },
		vink: { name: 'Vink', schluessel: 'Schlüssel', beispiel: 'https://vink.example.net', muster: 'vink_…', seite: '/einstellungen/schluessel', wo: 'Seite „Schlüssel“' }
	} as const;
	const d = $derived(DIENSTE[dienst]);

	let adresse = $state('');
	let schluessel = $state('');
	let fehler = $state<string | null>(null);
	/** Eben verbunden: Dann zeigt das Blatt, was dort zu finden ist, statt zuzugehen. */
	let ha_verbunden = $state(false);
	let sendet = $state(false);
	let sicher = $state(false);

	/** Führt direkt auf die richtige Seite drüben, sobald die Adresse steht. */
	const ziel = $derived.by(() => {
		const a = dienst === 'ha' ? host_glatt(adresse) : adresse_glatt(adresse);
		return a && im_browser_erreichbar(a) ? a + d.seite : null;
	});

	let war_offen = false;
	$effect(() => {
		if (offen && !war_offen) {
			ha_verbunden = false;
			adresse = url ?? vorschlag ?? '';
			schluessel = '';
			fehler = null;
			sicher = false;
		}
		war_offen = offen;
	});

	async function senden(was: 'verbinden' | 'trennen', felder: Record<string, string>) {
		if (sendet) return;
		sendet = true;
		fehler = null;
		const r = await aktion<{ gegenseitig?: boolean; grund?: string | null }>(`/einstellungen?/${dienst}_${was}`, felder);
		if (r.ok) {
			await ongeaendert();
			if (dienst === 'ha' && was === 'verbinden') {
				schluessel = '';
				ha_verbunden = true;
			} else onschliessen();
			if (was === 'trennen') r.daten.grund && hinweis_zeigen({ text: r.daten.grund });
			else if (r.daten.gegenseitig) hinweis_zeigen({ text: `Verbunden. ${d.name} kennt Pleje jetzt auch.` });
			else if (r.daten.grund) hinweis_zeigen({ text: `Verbunden, nur in eine Richtung: ${r.daten.grund}` });
		} else fehler = r.fehler;
		sendet = false;
	}

	function verbinden(e: SubmitEvent) {
		e.preventDefault();
		void senden('verbinden', { url: adresse, schluessel });
	}

	/** Nur Vink. Schaltet sofort; scheitert es, springt der Schalter zurück. */
	async function melden_schalten(an: boolean): Promise<boolean> {
		const r = await aktion('/einstellungen?/vink_melden', { an: an ? 'an' : 'aus' });
		fehler = r.ok ? null : r.fehler;
		if (kam_an(r)) await ongeaendert();
		return r.ok;
	}

	function trennen() {
		if (!sicher) sicher = nachfragen();
		else if (gelesen()) void senden('trennen', {});
	}
</script>

<!-- Verbunden ist gesichert: Von da an gibt es nichts mehr zu verwerfen. -->
<Formblatt fragt={!ha_verbunden} {offen} ruht={!adresse.trim()} titel={d.name} {onschliessen}>
	{#snippet links(weg)}
		{#if !fest && !ha_verbunden}<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>{/if}
	{/snippet}
	{#snippet rechts()}
		{#if fest || ha_verbunden}
			<button type="button" class="kopfknopf fett" onclick={onschliessen}>Fertig</button>
		{:else}
			<button type="submit" form="verbindung-{dienst}" class="kopfknopf fett" aria-disabled={sendet}>{sendet ? 'Prüft …' : 'Verbinden'}</button>
		{/if}
	{/snippet}

	{#if ha_verbunden}
		<p class="blatt-fussnote">Home Assistant ist verbunden.</p>
		{#if offen}<HaOptionen />{/if}
	{:else if fest}
		<p class="blatt-fussnote">Pleje läuft als App in Home Assistant und ist von selbst verbunden. Hier gibt es nichts einzutragen.</p>
		{#if offen}<HaOptionen />{/if}
	{:else}
	{#if dienst === 'ha'}
		<a class="blatt-zeile" href={pfad('/home-assistant')} data-sveltekit-reload>Integration einrichten</a>
		<p class="blatt-fussnote">Vergleiche die Zahl in beiden Apps. Die Integration kann den Zugang für Pleje anlegen.</p>
		<h3 class="blatt-kopf">Mit eigenem Token</h3>
	{/if}
	<form id="verbindung-{dienst}" onsubmit={verbinden} oninput={() => (fehler = null)} novalidate>
		<div class="blatt-karte">
			<label class="blatt-zeile">
				<span>Server</span>
				<input
					class="blatt-feld"
					type="url"
					inputmode="url"
					bind:value={adresse}
					placeholder={d.beispiel}
					autocapitalize="none"
					autocorrect="off"
					spellcheck="false"
					autocomplete="off"
				/>
			</label>
			<label class="blatt-zeile">
				<span>{d.schluessel}</span>
				<input class="blatt-feld" type="password" bind:value={schluessel} placeholder={url ? 'unverändert' : d.muster} autocomplete="off" />
			</label>
		</div>
		{#if fehler}
			<p class="blatt-fussnote blatt-fehler" role="alert">{fehler}</p>
		{:else if einseitig}
			<p class="blatt-fussnote">Pleje erreicht {d.name}. Der Rückweg fehlt. Prüfe, ob {d.name} die direkte Adresse von Pleje erreicht. Bei gleicher Serveradresse kannst du das Schlüsselfeld leer lassen und erneut verbinden.</p>
		{:else}
			<p class="blatt-fussnote">„Verbinden“ prüft beides und sichert erst, wenn es passt.</p>
		{/if}

		{#if url && dienst === 'ha' && offen}<HaOptionen />{/if}
		{#if url && dienst === 'vink'}
			<div class="blatt-karte" data-sofort>
				<Schalter text="Überfälliges melden" checked={meldet} onchange={melden_schalten} />
			</div>
			<p class="blatt-fussnote">
				Wichtige Aufgaben, die überfällig sind, und leere Batterien ohne Ersatz werden in Vink zu Alarmen. Ausschalten, wenn sie dort schon
				auf anderem Weg ankommen, etwa über Alertmanager.
			</p>
		{/if}

		<h3 class="blatt-kopf">So geht’s</h3>
		<div class="blatt-karte">
			<ol class="anleitung">
				{#if dienst === 'ha'}
					<li>Oben die Adresse eintragen, unter der du Home Assistant öffnest.</li>
					<li>In Home Assistant das Menü öffnen, ganz unten auf deinen Namen tippen, dann oben auf <strong>Sicherheit</strong>.</li>
					<li>Ganz unten bei <strong>Langlebige Zugriffstoken</strong> auf <strong>Token erstellen</strong>, als Name „Pleje“.</li>
					<li>Den Token kopieren und oben einsetzen. Home Assistant zeigt ihn nur dieses eine Mal.</li>
					<li>Auf <strong>Verbinden</strong> tippen.</li>
				{:else if dienst === 'vink'}
					<li>Oben die Adresse eintragen, unter der du Vink öffnest.</li>
					<li>In Vink auf dein Profilbild tippen, dann auf <strong>Schlüssel</strong>.</li>
					<li><strong>Neuer Schlüssel …</strong>, als Zweck <strong>Pleje</strong>, dann <strong>Anlegen</strong>. Kopieren, Vink zeigt ihn nur dieses eine Mal.</li>
					<li>Oben einsetzen und auf <strong>Verbinden</strong> tippen.</li>
				{:else}
					<li>Die direkte Serveradresse von Styr eintragen. Als Home-Assistant-App braucht Styr für Docker einen Netzwerkport. Der Link aus der Seitenleiste gilt hier nicht.</li>
					<li>In Styr auf dein Profilbild tippen, dann auf <strong>Siri und Kurzbefehle</strong>.</li>
					<li><strong>Neuer Schlüssel …</strong>, als Name „Pleje“, als Bereich <strong>Haushalt (API v1)</strong>, dann <strong>Anlegen</strong>.</li>
					<li><strong>Schlüssel kopieren</strong> und oben einsetzen. Styr zeigt ihn nur dieses eine Mal.</li>
					<li>Auf <strong>Verbinden</strong> tippen.</li>
				{/if}
			</ol>
			{#if ziel}
				<a class="blatt-zeile" href={ziel} target="_blank" rel="noopener noreferrer external" onclick={nach_safari}><span>{d.wo}</span><span class="auf">Öffnen <span aria-hidden="true">↗</span></span></a>
			{/if}
		</div>
		<p class="blatt-fussnote">
			{#if dienst === 'ha'}
				Am besten als eigener Benutzer für Pleje ohne Administratorrechte: Ein Token darf alles, was sein Benutzer darf.
			{:else if dienst === 'vink'}
				{#if gegenseitig}
					Vink kennt Pleje auch. Am Alarm stehen Zelltyp und Vorrat, und Erledigtes lässt sich dort abhaken.
				{:else}
					Für beide Richtungen in Vink einen Schlüssel für „Pleje“ anlegen. Ein Schlüssel nur zum Melden genügt für Alarme von Pleje an Vink.
				{/if}
			{:else}
				{#if gegenseitig}Styr kennt Pleje auch und zeigt auf „Heute“, was fällig ist.{/if}
				Mit dem Bereich „Nur Einkaufsliste“ geht es nicht, Pleje braucht auch den Vorrat.
			{/if}
		</p>

		{#if url}
			<div class="blatt-karte">
				<button type="button" class="blatt-knopfzeile blatt-rot" aria-live="polite" disabled={sendet} onclick={trennen}>
					{sicher ? 'Wirklich trennen?' : 'Verbindung trennen'}
				</button>
			</div>
		{/if}
	</form>
	{/if}
</Formblatt>

<style>
	.anleitung {
		margin: 0;
		padding: var(--raum-3) var(--raum-4) var(--raum-3) calc(var(--raum-4) + 1.4em);
		display: grid;
		gap: var(--raum-2);
	}

	.anleitung li::marker {
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}

	a.blatt-zeile {
		color: var(--text);
		text-decoration: none;
	}

	.auf {
		flex: none;
		white-space: nowrap;
		color: var(--akzent);
	}
</style>
