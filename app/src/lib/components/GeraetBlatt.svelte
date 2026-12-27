<script lang="ts">
	/** Neues Gerät oder bestehendes ändern, mit Raum und Symbol. */
	import { goto } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import { laden } from '#lib/nachlesen';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import Formblatt from './Formblatt.svelte';
	import ArtSymbol from './ArtSymbol.svelte';
	import { aktion } from '#lib/aktion';
	import { ARTEN } from '#lib/arten';
	import { pfad } from '#lib/pfad';
	import { gelesen, nachfragen } from '#lib/tippen';
	import { blaetter_zu } from '#lib/zurueck';

	type Vorhanden = {
		id: number;
		name: string;
		art: string;
		raumId: number | null;
		gekauftAm: string | null;
		garantieBis: string | null;
		paperlessId: number | null;
		handbuchUrl: string | null;
		notiz: string | null;
	};

	let {
		offen,
		raeume,
		geraet = null,
		onschliessen
	}: { offen: boolean; raeume: { id: number; name: string }[]; geraet?: Vorhanden | null; onschliessen: () => void } = $props();

	let name = $state('');
	let art = $state('sonstiges');
	let raum = $state('');
	let raum_neu = $state('');
	let gekauft = $state('');
	let garantie = $state('');
	let paperless = $state('');
	let handbuch = $state('');
	let notiz = $state('');
	let fehler = $state<string | null>(null);
	let sicher = $state(false);
	let sendet = $state(false);

	let war_offen = false;
	$effect(() => {
		if (offen && !war_offen) {
			name = geraet?.name ?? '';
			art = geraet?.art ?? 'sonstiges';
			raum = String(geraet?.raumId ?? raeume[0]?.id ?? 'neu');
			raum_neu = '';
			gekauft = geraet?.gekauftAm ?? '';
			garantie = geraet?.garantieBis ?? '';
			paperless = geraet?.paperlessId ? String(geraet.paperlessId) : '';
			handbuch = geraet?.handbuchUrl ?? '';
			notiz = geraet?.notiz ?? '';
			fehler = null;
			sicher = false;
		}
		war_offen = offen;
	});

	/** Liegt schon wieder eins offen? Das hier fährt nach dem Sichern noch hinaus und zählt nicht. */
	const blatt_offen = () => [...document.querySelectorAll('dialog:modal')].some((d) => !d.querySelector(':scope > [inert]'));

	async function sichern(e: SubmitEvent) {
		e.preventDefault();
		if (sendet) return;
		sendet = true;
		const wer = name;
		const hier = page.url.pathname;
		const r = await aktion<{ geraet_id: number }>(geraet ? `/geraete/${geraet.id}?/geraet` : '/geraete?/geraet', {
			name,
			art,
			raum,
			raum_neu,
			...(geraet ? { id: String(geraet.id), gekauft, garantie, paperless, handbuch, notiz } : {})
		});
		sendet = false;
		if (!r.ok) {
			// Ist das Blatt schon zu, stünde die Meldung nirgends, und es schiene gesichert.
			if (offen) fehler = r.fehler;
			else hinweis_zeigen({ text: `${wer}: ${r.fehler}` });
			return;
		}
		onschliessen();
		await laden();
		if (geraet) return;
		const hin = () => goto(pfad(`/geraete/${r.daten.geraet_id}?von=/geraete`));
		// Bei langsamer Leitung ist man inzwischen vielleicht schon woanders oder beim nächsten Gerät. Von dort reißt einen niemand weg.
		if (page.url.pathname === hier && !navigating.to && !blatt_offen()) await hin();
		else hinweis_zeigen({ text: `„${wer}“ ist angelegt.`, ansehen: async () => void ((await blaetter_zu()) && (await hin())) });
	}

	async function entfernen() {
		if (!sicher) {
			sicher = nachfragen();
			return;
		}
		if (!gelesen()) return;
		const hier = page.url.pathname;
		const r = await aktion(`/geraete/${geraet!.id}?/geraet_entfernen`, { id: String(geraet!.id) });
		if (!r.ok) {
			fehler = r.fehler;
			return;
		}
		onschliessen();
		if (page.url.pathname === hier && !navigating.to) await goto(pfad('/geraete'), { invalidateAll: true });
		else await laden();
	}
