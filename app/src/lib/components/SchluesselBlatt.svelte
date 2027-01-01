<script lang="ts">
	/**
	 * Schlüssel für Home Assistant und eigene Skripte (docs/api.md). Neu
	 * angelegt steht er genau einmal da, danach nur noch sein Anfang.
	 * Schlüssel, die der Verbund für Styr ausgestellt hat, gehören zur
	 * Verbindung und gehen mit ihr.
	 */
	import { pfad } from '#lib/pfad';
	import { onDestroy } from 'svelte';
	import Formblatt from './Formblatt.svelte';
	import { aktion, kam_an } from '#lib/aktion';
	import { kopieren } from '#lib/kopieren';
	import { ansagen } from '#lib/ansage';
	import { gelesen, nachfragen } from '#lib/tippen';
	import { klaeren } from '#lib/wecken';
	import type { EinstellungenDaten } from '#lib/einstellungen';

	let {
		offen,
		schluessel,
		adresse,
		interne_adresse,
		onschliessen,
		ongeaendert
	}: {
		offen: boolean;
		schluessel: EinstellungenDaten['schluessel'];
		adresse: string | null;
		interne_adresse: string | null;
		onschliessen: () => void;
		ongeaendert: () => Promise<unknown>;
	} = $props();

	let name = $state('');
	let bereich = $state('lesen');
	let neu = $state<{ name: string; klartext: string } | null>(null);
	let fehler = $state<string | null>(null);
	let sendet = $state(false);
	let sicher = $state<string | null>(null);
	/** Beim Widerrufen heißt der Knopf wieder wie zuvor. Das soll VoiceOver nicht noch einmal vorlesen. */
	let widerruft = $state(false);

	let hier = true;
	onDestroy(() => (hier = false));
	/** Solange nicht klar ist, ob es ankam, ruht der Knopf. Warum, steht so lange da, auch wenn jemand weitertippt oder das Blatt inzwischen zu war. */
	let unklar = $state<string | null>(null);

	let war_offen = false;
	$effect(() => {
		if (offen && !war_offen) {
			name = schluessel.some((s) => s.name === 'Home Assistant') ? '' : 'Home Assistant';
			bereich = 'lesen';
			neu = null;
			fehler = null;
			sicher = null;
		}
		war_offen = offen;
	});

	const tag = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
	function benutzt(iso: string | null): string {
		if (!iso) return 'noch nie benutzt';
		const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
		return min < 3 ? 'gerade benutzt' : min < 90 ? `vor ${min}\u00a0Min. benutzt` : `zuletzt am ${tag.format(new Date(iso))}`;
	}

	async function anlegen(e: SubmitEvent) {
		e.preventDefault();
		if (sendet) return;
		sendet = true;
		fehler = null;
		const r = await aktion<{ name: string; klartext: string }>('/einstellungen?/schluessel_neu', { name, bereich });
		if (!r.ok) {
			fehler = r.fehler;
			// Kam keine Antwort, steht er vielleicht trotzdem schon in der Liste. Bis die da ist, legt kein zweiter Tipp ihn noch einmal an.
			if (!kam_an(r)) {
				unklar = fehler;
				await klaeren(ongeaendert, () => hier);
				unklar = null;
			}
			sendet = false;
			return;
		}
		sendet = false;
		neu = r.daten;
		name = '';
		ansagen(`Schlüssel „${neu.name}“ angelegt. Er steht oben, nur dieses eine Mal.`);
		await ongeaendert();
	}

	const APPS: Record<string, string> = { styr: 'Styr', vink: 'Vink' };
	/** Hat eine andere App ihren Schlüssel über diesen bekommen (Home Assistant hat vermittelt), endet der mit. */
	const haengt_daran = $derived(sicher ? [...new Set(schluessel.filter((s) => s.ueberId === sicher).map((s) => APPS[s.fuer ?? ''] ?? s.name))] : []);

	async function widerrufen({ id, name: wer }: { id: string; name: string }) {
		if (sicher !== id) {
			sicher = id;
			nachfragen();
			return;
		}
		if (!gelesen()) return;
		sicher = null;
		widerruft = true;
		const r = await aktion('/einstellungen?/schluessel_weg', { id });
		widerruft = false;
		if (r.ok) ansagen(`Schlüssel „${wer}“ gilt nicht mehr.`);
		else fehler = r.fehler;
		await (kam_an(r) ? ongeaendert() : klaeren(ongeaendert, () => hier));
	}
</script>

