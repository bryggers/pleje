<script lang="ts">
	/**
	 * Inhalt der Einstellungen: Konto, woher die Werte kommen, Abmelden.
	 * Aufgebaut wie die iOS-Einstellungen (gruppierte Listen). Steht als
	 * Seite (/einstellungen, iPad und Mac) und im Blatt vom Profilbild aus
	 * (iPhone, EinstellungenBlatt.svelte) – wie in Styr und Vink.
	 * Oben die Wochenmitteilung auf diesem Gerät (lib/push.ts, wie in Vink).
	 */
	import type { EinstellungenDaten } from '#lib/einstellungen';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import Plakette from './Plakette.svelte';
	import Schalter from './Schalter.svelte';
	import Symbol from './Symbol.svelte';
	import VerbindungBlatt from './VerbindungBlatt.svelte';
	import SchluesselBlatt from './SchluesselBlatt.svelte';
	import PersonenBlatt from './PersonenBlatt.svelte';
	import PasswortBlatt from './PasswortBlatt.svelte';
	import type { Dienst } from '#lib/zugang';
	import { abmelden, als_app_installiert, anmelden, probe_senden, zustand_lesen, type Zustand } from '#lib/push';
	import { pfad } from '#lib/pfad';

	let { data, neu_laden }: { data: EinstellungenDaten; neu_laden?: () => Promise<unknown> } = $props();

	let zustand = $state<Zustand | 'laedt'>('laedt');
	let installiert = $state(true);
	let meldung = $state<string | null>(null);
	let beschaeftigt = $state(false);

	async function lesen() {
		installiert = als_app_installiert();
		zustand = await zustand_lesen(data.push_bereit);
	}
	onMount(() => void lesen());

	async function umschalten(an: boolean) {
		beschaeftigt = true;
		meldung = null;
		try {
			zustand = an ? await anmelden(data.push_schluessel ?? '') : await abmelden();
			if (zustand === 'verweigert') meldung = 'Mitteilungen sind in den Systemeinstellungen für Pleje verboten.';
			await neu_laden?.();
		} catch (f) {
			meldung = (f as Error).message;
			await lesen();
		} finally {
			beschaeftigt = false;
		}
	}

	async function probe() {
		beschaeftigt = true;
		meldung = null;
		try {
			const r = await probe_senden();
			meldung =
				r.zugestellt === 0
					? 'Kein Gerät hat die Probe angenommen.'
					: r.leer
						? 'Probe geschickt. Gerade steht nichts an, am Samstag käme also keine.'
						: 'Probe geschickt: so sähe die Mitteilung heute aus.';
		} catch (f) {
			meldung = (f as Error).message;
		} finally {
			beschaeftigt = false;
		}
	}
	const benutzer = $derived(page.data.benutzer as { anzeigename: string; benutzername: string; bild: string | null } | null);

	let verbindung = $state<Dienst>('ha');
	let verbindung_offen = $state(false);
	let schluessel_offen = $state(false);
	let personen_offen = $state(false);
	let passwort_offen = $state(false);
	const geaendert = async () => await neu_laden?.();
	/** Mitteilungen gibt es nur außerhalb von Home Assistant: Dort liefert niemand den Service Worker aus. */
	const mit_mitteilungen = $derived(!data.im_ingress);
	let abmelde_form: HTMLFormElement | undefined = $state();
</script>

<!-- Kontokarte oben wie in den Einstellungen von iOS: Bild, Name,
     darunter klein, woher das Konto kommt. -->
<section class="gruppe">
	<div class="liste">
		<div class="konto">
			<Plakette anzeigename={benutzer?.anzeigename} bildUrl={benutzer?.bild ?? null} groesse={60} />
			<div>
				<div class="konto-name">{benutzer?.anzeigename}</div>
				<div class="konto-neben">{[data.personen.find((p) => p.id === data.ich.id)?.art, benutzer?.benutzername].filter(Boolean).join(' · ')}</div>
			</div>
		</div>
	</div>
</section>

