<script lang="ts">
	/**
	 * Inhalt der Einstellungen: Konto, woher die Werte kommen, Abmelden.
	 * Aufgebaut wie die iOS-Einstellungen (gruppierte Listen). Steht als
	 * Seite (/einstellungen, iPad und Mac) und im Blatt vom Profilbild aus
	 * (iPhone, EinstellungenBlatt.svelte) – wie in Styr und Vink.
	 * Oben die Mitteilungen auf diesem Gerät (lib/push.ts, wie in Vink), jede für
	 * sich: samstags die Woche, abends, was noch offen ist.
	 */
	import type { EinstellungenDaten } from '#lib/einstellungen';
	import { ansagen } from '#lib/ansage';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { am_netz, keine_verbindung } from '#lib/netz';
	import { page } from '$app/state';
	import { getAbortSignal, onMount, untrack } from 'svelte';
	import Aktionsblatt from './Aktionsblatt.svelte';
	import Anklopfen from './Anklopfen.svelte';
	import Plakette from './Plakette.svelte';
	import Schalter from './Schalter.svelte';
	import Symbol from './Symbol.svelte';
	import VerbindungBlatt from './VerbindungBlatt.svelte';
	import SchluesselBlatt from './SchluesselBlatt.svelte';
	import PersonenBlatt from './PersonenBlatt.svelte';
	import PasswortBlatt from './PasswortBlatt.svelte';
	import { VERBUND, type Partner } from '#lib/klopfen';
	import { NAMEN } from '#lib/nachbar';
	import type { Dienst } from '#lib/zugang';
	import { abmelden, als_app_installiert, anmelden, arten_lesen, ohne_https, probe_senden, vom_konto_abmelden, zustand_lesen, zustand_vermutet } from '#lib/push';
	import { pfad } from '#lib/pfad';
	import { EIN_SATZ } from '#lib/vorlesen';
	import { server_abwarten } from '#lib/wecken';

	let { data, neu_laden }: { data: EinstellungenDaten; neu_laden?: () => Promise<unknown> } = $props();

	const vermutet = untrack(() => zustand_vermutet(data.push_bereit, data.push_geraete));
	let zustand = $state(vermutet.zustand);
	let arten = $state(vermutet.arten);
	/** Bis der Browser geantwortet hat, ist es nur vermutet. So lange lässt sich nichts umschalten. */
	let steht_fest = $state(false);
	const installiert = typeof window === 'undefined' || als_app_installiert();
	let meldung = $state<string | null>(null);
	// Nicht `aria-live` am Absatz: Der trägt meist nur die Erklärung, und VoiceOver läse sie beim Schließen vor.
	$effect(() => {
		if (meldung) ansagen(meldung);
	});
	let beschaeftigt = $state(false);

	const bekannt = () => data.push_geraete.map((g) => g.endpunkt);
	let laeufe = 0;
	async function lesen() {
		const lauf = ++laeufe;
		const [a, z] = await Promise.all([arten_lesen(data.push_geraete), zustand_lesen(data.push_bereit, bekannt())]);
		// Kamen inzwischen neue Daten, gilt deren Lauf.
		if (lauf !== laeufe) return;
		arten = a;
		zustand = z;
		steht_fest = true;
	}
	// Mit jedem neuen Stand noch einmal: Vielleicht kennt der Server dieses Gerät nicht mehr. Nicht mitten im Umschalten, das weiß es besser.
	$effect(() => {
		void data.push_geraete;
		if (!untrack(() => beschaeftigt)) void lesen();
	});

	/** Der Browser meldet Netzfehler auf Englisch („Load failed“). */
	const sagen = (f: unknown) => (am_netz(f) ? 'Keine Verbindung zu Pleje.' : (f as Error).message);

	/** Nach dem Umlegen eines Schalters: `arten` steht schon so, wie es werden soll. */
	async function umschalten() {
		beschaeftigt = true;
		meldung = null;
		try {
			zustand = arten.woche || arten.abend ? await anmelden(data.push_schluessel ?? '', arten, bekannt()) : await abmelden();
			if (zustand !== 'an') arten = { woche: false, abend: false };
			if (zustand === 'verweigert') meldung = 'Mitteilungen sind in den Systemeinstellungen für Pleje verboten.';
			await neu_laden?.();
		} catch (f) {
			meldung = sagen(f);
			// Kam nur die Antwort nicht an, hat Pleje es vielleicht doch gespeichert.
			if (am_netz(f) && (await server_abwarten())) await neu_laden?.();
			await lesen();
		} finally {
			beschaeftigt = false;
		}
	}

	async function probe() {
		beschaeftigt = true;
		meldung = null;
		try {
			const r = await probe_senden();
			meldung = r.zugestellt === 0 ? 'Kein Gerät hat die Probe angenommen.' : 'Probe geschickt: So sähe es jetzt aus.';
		} catch (f) {
			meldung = sagen(f);
		} finally {
			beschaeftigt = false;
		}
	}
	const benutzer = $derived(page.data.benutzer as { anzeigename: string; benutzername: string; bild: string | null } | null);

	function einseitig(dienst: Dienst) {
		return dienst !== 'ha' && data[dienst].stand === 'verbunden' && !data[dienst].gegenseitig;
	}

	let verbindung = $state<Dienst>('ha');
	let verbindung_offen = $state(false);
	let schluessel_offen = $state(false);
	let personen_offen = $state(false);
	let passwort_offen = $state(false);
	const geaendert = async () => (neu_laden ? neu_laden() : true);

	/** Wer unter einer Nachbaradresse antwortet (lib/server/klopfen.ts). Kommt nach: Die Einstellungen warten nicht darauf. */
	let gefunden = $state<{ app: Partner; url: string; klopfen: boolean }[]>([]);
	const nebenan = $derived(gefunden.filter((n) => data[n.app].stand === 'aus'));
	// Auch nach dem Trennen suchen, solange die Seite offen ist.
	const frei = $derived((['styr', 'vink'] as const).filter((app) => data[app].stand === 'aus').join(','));
	$effect(() => {
		if (frei) void suchen(getAbortSignal());
		else gefunden = [];
	});

	async function suchen(signal: AbortSignal) {
		const r = await fetch(pfad('/einstellungen/klopfen'), { signal }).catch(() => null);
		const daten = r?.ok && (await r.json().catch(() => null));
		if (!signal.aborted) gefunden = daten?.gefunden ?? [];
	}
	onMount(() => {
		const neu = () => void geaendert();
		// Nach dem Wechsel in die andere App kann dort schon jemand getrennt haben.
		const wieder_da = () => {
			if (document.visibilityState === 'visible' && !klopft_an) neu();
		};
		window.addEventListener(VERBUND, neu);
		window.addEventListener('focus', wieder_da);
		return () => {
			window.removeEventListener(VERBUND, neu);
			window.removeEventListener('focus', wieder_da);
		};
	});
	let klopft_an = $state<(typeof gefunden)[number] | null>(null);
	let welche_offen = $state(false);
	let vorschlag = $state<string | null>(null);
	/** Mit Schlüssel, wie bisher: bei einer älteren Fassung oder wenn sie woanders steht. */
	function von_hand(app: Partner, dort = true) {
		vorschlag = dort ? (gefunden.find((n) => n.app === app)?.url ?? null) : null;
		verbindung = app;
		verbindung_offen = true;
	}
	/** Mitteilungen gibt es nur außerhalb von Home Assistant: Dort liefert niemand den Service Worker aus. */
	const mit_mitteilungen = $derived(!data.im_ingress);
	let meldet_ab = false;
	async function abmelden_vom_konto() {
		if (meldet_ab) return;
		meldet_ab = true;
		const ab = await vom_konto_abmelden();
		if (ab === true) {
			// Ganz neu laden: Kommt die Seite nicht, stünde hier sonst weiter, was nur Angemeldete sehen.
			location.replace(pfad('/abgemeldet'));
			return;
		}
		meldet_ab = false;
		if (ab) hinweis_zeigen({ text: ab });
		else keine_verbindung();
	}
