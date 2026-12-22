<script lang="ts">
	/** Ein Material: Bezugsquelle, Bestellen mit Menge, Offenes, Bestand und Name. */
	import { invalidate } from '$app/navigation';
	import Formblatt from './Formblatt.svelte';
	import { aktion } from '#lib/aktion';
	import { zuletzt } from '#lib/zuletzt.svelte';
	import { datum_lesbar, heute } from '#lib/faellig';
	import type { Bestellung, Posten } from '#lib/material';

	let {
		offen,
		posten,
		onschliessen,
		onbestellt,
		onangekommen
	}: {
		offen: boolean;
		posten: Posten | null;
		onschliessen: () => void;
		onbestellt: (p: Posten, menge: number) => void;
		onangekommen: (p: Posten, b: Bestellung) => void;
	} = $props();

	// Bestellt oder gezählt kann die Zeile aus der Liste fallen, während das Blatt hinausfährt.
	const letzter = zuletzt(() => posten);
	const p = $derived(letzter.wert);

	let name = $state('');
	let bestand = $state('');
	let menge = $state('1');
	let fehler = $state<string | null>(null);
	let sendet = $state(false);
	let sicher = $state<string | null>(null);

	let war_offen = false;
	$effect(() => {
		if (offen && !war_offen && posten) {
			name = posten.name;
			bestand = posten.bestand === null ? '' : String(posten.bestand);
			menge = String(Math.max(1, posten.fehlt));
			fehler = null;
			sicher = null;
		}
		war_offen = offen;
	});

	async function senden(ziel: string, felder: Record<string, string>, zu = true) {
		if (sendet) return;
		sendet = true;
		fehler = null;
		const r = await aktion(`/material?/${ziel}`, felder);
		if (r.ok) {
			if (zu) onschliessen();
			await invalidate('app:pflege');
		} else fehler = r.fehler;
		sendet = false;
	}

	function sichern(e: SubmitEvent) {
		e.preventDefault();
		if (p) void senden('sichern', { id: String(p.id), name, bestand });
	}

	async function bestellen() {
		if (!p || sendet) return;
		if (!/^[1-9]\d{0,2}$/.test(menge.trim())) {
			fehler = 'Wie viel hast du bestellt?';
			return;
		}
		// Gerade Gezähltes nicht verlieren: Bestellen schließt das Blatt.
		if (name !== p.name || bestand.trim() !== String(p.bestand ?? '')) await senden('sichern', { id: String(p.id), name, bestand }, false);
		if (!fehler) onbestellt(p, Number(menge));
	}

	/** Erst nachfragen, beim zweiten Tipp tun. */
	function mit_nachfrage(was: string, tun: () => void) {
		if (sicher === was) {
			sicher = null;
			tun();
		} else sicher = was;
	}
</script>

<Formblatt {offen} titel="Material" {onschliessen} onweg={letzter.leeren}>
	{#snippet links()}
		<button type="button" class="kopfknopf" onclick={onschliessen}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="submit" form="material" class="kopfknopf fett" disabled={sendet}>Sichern</button>
	{/snippet}

	{#if p}
		<form id="material" onsubmit={sichern} novalidate>
			{#if fehler}<p class="blatt-fussnote blatt-fehler" role="alert">{fehler}</p>{/if}
			<div class="blatt-karte">
				<label class="blatt-zeile">
					<span>Name</span>
					<input class="blatt-feld" type="text" bind:value={name} maxlength="120" autocomplete="off" />
				</label>
				<label class="blatt-zeile">
					<span>Bestand</span>
					<input class="blatt-feld" type="text" inputmode="numeric" bind:value={bestand} placeholder="nicht gezählt" autocomplete="off" />
				</label>
			</div>
			<p class="blatt-fussnote">
				{p.aufgaben.length ? `Für ${p.aufgaben.map((a) => `${a.titel} (${a.geraet})`).join(', ')}.` : 'Keine Aufgabe braucht das noch.'}
			</p>

			<h3 class="blatt-kopf">Bestellen</h3>
			<div class="blatt-karte">
				{#if p.teilenummer}
					<div class="blatt-zeile"><span>Teilenummer</span><span class="wert">{p.teilenummer}</span></div>
				{/if}
				{#if p.url}
					<a class="blatt-zeile" href={p.url} target="_blank" rel="noopener noreferrer external"><span>Bezugsquelle</span><span class="auf">Öffnen ↗</span></a>
				{/if}
				<label class="blatt-zeile">
					<span>Menge</span>
					<input class="blatt-feld" type="text" inputmode="numeric" bind:value={menge} autocomplete="off" />
				</label>
				<button type="button" class="blatt-knopfzeile" disabled={sendet} onclick={() => void bestellen()}>Als bestellt eintragen</button>
			</div>
			{#if !p.url && !p.teilenummer && p.aufgaben.length}
				<p class="blatt-fussnote">Teilenummer und Link stehen in der Anleitung der Aufgabe und erscheinen dann hier.</p>
			{/if}

			{#if p.unterwegs.length}
				<h3 class="blatt-kopf">Unterwegs</h3>
				{#each p.unterwegs as b (b.id)}
					<div class="blatt-karte">
						<div class="blatt-zeile"><span>{b.menge} Stück</span><span class="wert">bestellt am {datum_lesbar(b.bestellt_am, heute())}</span></div>
						<button type="button" class="blatt-knopfzeile" disabled={sendet} onclick={() => onangekommen(p, b)}>Angekommen</button>
						<button
							type="button"
							class="blatt-knopfzeile blatt-rot"
							disabled={sendet}
							onclick={() => mit_nachfrage(`b${b.id}`, () => void senden('stornieren', { bestellung: String(b.id) }, false))}
						>
							{sicher === `b${b.id}` ? 'Wirklich stornieren?' : 'Bestellung stornieren'}
						</button>
					</div>
				{/each}
			{/if}

			{#if !p.aufgaben.length}
				<div class="blatt-karte weg">
					<button type="button" class="blatt-knopfzeile blatt-rot" disabled={sendet} onclick={() => mit_nachfrage('weg', () => void senden('entfernen', { id: String(p.id) }))}>
						{sicher === 'weg' ? 'Wirklich entfernen?' : 'Material entfernen'}
					</button>
				</div>
			{/if}
		</form>
	{/if}
</Formblatt>

<style>
	.wert {
		color: var(--text-zweit);
		user-select: text;
		-webkit-user-select: text;
	}

	a.blatt-zeile {
		color: var(--text);
		text-decoration: none;
	}

	.auf {
		color: var(--akzent);
	}

	.weg {
		margin-top: var(--raum-5);
	}
</style>