{#if mit_mitteilungen}
<section class="gruppe">
	<h2>Wochenmitteilung auf diesem Gerät</h2>
	{#if zustand === 'laedt'}
		<ul class="liste"><li><div class="zeile"><span class="neben">Einen Moment …</span></div></li></ul>
	{:else if zustand === 'unmoeglich'}
		<div class="liste hinweis">
			{#if !installiert}
				<p><strong>Erst zum Home-Bildschirm hinzufügen.</strong></p>
				<p>
					Auf dem iPhone kommen Mitteilungen nur in der installierten Fassung an: in Safari unten auf <em>Teilen</em> tippen,
					dann <em>Zum Home-Bildschirm</em>. Danach Pleje von dort öffnen und hier einschalten.
				</p>
			{:else}
				<p>Dieser Browser kann keine Mitteilungen empfangen.</p>
			{/if}
		</div>
	{:else if zustand === 'nicht_eingerichtet'}
		<div class="liste hinweis"><p>Auf dem Server fehlen die Schlüssel für Mitteilungen (VAPID).</p></div>
	{:else}
		<ul class="liste">
			<li>
				<Schalter
					text="Samstag, 9 Uhr"
					checked={zustand === 'an'}
					disabled={beschaeftigt || zustand === 'verweigert'}
					onchange={(an) => void umschalten(an)}
				/>
			</li>
			{#if zustand === 'an'}
				<li>
					<button class="zeile knopf" type="button" disabled={beschaeftigt} onclick={() => void probe()}>Probe senden</button>
				</li>
			{/if}
		</ul>
	{/if}
	<p class="fuss" aria-live="polite">
		{#if meldung}{meldung}{:else if zustand === 'verweigert'}Mitteilungen sind in den Systemeinstellungen für Pleje verboten.{:else}Eine
			Mitteilung pro Woche, nur wenn etwas ansteht: was diese Woche fällig ist und welche Batterien leer sind.{/if}
	</p>
</section>
{/if}

{#snippet zeile(dienst: Dienst, name: string)}
	{@const v = data[dienst]}
	<li>
		<button class="zeile" type="button" onclick={() => ((verbindung = dienst), (verbindung_offen = true))}>
			<span class="inhalt">
				<span class="haupt">{name}</span>
				{#if v.fest}<span class="neben">Pleje läuft dort als App</span>{:else if v.url}<span class="neben">{v.url.replace(/^https?:\/\//, '')}</span>{/if}
			</span>
			<span class="wert">
				{#if dienst === 'ha' && data.probe}Probedaten{:else if v.stand === 'verbunden'}verbunden{:else if v.stand === 'aus'}einrichten{:else}<span class="fehler">keine Verbindung</span>{/if}
			</span>
			<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
		</button>
	</li>
{/snippet}

<section class="gruppe">
	<h2>Verbindungen</h2>
	<ul class="liste">
		{@render zeile('ha', 'Home Assistant')}
		{@render zeile('styr', 'Styr')}
		{@render zeile('vink', 'Vink')}
		<li>
			<button class="zeile" type="button" onclick={() => (schluessel_offen = true)}>
				<span class="inhalt"><span class="haupt">Schlüssel</span><span class="neben">für die Integration in Home Assistant und eigene Skripte</span></span>
				<span class="wert">{data.schluessel.filter((s) => !s.fuer).length || 'keine'}</span>
				<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
			</button>
		</li>
	</ul>
	{#each [data.ha, data.styr, data.vink] as v, i (i)}
		{#if v.stand === 'fehler'}<p class="fuss fehler" role="alert">{v.fehler}</p>{/if}
	{/each}
	<p class="fuss">
		Home Assistant liefert Zählerstände, Wetter und Batterien. Styr zählt den Vorrat an Batterien und zeigt, was hier fällig ist. Vink meldet
		Überfälliges aufs Handy. Alles davon ist freiwillig, Aufgaben nach Kalender gehen immer.
	</p>
</section>

<section class="gruppe">
	<h2>Geräte</h2>
	<ul class="liste">
		<li><a class="zeile" href={pfad('/aufkleber')}><span class="haupt">QR-Aufkleber drucken</span></a></li>
	</ul>
</section>

<section class="gruppe">
	<h2>Konto</h2>
	<ul class="liste">
		<li>
			<button class="zeile" type="button" onclick={() => (personen_offen = true)}>
				<span class="haupt">Personen</span>
				<span class="wert">{data.personen.length}</span>
				<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
			</button>
		</li>
		{#if data.ich.lokal}
			<li><button class="zeile knopf" type="button" onclick={() => (passwort_offen = true)}>Passwort ändern</button></li>
		{/if}
		{#if !data.im_ingress}
		<li>
			<button class="zeile knopf zerstoerend" type="button" onclick={() => abmelde_form?.submit()}>Abmelden</button>
		</li>
		{/if}
	</ul>
	<p class="fuss">
		{data.ich.anbieter ? `Name und Bild kommen von ${data.ich.anbieter}. ` : ''}Pleje {data.fassung}.
	</p>
</section>

<VerbindungBlatt
	dienst={verbindung}
	offen={verbindung_offen}
	url={data[verbindung].url}
	onschliessen={() => (verbindung_offen = false)}
	gegenseitig={data[verbindung].gegenseitig}
	meldet={data.vink_melden}
	fest={data[verbindung].fest}
	ongeaendert={geaendert}
/>
<SchluesselBlatt offen={schluessel_offen} schluessel={data.schluessel} adresse={data.adresse} onschliessen={() => (schluessel_offen = false)} ongeaendert={geaendert} />
<PersonenBlatt offen={personen_offen} daten={data} onschliessen={() => (personen_offen = false)} ongeaendert={geaendert} />
<PasswortBlatt offen={passwort_offen} benutzername={benutzer?.benutzername ?? ''} onschliessen={() => (passwort_offen = false)} />

<form method="POST" action={pfad('/abmelden')} bind:this={abmelde_form} hidden></form>

<style>
	.hinweis {
		padding: var(--raum-3) var(--raum-4);
	}
	.hinweis p {
		margin: 0 0 var(--raum-2);
	}
	.hinweis p:last-child {
		margin: 0;
	}

	button.zeile .inhalt {
		display: flex;
		flex-direction: column;
		text-align: left;
	}

	.fehler {
		color: var(--schwere-kritisch);
	}

	.konto {
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		padding: var(--raum-3) var(--raum-4);
	}

	.konto-name {
		font-size: var(--titel-3);
		font-weight: 600;
	}

	.konto-neben {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
	}
</style>
