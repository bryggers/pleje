<script lang="ts">
	/**
	 * Material als Liste, auf „Fällig“ und auf der Materialseite. Rechts der
	 * nächste Schritt: „Bestellt“, dann „Angekommen“, beides mit
	 * Rückgängig. Ein Tipp auf die Zeile öffnet das Blatt mit Link,
	 * Bestand und Menge.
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

	function unterzeile(p: Posten): string {
		const [a] = p.aufgaben;
		const wofuer = a ? `${a.titel} (${a.geraet})${p.aufgaben.length > 1 ? ` und ${p.aufgaben.length - 1} weitere` : ''}` : 'Keiner Aufgabe zugeordnet';
		const b = p.unterwegs[0];
		if (p.fehlt === 0 && b) return `${p.unterwegs.reduce((s, x) => s + x.menge, 0)} bestellt am ${datum_lesbar(b.bestellt_am, heute())} · ${wofuer}`;
		return `${bestand_text(p.bestand)} · ${wofuer}`;
	}

	/** Eine Aktion mit Hinweis; `zurueck` ist ihr Rückgängig. */
	async function tun<T>(ziel: string, felder: Record<string, string>, text: string, zurueck: (d: T) => [string, Record<string, string>]) {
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
			text,
			rueckgaengig: async () => {
				const [z, f] = zurueck(r.daten);
				const u = await aktion(`/material?/${z}`, f);
				if (!u.ok) hinweis_zeigen({ text: u.fehler });
				await invalidate('app:pflege');
			}
		});
	}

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
				<button type="button" class="inhalt" onclick={() => ((gewaehlt = p.id), (offen = true))}>
					<span class="haupt">{p.name}{p.fehlt > 1 ? ` × ${p.fehlt}` : ''}</span>
					<span class="neben">{unterzeile(p)}</span>
				</button>
				{#if p.fehlt > 0}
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