</script>

<!-- Kontokarte oben wie in den Einstellungen von iOS: Bild, Name,
     darunter klein, woher das Konto kommt. -->
<section class="gruppe">
	<div class="liste">
		<div class="konto">
			<Plakette anzeigename={benutzer?.anzeigename} bildUrl={benutzer?.bild ?? null} groesse={60} />
			<div {...EIN_SATZ}>
				<div class="konto-name">{benutzer?.anzeigename}</div>
				<div class="konto-neben">{[data.personen.find((p) => p.id === data.ich.id)?.art, benutzer?.benutzername].filter(Boolean).join('\u00a0· ')}</div>
			</div>
		</div>
	</div>
</section>

{#if mit_mitteilungen}
<section class="gruppe">
	<h2>Mitteilungen auf diesem Gerät</h2>
	{#if zustand === 'unmoeglich'}
		<div class="liste hinweis">
			{#if ohne_https()}
				<p>Mitteilungen lässt der Browser nur unter einer Adresse mit https zu. Gerade ist Pleje über http geöffnet.</p>
			{:else if !installiert}
				<p><strong>Erst zum Home-Bildschirm hinzufügen.</strong></p>
				<p>
					Auf dem iPhone kommen Mitteilungen nur in der installierten Fassung an: in Safari unten auf <em>Teilen</em> tippen,
					dann <em>Zum Home-Bildschirm</em>. Danach Pleje von dort öffnen und hier einschalten.
				</p>
			{:else}
				<p>Dieser Browser kann keine Mitteilungen empfangen.</p>
			{/if}
		</div>
	{:else if zustand === 'nicht_eingerichtet'}
		<div class="liste hinweis"><p>Auf dem Server fehlen die Schlüssel für Mitteilungen (VAPID).</p></div>
	{:else}
		<ul class="liste" inert={!steht_fest}>
			<li>
				<Schalter text="Woche im Voraus" neben="samstags, 9&nbsp;Uhr" bind:checked={arten.woche} disabled={beschaeftigt || zustand === 'verweigert'} onchange={() => void umschalten()} />
			</li>
			<li>
				<Schalter text="Heute noch offen" neben="abends, 19&nbsp;Uhr" bind:checked={arten.abend} disabled={beschaeftigt || zustand === 'verweigert'} onchange={() => void umschalten()} />
			</li>
			{#if arten.woche || arten.abend}
				<li>
					<button class="zeile knopf" type="button" disabled={beschaeftigt} onclick={() => void probe()}>Probe senden</button>
				</li>
			{/if}
		</ul>
	{/if}
	<p class="fuss">
		{#if meldung}{meldung}{:else if zustand === 'verweigert'}Mitteilungen sind in den Systemeinstellungen für Pleje verboten.{:else}Samstags, was in der Woche ansteht. Abends, was
			täglich oder wöchentlich dran und noch nicht abgehakt ist{data.ha.stand === 'verbunden' ? ', unterwegs erst beim Heimkommen' : ''}. Beides nur, wenn es etwas gibt.{/if}
	</p>
</section>
{/if}

{#if nebenan.length}
<section class="gruppe">
	<h2>Gefunden</h2>
	<ul class="liste">
		{#each nebenan as n, i (n.app)}
			<li class="fund" style:--n={i}>
				<div class="zeile" {...EIN_SATZ}>
					<img src={pfad(`/apps/${n.app}.svg`)} alt="" width="40" height="40" />
					<div class="inhalt">
						<div class="haupt">{NAMEN[n.app]}</div>
						<div class="neben">{n.url.replace(/^https?:\/\//, '')}</div>
					</div>
				</div>
				<button class="verbinden" type="button" aria-label="{NAMEN[n.app]} verbinden" onclick={() => (n.klopfen ? (klopft_an = n) : von_hand(n.app))}>Verbinden</button>
			</li>
		{/each}
	</ul>
	<p class="fuss">Unter den Nachbaradressen gefunden. Verbunden {nebenan.length > 1 ? 'sind sie' : 'ist es'} erst, wenn du es dort erlaubst.</p>
</section>
{/if}

{#snippet zeile(dienst: Dienst, name: string)}
	{@const v = data[dienst]}
	<li>
		<button class="zeile" type="button" onclick={() => ((vorschlag = null), (verbindung = dienst), (verbindung_offen = true))}>
			<span class="inhalt">
				<span class="haupt">{name}</span>
				{#if v.fest}<span class="neben">Pleje läuft dort als App</span>{:else if v.url}<span class="neben">{v.url.replace(/^https?:\/\//, '')}</span>{/if}
			</span>
			<span class="wert">
				{#if dienst === 'ha' && data.probe}Probedaten{:else if v.stand === 'verbunden'}{einseitig(dienst) ? 'einseitig' : 'verbunden'}{:else if v.stand === 'aus'}einrichten{:else}<span class="fehler">keine Verbindung</span>{/if}
			</span>
			<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
		</button>
	</li>
{/snippet}

<section class="gruppe">
	<h2>Verbindungen</h2>
	<ul class="liste">
		{@render zeile('ha', 'Home Assistant')}
		{#each ['styr', 'vink'] as const as app (app)}
			{#if !nebenan.some((n) => n.app === app)}{@render zeile(app, NAMEN[app])}{/if}
		{/each}
		{#if nebenan.length}
			<li>
				<button class="zeile" type="button" onclick={() => (nebenan.length > 1 ? (welche_offen = true) : von_hand(nebenan[0].app, false))}>
					<span class="haupt">Andere Adresse …</span>
					<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
				</button>
			</li>
		{/if}
		<li>
			<button class="zeile" type="button" onclick={() => (schluessel_offen = true)}>
				<span class="inhalt"><span class="haupt">Schlüssel</span><span class="neben">für die Integration in Home Assistant und eigene Skripte</span></span>
				<span class="wert">{data.schluessel.filter((s) => !s.fuer).length || 'keine'}</span>
				<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
			</button>
		</li>
	</ul>
	{#each [data.ha, data.styr, data.vink] as v, i (i)}
		{#if v.stand === 'fehler'}<p class="fuss fehler" role="alert">{v.fehler}</p>{/if}
	{/each}
	<p class="fuss">
		Home Assistant liefert Geräte, Batterien, Zählerstände, Kalender und Wetter. Styr zählt den Vorrat an Batterien und zeigt, was hier fällig ist.
		Vink meldet Überfälliges aufs Handy. Alles davon ist freiwillig, Aufgaben nach Datum gehen immer.
	</p>
</section>

<section class="gruppe">
	<h2>Geräte</h2>
	<ul class="liste">
		<li><a class="zeile" href={pfad('/aufkleber')}><span class="haupt">QR-Aufkleber drucken</span></a></li>
	</ul>
</section>

<section class="gruppe">
	<h2>Konto</h2>
	<ul class="liste">
		<li>
			<button class="zeile" type="button" onclick={() => (personen_offen = true)}>
				<span class="haupt">Personen</span>
				<span class="wert">{data.personen.length}</span>
				<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
			</button>
		</li>
		{#if data.ich.lokal}
			<li><button class="zeile knopf" type="button" onclick={() => (passwort_offen = true)}>Passwort ändern</button></li>
		{/if}
		{#if data.abmelden}
		<li>
			<button class="zeile knopf zerstoerend" type="button" onclick={() => void abmelden_vom_konto()}>Abmelden</button>
		</li>
		{/if}
	</ul>
	<p class="fuss">
		{data.ich.anbieter ? `Name und Bild kommen von ${data.ich.anbieter}. ` : ''}Pleje {data.fassung}.
	</p>
</section>

<VerbindungBlatt
	dienst={verbindung}
	offen={verbindung_offen}
	url={data[verbindung].url}
	{vorschlag}
	onschliessen={() => (verbindung_offen = false)}
	gegenseitig={data[verbindung].gegenseitig}
	einseitig={einseitig(verbindung)}
	meldet={data.vink_melden}
	fest={data[verbindung].fest}
	ongeaendert={geaendert}
/>
<Anklopfen bei={klopft_an} onschliessen={() => (klopft_an = null)} onverbunden={geaendert} onvonhand={von_hand} />
<Aktionsblatt offen={welche_offen} nachricht="Welche App?" aktionen={nebenan.map((n) => ({ text: NAMEN[n.app], tun: () => ((welche_offen = false), von_hand(n.app, false)) }))} onabbrechen={() => (welche_offen = false)} />
<SchluesselBlatt offen={schluessel_offen} schluessel={data.schluessel} adresse={data.adresse} interne_adresse={data.interne_adresse} onschliessen={() => (schluessel_offen = false)} ongeaendert={geaendert} />
<PersonenBlatt offen={personen_offen} daten={data} onschliessen={() => (personen_offen = false)} ongeaendert={geaendert} />
<PasswortBlatt offen={passwort_offen} benutzername={benutzer?.benutzername ?? ''} onschliessen={() => (passwort_offen = false)} />

<style>
	/* Was gefunden wurde, taucht nacheinander auf. */
	.fund {
		position: relative;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		--trenner-links: calc(var(--raum-4) + 40px + var(--raum-3));
	}

	/* Bleiben Name und Adresse keine 13em, rückt der Knopf darunter. */
	.fund .zeile {
		/* Die Trennlinie geht über den Knopf hinweg bis zum Rand. */
		position: static;
		--einzug: calc(40px + var(--raum-3));
		flex: 1 1 min(13em, 100%);
		flex-wrap: nowrap;
		min-width: 0;
		width: auto;
		padding-block: var(--raum-2);
	}

	/* Die Adresse steht ganz da, auch ihr Ende, und bricht ohne Trennstrich um: Der sähe aus, als gehörte er dazu. */
	.fund .neben {
		white-space: normal;
		overflow-wrap: anywhere;
		hyphens: none;
	}

	.fund img {
		flex: none;
		border-radius: 23%;
	}

	.verbinden {
		flex: none;
		min-height: var(--treffflaeche-eng);
		margin: var(--raum-2) var(--raum-4) var(--raum-2) auto;
		padding: 7px 16px;
		border: 0;
		border-radius: var(--radius-rund);
		background: var(--akzent-leise);
		color: var(--akzent);
		font: inherit;
		font-size: var(--unterzeile);
		font-weight: 600;
		cursor: pointer;
	}

	@media (prefers-reduced-motion: no-preference) {
		.fund {
			animation: auftauchen 0.5s cubic-bezier(0.32, 0.72, 0, 1) both;
			animation-delay: calc(var(--n) * 0.12s);
		}
	}

	@keyframes auftauchen {
		from {
			opacity: 0;
			transform: translateY(8px);
		}
	}

	.hinweis {
		padding: var(--raum-3) var(--raum-4);
	}
	.hinweis p {
		margin: 0 0 var(--raum-2);
	}
	.hinweis p:last-child {
		margin: 0;
	}

	button.zeile .inhalt {
		display: flex;
		flex-direction: column;
		text-align: left;
	}

	.fehler {
		color: var(--schwere-kritisch);
	}

	.konto {
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		padding: var(--raum-3) var(--raum-4);
	}

	.konto > div {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.konto-name {
		font-size: var(--titel-3);
		font-weight: 600;
	}

	.konto-neben {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
	}
</style>
