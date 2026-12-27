<script lang="ts">
	/**
	 * Ein lokales Konto anlegen: beim Einrichten und mit einer Einladung.
	 * Der Server prüft dasselbe noch einmal (lib/server/konten.ts); hier
	 * steht nur, was beim Tippen hilft.
	 */
	import { enhance } from '$app/forms';
	import { eingabe } from '#lib/eingabe';
	import { befristen } from '#lib/frist';
	import { am_netz, keine_verbindung } from '#lib/netz';
	import Feld from './Feld.svelte';

	let {
		form,
		aktion = 'Konto anlegen'
	}: {
		form: { anzeigename?: string; benutzername?: string; fehler?: string; feld?: string | null } | null | undefined;
		aktion?: string;
	} = $props();

	let sendet = $state(false);
	const fehler_bei = (feld: string) => (form?.feld === feld ? form.fehler : null);
</script>

<form
	method="POST"
	use:eingabe
	use:enhance={(e) => {
		sendet = true;
		befristen(e);
		return async ({ result, update }) => {
			sendet = false;
			if (result.type === 'error' && am_netz(result.error)) return keine_verbindung('das Konto', 'ist noch nicht angelegt');
			await update({ reset: false });
		};
	}}
>
	<Feld
		label="Name"
		name="anzeigename"
		wert={form?.anzeigename ?? ''}
		autocomplete="name"
		autocapitalize="words"
		placeholder="Anna"
		fehler={fehler_bei('anzeigename')}
		required
	/>
	<Feld
		label="Benutzername"
		name="benutzername"
		wert={form?.benutzername ?? ''}
		autocomplete="username"
		autocapitalize="none"
		autocorrect="off"
		spellcheck="false"
		placeholder="anna"
		fehler={fehler_bei('benutzername')}
		required
	/>
	<Feld
		label="Passwort"
		name="passwort"
		type="password"
		autocomplete="new-password"
		minlength={10}
		hinweis="Mindestens 10&nbsp;Zeichen."
		fehler={fehler_bei('passwort')}
		required
	/>
	{#if form?.fehler && !form.feld}
		<p class="meldung" role="alert">{form.fehler}</p>
	{/if}
	<button type="submit" class="haupt" disabled={sendet}>{aktion}</button>
</form>
