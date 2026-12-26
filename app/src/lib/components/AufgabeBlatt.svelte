<script lang="ts">
	/**
	 * Neue Aufgabe oder bestehende ändern. Sechs Rhythmen: Abstand, Monate,
	 * Läufe und Stand eines Werts aus Home Assistant, vor einer anderen
	 * Aufgabe, vor den Terminen eines Kalenders. Geprüft wird in
	 * lib/aufgabe_form.ts.
	 */
	import { laden } from '#lib/nachlesen';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import Formblatt from './Formblatt.svelte';
	import KalenderWahl from './KalenderWahl.svelte';
	import Schalter from './Schalter.svelte';
	import WertSuche from './WertSuche.svelte';
	import { aktion } from '#lib/aktion';
	import { heute, WOCHENTAGE_WAHL } from '#lib/faellig';
	import { gelesen, nachfragen } from '#lib/tippen';

	type Vorhanden = {
		id: number;
		titel: string;
		art: string;
		wichtig: boolean;
		notiz: string | null;
		material: { name: string; menge: number } | null;
		felder: {
			intervallWert: number | null;
			intervallEinheit: string | null;
			startAm: string | null;
			wochentag: number | null;
			monate: number[] | null;
			pvMinKwh: number | null;
			wetter: string | null;
			schwelle: number | null;
			einheit: string | null;
			entity: string | null;
			richtung: string | null;
			bezugId: number | null;
		};
	};

	let {
		offen,
		geraet_id,
		aufgabe = null,
		material_namen = [],
		bezuege = [],
		onschliessen
	}: {
		offen: boolean;
		geraet_id: number;
		aufgabe?: Vorhanden | null;
		material_namen?: string[];
		/** Aufgaben, vor denen diese dran sein kann. */
		bezuege?: { id: number; titel: string; geraet_id: number; geraet: string }[];
		onschliessen: () => void;
	} = $props();

	const MONATE = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

	let titel = $state('');
	let art = $state('intervall');
	let wert = $state('1');
	let einheit = $state('monate');
	let zuletzt = $state('');
	let wochentag = $state('');
	let monate = $state<number[]>([]);
	let wetter = $state('');
	const sonne = $derived(wetter === 'sonne');
	let pv = $state('20');
	let schwelle = $state('');
	let entity = $state('');
	let masseinheit = $state('');
	let richtung = $state('ab');
	let bezug = $state('');
	let tage = $state('14');
	let kalender = $state('');
	let vorher = $state('1');
	let wichtig = $state(false);
	let notiz = $state('');
	let material = $state('');
	let menge = $state('1');
	let fehler = $state<string | null>(null);
	let sicher = $state(false);
	let sendet = $state(false);

	/** Beim Öffnen gemerkt: Entfernt sie inzwischen jemand anders, legte „Sichern“ sie sonst als neue noch einmal an. */
	let id = $state<number | null>(null);
	/** Das Fenster kann seit Tagen offen sein. */
	let tag = $state(heute());

	const moeglich = $derived(bezuege.filter((b) => b.id !== id));
	const hier = $derived(moeglich.filter((b) => b.geraet_id === geraet_id));
	const woanders = $derived(moeglich.filter((b) => b.geraet_id !== geraet_id));

	/** „212 h“ zählt Stunden, ohne Einheit sind es Läufe. */
	function wert_gewaehlt(w: { entity: string; stand: number; einheit: string | null }) {
		entity = w.entity;
		if (!w.entity) return;
		masseinheit = art === 'laeufe' ? (w.einheit === 'h' ? 'Stunden' : (w.einheit ?? 'Läufe')) : (w.einheit ?? '');
	}

	let war_offen = false;
	$effect(() => {
		if (offen && !war_offen) {
			const f = aufgabe?.felder;
			id = aufgabe?.id ?? null;
			tag = heute();
			titel = aufgabe?.titel ?? '';
			art = aufgabe?.art ?? 'intervall';
			wert = String(f?.intervallWert ?? 1);
			einheit = f?.intervallEinheit ?? 'monate';
			zuletzt = f?.startAm ?? '';
			wochentag = String(f?.wochentag ?? '');
			monate = [...(f?.monate ?? [])];
			wetter = f?.pvMinKwh != null ? 'sonne' : (f?.wetter ?? '');
			pv = String(f?.pvMinKwh ?? 20);
			schwelle = f?.schwelle != null && art !== 'vorlauf' && art !== 'kalender' ? String(f.schwelle).replace('.', ',') : '';
			entity = art === 'kalender' ? '' : (f?.entity ?? '');
			kalender = art === 'kalender' ? (f?.entity ?? '') : '';
			vorher = art === 'kalender' && f?.schwelle != null ? String(f.schwelle) : '1';
			masseinheit = f?.einheit ?? '';
			richtung = f?.richtung ?? 'ab';
			bezug = String(f?.bezugId ?? '');
			tage = art === 'vorlauf' && f?.schwelle != null ? String(f.schwelle) : '14';
			wichtig = aufgabe?.wichtig ?? false;
			notiz = aufgabe?.notiz ?? '';
			// Geliehenes Material der Bezugsaufgabe wird nicht zum eigenen.
			const eigen = aufgabe?.art !== 'vorlauf' ? aufgabe?.material : null;
			material = eigen?.name ?? '';
			menge = String(eigen?.menge ?? 1);
			fehler = null;
			sicher = false;
		}
		war_offen = offen;
	});

	async function senden(ziel: string, felder: Record<string, string>) {
		if (sendet) return;
		sendet = true;
		const wer = titel;
		const r = await aktion(`/geraete/${geraet_id}?/${ziel}`, felder);
		sendet = false;
		if (!r.ok) {
			// Ist das Blatt schon zu, stünde die Meldung nirgends, und es schiene gesichert.
			if (offen) fehler = r.fehler;
			else hinweis_zeigen({ text: `„${wer}“: ${r.fehler}` });
			return;
		}
		onschliessen();
		await laden();
	}

	function sichern(e: SubmitEvent) {
		e.preventDefault();
		void senden('aufgabe', {
			...(id ? { id: String(id) } : { geraet: String(geraet_id) }),
			titel,
			art,
			wert,
			einheit,
			zuletzt,
			wochentag,
			monate: monate.join(','),
			sonne: sonne ? '1' : '',
			wetter,
			pv,
			schwelle,
			entity: art === 'kalender' ? kalender : entity,
			masseinheit,
			richtung,
			bezug,
			tage: art === 'kalender' ? vorher : tage,
			wichtig: wichtig ? '1' : '',
			notiz,
			material,
			menge
		});
	}

	function entfernen() {
		if (!sicher) sicher = nachfragen();
		else if (id && gelesen()) void senden('aufgabe_entfernen', { id: String(id) });
	}
