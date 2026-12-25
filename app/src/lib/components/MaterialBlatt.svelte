<script lang="ts">
	/** Ein Material: Name und Bestand, Nachschub (Einkaufsliste, auffüllen, bestellen), Unterwegs, Verbrauch. */
	import { tick } from 'svelte';
	import Formblatt from './Formblatt.svelte';
	import VerbrauchFelder from './VerbrauchFelder.svelte';
	import { aktion } from '#lib/aktion';
	import { ansagen } from '#lib/ansage';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { laden } from '#lib/nachlesen';
	import { EIN_SATZ } from '#lib/vorlesen';
	import { zuletzt } from '#lib/zuletzt.svelte';
	import { datum_lesbar, einheit_text, heute } from '#lib/faellig';
	import { gelesen, nachfragen } from '#lib/tippen';
	import { auf_vorrat, erinnern_text, type Bestellung, type GeraetWahl, type Posten } from '#lib/material';
	import { fest } from '#lib/umbruch';

	let {
		offen,
		posten,
		geraete,
		onschliessen,
		onliste,
		onaufgefuellt,
		onbestellt,
		onangekommen
	}: {
		offen: boolean;
		posten: Posten | null;
		geraete: GeraetWahl[];
		onschliessen: () => void;
		onliste: (p: Posten) => void;
		onaufgefuellt: (p: Posten, menge: number) => void;
		onbestellt: (p: Posten, menge: number) => void;
		onangekommen: (p: Posten, b: Bestellung) => void;
	} = $props();

	// Die Seite „Material“ hat zwei Listen mit je einem Blatt: Mit fester Kennung schickte „Sichern“ das falsche ab.
	const formular = $props.id();

	// Bestellt oder gezählt kann die Zeile aus der Liste fallen, während das Blatt hinausfährt.
	const letzter = zuletzt(() => posten);
	const p = $derived(letzter.wert);

	let name = $state('');
	let bestand = $state('');
	let einheit = $state('');
	let menge = $state('1');
	let wann = $state('');
	let entity = $state('');
	let geraet = $state('');
	let erinnern_ab = $state('');
	/** Was beim Öffnen dastand. */
	let anfang = { name: '', bestand: '', einheit: '', erinnern_ab: '', geraet: '', verbrauch: '', menge: '' };
	/** „Menge“ gehört zu „auffüllen“ und „bestellt“. Wer sie eintrug und oben „Sichern“ nahm, dem fehlte sie danach ohne ein Wort. */
	let wohin = $state(false);
	let wohin_text: HTMLElement | undefined = $state();
	const verbrauch = $derived([wann, wann && entity].join('|'));
	const hinweis = $derived([p?.aufgaben.length ? `Für ${p.aufgaben.map((a) => `${fest(a.titel)} (${a.geraet})`).join(', ')}.` : '', erinnern_text(erinnern_ab, einheit)].filter(Boolean).join(' '));
	let fehler = $state<string | null>(null);
	let sendet = $state(false);
	let sicher = $state<string | null>(null);

	let war_offen = false;
	$effect(() => {
		if (offen && !war_offen && posten) {
			name = posten.name;
			bestand = String(posten.bestand ?? '');
			einheit = posten.einheit ?? '';
			geraet = String(posten.geraet?.id ?? '');
			menge = auf_vorrat(posten) ? String(posten.zuletzt_dazu ?? '') : String(Math.max(1, posten.fehlt));
			wann = posten.zaehler ? 'lauf' : '';
			entity = posten.zaehler?.entity ?? '';
			erinnern_ab = String(posten.erinnern_ab ?? '');
			anfang = { name, bestand, einheit, erinnern_ab, geraet, verbrauch: [wann, entity].join('|'), menge };
			fehler = null;
			wohin = false;
			sicher = null;
		}
		war_offen = offen;
	});

	/** `true`, wenn es geklappt hat. */
	async function senden(ziel: string, felder: Record<string, string>, zu = true): Promise<boolean> {
		if (sendet || !p) return false;
		sendet = true;
		fehler = null;
		// Bis die Antwort da ist, kann das Blatt zu sein oder ein anderes Material zeigen.
		const { id, name: wer } = p;
		const r = await aktion(`/material?/${ziel}`, felder);
		const noch_da = offen && p?.id === id;
		if (r.ok) {
			if (zu && noch_da) onschliessen();
			await laden();
		} else if (noch_da) fehler = r.fehler;
		else hinweis_zeigen({ text: `${wer}: ${r.fehler}` });
		sendet = false;
		return r.ok;
	}

	/** Nur, was jemand angefasst hat: Der Bestand kann inzwischen einen Lauf weiter sein als das Blatt. */
	function angefasst(): Record<string, string> {
		return {
			...(name !== anfang.name ? { name } : {}),
			...(bestand.trim() !== anfang.bestand ? { bestand } : {}),
			...(einheit.trim() !== anfang.einheit ? { einheit } : {}),
			...(erinnern_ab.trim() !== anfang.erinnern_ab ? { erinnern_ab } : {}),
			...(geraet !== anfang.geraet ? { geraet } : {}),
			...(verbrauch !== anfang.verbrauch ? { wann, entity } : {})
		};
	}

	function sichern(e: SubmitEvent) {
		e.preventDefault();
		if (menge.trim() && menge.trim() !== anfang.menge) {
			wohin = true;
			(document.activeElement as HTMLElement | null)?.blur();
			return void tick().then(() => wohin_text?.scrollIntoView({ block: 'center' }));
		}
		if (p) void senden('sichern', { id: String(p.id), name, ...angefasst() });
	}

	/** Danach schließt das Blatt. Was darin geändert wurde, vorher sichern. */
	async function erst_sichern(tun: (p: Posten) => void) {
		if (!p || sendet) return;
		fehler = null;
		const neu = angefasst();
		// Bestellt wird, was beim Tipp dastand, auch wenn das Blatt inzwischen zu ist.
		const war = p;
		if (Object.keys(neu).length && !(await senden('sichern', { id: String(war.id), name, ...neu }, false))) return;
		const jetzt = p?.id === war.id ? p : war;
		// Mit dem neuen Bestand kann der Posten in die andere Liste gerutscht sein, dann steht hier noch der alte Stand.
		tun('bestand' in neu ? { ...jetzt, bestand: neu.bestand.trim() ? Number(neu.bestand) : null } : jetzt);
	}

	function mit_menge(tun: (p: Posten, menge: number) => void) {
		const n = Number(menge);
		if (/^[1-9]\d{0,2}$/.test(menge.trim())) void erst_sichern((p) => tun(p, n));
		else fehler = 'Bitte die Menge angeben.';
	}

	/** Erst nachfragen, beim zweiten Tipp tun. Zu sehen ist es daran, dass etwas fehlt, zu hören ist `danach`. */
	async function mit_nachfrage(was: string, tun: () => Promise<boolean>, danach: string) {
		if (sendet) return;
		if (sicher !== was) {
			sicher = was;
			nachfragen();
		} else if (gelesen()) {
			sicher = null;
			if (await tun()) ansagen(danach);
		}
	}
