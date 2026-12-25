<script lang="ts">
	/**
	 * Material als Liste, auf „Fällig“, „Material“ und beim Gerät. Rechts der
	 * nächste Schritt: „Bestellt“, dann „Angekommen“, beides mit
	 * Rückgängig. Was man auf Vorrat hält, kauft man im Laden: erst „Auf die
	 * Liste“ (Styr), dann „Auffüllen“, das fragt, wie viele. Ein Tipp auf die
	 * Zeile öffnet das Blatt mit Bestand, Link und Menge.
	 */
	import Symbol from './Symbol.svelte';
	import MaterialBlatt from './MaterialBlatt.svelte';
	import { aktion } from '#lib/aktion';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { auf_vorrat, bestand_text, menge_text, type GeraetWahl, type Posten } from '#lib/material';
	import { datum_lesbar, heute } from '#lib/faellig';
	import { auffrischen, rueckgaengig } from '#lib/rueckgaengig';
	import { einzeln } from '#lib/tippen';

	let {
		posten,
		geraete,
		geraet = null
	}: {
		posten: Posten[];
		/** Zur Wahl im Blatt. */
		geraete: GeraetWahl[];
		/** Auf der Geräteseite: Sein Name steht schon oben. */
		geraet?: string | null;
	} = $props();

	let gewaehlt = $state<number | null>(null);
	let offen = $state(false);
	/** So viele Aktionen laufen. Solange ruhen die Knöpfe hier, aber nicht das Blatt: Was dort jemand einträgt, ginge sonst still verloren. */
	let laufend = $state(0);
	const sendet = $derived(laufend > 0);
	/** Aus „Bestellt“ wird an derselben Stelle „Angekommen“. */
	const knopf = einzeln();
	const blatt = $derived(posten.find((p) => p.id === gewaehlt) ?? null);

	function wofuer(p: Posten): string {
		if (p.zaehler?.schweigt) return `Zähler schweigt seit ${p.zaehler.schweigt} Tagen`;
		if (p.fehlt > 0 && p.auf_der_liste) return 'steht auf der Liste';
		const a = p.aufgaben.find((x) => x.geraet === geraet) ?? p.aufgaben[0];
		if (a) return `${a.titel}${a.geraet === geraet ? '' : ` (${a.geraet})`}${p.aufgaben.length > 1 ? ` und ${p.aufgaben.length - 1} weitere` : ''}`;
		if (p.geraet && p.geraet.name !== geraet) return p.geraet.name;
		return p.zaehler ? 'zählt mit' : p.geraet ? 'von Hand gezählt' : 'Keiner Aufgabe zugeordnet';
	}

	function unterzeile(p: Posten): string {
		const b = p.unterwegs[0];
		if (p.fehlt === 0 && b) return `${p.unterwegs.reduce((s, x) => s + x.menge, 0)} bestellt am ${datum_lesbar(b.bestellt_am, heute())} · ${wofuer(p)}`;
		return `${p.knapp && p.bestand ? 'noch ' : ''}${bestand_text(p.bestand, p.einheit)} · ${wofuer(p)}`;
	}

	const oeffnen = (p: Posten) => ((gewaehlt = p.id), (offen = true));

	/** Eine Aktion mit Hinweis; `zurueck` ist ihr Rückgängig, null, wenn es keins gibt. */
	async function tun<T>(ziel: string, felder: Record<string, string>, text: string | ((d: T) => string), zurueck: (d: T) => [string, Record<string, string>] | null) {
		laufend++;
		const r = await aktion<T>(`/material?/${ziel}`, felder);
		await auffrischen(r);
		laufend--;
		if (!r.ok) {
			hinweis_zeigen({ text: r.fehler });
			return;
		}
		const weg = zurueck(r.daten);
		hinweis_zeigen({
			text: typeof text === 'string' ? text : text(r.daten),
			rueckgaengig: weg ? rueckgaengig({ ziel: `/material?/${weg[0]}`, felder: weg[1] }) : undefined
		});
	}

	const auf_liste = (p: Posten) =>
		tun<{ posten_id: string | null; schon_drauf: boolean }>(
			'liste',
			{ material: String(p.id) },
			(d) => `${d.schon_drauf ? 'Stand schon' : 'Jetzt'} auf der Einkaufsliste: ${p.name}.`,
			(d) => (d.posten_id && !d.schon_drauf ? ['liste_zurueck', { posten: d.posten_id }] : null)
		);

	const aufgefuellt = (p: Posten, menge: number) =>
		tun<{ bestellung_id: number; bestand: number }>(
			'auffuellen',
			{ material: String(p.id), menge: String(menge) },
			(d) => `${menge_text(menge, p)} dazu, jetzt ${bestand_text(d.bestand, p.einheit)}.`,
			(d) => ['auffuellen_zurueck', { bestellung: String(d.bestellung_id), ungezaehlt: p.bestand === null ? '1' : '' }]
		);
	const bestellt = (p: Posten, menge: number) =>
		tun<{ bestellung_id: number }>('bestellen', { material: String(p.id), menge: String(menge) }, `${menge_text(menge, p)} bestellt.`, (d) => [
			'stornieren',
			{ bestellung: String(d.bestellung_id) }
		]);
	const angekommen = (p: Posten, b: Posten['unterwegs'][number]) =>
		tun('angekommen', { bestellung: String(b.id) }, `${menge_text(b.menge, p)} angekommen.`, () => ['angekommen_zurueck', { bestellung: String(b.id), ungezaehlt: p.bestand === null ? '1' : '' }]);
