<script lang="ts">
	/**
	 * Steht Pleje unter einer anderen Adresse als der, unter der es
	 * aufgerufen wird (ORIGIN fehlt oder ist falsch), lehnt es jedes
	 * Formular mit 403 ab, schon beim ersten Konto. Der Server schreibt
	 * seine Adresse in <html data-adresse> (hooks.server.ts); weicht der
	 * Browser ab, sagt dieser Hinweis, was fehlt und wohin es gehört: in
	 * die .env oder, bei der App in Home Assistant, in deren
	 * Einstellungen (`data-ha-app`). Steht auf den Seiten vor der
	 * Anmeldung und auf der Fehlerseite, auf der ein abgelehntes Formular
	 * landet. Ohne Abweichung nichts.
	 */
	import { dort_oeffnen } from '#lib/adresse';
	import { adresse_eintragen } from '#lib/ha_app';

	let falsch = $state<{ erwartet: string; hier: string; ha_app?: string } | null>(null);
	$effect(() => {
		const { adresse: erwartet, haApp } = document.documentElement.dataset;
		if (erwartet && !erwartet.startsWith('%') && erwartet !== location.origin) {
			falsch = { erwartet, hier: location.origin, ha_app: haApp };
		}
	});
</script>

{#if falsch}
	<p class="warnung" role="alert">
		{#if falsch.ha_app !== 'leer' && dort_oeffnen(falsch.erwartet, falsch.hier)}
			Pleje ist auf {falsch.erwartet} eingestellt, du hast {falsch.hier} geöffnet. Unter dieser Adresse
			klappt das Anmelden nicht. Öffne stattdessen <a href={falsch.erwartet}>{falsch.erwartet}</a>.
		{:else if falsch.ha_app}
			{adresse_eintragen(falsch.hier, falsch.ha_app === 'leer' ? null : falsch.erwartet)}
		{:else}
			Pleje ist auf {falsch.erwartet} eingestellt, du hast {falsch.hier} geöffnet. Unter dieser Adresse
			klappt das Anmelden nicht. Trag <code>ORIGIN={falsch.hier}</code> in die .env neben der
			docker-compose.yml ein und starte Pleje mit <code>docker compose up -d</code> neu.
		{/if}
	</p>
{/if}

<style>
	.warnung {
		font-size: var(--unterzeile);
		color: var(--schwere-warnung);
		max-width: 26rem;
		overflow-wrap: anywhere;
	}
</style>
