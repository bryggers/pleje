<script lang="ts">
	/**
	 * Anleitung einer Aufgabe: ansehen und bearbeiten. Text sichert
	 * „Sichern“, Fotos werden sofort gesichert.
	 */
	import Formblatt from './Formblatt.svelte';
	import { aktion } from '#lib/aktion';
	import { ansagen } from '#lib/ansage';
	import { FOTOS_MAX, hat_anleitung, schritte, type Anleitung } from '#lib/anleitung';
	import { verkleinern } from '#lib/foto';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { laden } from '#lib/nachlesen';
	import { pfad } from '#lib/pfad';
	import { gelesen, nachfragen } from '#lib/tippen';
	import { fest } from '#lib/umbruch';
	import { EIN_SATZ } from '#lib/vorlesen';

	let {
		offen,
		aufgabe,
		onschliessen
	}: {
		offen: boolean;
		aufgabe: { id: number; titel: string; geraet: { name: string }; anleitung: Anleitung } | null;
		onschliessen: () => void;
	} = $props();

	let bearbeiten = $state(false);
	let text = $state('');
	let teilenummer = $state('');
	let url = $state('');
	let fehler = $state<string | null>(null);
	let sendet = $state(false);
	let gross = $state<number | null>(null);
	let sicher = $state<number | null>(null);

	// Jedes Öffnen beginnt beim Ansehen, ohne Anleitung gleich beim Bearbeiten.
	let war_offen = false;
	$effect(() => {
		if (offen && !war_offen && aufgabe) {
			fehler = null;
			gross = null;
			sicher = null;
			if (hat_anleitung(aufgabe.anleitung)) bearbeiten = false;
			else anfangen();
		}
		war_offen = offen;
	});

	function anfangen() {
		if (!aufgabe) return;
		text = aufgabe.anleitung.schritte ?? '';
		teilenummer = aufgabe.anleitung.teilenummer ?? '';
		url = aufgabe.anleitung.url ?? '';
		fehler = null;
		bearbeiten = true;
	}

	/*
	 * Bis ein Foto verkleinert und oben ist, vergehen Sekunden. Dann ist das Blatt
	 * vielleicht zu oder zeigt eine andere Aufgabe. Wem es gilt, steht deshalb
	 * beim Tipp fest, und scheitert es, sagt es dann der Hinweis unten: Sonst
	 * ginge das Foto verloren, ohne dass es jemand erfährt.
	 */
	type Wem = { id: number; titel: string };
	const noch_da = (a: Wem) => offen && aufgabe?.id === a.id;
	const fehler_melden = (a: Wem, text: string) => (noch_da(a) ? (fehler = text) : hinweis_zeigen({ text: `„${a.titel}“: ${text}` }));

	async function senden(wem: Wem, ziel: string, felder: Record<string, string | Blob>) {
		sendet = true;
		fehler = null;
		const r = await aktion(ziel, felder);
		if (r.ok) await laden();
		else fehler_melden(wem, r.fehler);
		sendet = false;
		return r.ok && noch_da(wem);
	}

	async function sichern(e: SubmitEvent) {
		e.preventDefault();
		if (!aufgabe || sendet) return;
		const { id, titel } = aufgabe;
		if (await senden({ id, titel }, '/faellig?/anleitung', { aufgabe: String(id), schritte: text, teilenummer, url })) bearbeiten = false;
	}

	async function foto_neu(e: Event) {
		const feld = e.currentTarget as HTMLInputElement;
		const datei = feld.files?.[0];
		feld.value = '';
		if (!aufgabe || !datei || sendet) return;
		sendet = true;
		const { id, titel } = aufgabe;
		const klein = await verkleinern(datei);
		if (!klein) {
			fehler_melden({ id, titel }, 'Dieses Foto lässt sich nicht lesen.');
			sendet = false;
			return;
		}
		await senden({ id, titel }, '/faellig?/foto', { aufgabe: String(id), foto: klein });
	}

	async function foto_weg(id: number) {
		if (sendet) return;
		if (sicher !== id) {
			sicher = id;
			nachfragen();
			return;
		}
		if (!gelesen() || !aufgabe) return;
		sicher = null;
		if (await senden({ id: aufgabe.id, titel: aufgabe.titel }, '/faellig?/foto_weg', { foto: String(id) })) ansagen('Foto gelöscht.');
	}
</script>