</script>

<ul class="liste">
	{#each posten as p (p.id)}
		<li>
			<div class="zeile">
				<button type="button" class="inhalt" onclick={() => oeffnen(p)}>
					<span class="haupt">{p.name}{p.fehlt > 1 && !p.knapp ? ` × ${p.fehlt}` : ''}</span>
					<span class="neben">{unterzeile(p)}</span>
				</button>
				{#if p.fehlt > 0 && p.auf_der_liste === false}
					<button class="kapselknopf" type="button" aria-disabled={sendet} aria-label="{p.name} auf die Liste" onclick={() => sendet || void knopf(p.id, () => auf_liste(p))}>Auf die Liste</button>
				{:else if p.fehlt > 0 && auf_vorrat(p)}
					<button class="kapselknopf" type="button" aria-disabled={sendet} aria-label="{p.name} auffüllen" onclick={() => sendet || oeffnen(p)}>Auffüllen</button>
				{:else if p.fehlt > 0}
					<button class="kapselknopf" type="button" aria-disabled={sendet} aria-label="{p.name}: bestellt" onclick={() => sendet || void knopf(p.id, () => bestellt(p, p.fehlt))}>Bestellt</button>
				{:else if p.unterwegs.length}
					<button class="kapselknopf" type="button" aria-disabled={sendet} aria-label="{p.name}: angekommen" onclick={() => sendet || void knopf(p.id, () => angekommen(p, p.unterwegs[0]))}>
						Angekommen
					</button>
				{:else}
					<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
				{/if}
			</div>
		</li>
	{/each}
</ul>

<MaterialBlatt
	{offen}
	posten={blatt}
	{geraete}
	onschliessen={() => (offen = false)}
	onliste={(p) => ((offen = false), void auf_liste(p))}
	onaufgefuellt={(p, n) => ((offen = false), void aufgefuellt(p, n))}
	onbestellt={(p, n) => ((offen = false), void bestellt(p, n))}
	onangekommen={(p, b) => ((offen = false), void angekommen(p, b))}
/>

<style>
	button.inhalt {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		min-height: var(--treffflaeche);
		justify-content: center;
		padding: 0;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.kapselknopf {
		flex: none;
		position: relative;
		border: none;
		border-radius: var(--radius-rund);
		padding: 6px 14px;
		background: var(--akzent-leise);
		color: var(--akzent);
		font: inherit;
		font-size: var(--unterzeile);
		font-weight: 600;
		cursor: pointer;
	}

	/* Treffer 44 px hoch, auch wenn die Kapsel flacher ist. */
	.kapselknopf::after {
		content: '';
		position: absolute;
		inset: -8px 0;
	}

	/* `aria-disabled`: Mit `disabled` verlöre der Knopf den Fokus, und VoiceOver begänne von vorn. */
	.kapselknopf[aria-disabled='true'] {
		opacity: 0.5;
	}
</style>
