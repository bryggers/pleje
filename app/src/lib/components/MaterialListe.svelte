<script lang="ts">
	/**
	 * Material als Liste, auf „Fällig“ und auf der Materialseite. Rechts der
	 * nächste Schritt: „Bestellt“, dann „Angekommen“, beides mit
	 * Rückgängig. Was je Lauf weniger wird, kauft man in Packungen: „Auffüllen“
	 * fragt erst, wie viele. Ein Tipp auf die Zeile öffnet das Blatt mit
	 * Bestand, Link und Menge.
	 */
	import { invalidate } from '$app/navigation';
	import Symbol from './Symbol.svelte';
	import MaterialBlatt from './MaterialBlatt.svelte';
	import { aktion } from '#lib/aktion';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { bestand_text, type Posten } from '#lib/material';
	import { datum_lesbar, heute } from '#lib/faellig';

	let { posten }: { posten: Posten[] } = $props();

	let gewaehlt = $state<number | null>(null);
	let offen = $state(false);
	let sendet = $state(false);
	const blatt = $derived(posten.find((p) => p.id === gewaehlt) ?? null);

	function wofuer(p: Posten): string {
		if (p.zaehler) return p.zaehler.schweigt ? `Zähler schweigt seit ${p.zaehler.schweigt} Tagen` : 'eins je Lauf';
		const [a] = p.aufgaben;
		return a ? `${a.titel} (${a.geraet})${p.aufgaben.length > 1 ? ` und ${p.aufgaben.length - 1} weitere` : ''}` : 'Keiner Aufgabe zugeordnet';
	}

	function unterzeile(p: Posten): string {
		const b = p.unterwegs[0];
		if (p.fehlt === 0 && b) return `${p.unterwegs.reduce((s, x) => s + x.menge, 0)} bestellt am ${datum_lesbar(b.bestellt_am, heute())} · ${wofuer(p)}`;
		return `${p.knapp && p.bestand ? 'noch ' : ''}${bestand_text(p.bestand)} · ${wofuer(p)}`;
	}

	const oeffnen = (p: Posten) => ((gewaehlt = p.id), (offen = true));

	/** Eine Aktion mit Hinweis; `zurueck` ist ihr Rückgängig. */
	async function tun<T>(ziel: string, felder: Record<string, string>, text: string | ((d: T) => string), zurueck: (d: T) => [string, Record<string, string>]) {
		if (sendet) return;
		sendet = true;
		const r = await aktion<T>(`/material?/${ziel}`, felder);
		await invalidate('app:pflege');
		sendet = false;
		if (!r.ok) {
			hinweis_zeigen({ text: r.fehler });
			return;
		}
		hinweis_zeigen({
			text: typeof text === 'string' ? text : text(r.daten),
			rueckgaengig: async () => {
				const [z, f] = zurueck(r.daten);
				const u = await aktion(`/material?/${z}`, f);
				if (!u.ok) hinweis_zeigen({ text: u.fehler });
				await invalidate('app:pflege');
			}
		});
	}

	const aufgefuellt = (p: Posten, menge: number) =>
		tun<{ bestellung_id: number; bestand: number }>(
			'auffuellen',
			{ material: String(p.id), menge: String(menge) },
			(d) => `${menge} × ${p.name} dazu, jetzt ${d.bestand} da.`,
			(d) => ['auffuellen_zurueck', { bestellung: String(d.bestellung_id), ungezaehlt: p.bestand === null ? '1' : '' }]
		);
	const bestellt = (p: Posten, menge: number) =>
		tun<{ bestellung_id: number }>('bestellen', { material: String(p.id), menge: String(menge) }, `${menge} × ${p.name} bestellt.`, (d) => [
			'stornieren',
			{ bestellung: String(d.bestellung_id) }
		]);
	const angekommen = (p: Posten, b: Posten['unterwegs'][number]) =>
		tun('angekommen', { bestellung: String(b.id) }, `${b.menge} × ${p.name} angekommen.`, () => ['angekommen_zurueck', { bestellung: String(b.id) }]);
</script>

<ul class="liste">
	{#each posten as p (p.id)}
		<li>
			<div class="zeile">
				<button type="button" class="inhalt" onclick={() => oeffnen(p)}>
					<span class="haupt">{p.name}{p.fehlt > 1 && !p.knapp ? ` × ${p.fehlt}` : ''}</span>
					<span class="neben">{unterzeile(p)}</span>
				</button>
				{#if p.knapp}
					<button class="kapselknopf" type="button" disabled={sendet} aria-label="{p.name} auffüllen" onclick={() => oeffnen(p)}>Auffüllen</button>
				{:else if p.fehlt > 0}
					<button class="kapselknopf" type="button" disabled={sendet} aria-label="{p.name}: bestellt" onclick={() => void bestellt(p, p.fehlt)}>Bestellt</button>
				{:else if p.unterwegs.length}
					<button class="kapselknopf" type="button" disabled={sendet} aria-label="{p.name}: angekommen" onclick={() => void angekommen(p, p.unterwegs[0])}>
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
	onschliessen={() => (offen = false)}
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

	.kapselknopf:disabled {
		opacity: 0.5;
	}
</style>