</script>

<Formblatt fragt {offen} ruht={id ? 'unveraendert' : !titel.trim()} tippen={!id} titel={id ? 'Aufgabe' : 'Neue Aufgabe'} {onschliessen}>
	{#snippet links(weg)}
		<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="submit" form="aufgabe" class="kopfknopf fett" aria-disabled={sendet}>Sichern</button>
	{/snippet}

	<form id="aufgabe" onsubmit={sichern} oninput={() => (fehler = null)} novalidate>
		{#if fehler}<p class="blatt-fussnote blatt-fehler" role="alert">{fehler}</p>{/if}
		<div class="blatt-karte">
			<label class="blatt-zeile">
				<span>Was</span>
				<input class="blatt-feld" type="text" bind:value={titel} maxlength="120" placeholder="Fettfilter reinigen" autocomplete="off" />
			</label>
		</div>

		<h3 class="blatt-kopf">Wann</h3>
		<div class="blatt-karte">
			<label class="blatt-zeile">
				<span>Dran</span>
				<select bind:value={art}>
					<option value="intervall">in festem Abstand</option>
					<option value="saison">in bestimmten Monaten</option>
					<option value="laeufe">nach Läufen oder Stunden</option>
					<option value="zaehler">bei einem bestimmten Stand</option>
					{#if moeglich.length || art === 'vorlauf'}<option value="vorlauf">vor einer anderen Aufgabe</option>{/if}
					<option value="kalender">nach einem Kalender</option>
				</select>
			</label>
		</div>
			{#if art === 'intervall'}
				<div class="blatt-karte">
					<label class="blatt-zeile">
						<span>Alle</span>
						<input class="blatt-feld" type="text" inputmode="numeric" bind:value={wert} maxlength="5" autocomplete="off" />
					</label>
					<label class="blatt-zeile">
						<span>Einheit</span>
						<select bind:value={einheit}>
							<option value="tage">Tage</option>
							<option value="wochen">Wochen</option>
							<option value="monate">Monate</option>
							<option value="jahre">Jahre</option>
						</select>
					</label>
					{#if einheit === 'wochen'}
						<label class="blatt-zeile">
							<span>Wochentag</span>
							<select bind:value={wochentag}>
								<option value="">egal</option>
								{#each WOCHENTAGE_WAHL as w, i (w)}<option value={String(i + 1)}>{w}</option>{/each}
							</select>
						</label>
					{/if}
					<label class="blatt-zeile">
						<span>Zuletzt gemacht</span>
						<input type="date" bind:value={zuletzt} max={tag} />
					</label>
				</div>
				<p class="blatt-fussnote">
					{#if einheit === 'wochen' && wochentag}
						Bis zu drei Tage früher oder später gemacht, bleibt es bei diesem Tag.
					{:else}
						Ohne Datum zählt der Abstand ab dem Anlegen. Später Erledigtes geht vor.
					{/if}
				</p>
			{:else if art === 'laeufe'}
				<div class="blatt-karte">
					<WertSuche text="Zähler" {entity} platzhalter="etwa Spülmaschine" onwahl={wert_gewaehlt} />
				</div>
				<div class="blatt-karte">
					<label class="blatt-zeile">
						<span>Alle</span>
						<input class="blatt-feld" type="text" inputmode="decimal" bind:value={schwelle} placeholder="60" autocomplete="off" />
					</label>
					<label class="blatt-zeile">
						<span>Gezählt werden</span>
						<input class="blatt-feld" type="text" bind:value={masseinheit} maxlength="20" placeholder="Läufe" autocomplete="off" />
					</label>
					<label class="blatt-zeile">
						<span>Zuletzt gemacht</span>
						<input type="date" bind:value={zuletzt} max={tag} />
					</label>
				</div>
				<p class="blatt-fussnote">
					Für Zähler, die nur wachsen: Waschgänge, Betriebsstunden, Kilometer. Pleje zählt ab dem letzten Mal, ohne Datum ab heute. Weiter als
					zehn Tage zurück kennt Home Assistant den Stand meist nicht mehr.
				</p>
			{:else if art === 'zaehler'}
				<div class="blatt-karte">
					<WertSuche text="Wert" {entity} platzhalter="etwa Entkalken" onwahl={wert_gewaehlt} />
				</div>
				<div class="blatt-karte">
					<label class="blatt-zeile">
						<span>Fällig, wenn</span>
						<select bind:value={richtung}>
							<option value="ab">höchstens</option>
							<option value="auf">mindestens</option>
						</select>
					</label>
					<label class="blatt-zeile">
						<span>Stand</span>
						<input class="blatt-feld" type="text" inputmode="decimal" bind:value={schwelle} placeholder={richtung === 'ab' ? '20' : '80'} autocomplete="off" />
					</label>
					<label class="blatt-zeile">
						<span>Einheit</span>
						<input class="blatt-feld" type="text" bind:value={masseinheit} maxlength="20" placeholder="optional, etwa %" autocomplete="off" />
					</label>
				</div>
				<p class="blatt-fussnote">
					Für Werte, die das Gerät selbst führt: „noch 34&nbsp;Getränke bis zum Entkalken“, „Filter zu 90&nbsp;% verbraucht“. Springt der Wert zurück,
					trägt Pleje die Aufgabe von selbst als erledigt ein.
				</p>
			{:else if art === 'vorlauf'}
				<div class="blatt-karte">
					<label class="blatt-zeile">
						<span>Vor</span>
						<select bind:value={bezug}>
							<option value="" disabled>wählen</option>
							{#if hier.length}
								<optgroup label="An diesem Gerät">{#each hier as b (b.id)}<option value={String(b.id)}>{b.titel}</option>{/each}</optgroup>
							{/if}
							{#if woanders.length}
								<optgroup label="Andere Geräte">{#each woanders as b (b.id)}<option value={String(b.id)}>{b.titel} ({b.geraet})</option>{/each}</optgroup>
							{/if}
						</select>
					</label>
					<label class="blatt-zeile">
						<span>Tage vorher</span>
						<input class="blatt-feld" type="text" inputmode="numeric" bind:value={tage} maxlength="5" autocomplete="off" />
					</label>
				</div>
				<p class="blatt-fussnote">Zum Beispiel „Filter kaufen“ zwei Wochen vor „Filter tauschen“. Braucht die andere Aufgabe Material, das noch da ist, ruht diese hier.</p>
			{:else if art === 'kalender'}
				<div class="blatt-karte">
					<KalenderWahl bind:entity={kalender} />
					<label class="blatt-zeile">
						<span>Tage vorher</span>
						<input class="blatt-feld" type="text" inputmode="numeric" bind:value={vorher} maxlength="5" autocomplete="off" />
					</label>
				</div>
				<p class="blatt-fussnote">
					Für Termine, die Home Assistant kennt, etwa die Müllabfuhr. Verschiebt sich einer, verschiebt sich die Aufgabe mit. Ist er vorbei,
					wartet sie auf den nächsten.
				</p>
			{:else}
				<div class="blatt-karte raster monate">
					{#each MONATE as m, i (m)}
						<button
							type="button"
							aria-pressed={monate.includes(i + 1)}
							onclick={() => (monate = monate.includes(i + 1) ? monate.filter((x) => x !== i + 1) : [...monate, i + 1])}
						>
							{m}
						</button>
					{/each}
				</div>
				<div class="blatt-karte">
					<label class="blatt-zeile">
						<span>Wetter</span>
						<select bind:value={wetter}>
							<option value="">Egal</option>
							<option value="frost">Vor dem ersten Frost</option>
							<option value="trocken">Wenn es trocken ist</option>
							<option value="frostfrei">Wenn kein Frost mehr kommt</option>
							<option value="sonne">Bei Sonne vom Dach</option>
						</select>
					</label>
					{#if sonne}
						<label class="blatt-zeile">
							<span>PV-Prognose ab (kWh)</span>
							<input class="blatt-feld" type="text" inputmode="numeric" bind:value={pv} maxlength="5" autocomplete="off" />
						</label>
					{/if}
				</div>
				{#if sonne}<p class="blatt-fussnote">Erscheint bis August an sonnigen Tagen.</p>{/if}
				{#if wetter === 'frost'}<p class="blatt-fussnote">Kommt ab September vor die erste Frostnacht, spätestens im gewählten Monat.</p>{/if}
				{#if wetter === 'trocken'}<p class="blatt-fussnote">Im gewählten Monat fällig, mit dem nächsten trockenen Tag.</p>{/if}
				{#if wetter === 'frostfrei'}<p class="blatt-fussnote">Wartet bis Juni, solange Frost angesagt ist.</p>{/if}
			{/if}

		{#if art !== 'vorlauf'}
			<h3 class="blatt-kopf">Material</h3>
			<div class="blatt-karte">
				<label class="blatt-zeile">
					<span>Name</span>
					<input class="blatt-feld" type="text" list="material-namen" bind:value={material} maxlength="120" placeholder="optional, etwa Filter G4" autocomplete="off" />
				</label>
				{#if material.trim()}
					<label class="blatt-zeile">
						<span>Je Mal</span>
						<input class="blatt-feld" type="text" inputmode="numeric" bind:value={menge} maxlength="5" autocomplete="off" />
					</label>
				{/if}
			</div>
			<datalist id="material-namen">
				{#each material_namen as n (n)}<option value={n}></option>{/each}
			</datalist>
			<p class="blatt-fussnote">Beim Erledigen zieht Pleje die Menge vom Bestand ab. Fehlt etwas, steht es rechtzeitig unter „Bestellen“.</p>
		{/if}

		<div class="blatt-karte">
			<Schalter text="Wichtig" bind:checked={wichtig} />
		</div>
		<p class="blatt-fussnote">Wichtige Aufgaben melden sich über Vink oder Home Assistant, wenn sie überfällig sind.</p>

		<h3 class="blatt-kopf">Notiz</h3>
		<div class="blatt-karte">
			<label class="blatt-zeile block">
				<span class="nur-vorlesen">Notiz</span>
				<textarea class="blatt-feld links" rows="3" bind:value={notiz} maxlength="2000"></textarea>
			</label>
		</div>

		{#if id}
			<div class="blatt-karte">
				<button type="button" class="blatt-knopfzeile blatt-rot" aria-live="polite" onclick={entfernen}>
					{sicher ? 'Wirklich löschen?' : 'Aufgabe löschen'}
				</button>
			</div>
			<p class="blatt-fussnote">Der Verlauf bleibt erhalten.</p>
		{/if}
	</form>
</Formblatt>

<style>
	textarea {
		width: 100%;
		resize: vertical;
		font: inherit;
	}

	/* `:global`, weil Formblatt die Karten von außen gestaltet. */
	form .monate {
		display: grid;
		grid-template-columns: repeat(6, 1fr);
		gap: var(--raum-1);
		padding: var(--raum-2);
	}

	form .monate button {
		min-height: var(--treffflaeche);
		border: none;
		border-radius: var(--radius-innen);
		background: none;
		color: var(--text);
		font: inherit;
		font-size: var(--unterzeile);
		cursor: pointer;
	}

	form .monate button[aria-pressed='true'] {
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		font-weight: 600;
	}
</style>
