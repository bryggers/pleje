<script lang="ts">
	/**
	 * Personen im Haushalt: einladen, entfernen, zurückholen und ein Link
	 * zum neuen Passwort (nur lokale Konten). Links stehen genau einmal da;
	 * gespeichert ist nur ihr Hash. Regeln: lib/server/personen.ts.
	 */
	import { onDestroy } from 'svelte';
	import Formblatt from './Formblatt.svelte';
	import { aktion, kam_an } from '#lib/aktion';
	import { kopieren } from '#lib/kopieren';
	import { ansagen } from '#lib/ansage';
	import { gelesen, nachfragen } from '#lib/tippen';
	import { EIN_SATZ } from '#lib/vorlesen';
	import { klaeren } from '#lib/wecken';
	import type { EinstellungenDaten } from '#lib/einstellungen';

	let {
		offen,
		daten,
		onschliessen,
		ongeaendert
	}: { offen: boolean; daten: EinstellungenDaten; onschliessen: () => void; ongeaendert: () => Promise<unknown> } = $props();

	let link = $state<{ titel: string; adresse: string; text: string } | null>(null);
	let fehler = $state<string | null>(null);
	let sicher = $state<string | null>(null);
	let sendet = $state(false);

	let hier = true;
	onDestroy(() => (hier = false));
	/** Solange nicht klar ist, ob es ankam, ruht der Knopf. Warum, steht so lange da, auch wenn jemand weitertippt oder das Blatt inzwischen zu war. */
	let unklar = $state<string | null>(null);

	let war_offen = false;
	$effect(() => {
		if (offen && !war_offen) {
			link = null;
			fehler = null;
			sicher = null;
		}
		war_offen = offen;
	});

	const tag = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long' });
	const uhr = new Intl.DateTimeFormat('de-DE', { weekday: 'long', hour: '2-digit', minute: '2-digit' });

	async function tun<T>(was: string, felder: Record<string, string>, danach?: (d: T) => void) {
		if (sendet) return;
		sendet = true;
		fehler = null;
		const r = await aktion<T>(`/einstellungen?/${was}`, felder);
		sicher = null;
		if (!r.ok) fehler = r.fehler;
		else if (danach) {
			danach(r.daten);
			if (link) ansagen(`${link.titel}: Der Link steht oben.`);
		}
		if (!kam_an(r)) {
			// Vielleicht steht es trotzdem schon in der Liste. Bis die da ist, legt kein zweiter Tipp es noch einmal an.
			unklar = fehler;
			await klaeren(ongeaendert, () => hier);
			unklar = null;
			sendet = false;
			return;
		}
		sendet = false;
		await ongeaendert();
	}

	const einladen = () =>
		tun<{ adresse: string; bis: string }>('person_einladen', {}, (d) => {
			link = { titel: 'Einladung', adresse: d.adresse, text: `Gilt einmal und bis ${tag.format(new Date(d.bis))}. Wer den Link öffnet, legt damit ein Konto an. Er erscheint nur jetzt.` };
		});
	const passwort = (id: string) =>
		tun<{ adresse: string; bis: string; name: string }>('person_passwort', { id }, (d) => {
			link = { titel: `Neues Passwort für ${d.name}`, adresse: d.adresse, text: `Gilt einmal und bis ${uhr.format(new Date(d.bis))}\u00a0Uhr. Danach ist ${d.name} auf allen Geräten abgemeldet.` };
		});

	/** Was mit der Person noch endet, damit nichts überraschend stehen bleibt: ihre Schlüssel und Verbindungen, die sie eingerichtet hat. */
	const und = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} und ${l.at(-1)}` : l[0]);
	const mit_ihr = $derived.by(() => {
		if (!sicher) return null;
		const ihre = daten.schluessel.filter((s) => s.vonId === sicher);
		const eigene = ihre.filter((s) => !s.fuer).map((s) => `„${s.name}“`);
		const apps = [...new Set(ihre.filter((s) => s.fuer).map((s) => s.name))];
		const saetze = [
			eigene.length === 1 && `Damit gilt auch der Schlüssel ${eigene[0]} nicht mehr. Was ihn benutzt, etwa Home Assistant, braucht danach einen neuen.`,
			eigene.length > 1 && `Damit gelten auch die Schlüssel ${und(eigene)} nicht mehr. Was sie benutzt, etwa Home Assistant, braucht danach neue.`,
			apps.length > 0 && `Die Verbindung mit ${und(apps)} hat diese Person eingerichtet. Danach einmal neu verbinden.`
		];
		return saetze.filter(Boolean).join(' ') || null;
	});

	/** Erst nachfragen, beim zweiten Tipp tun. */
	function mit_nachfrage(was: string, f: () => unknown) {
		if (sicher !== was) {
			sicher = was;
			nachfragen();
		} else if (gelesen()) void f();
	}
</script>

<Formblatt {offen} titel="Personen" klein {onschliessen}>
	{#snippet rechts()}
		<button type="button" class="kopfknopf fett" onclick={onschliessen}>Fertig</button>
	{/snippet}

	{#if fehler ?? unklar}<p class="blatt-fussnote blatt-fehler" role="alert">{fehler ?? unklar}</p>{/if}
	{#if link}
		<h3 class="blatt-kopf">{link.titel}</h3>
		<div class="blatt-karte">
			<p class="blatt-zeile adresse">{link.adresse}</p>
			<button type="button" class="blatt-knopfzeile" onclick={() => void kopieren(link!.adresse, 'Link')}>Link kopieren</button>
		</div>
		<p class="blatt-fussnote">{link.text}</p>
	{/if}

	<h3 class="blatt-kopf">Im Haushalt</h3>
	<div class="blatt-karte">
		{#each daten.personen as p (p.id)}
			<div class="blatt-zeile">
				<span class="wer" {...EIN_SATZ}>
					<span>{p.anzeigename}{p.id === daten.ich.id ? ' (du)' : ''}</span>
					<span class="klein">{[p.benutzername, p.art].filter(Boolean).join('\u00a0· ')}</span>
				</span>
				{#if p.id !== daten.ich.id}
					<span class="knoepfe">
						{#if p.passwort && daten.links}<button type="button" class="akzent" onclick={() => void passwort(p.id)}>Passwort</button>{/if}
						<button type="button" class="rot" aria-live="polite" onclick={() => mit_nachfrage(p.id, () => tun('person_entfernen', { id: p.id }))}>
							{sicher === p.id ? 'Wirklich?' : 'Entfernen'}
						</button>
					</span>
				{/if}
			</div>
		{/each}
		{#if daten.links}
			<button type="button" class="blatt-knopfzeile" disabled={sendet} onclick={() => void einladen()}>Person einladen</button>
		{/if}
	</div>
	<!-- Der Platz ist immer da, sonst läse VoiceOver den Satz nicht vor. -->
	<div role="status">{#if mit_ihr}<p class="blatt-fussnote blatt-fehler">{mit_ihr}</p>{/if}</div>
	<p class="blatt-fussnote">
		{daten.links
			? 'Alle im Haushalt sehen und ändern dasselbe. Wer entfernt wird, ist sofort abgemeldet, und offene Einladungen dieser Person gelten nicht mehr. Der Verlauf behält den Namen.'
			: 'Hier in Home Assistant lässt sich kein Link teilen. Weitere Personen öffnen Pleje über die Seitenleiste; dafür in den App-Einstellungen alle Konten zulassen oder unter „origin“ eine eigene Adresse eintragen.'}
	</p>

	{#if daten.einladungen.length}
		<h3 class="blatt-kopf">Offene Einladungen</h3>
		<div class="blatt-karte">
			{#each daten.einladungen as e (e.id)}
				<div class="blatt-zeile">
					<span class="wer" {...EIN_SATZ}>
						<span>Gilt bis {tag.format(new Date(e.bis))}</span>
						{#if e.von}<span class="klein">von {e.von}</span>{/if}
					</span>
					<button type="button" class="rot" aria-live="polite" onclick={() => mit_nachfrage(e.id, () => tun('einladung_weg', { id: e.id }))}>{sicher === e.id ? 'Wirklich?' : 'Zurückziehen'}</button>
				</div>
			{/each}
		</div>
	{/if}

	{#if daten.entfernt.length}
		<h3 class="blatt-kopf">Entfernt</h3>
		<div class="blatt-karte">
			{#each daten.entfernt as p (p.id)}
				<div class="blatt-zeile">
					<span class="wer">{p.anzeigename}</span>
					<button type="button" class="akzent" onclick={() => void tun('person_zurueck', { id: p.id })}>Zurückholen</button>
				</div>
			{/each}
		</div>
	{/if}
</Formblatt>

<style>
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

	.adresse {
		font-family: ui-monospace, monospace;
		font-size: var(--fussnote);
		word-break: break-all;
		user-select: all;
		-webkit-user-select: all;
	}

	.knoepfe {
		display: flex;
		flex: none;
		gap: var(--raum-4);
	}

	:is(.akzent, .rot) {
		flex: none;
		min-height: var(--treffflaeche);
		padding: 0;
		border: none;
		background: none;
		color: var(--akzent);
		font: inherit;
		cursor: pointer;
	}

	.rot {
		color: var(--schwere-kritisch);
	}
</style>