<Formblatt {offen} ruht={!name.trim()} titel="Schlüssel" klein {onschliessen}>
	{#snippet links()}
		<button type="button" class="kopfknopf" onclick={onschliessen}>Fertig</button>
	{/snippet}
	{#snippet rechts()}
		<button type="submit" form="schluessel" class="kopfknopf fett" aria-disabled={sendet}>Anlegen</button>
	{/snippet}

	{#if neu}
		<h3 class="blatt-kopf">Neu: {neu.name}</h3>
		<div class="blatt-karte">
			<p class="blatt-zeile klartext">{neu.klartext}</p>
			<button type="button" class="blatt-knopfzeile" onclick={() => void kopieren(neu!.klartext, 'Schlüssel')}>Schlüssel kopieren</button>
			{#if adresse}
				<button type="button" class="blatt-knopfzeile" onclick={() => void kopieren(adresse, 'Adresse')}>
					Adresse kopieren ({adresse.replace(/^https?:\/\//, '')})
				</button>
			{/if}
			{#if interne_adresse}
				<button type="button" class="blatt-knopfzeile" onclick={() => void kopieren(interne_adresse, 'Interne Adresse')}>
					Interne Adresse kopieren ({interne_adresse.replace(/^https?:\/\//, '')})
				</button>
			{/if}
		</div>
		{#if !adresse}
			<p class="blatt-fussnote">Für Docker außerhalb von Home Assistant in der Pleje-App einen Netzwerkport freigeben und die direkte Adresse unter „origin“ eintragen.</p>
		{:else if interne_adresse}
			<p class="blatt-fussnote">Die interne Adresse steht in EIGENE_ADRESSE und ist für Apps gedacht, die Pleje dort erreichen. Sonst nimm die andere.</p>
		{/if}
		<p class="blatt-fussnote">Nur jetzt zu sehen. Pleje speichert ihn nicht im Klartext und kann ihn später nicht mehr zeigen.</p>
	{/if}

	<form id="schluessel" onsubmit={anlegen} oninput={() => (fehler = null)} novalidate>
		<h3 class="blatt-kopf">Neuer Schlüssel</h3>
		{#if fehler ?? unklar}<p class="blatt-fussnote blatt-fehler" role="alert">{fehler ?? unklar}</p>{/if}
		<div class="blatt-karte">
			<label class="blatt-zeile">
				<span>Name</span>
				<input class="blatt-feld" type="text" bind:value={name} maxlength="60" placeholder="Wofür?" autocomplete="off" />
			</label>
			<label class="blatt-zeile">
				<span>Darf</span>
				<select bind:value={bereich}>
					<option value="haushalt">alles</option>
					<option value="lesen">nur lesen</option>
				</select>
			</label>
		</div>
		<p class="blatt-fussnote">Für Home Assistant genügt „nur lesen“. Mit „alles“ kannst du dort auch Aufgaben erledigen und Verbindungen einrichten.</p>
	</form>

	{#if schluessel.length}
		<h3 class="blatt-kopf">Vorhanden</h3>
		<div class="blatt-karte">
			{#each schluessel as s (s.id)}
				<div class="blatt-zeile">
					<span class="wer">
						<span>{s.name}</span>
						{#if !s.fuer}
							<a href={pfad('/home-assistant?zugang=' + s.id)} data-sveltekit-reload>Freigaben für Home Assistant</a>
						{/if}
						<span class="klein">{s.anfang}…&nbsp;· {s.bereich === 'lesen' ? 'nur lesen' : 'alles'}&nbsp;· {benutzt(s.zuletztBenutztAm)}</span>
					</span>
					{#if s.fuer}
						<span class="klein">Verbindung</span>
					{:else}
						<button type="button" class="rot" aria-live={widerruft ? 'off' : 'polite'} onclick={() => void widerrufen(s)}>{sicher === s.id ? 'Wirklich?' : 'Widerrufen'}</button>
					{/if}
				</div>
			{/each}
		</div>
		<!-- Der Platz ist immer da, sonst läse VoiceOver den Satz nicht vor. -->
		<div role="status">
			{#if sicher && schluessel.some((s) => s.id === sicher && s.verbindetHa)}
				<p class="blatt-fussnote blatt-fehler">Pleje trennt damit auch die Verbindung zu Home Assistant und erhält keine neuen Messwerte mehr.</p>
			{/if}
			{#if haengt_daran.length}
				<p class="blatt-fussnote blatt-fehler">Darüber kam auch {haengt_daran.join(' und ')} herein. Danach dort oder hier einmal neu verbinden.</p>
			{/if}
		</div>
	{/if}
</Formblatt>

<style>
	.klartext {
		font-family: ui-monospace, monospace;
		font-size: var(--unterzeile);
		word-break: break-all;
		user-select: all;
		-webkit-user-select: all;
	}

	.wer a { color: var(--akzent); font-size: var(--unterzeile); padding-block: var(--raum-2); }

	.wer {
		display: flex;
		flex-direction: column;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.klein {
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	.rot {
		flex: none;
		min-height: var(--treffflaeche);
		padding: 0;
		border: none;
		background: none;
		color: var(--schwere-kritisch);
		font: inherit;
		cursor: pointer;
	}
</style>
