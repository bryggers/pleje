/**
 * Was Pleje über seine App in Home Assistant sagt. Die Einstellungen heißen hier wie in einem deutschen Home Assistant
 * (pleje/translations/de.yaml in pleje-homeassistant). Steht es auf Englisch, hilft der Schlüssel in Klammern.
 */
const DORT = 'in den Einstellungen der App Pleje';
const KONTEN = '„Konten aus Home Assistant“ (ha_ingress_registration)';
const ADRESSE = '„Öffentliche Adresse (ORIGIN, optional)“';
/** Ein leeres Feld blendet Home Assistant aus. */
const VERSTECKT = '„Nicht verwendete optionale Konfigurationsoptionen einblenden“';

/**
 * In der Seitenleiste hat jemand keinen Zugang. Eine Einladung hülfe nicht: Ihr Link führt an die eigene Adresse
 * von Pleje, und hier bliebe es dabei. Wen jemand aus dem Haushalt entfernt hat, den lässt auch „all“ nicht herein.
 */
export function kein_zugang({ entfernt, lokal }: { entfernt: boolean; lokal: boolean }): { titel: string; text: string } {
	const oder = lokal ? ' Oder melde dich mit einem Konto von Pleje an.' : '';
	return entfernt
		? { titel: 'Nicht mehr im Haushalt', text: `Dieses Konto wurde aus Pleje entfernt. Wer noch dabei ist, kann dich unter Einstellungen › Personen zurückholen.${oder}` }
		: { titel: 'Noch kein Zugang', text: `Dein Konto aus Home Assistant ist hier nicht freigeschaltet. Das geht in Home Assistant ${DORT} unter ${KONTEN} mit „all“.${oder}` };
}

/** Wo die Adresse hingehört, unter der jemand gerade nichts ändern kann. */
export const ADRESSE_EINTRAGEN = `Trag sie in Home Assistant ${DORT} unter ${ADRESSE} ein und starte die App neu.`;

/** Unter dieser Adresse lehnt Pleje jedes Formular ab (AdressHinweis.svelte). Ohne `eingestellt` steht in der App noch gar keine. */
export const adresse_eintragen = (hier: string, eingestellt: string | null) =>
	`${
		eingestellt ? `Pleje ist auf ${eingestellt} eingestellt, du hast ${hier} geöffnet. Unter dieser Adresse klappt das Anmelden nicht. Trag ${hier}` : `Unter ${hier} klappt das Anmelden noch nicht. Trag diese Adresse`
	} in Home Assistant ${DORT} unter ${ADRESSE} ein und starte die App neu.${eingestellt ? '' : ` Das Feld erscheint dort erst mit ${VERSTECKT}.`}`;

/** Einstellungen › Personen in der Seitenleiste: Ein Link von dort gälte nur für die eigene Sitzung. */
export const KEIN_LINK = `Hier in Home Assistant lässt sich kein Link teilen. Weitere Personen öffnen Pleje über die Seitenleiste, wenn ${DORT} ${KONTEN} auf „all“ steht. Einladen geht, sobald dort unter ${ADRESSE} eine eigene Adresse steht.`;
