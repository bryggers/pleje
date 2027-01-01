<script lang="ts">
	import { enhance } from '$app/forms';
	import { FELDER } from '#lib/ha_freigaben';
	import Schalter from '#lib/components/Schalter.svelte';
	import Anmeldeseite from '#lib/components/Anmeldeseite.svelte';
	import { pfad } from '#lib/pfad';
	import { nach_safari } from '#lib/nach_safari';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	let sendet = $state(false);
	let geaendert = $state(false);
	let kopiert = $state('');
	const marketplace = 'https://my.home-assistant.io/redirect/marketplace_repository/?owner=bryggers&repository=pleje-homeassistant&category=integration';

	async function kopieren() {
		if (!data.adresse) return;
		try {
			await navigator.clipboard.writeText(data.adresse);
			kopiert = 'Adresse kopiert';
		} catch {
			kopiert = 'Zum Kopieren die Adresse lange drücken und markieren.';
		}
	}
</script>

{#if form?.erlaubt !== undefined}
	<Anmeldeseite titel={form.erlaubt ? 'Zugriff erlaubt' : 'Anfrage abgelehnt'} symbol={form.erlaubt ? 'haken' : 'kreuz'}
		text={form.erlaubt ? 'Kehre zu Home Assistant zurück und bestätige dort, um Pleje zu verbinden.' : 'Home Assistant hat keinen Zugriff erhalten.'}>
		<a class="neben" href={pfad('/')}>Zurück zu Pleje</a>
	</Anmeldeseite>
{:else if data.anfrage || data.zugang}
	<Anmeldeseite titel={data.zugang ? 'Freigaben ändern' : 'Home Assistant verbinden?'}
		text="Home Assistant kann Aufgaben mit Anleitungen, Geräte, Räume, Batterien, Material und den Wartungsverlauf lesen.">
		{#if data.anfrage}
			<strong class="zahl">{data.anfrage.zahl}</strong>
			<p>Vergleiche die Zahl mit Home Assistant. Erlaube den Zugriff nur, wenn du selbst die Einrichtung gestartet hast und die Zahlen übereinstimmen.</p>
		{:else if data.zugang}
			<p>Das gilt für alle Programme mit dem Schlüssel „{data.zugang.name}“. Bereits übertragene Daten können im Verlauf bleiben.</p>
		{/if}
		<form method="POST" use:enhance={() => {
			sendet = true;
			return async ({ update }) => {
				try {
					await update({ reset: false });
					geaendert = false;
				} finally {
					sendet = false;
				}
			};
		}}>
			<input type="hidden" name="id" value={data.anfrage?.id ?? data.zugang?.id} />
			{#if data.anfrage}<input type="hidden" name="zahl" value={data.anfrage.zahl} />{/if}
			{#key data.anfrage?.id ?? data.zugang?.id}
				<fieldset disabled={sendet} onchange={() => (geaendert = true)}>
					<legend>Zusätzlich erlauben</legend>
					<Schalter name="aendern" text="Änderungen in Pleje" neben="Aufgaben abhaken oder verschieben, Material und Batterien verwalten. Auch nötig, um Pleje anschließend Messwerte lesen zu lassen oder Styr zu verbinden." checked={data.zugang?.aendern ?? false} />
					{#each Object.entries(FELDER) as [feld, text]}
						<Schalter name={feld} {text} checked={data.zugang?.daten?.[feld as keyof typeof FELDER] ?? false} />
					{/each}
				</fieldset>
			{/key}
			{#if form?.fehler}<p role="alert">{form.fehler}</p>{/if}
			{#if data.zugang}
				{#if form?.gespeichert && !geaendert && !sendet}<p role="status">Freigaben gespeichert.</p>{/if}
				<button class="haupt" name="wahl" value="speichern" disabled={sendet}>Speichern</button>
				<a class="neben" href={pfad('/einstellungen')}>Zurück zu den Einstellungen</a>
			{:else}
				<button class="haupt" name="wahl" value="ja" disabled={sendet}>Erlauben</button>
				<button class="neben" name="wahl" value="nein" disabled={sendet}>Ablehnen</button>
			{/if}
		</form>
	</Anmeldeseite>
{:else}
	<Anmeldeseite titel="Home Assistant verbinden" text="Installiere die Integration für Pleje im Marketplace. Danach wählst du hier die Freigaben.">
		<a class="haupt" href={marketplace} target="_blank" rel="noopener noreferrer external" onclick={nach_safari}>Im Marketplace öffnen</a>
		{#if data.adresse}
			<p>Gib in Home Assistant die Adresse von Pleje ein und lass den API-Schlüssel leer.</p>
			<strong class="adresse">{data.adresse}</strong>
			<button class="neben" type="button" onclick={kopieren}>Adresse kopieren</button>
			{#if kopiert}<p class="klein" role="status">{kopiert}</p>{/if}
		{:else}
			<p>Gib in Home Assistant die IP-Adresse deines Servers samt Port ein. Die Adresse dieses Geräts funktioniert nur hier. Lass den API-Schlüssel leer.</p>
		{/if}
		<p>Öffne den Link in Home Assistant oder gib hier die sechsstellige Zahl ein.</p>
		{#if data.mitCode || form?.fehler}<p role="alert">{form?.fehler ?? 'Diese Zahl gilt nicht mehr. Prüfe sie oder beginne in Home Assistant erneut.'}</p>{/if}
		<form method="GET">
			<input aria-label="Zahl aus Home Assistant" name="code" inputmode="numeric" pattern={'[0-9]{6}'} maxlength="6" required placeholder="123456" autocomplete="off" />
			<button class="neben">Zahl prüfen</button>
		</form>
	</Anmeldeseite>
{/if}

<style>
	fieldset { min-width: 0; border: 0; margin: 0; padding: 0; text-align: left; }
	legend { color: var(--text-zweit); font-size: var(--unterzeile); }
	fieldset :global(label.zeile) { padding-inline: 0; border-bottom: 1px solid var(--linie); }

	p { font-size: var(--unterzeile); }
	.zahl { font-size: 2rem; font-variant-numeric: tabular-nums; letter-spacing: 0.1em; }
	.adresse { overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
	input[name="code"] {
		width: 100%; min-height: var(--zeile); border: 1px solid var(--text-dritt);
		border-radius: var(--raum-2); color: var(--text); background: var(--flaeche);
		text-align: center; font: inherit; letter-spacing: 0.12em;
	}
</style>
