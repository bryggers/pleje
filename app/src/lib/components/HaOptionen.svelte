<script lang="ts">
	/**
	 * Im Blatt der Verbindung: was in Home Assistant liegt und wo man es findet,
	 * darunter, was Pleje davon benutzt. Jede Änderung wird sofort gesichert;
	 * scheitert es, steht wieder der alte Stand da.
	 */
	import { onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import ArtSymbol from './ArtSymbol.svelte';
	import Schalter from './Schalter.svelte';
	import Symbol from './Symbol.svelte';
	import WertSuche from './WertSuche.svelte';
	import { aktion } from '#lib/aktion';
	import { mit_rest } from '#lib/aufzaehlen';
	import { laden as seite_laden } from '#lib/nachlesen';
	import { pfad } from '#lib/pfad';
	import { blaetter_zu } from '#lib/zurueck';
	import type { HaOptionen } from '#lib/server/ha_optionen';

	let o = $state<HaOptionen | null>(null);
	let fehler = $state<string | null>(null);
	let laedt = $state(false);

	async function laden() {
		laedt = true;
		const r = await fetch(pfad('/einstellungen/ha')).catch(() => null);
		const d = (await r?.json().catch(() => null)) as (HaOptionen & { fehler?: string }) | null;
		if (r?.ok && d) {
			o = d;
			fehler = null;
		} else if (r?.ok) fehler = 'Home Assistant ist nicht verbunden.';
		else fehler = d?.fehler ?? 'Keine Verbindung zu Pleje.';
		laedt = false;
	}
	onMount(() => void laden());
	let kopf: HTMLElement | undefined = $state();
	/** Klappt es, ist der Knopf weg. Der Fokus geht dann auf die Überschrift, nicht auf irgendeine Zeile: Dort löste ein ungeduldiges zweites Enter sie aus. */
	async function nochmal() {
		if (laedt) return;
		await laden();
		await tick();
		kopf?.focus();
	}

	async function setzen(was: string, wert: string): Promise<boolean> {
		const r = await aktion('/einstellungen?/ha_option', { was, wert });
		fehler = r.ok ? null : r.fehler;
		await laden();
		return r.ok;
	}
	/** Das Feld merkt sich die Wahl selbst: Ohne Zurückstellen stünde sie noch da, obwohl nichts gesichert ist. */
	async function wetter_setzen(feld: HTMLSelectElement) {
		if (!(await setzen('wetter', feld.value)) && o) feld.value = o.wetter;
	}
	/** Ändert, was auf den Seiten dahinter steht. */
	async function batterien_setzen(an: boolean) {
		const ok = await setzen('batterien_alle', an ? 'an' : 'aus');
		if (ok) void seite_laden();
		return ok;
	}

	/** Erst alle Blätter zu, sonst lägen sie noch über der Seite. */
	const hin = async (ziel: string) => void ((await blaetter_zu()) && (await goto(pfad(ziel))));

	const standard = $derived(o?.wetter_moeglich.find((w) => w.entity === o?.wetter_standard)?.name);
	const geraete = $derived.by(() => {
		const g = o?.geraete;
		if (!g) return { haupt: 'Geräte', neben: 'Home Assistant nennt sie gerade nicht.' };
		if (g.zahl) return { haupt: g.zahl === 1 ? 'Ein Gerät zum Übernehmen' : `${g.zahl}\u00a0Geräte zum Übernehmen`, neben: mit_rest(g.namen, g.weitere) };
		return { haupt: 'Geräte', neben: g.da ? 'Alles, was Pleje erkennt, ist übernommen.' : 'Pleje erkennt keins, das Pflege braucht.' };
	});
</script>

{#snippet inhalt(art: string, haupt: string, neben: string)}
	<ArtSymbol schluessel={art} />
	<span class="inhalt"><span class="haupt">{haupt}</span><span class="neben">{neben}</span></span>
{/snippet}

{#if !o && !fehler}
	<p class="blatt-fussnote" role="status">Lese Daten aus Home Assistant …</p>
{/if}
{#if o}
	<h3 class="blatt-kopf" tabindex="-1" bind:this={kopf}>Gefunden</h3>
	<ul class="liste" style:--trenner-links="57px">
		<li>
			<button type="button" class="zeile" onclick={() => void hin('/geraete/home-assistant')}>
				{@render inhalt('werkzeug', geraete.haupt, geraete.neben)}
				<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
			</button>
		</li>
		<li>
			{#if o.batterien.alle}
				<button type="button" class="zeile" onclick={() => void hin('/batterien')}>
					{@render inhalt('batterie', o.batterien.alle === 1 ? 'Eine Batterie' : `${o.batterien.alle}\u00a0Batterien`, o.batterien.knapp ? `${o.batterien.knapp}\u00a0leer oder bald leer` : o.batterien.alle === 1 ? 'noch gut' : 'alle noch gut')}
					<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
				</button>
			{:else if o.batterien.unklar}
				<div class="zeile">{@render inhalt('batterie', 'Batterien', 'Home Assistant nennt sie gerade nicht.')}</div>
			{:else}
				<div class="zeile">{@render inhalt('batterie', 'Keine Batterien', 'Dort meldet kein Gerät, wie voll seine Batterie ist.')}</div>
			{/if}
		</li>
	</ul>
	<p class="blatt-fussnote">
		Übernommen wird nur, was du auswählst. Jeden anderen Messwert oder Kalender wählst du an der Aufgabe unter „Dran“.
	</p>

	<h3 class="blatt-kopf">Was Pleje benutzt</h3>
	<div class="blatt-karte" data-sofort>
		<label class="blatt-zeile">
			<span>Wetter</span>
			<select value={o.wetter} onchange={(e) => void wetter_setzen(e.currentTarget)} disabled={!o.wetter_moeglich.length}>
				<option value="">{standard ? `Automatisch (${standard})` : 'keins gefunden'}</option>
				{#each o.wetter_moeglich as w (w.entity)}<option value={w.entity}>{w.name}</option>{/each}
			</select>
		</label>
		{#if o.battery_notes}
			{#if o.batterien_uebrige || o.batterien_alle}
				<Schalter
					text="Auch Geräte ohne Battery Notes"
					neben={o.batterien_uebrige === 1 ? 'eins meldet einen Batteriestand' : `${o.batterien_uebrige}\u00a0melden einen Batteriestand`}
					checked={o.batterien_alle}
					onchange={batterien_setzen}
				/>
			{/if}
			{#if !o.lesekonto}
				<Schalter text="Batteriewechsel zurückmelden" checked={o.batterien_melden} onchange={(an) => setzen('batterien_melden', an ? 'an' : 'aus')} />
			{/if}
		{/if}
	</div>
	<div class="blatt-karte" data-sofort>
		<WertSuche text="PV-Prognose" entity={o.pv} platzhalter={o.pv_standard ? 'automatisch' : 'optional'} onwahl={(w) => void setzen('pv', w.entity)} />
	</div>
	<p class="blatt-fussnote">
		Wetter für Aufgaben, die vom Frost oder von trockenen Tagen abhängen, die PV-Prognose (kWh für heute) für solche, die auf Sonne warten.
		{o.battery_notes
			? o.lesekonto
				? 'Mit dem Lesekonto sieht Pleje die Angaben aus Battery Notes. Neue Batteriewechsel bleiben in Pleje.'
				: 'Wenn du die Rückmeldung einschaltest, setzt Pleje das Datum in Battery Notes.'
			: 'Welche Zelle in ein Gerät gehört, weiß die Integration Battery Notes. Läuft sie in Home Assistant, zeigt Pleje es an.'}
	</p>
{/if}
{#if fehler}<p class="blatt-fussnote blatt-fehler" role="alert">{fehler}</p>{/if}
{#if fehler && !o}
	<!-- Beim Hochfahren antwortet Home Assistant erst nach ein, zwei Minuten. Der Knopf bleibt stehen, sonst rückte der Fokus auf den nächsten Link. -->
	<div class="blatt-karte"><button type="button" class="blatt-knopfzeile" aria-disabled={laedt} onclick={() => void nochmal()}>Erneut versuchen</button></div>
{/if}

<style>
	.blatt-kopf:focus {
		outline: none;
	}

	.zeile .inhalt {
		display: flex;
		flex-direction: column;
	}
</style>
