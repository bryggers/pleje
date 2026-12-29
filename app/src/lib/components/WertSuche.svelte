<script lang="ts">
	/**
	 * Einen Wert aus Home Assistant wählen: tippen, aus den Treffern
	 * wählen. Steht einer fest, zeigt die Zeile Namen und Stand.
	 */
	import { untrack } from 'svelte';
	import { ansagen } from '#lib/ansage';
	import { MELDUNG } from '#lib/faellig';
	import { pfad } from '#lib/pfad';
	import { EIN_SATZ } from '#lib/vorlesen';

	type Wert = { entity: string; name: string; stand: number; einheit: string | null };
	let {
		text,
		entity,
		platzhalter,
		onwahl
	}: { text: string; entity: string; platzhalter: string; onwahl: (w: Wert) => void } = $props();

	let suche = $state('');
	let treffer = $state<Wert[]>([]);
	let gewaehlt = $state<Wert | null>(null);
	let sucht = $state(false);
	let hinweis = $state<string | null>(null);
	let feld: HTMLInputElement | undefined = $state();

	const zahl = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
	const stand = (w: Wert) => (w.einheit === MELDUNG ? (w.stand ? 'jetzt' : 'in Ordnung') : `${zahl.format(w.stand)}${w.einheit ? `\u00a0${w.einheit}` : ''}`);

	async function holen(q: string): Promise<Wert[] | null> {
		const r = await fetch(pfad(`/geraete/werte?suche=${encodeURIComponent(q)}`)).catch(() => null);
		const d = (await r?.json().catch(() => null)) as { verbunden?: boolean; werte?: Wert[]; fehler?: string } | null;
		hinweis = !r?.ok ? (d?.fehler ?? 'Keine Verbindung zu Pleje.') : d?.verbunden === false ? 'Dafür unter Einstellungen › Verbindungen Home Assistant verbinden.' : null;
		return r?.ok ? (d?.werte ?? []) : null;
	}

	/* Der gespeicherte Wert mit Namen und heutigem Stand. */
	$effect(() => {
		const e = entity;
		untrack(() => {
			if (!e || gewaehlt?.entity === e) return;
			gewaehlt = null;
			if (!e.startsWith('vm:') && !e.includes(',')) void holen(e).then((w) => entity === e && (gewaehlt = w?.find((x) => x.entity === e) ?? null));
		});
	});

	let warten: ReturnType<typeof setTimeout> | undefined;
	function tippen() {
		clearTimeout(warten);
		const q = suche.trim();
		if (!q) {
			treffer = [];
			return;
		}
		warten = setTimeout(async () => {
			sucht = true;
			const w = await holen(q);
			// Inzwischen weitergetippt: Die Antwort gehört zu einer alten Frage.
			if (q === suche.trim()) {
				treffer = w ?? [];
				ansagen(hinweis ?? (treffer.length === 0 ? 'Nichts gefunden.' : treffer.length === 1 ? 'Ein Treffer.' : `${treffer.length} Treffer.`));
			}
			sucht = false;
		}, 250);
	}

	function waehlen(w: Wert) {
		gewaehlt = w;
		suche = '';
		treffer = [];
		onwahl(w);
	}
</script>

{#if entity}
	<div class="blatt-zeile">
		<span class="was" {...EIN_SATZ}>
			<span>{gewaehlt?.name ?? entity}</span>
			<span class="klein">{gewaehlt ? `${stand(gewaehlt)}\u00a0· ${entity}` : text}</span>
		</span>
		<button
			type="button"
			class="aendern"
			onclick={() => {
				gewaehlt = null;
				onwahl({ entity: '', name: '', stand: 0, einheit: null });
				setTimeout(() => feld?.focus());
			}}>Ändern</button
		>
	</div>
{:else}
	<label class="blatt-zeile">
		<span>{text}</span>
		<input
			bind:this={feld}
			class="blatt-feld"
			type="text"
			enterkeyhint="search"
			bind:value={suche}
			oninput={tippen}
			placeholder={platzhalter}
			autocomplete="off"
			autocapitalize="none"
			autocorrect="off"
			spellcheck="false"
		/>
	</label>
	{#each treffer as w (w.entity)}
		<button type="button" class="blatt-zeile treffer" onclick={() => waehlen(w)}>
			<span class="was"><span>{w.name}</span><span class="klein">{w.entity}</span></span>
			<span class="stand">{stand(w)}</span>
		</button>
	{/each}
	{#if hinweis || (suche.trim() && !treffer.length && !sucht)}
		<p class="blatt-zeile klein">{hinweis ?? 'Nichts gefunden. Gesucht wird in Namen und Entity-IDs, nur Zahlen.'}</p>
	{/if}
{/if}

<style>
	.was {
		display: flex;
		flex-direction: column;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.klein {
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	.stand {
		flex: none;
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}

	.treffer {
		width: 100%;
		border: none;
		background: none;
		color: var(--text);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.treffer:active {
		background: var(--flaeche-gedrueckt);
	}

	.aendern {
		flex: none;
		min-height: var(--treffflaeche);
		padding: 0;
		border: none;
		background: none;
		color: var(--akzent);
		font: inherit;
		cursor: pointer;
	}
</style>