</script>

<Formblatt fragt {offen} ruht={geraet ? 'unveraendert' : !name.trim()} tippen={!geraet} titel={geraet ? 'Gerät' : 'Neues Gerät'} {onschliessen}>
	{#snippet links(weg)}
		<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="submit" form="geraet" class="kopfknopf fett" aria-disabled={sendet}>Sichern</button>
	{/snippet}

	<form id="geraet" onsubmit={sichern} oninput={() => (fehler = null)} novalidate>
		{#if fehler}<p class="blatt-fussnote blatt-fehler" role="alert">{fehler}</p>{/if}
		<div class="blatt-karte">
			<label class="blatt-zeile">
				<span>Name</span>
				<input class="blatt-feld" type="text" bind:value={name} maxlength="80" autocomplete="off" />
			</label>
			<label class="blatt-zeile">
				<span>Raum</span>
				<select bind:value={raum}>
					{#each raeume as r (r.id)}<option value={String(r.id)}>{r.name}</option>{/each}
					<option value="neu">Neuer Raum …</option>
				</select>
			</label>
			{#if raum === 'neu'}
				<label class="blatt-zeile">
					<span>Neuer Raum</span>
					<input class="blatt-feld" type="text" bind:value={raum_neu} maxlength="60" autocomplete="off" />
				</label>
			{/if}
		</div>

		<h3 class="blatt-kopf">Symbol</h3>
		<div class="blatt-karte raster symbole">
			{#each Object.entries(ARTEN) as [schluessel, a] (schluessel)}
				<!-- Nur `title`: Mit `aria-label` dazu läse VoiceOver den Namen zweimal. -->
				<button type="button" title={a.name} aria-pressed={art === schluessel} onclick={() => (art = schluessel)}>
					<ArtSymbol {schluessel} groesse={36} />
				</button>
			{/each}
		</div>

		{#if geraet}
			<h3 class="blatt-kopf">Angaben</h3>
			<div class="blatt-karte">
				<label class="blatt-zeile"><span>Gekauft</span><input type="date" bind:value={gekauft} /></label>
				<label class="blatt-zeile"><span>Garantie bis</span><input type="date" bind:value={garantie} /></label>
				<label class="blatt-zeile">
					<span>Paperless-Nr.</span>
					<input class="blatt-feld" type="text" inputmode="numeric" bind:value={paperless} autocomplete="off" />
				</label>
				<label class="blatt-zeile">
					<span>Handbuch</span>
					<input class="blatt-feld" type="url" bind:value={handbuch} maxlength="500" placeholder="https://" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off" />
				</label>
			</div>
			<h3 class="blatt-kopf">Notiz</h3>
			<div class="blatt-karte">
				<label class="blatt-zeile block">
					<span class="nur-vorlesen">Notiz</span>
					<textarea class="blatt-feld links" rows="3" bind:value={notiz} maxlength="2000"></textarea>
				</label>
			</div>
			<div class="blatt-karte">
				<button type="button" class="blatt-knopfzeile blatt-rot" aria-live="polite" onclick={entfernen}>
					{sicher ? 'Wirklich löschen?' : 'Gerät löschen'}
				</button>
			</div>
			<p class="blatt-fussnote">Seine Aufgaben verschwinden mit. Der Verlauf bleibt erhalten.</p>
		{:else}
			<p class="blatt-fussnote">Kauf, Garantie, Handbuch und Beleg stehen später unter „Bearbeiten“.</p>
		{/if}
	</form>
</Formblatt>

<style>
	textarea {
		width: 100%;
		resize: vertical;
		font: inherit;
	}

	form .symbole {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(48px, 1fr));
		gap: var(--raum-1);
		padding: var(--raum-2);
	}

	form .symbole button {
		display: grid;
		place-items: center;
		min-height: 48px;
		padding: 0;
		border: 2px solid transparent;
		border-radius: var(--radius-innen);
		background: none;
		cursor: pointer;
	}

	form .symbole button[aria-pressed='true'] {
		border-color: var(--akzent);
	}
</style>
