<script lang="ts">
	/**
	 * Anmelden mit Benutzername und Passwort (lokale Konten). Ist OIDC
	 * eingerichtet, steht darunter der Knopf dafür. Gibt es nur OIDC,
	 * kommt niemand hierher: Der Server leitet gleich weiter. In der
	 * Seitenleiste landet hier nur, wessen Konto aus Home Assistant keinen
	 * Zugang hat.
	 */
	import { enhance } from '$app/forms';
	import { eingabe } from '#lib/eingabe';
	import { befristen } from '#lib/frist';
	import { kein_zugang } from '#lib/ha_app';
	import { am_netz, keine_verbindung } from '#lib/netz';
	import Anmeldeseite from '#lib/components/Anmeldeseite.svelte';
	import Feld from '#lib/components/Feld.svelte';
	import { pfad } from '#lib/pfad';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	let sendet = $state(false);
	const zu = $derived(data.imIngress ? kein_zugang(data) : null);
</script>

{#if data.nurIngress}
	<Anmeldeseite
		titel={zu?.titel ?? 'Anmelden'}
		text={zu?.text ?? 'Öffne Pleje über die Seitenleiste von Home Assistant. Direkte Anmeldung mit Passwort oder SSO ist für diese Instanz ausgeschaltet.'}
	/>
{:else}
	<Anmeldeseite titel={zu?.titel ?? 'Anmelden'} text={zu?.text}>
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
					<p class="klein">Vergessen? Jemand anders kann dir unter Einstellungen › Personen einen Link zum neuen Passwort erzeugen. Sonst hilft die <a href="https://github.com/bryggers/pleje/blob/main/docs/installation.md#niemand-kommt-mehr-hinein" target="_blank" rel="noopener noreferrer external">Anleitung</a>.</p>
				{/if}
				<button type="submit" class="haupt" disabled={sendet}>Anmelden</button>
			</form>
		{/if}
		{#if data.oidc}
			<a class="neben" href={pfad(data.oidc.weg)} data-sveltekit-reload>Mit {data.oidc.name} anmelden</a>
		{/if}
	</Anmeldeseite>
{/if}
