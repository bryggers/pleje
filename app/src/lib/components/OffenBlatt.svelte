<script lang="ts">
	/**
	 * „Heute noch offen“: geht nach einem Tipp auf die Abendmitteilung auf
	 * (routes/faellig, `?offen`). Je Aufgabe eine Zeile, ein Tipp hakt sie ab,
	 * noch einer nimmt es zurück, wie in Erinnerungen von iOS. Ist alles
	 * abgehakt, schließt sich das Blatt von selbst, und auf der Seite steht der
	 * übliche Hinweis mit Rückgängig.
	 */
	import { onDestroy } from 'svelte';
	import { laden } from '#lib/nachlesen';
	import Formblatt from './Formblatt.svelte';
	import Symbol from './Symbol.svelte';
	import { aktion } from '#lib/aktion';
	import { aufgabe_felder, erledigt_melden, erledigt_zurueck, type ErledigtAntwort } from '#lib/erledigen';
	import { datum_lesbar, heute, type Faelligkeit } from '#lib/faellig';
	import { spuerbar } from '#lib/haptik';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { rueckgaengig } from '#lib/rueckgaengig';
	import { fest } from '#lib/umbruch';

	let {
		aufgaben,
		offen,
		onschliessen
	}: {
		/** Stand beim Öffnen: Abgehaktes bleibt stehen, bis das Blatt zu ist. */
		aufgaben: { id: number; titel: string; geraet: { name: string }; faellig: Faelligkeit }[];
		offen: boolean;
		onschliessen: () => void;
	} = $props();

	/** Kurz stehen lassen, damit man den Haken noch sieht. */
	const NACHKLANG_MS = 700;

	/** Abgehakt: `null`, solange der Server noch nicht geantwortet hat. */
	let abgehakt = $state<Record<number, ErledigtAntwort | null>>({});
	let fehler = $state<string | null>(null);
	let laufend: Promise<void>[] = [];
	/** Läuft für eine Aufgabe noch etwas, zählt kein weiterer Tipp: Sonst überholte das Abhaken das Zurücknehmen. */
	const unterwegs = new Set<number>();
	let zeitgeber: ReturnType<typeof setTimeout> | undefined;

	let war_offen = false;
	$effect(() => {
		if (offen && !war_offen) {
			abgehakt = {};
			fehler = null;
			laufend = [];
		}
		war_offen = offen;
	});

	async function abhaken(id: number) {
		abgehakt[id] = null;
		const r = await aktion<ErledigtAntwort>('/faellig?/erledigen', aufgabe_felder(aufgaben.find((a) => a.id === id) ?? { id }));
		if (r.ok) abgehakt[id] = r.daten;
		else {
			delete abgehakt[id];
			fehler_melden(id, r.fehler);
		}
	}
	/** Ist das Blatt schon zu, stünde es dort nirgends, und die Aufgabe schiene abgehakt. */
	function fehler_melden(id: number, text: string) {
		if (offen) fehler = text;
		else hinweis_zeigen({ text: `„${aufgaben.find((a) => a.id === id)?.titel}“: ${text}` });
	}

	async function zuruecknehmen(id: number, d: ErledigtAntwort) {
		delete abgehakt[id];
		const r = await aktion('/faellig?/zuruecknehmen', { id: String(d.erledigt_id) });
		if (!r.ok) {
			abgehakt[id] = d;
			fehler_melden(id, r.fehler);
		}
	}

	async function tippen(id: number) {
		if (unterwegs.has(id)) return;
		unterwegs.add(id);
		const d = abgehakt[id];
		clearTimeout(zeitgeber);
		fehler = null;
		const lauf = d ? zuruecknehmen(id, d) : abhaken(id);
		laufend.push(lauf);
		await lauf;
		unterwegs.delete(id);
		if (offen && aufgaben.every((a) => abgehakt[a.id])) zeitgeber = setTimeout(() => void zu(), NACHKLANG_MS);
	}

	async function zu() {
		clearTimeout(zeitgeber);
		if (!offen) return;
		onschliessen();
		await Promise.all(laufend);
		const getan = aufgaben.flatMap((a) => (abgehakt[a.id] ? [{ titel: a.titel, d: abgehakt[a.id]! }] : []));
		if (!getan.length) return;
		await laden();
		if (getan.length === 1) return erledigt_melden(getan[0].titel, getan[0].d);
		hinweis_zeigen({
			text: `${getan.length}\u00a0Aufgaben erledigt.`,
			rueckgaengig: rueckgaengig(...getan.map((g) => erledigt_zurueck(g.d)))
		});
	}

	// Mit der Zurück-Geste weg, statt das Blatt zu schließen: Zahl am Tab und Rückgängig gibt es trotzdem.
	onDestroy(() => void zu());

	const wieder = (d: ErledigtAntwort | null) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d.naechste) ? `Wieder am ${datum_lesbar(d.naechste, heute())}` : 'Erledigt');