</script>

<Formblatt fragt {offen} ruht="unveraendert" titel="Material" {onschliessen} onweg={letzter.leeren}>
	{#snippet links(weg)}
		<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="submit" form={formular} class="kopfknopf fett" aria-disabled={sendet}>Sichern</button>
	{/snippet}

	{#if p}
		<form id={formular} onsubmit={sichern} oninput={() => (fehler = null, wohin = false)} novalidate>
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
				<label class="blatt-zeile">
					<span>Einheit</span>
					<input class="blatt-feld" type="text" bind:value={einheit} maxlength="40" placeholder="Stück" autocomplete="off" />
				</label>
				<label class="blatt-zeile">
					<span>Erinnern ab</span>
					<input class="blatt-feld" type="text" inputmode="numeric" bind:value={erinnern_ab} placeholder={p.aufgaben.length ? 'bei Bedarf' : 'nie'} autocomplete="off" />
				</label>
			</div>
			{#if hinweis}<p class="blatt-fussnote">{hinweis}</p>{/if}

			<h3 class="blatt-kopf">Nachschub</h3>
			{#if p.auf_der_liste !== null}
				<div class="blatt-karte">
					{#if p.auf_der_liste}
						<div class="blatt-zeile" {...EIN_SATZ}><span>Einkaufsliste</span> <span class="wert">steht drauf</span></div>
					{:else}
						<button type="button" class="blatt-knopfzeile" disabled={sendet} onclick={() => void erst_sichern(onliste)}>Auf die Einkaufsliste</button>
					{/if}
				</div>
			{/if}
			<div class="blatt-karte">
				{#if p.teilenummer}
					<div class="blatt-zeile" {...EIN_SATZ}><span>Teilenummer</span> <span class="wert">{p.teilenummer}</span></div>
				{/if}
				{#if p.url}
					<a class="blatt-zeile" href={p.url} target="_blank" rel="noopener noreferrer external"><span>Bezugsquelle</span><span class="auf">Öffnen <span aria-hidden="true">↗</span></span></a>
				{/if}
				<label class="blatt-zeile">
					<span>Menge</span>
					<input class="blatt-feld" type="text" inputmode="numeric" bind:value={menge} placeholder="etwa 10" autocomplete="off" />
				</label>
				<button type="button" class="blatt-knopfzeile" disabled={sendet} onclick={() => mit_menge(onaufgefuellt)}>Bestand auffüllen</button>
				<button type="button" class="blatt-knopfzeile" disabled={sendet} onclick={() => mit_menge(onbestellt)}>Als bestellt eintragen</button>
			</div>
			{#if wohin}<p class="blatt-fussnote blatt-fehler" role="alert" bind:this={wohin_text}>{menge.trim()} aufgefüllt oder bestellt? Bitte einen der beiden Knöpfe darüber tippen.</p>{/if}
			{#if !p.url && !p.teilenummer && p.aufgaben.length}
				<p class="blatt-fussnote">Teilenummer und Link stehen in der Anleitung der Aufgabe und erscheinen dann hier.</p>
			{/if}

			{#if p.unterwegs.length}
				<h3 class="blatt-kopf">Unterwegs</h3>
				{#each p.unterwegs as b (b.id)}
					<div class="blatt-karte">
						<div class="blatt-zeile" {...EIN_SATZ}><span>{b.menge}&nbsp;{p.einheit ? einheit_text(b.menge, p.einheit) : 'Stück'}</span> <span class="wert">bestellt am {datum_lesbar(b.bestellt_am, heute())}</span></div>
						<button type="button" class="blatt-knopfzeile" disabled={sendet} onclick={() => onangekommen(p, b)}>Angekommen</button>
						<button
							type="button"
							class="blatt-knopfzeile blatt-rot"
							aria-live={sendet ? 'off' : 'polite'}
							aria-disabled={sendet}
							onclick={() => void mit_nachfrage(`b${b.id}`, () => senden('stornieren', { bestellung: String(b.id) }, false), 'Bestellung storniert.')}
						>
							{sicher === `b${b.id}` ? 'Wirklich stornieren?' : 'Bestellung stornieren'}
						</button>
					</div>
				{/each}
			{/if}

			{#if !p.aufgaben.length || p.zaehler}
				<VerbrauchFelder bind:wann bind:entity bind:geraet bind:erinnern_ab {geraete} />
			{/if}

			{#if !p.aufgaben.length}
				<div class="blatt-karte weg">
					<button type="button" class="blatt-knopfzeile blatt-rot" aria-live={sendet ? 'off' : 'polite'} aria-disabled={sendet} onclick={() => void mit_nachfrage('weg', () => senden('entfernen', { id: String(p.id) }), `„${p.name}“ gelöscht.`)}>
						{sicher === 'weg' ? 'Wirklich löschen?' : 'Material löschen'}
					</button>
				</div>
			{/if}
		</form>
	{/if}
</Formblatt>

<style>
	.blatt-zeile > span {
		min-width: 0;
		overflow-wrap: anywhere;
	}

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