<Formblatt fragt={bearbeiten} {offen} ruht="unveraendert" titel="Anleitung" {onschliessen}>
	{#snippet links(weg)}
		{#if bearbeiten}<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>{/if}
	{/snippet}
	{#snippet rechts()}
		{#if bearbeiten}
			<button type="submit" form="anleitung" class="kopfknopf fett" aria-disabled={sendet}>Sichern</button>
		{:else}
			<button type="button" class="kopfknopf fett" onclick={onschliessen}>Fertig</button>
		{/if}
	{/snippet}

	{#if aufgabe}
		{@const a = aufgabe.anleitung}
		<p class="blatt-fussnote worum">{fest(aufgabe.titel)}&nbsp;· {aufgabe.geraet.name}</p>
		{#if fehler}<p class="blatt-fussnote blatt-fehler" role="alert">{fehler}</p>{/if}

		{#if bearbeiten}
			<form id="anleitung" onsubmit={sichern} oninput={() => (fehler = null)} novalidate>
				<h3 class="blatt-kopf">Schritte</h3>
				<div class="blatt-karte">
					<label class="blatt-zeile block">
						<span class="nur-vorlesen">Schritte</span>
						<textarea class="blatt-feld links" rows="7" bind:value={text} maxlength="4000" placeholder="Anlage ausschalten"></textarea>
					</label>
				</div>
				<p class="blatt-fussnote">Eine Zeile je Schritt.</p>
				<h3 class="blatt-kopf">Material</h3>
				<div class="blatt-karte">
					<label class="blatt-zeile">
						<span>Teilenummer</span>
						<input class="blatt-feld" type="text" bind:value={teilenummer} maxlength="120" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off" />
					</label>
					<label class="blatt-zeile">
						<span>Link</span>
						<input class="blatt-feld" type="url" bind:value={url} maxlength="500" placeholder="https://" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off" />
					</label>
				</div>
			</form>
		{:else}
			{#if a.schritte}
				<div class="blatt-karte">
					<ol class="schritte">
						{#each schritte(a.schritte) as s, i (i)}<li>{fest(s)}</li>{/each}
					</ol>
				</div>
			{/if}
			{#if a.teilenummer || a.url}
				<h3 class="blatt-kopf">Material</h3>
				<div class="blatt-karte">
					{#if a.teilenummer}
						<div class="blatt-zeile" {...EIN_SATZ}><span>Teilenummer</span> <span class="wert">{a.teilenummer}</span></div>
					{/if}
					{#if a.url}
						<a class="blatt-zeile" href={a.url} target="_blank" rel="noopener noreferrer external"><span>Bezugsquelle</span><span class="auf">Öffnen <span aria-hidden="true">↗</span></span></a>
					{/if}
				</div>
			{/if}
		{/if}

		{#if bearbeiten || a.fotos.length}
			<h3 class="blatt-kopf">Fotos</h3>
			<div class="blatt-karte">
				{#if a.fotos.length}
					<div class="fotos">
						{#each a.fotos as id, i (id)}
							<figure class:gross={gross === id}>
								<button type="button" class="bild" onclick={() => (gross = gross === id ? null : id)} aria-label="Foto {i + 1} {gross === id ? 'kleiner' : 'größer'}">
									<img src={pfad(`/foto/${id}`)} alt="Foto {i + 1} zur Anleitung" />
								</button>
								{#if bearbeiten}
									<button type="button" class="weg blatt-rot" aria-live={sendet ? 'off' : 'polite'} aria-disabled={sendet} onclick={() => foto_weg(id)}>
										{sicher === id ? 'Wirklich?' : 'Löschen'}
									</button>
								{/if}
							</figure>
						{/each}
					</div>
				{/if}
				{#if bearbeiten && a.fotos.length < FOTOS_MAX}
					<label class="blatt-zeile neu" data-sofort>
						<span>{sendet ? 'Sichert …' : 'Foto aufnehmen oder wählen'}</span>
						<span class="wert">{a.fotos.length} von {FOTOS_MAX}</span>
						<input class="nur-vorlesen" type="file" accept="image/*" onchange={foto_neu} disabled={sendet} />
					</label>
				{/if}
			</div>
			{#if bearbeiten}<p class="blatt-fussnote">Fotos werden sofort gesichert.</p>{/if}
		{/if}

		{#if !bearbeiten}
			<div class="blatt-karte">
				<button type="button" class="blatt-knopfzeile" onclick={anfangen}>Anleitung bearbeiten</button>
			</div>
		{/if}
	{/if}
</Formblatt>

<style>
	.worum {
		margin-top: 0;
	}

	textarea {
		width: 100%;
		resize: vertical;
		font: inherit;
	}

	.schritte {
		margin: 0;
		padding: var(--raum-3) var(--raum-4) var(--raum-3) calc(var(--raum-4) + 1.4em);
	}

	.schritte li {
		padding: 3px 0;
	}

	.wert {
		min-width: 0;
		overflow-wrap: anywhere;
		color: var(--text-zweit);
		user-select: text;
		-webkit-user-select: text;
	}

	a.blatt-zeile {
		color: var(--text);
		text-decoration: none;
	}

	.auf,
	.neu > span:first-child {
		color: var(--akzent);
	}

	.fotos {
		display: flex;
		flex-wrap: wrap;
		gap: var(--raum-3);
		padding: var(--raum-3);
	}

	figure {
		margin: 0;
		width: calc((100% - 2 * var(--raum-3)) / 3);
		text-align: center;
	}

	figure.gross {
		width: 100%;
		order: -1;
	}

	.bild {
		display: block;
		width: 100%;
		padding: 0;
		border: 0;
		background: none;
	}

	img {
		display: block;
		width: 100%;
		aspect-ratio: 4 / 3;
		object-fit: cover;
		/* Konzentrisch zur Karte, in der sie mit 12 px Abstand liegen. */
		border-radius: calc(var(--radius) - var(--raum-3));
	}

	.gross img {
		aspect-ratio: auto;
	}

	.weg {
		border: 0;
		background: none;
		min-height: var(--treffflaeche);
		font: inherit;
		font-size: var(--fussnote);
	}
</style>