</script>

<Formblatt {offen} titel="Heute noch offen" klein onschliessen={() => void zu()}>
	{#snippet links()}
		<button type="button" class="kopfknopf" onclick={() => void zu()}>Schließen</button>
	{/snippet}

	<ul class="blatt-karte">
		{#each aufgaben as a (a.id)}
			{@const fertig = a.id in abgehakt}
			<li>
				<button type="button" role="checkbox" use:spuerbar aria-checked={fertig} class:fertig onclick={() => void tippen(a.id)}>
					<span class="kreis" aria-hidden="true"><Symbol name="haken" groesse="16px" /></span>
					<span class="text">
						<span class="titel">{fest(a.titel)}</span>
						<span class="neben">{fertig ? wieder(abgehakt[a.id]) : `${a.geraet.name}\u00a0· ${a.faellig.rhythmus}`}</span>
					</span>
					{#if !fertig}<span class="wann {a.faellig.stand}">{a.faellig.rechts}</span>{/if}
				</button>
			</li>
		{/each}
	</ul>
	{#if fehler}<p class="blatt-fussnote blatt-fehler" role="alert">{fehler}</p>{/if}
</Formblatt>

<style>
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
		--trenner-links: 56px;
	}

	li:has(> button:active)::before,
	li:has(> button:active) + li::before {
		border-color: transparent;
	}

	button[role='checkbox'] {
		display: grid;
		grid-template-columns: 28px minmax(0, 1fr) auto;
		align-items: center;
		gap: var(--raum-3);
		width: 100%;
		min-height: 64px;
		padding: var(--raum-3) var(--raum-4);
		border: none;
		background: none;
		color: var(--text);
		font: inherit;
		text-align: left;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	button[role='checkbox']:active {
		background: var(--flaeche-gedrueckt);
	}

	.kreis {
		display: grid;
		place-items: center;
		box-sizing: border-box;
		width: 28px;
		height: 28px;
		border: 2px solid var(--text-dritt);
		border-radius: 50%;
		color: transparent;
	}

	.fertig .kreis {
		border-color: var(--akzent-voll);
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
	}

	.text,
	.titel,
	.neben {
		display: block;
	}

	.neben {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
	}

	.fertig .titel {
		color: var(--text-zweit);
	}

	.wann {
		font-size: var(--unterzeile);
		font-weight: 600;
		color: var(--schwere-warnung);
	}

	.wann.ueberfaellig {
		color: var(--schwere-kritisch);
	}

	/* Bei großer Schrift steht „seit 3 Tagen“ unter dem Text. */
	@container style(--ab-ax1: 1px) {
		button[role='checkbox'] {
			grid-template-columns: 28px minmax(0, 1fr);
			row-gap: 2px;
		}

		.wann {
			grid-column: 2;
		}
	}

	@media (prefers-reduced-motion: no-preference) {
		.kreis {
			transition:
				background 0.18s ease-out,
				border-color 0.18s ease-out;
		}
	}
</style>
