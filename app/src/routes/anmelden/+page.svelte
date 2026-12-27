<script lang="ts">
	/**
	 * Anmelden mit Benutzername und Passwort (lokale Konten). Ist OIDC
	 * eingerichtet, steht darunter der Knopf dafür. Gibt es nur OIDC,
	 * kommt niemand hierher: Der Server leitet gleich weiter.
	 */
	import { enhance } from '$app/forms';
	import { eingabe } from '#lib/eingabe';
	import { befristen } from '#lib/frist';
	import { am_netz, keine_verbindung } from '#lib/netz';
	import Anmeldeseite from '#lib/components/Anmeldeseite.svelte';
	import Feld from '#lib/components/Feld.svelte';
	import { pfad } from '#lib/pfad';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	let sendet = $state(false);
</script>

{#if data.nurIngress}
	<Anmeldeseite
		titel="Anmelden"
		text={data.imIngress
			? 'Für dein Home-Assistant-Konto gibt es noch keinen Zugang zu Pleje. Bitte in den App-Einstellungen unter „Konten aus Home Assistant“ alle zulassen oder eine Einladung annehmen.'
			: 'Öffne Pleje über die Seitenleiste von Home Assistant. Direkte Anmeldung mit Passwort oder SSO ist für diese Instanz ausgeschaltet.'}
	/>
{:else}
	<!-- In der Seitenleiste landet hier nur, wessen Konto dort (noch) keinen Zugang hat. -->
	<Anmeldeseite
		titel={data.imIngress ? 'Noch kein Zugang' : 'Anmelden'}
		text={data.imIngress
			? 'Dein Konto aus Home Assistant ist hier nicht freigeschaltet. Das geht in den App-Einstellungen unter „Konten aus Home Assistant“, oder du meldest dich mit einem Konto von Pleje an.'
			: null}
	>
		{#if data.lokal}
			<form
				method="POST"
				use:eingabe
				use:enhance={(e) => {
					sendet = true;
					befristen(e);
					return async ({ result, update }) => {
						sendet = false;
						if (result.type === 'error' && am_netz(result.error)) return keine_verbindung();
						await update({ reset: false });
					};
				}}
			>
				<input type="hidden" name="weiter" value={data.weiter} />
				<Feld
					label="Benutzername"
					name="benutzername"
					wert={form?.name ?? ''}
					autocomplete="username"
					autocapitalize="none"
					autocorrect="off"
					spellcheck="false"
					required
				/>
				<Feld label="Passwort" name="passwort" type="password" autocomplete="current-password" enterkeyhint="go" required />
				{#if form?.fehler}
					<p class="meldung" role="alert">{form.fehler}</p>
				{/if}
				<button type="submit" class="haupt" disabled={sendet}>Anmelden</button>
			</form>
		{/if}
		{#if data.oidc}
			<a class="neben" href={pfad(data.oidc.weg)} data-sveltekit-reload>Mit {data.oidc.name} anmelden</a>
		{/if}
	</Anmeldeseite>
{/if}
