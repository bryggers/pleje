/**
 * Vorlagen für den Anfang: Geräte, die es in vielen Haushalten gibt, mit
 * dem, was daran regelmäßig zu tun ist. Nur ein Vorschlag, alles lässt sich
 * danach ändern. Die Abstände sind übliche Werte; steht im Handbuch etwas
 * anderes, gilt das Handbuch.
 */
import type { Einheit } from './faellig';

export type Vorlage = {
	name: string;
	/** Schlüssel aus lib/arten.ts. */
	art: string;
	raum: string;
	aufgaben: VorlageAufgabe[];
};
export type VorlageAufgabe = { titel: string; wichtig?: true; notiz?: string } & (
	| { alle: [number, Einheit] }
	| { monate: number[]; wetter?: 'frost' | 'trocken' | 'frostfrei' }
);

export const VORLAGEN: { gruppe: string; geraete: Vorlage[] }[] = [
	{
		gruppe: 'Küche',
		geraete: [
			{ name: 'Spülmaschine', art: 'spuelmaschine', raum: 'Küche', aufgaben: [{ titel: 'Sieb reinigen', alle: [1, 'monate'] }, { titel: 'Maschinenreiniger', alle: [3, 'monate'] }] },
			{ name: 'Kaffeevollautomat', art: 'kaffee', raum: 'Küche', aufgaben: [{ titel: 'Brühgruppe spülen', alle: [1, 'wochen'] }, { titel: 'Entkalken', alle: [3, 'monate'] }] },
			{ name: 'Dunstabzug', art: 'kueche', raum: 'Küche', aufgaben: [{ titel: 'Fettfilter reinigen', alle: [2, 'monate'] }, { titel: 'Kohlefilter tauschen', alle: [6, 'monate'], notiz: 'Nur bei Umluft.' }] },
			{ name: 'Kühlschrank', art: 'kalt', raum: 'Küche', aufgaben: [{ titel: 'Auswischen und Ablauf prüfen', alle: [3, 'monate'] }] },
			{ name: 'Gefrierschrank', art: 'kalt', raum: 'Küche', aufgaben: [{ titel: 'Abtauen', monate: [1] }] },
			{ name: 'Backofen', art: 'backofen', raum: 'Küche', aufgaben: [{ titel: 'Reinigen', alle: [3, 'monate'] }] },
			{ name: 'Dampfgarer', art: 'dampfgarer', raum: 'Küche', aufgaben: [{ titel: 'Entkalken', alle: [3, 'monate'] }] },
			{ name: 'Wasserkocher', art: 'kueche', raum: 'Küche', aufgaben: [{ titel: 'Entkalken', alle: [2, 'monate'] }] }
		]
	},
	{
		gruppe: 'Bad',
		geraete: [
			{ name: 'Dusche', art: 'dusche', raum: 'Bad', aufgaben: [{ titel: 'Abfluss reinigen', alle: [1, 'monate'] }, { titel: 'Duschkopf entkalken', alle: [3, 'monate'] }] },
			{ name: 'Wasserhähne', art: 'wasserhahn', raum: 'Bad', aufgaben: [{ titel: 'Perlatoren entkalken', alle: [6, 'monate'] }] },
			{ name: 'Badlüfter', art: 'luft', raum: 'Bad', aufgaben: [{ titel: 'Filter reinigen', alle: [3, 'monate'] }] }
		]
	},
	{
		gruppe: 'Wäsche und Putzen',
		geraete: [
			{ name: 'Waschmaschine', art: 'waschmaschine', raum: 'Hauswirtschaft', aufgaben: [{ titel: 'Trommel bei 60 Grad reinigen', alle: [1, 'monate'] }, { titel: 'Flusensieb und Einspülkammer reinigen', alle: [3, 'monate'] }] },
			{ name: 'Trockner', art: 'trockner', raum: 'Hauswirtschaft', aufgaben: [{ titel: 'Flusenfilter gründlich reinigen', alle: [1, 'monate'] }, { titel: 'Wärmetauscher reinigen', alle: [3, 'monate'] }] },
			{ name: 'Staubsauger', art: 'sonstiges', raum: 'Hauswirtschaft', aufgaben: [{ titel: 'Filter reinigen', alle: [3, 'monate'] }] },
			{ name: 'Saugroboter', art: 'saugroboter', raum: 'Hauswirtschaft', aufgaben: [{ titel: 'Bürsten und Sensoren reinigen', alle: [2, 'wochen'] }, { titel: 'Filter tauschen', alle: [3, 'monate'] }] }
		]
	},
	{
		gruppe: 'Sicherheit',
		geraete: [
			{
				name: 'Rauchmelder',
				art: 'rauch',
				raum: 'Überall',
				aufgaben: [
					{ titel: 'Testen', alle: [1, 'jahre'], wichtig: true },
					{ titel: 'Austauschen', alle: [10, 'jahre'], wichtig: true, notiz: 'Unter „Zuletzt gemacht“ das Herstelldatum eintragen, es steht auf dem Gerät.' }
				]
			},
			{ name: 'FI-Schutzschalter', art: 'strom', raum: 'Technik', aufgaben: [{ titel: 'Prüftaste drücken', alle: [6, 'monate'], wichtig: true }] },
			{ name: 'Feuerlöscher', art: 'rauch', raum: 'Technik', aufgaben: [{ titel: 'Prüfen lassen', alle: [2, 'jahre'], wichtig: true }] },
			{ name: 'Verbandskasten', art: 'sonstiges', raum: 'Technik', aufgaben: [{ titel: 'Ablaufdatum prüfen', alle: [1, 'jahre'] }] }
		]
	},
	{
		gruppe: 'Heizung und Technik',
		geraete: [
			{ name: 'Heizung', art: 'warm', raum: 'Technik', aufgaben: [{ titel: 'Warten lassen', monate: [9], wichtig: true }, { titel: 'Wasserdruck prüfen', alle: [3, 'monate'] }, { titel: 'Heizkörper entlüften', monate: [10] }] },
			{ name: 'Wärmepumpe', art: 'warm', raum: 'Technik', aufgaben: [{ titel: 'Warten lassen', alle: [1, 'jahre'], wichtig: true }, { titel: 'Außengerät von Laub befreien', monate: [11] }] },
			{ name: 'Lüftungsanlage', art: 'luft', raum: 'Technik', aufgaben: [{ titel: 'Filter tauschen', alle: [6, 'monate'] }] },
			{ name: 'Klimaanlage', art: 'kalt', raum: 'Technik', aufgaben: [{ titel: 'Filter reinigen', monate: [5, 8] }] },
			{ name: 'Luftreiniger', art: 'luft', raum: 'Wohnzimmer', aufgaben: [{ titel: 'Vorfilter absaugen', alle: [1, 'monate'] }, { titel: 'Filter tauschen', alle: [1, 'jahre'] }] },
			{ name: 'Luftbefeuchter', art: 'luft', raum: 'Wohnzimmer', aufgaben: [{ titel: 'Reinigen und entkalken', alle: [2, 'wochen'] }] },
			{ name: 'Entfeuchter', art: 'luft', raum: 'Keller', aufgaben: [{ titel: 'Filter reinigen', alle: [1, 'monate'] }] },
			{ name: 'Hauswasserfilter', art: 'wasser', raum: 'Technik', aufgaben: [{ titel: 'Rückspülen', alle: [6, 'monate'] }] },
			{ name: 'Enthärtungsanlage', art: 'wasser', raum: 'Technik', aufgaben: [{ titel: 'Salz nachfüllen', alle: [3, 'monate'] }, { titel: 'Warten lassen', alle: [1, 'jahre'] }] },
			{ name: 'USV', art: 'strom', raum: 'Technik', aufgaben: [{ titel: 'Selbsttest', alle: [6, 'monate'] }, { titel: 'Akku tauschen', alle: [4, 'jahre'], notiz: 'Unter „Zuletzt gemacht“ eintragen, seit wann der jetzige drin ist.' }] },
			{ name: 'Computer und Server', art: 'server', raum: 'Technik', aufgaben: [{ titel: 'Updates einspielen', alle: [1, 'monate'] }, { titel: 'Sicherung probeweise zurückspielen', alle: [6, 'monate'], wichtig: true }] },
			{ name: 'Solaranlage', art: 'solar', raum: 'Draußen', aufgaben: [{ titel: 'Module und Halterungen ansehen', monate: [4] }] }
		]
	},
	{
		gruppe: 'Rund ums Haus',
		geraete: [
			{
				name: 'Außenwasserhahn',
				art: 'wasserhahn',
				raum: 'Draußen',
				aufgaben: [
					{ titel: 'Abdrehen und entleeren', monate: [11], wetter: 'frost', wichtig: true },
					{ titel: 'Aufdrehen', monate: [4], wetter: 'frostfrei' }
				]
			},
			{ name: 'Dachrinne', art: 'aussen', raum: 'Draußen', aufgaben: [{ titel: 'Reinigen', monate: [11] }] },
			{ name: 'Fenster', art: 'fenster', raum: 'Überall', aufgaben: [{ titel: 'Dichtungen pflegen', monate: [10] }, { titel: 'Beschläge ölen', monate: [4] }] },
			{ name: 'Rollläden', art: 'rolladen', raum: 'Überall', aufgaben: [{ titel: 'Schienen reinigen', monate: [4] }] },
			{ name: 'Garagentor', art: 'garagentor', raum: 'Garage', aufgaben: [{ titel: 'Schmieren und Sicherheitsabschaltung prüfen', alle: [1, 'jahre'] }] },
			{ name: 'Gartenmöbel', art: 'garten', raum: 'Draußen', aufgaben: [{ titel: 'Ölen', monate: [4], wetter: 'trocken' }] }
		]
	},
	{
		gruppe: 'Haustiere',
		geraete: [
			{ name: 'Katzentoilette', art: 'haustier', raum: 'Bad', aufgaben: [{ titel: 'Auswaschen, Streu wechseln', alle: [1, 'monate'] }] },
			{ name: 'Trinkbrunnen', art: 'trinkbrunnen', raum: 'Küche', aufgaben: [{ titel: 'Reinigen', alle: [1, 'wochen'] }, { titel: 'Filter tauschen', alle: [1, 'monate'] }] }
		]
	},
	{
		gruppe: 'Garten und Fahrzeuge',
		geraete: [
			{ name: 'Rasenmäher', art: 'garten', raum: 'Garage', aufgaben: [{ titel: 'Messer schärfen', monate: [3] }, { titel: 'Reinigen und einwintern', monate: [11] }] },
			{ name: 'Mähroboter', art: 'maeher', raum: 'Draußen', aufgaben: [{ titel: 'Klingen tauschen', monate: [4, 6, 8] }, { titel: 'Einwintern', monate: [11], wetter: 'frost' }] },
			{ name: 'Bewässerung', art: 'bewaesserung', raum: 'Draußen', aufgaben: [{ titel: 'Einwintern', monate: [11], wetter: 'frost', wichtig: true }, { titel: 'In Betrieb nehmen', monate: [4], wetter: 'frostfrei' }] },
			{ name: 'Hecke', art: 'hecke', raum: 'Draußen', aufgaben: [{ titel: 'Kräftig zurückschneiden', monate: [2], notiz: 'In Deutschland nur bis Ende Februar erlaubt.' }, { titel: 'In Form schneiden', monate: [7] }] },
			{ name: 'Auto', art: 'auto', raum: 'Garage', aufgaben: [{ titel: 'Reifen wechseln', monate: [4, 10] }, { titel: 'Hauptuntersuchung', alle: [2, 'jahre'], wichtig: true }, { titel: 'Ölstand und Luftdruck prüfen', alle: [3, 'monate'] }] },
			{ name: 'Fahrräder', art: 'sonstiges', raum: 'Garage', aufgaben: [{ titel: 'Kette ölen, Bremsen und Reifen prüfen', alle: [3, 'monate'] }] }
		]
	}
];

const namen = (v: Vorlage) => v.aufgaben.map((a) => a.titel).join(', ');
/** „Sieb reinigen, Maschinenreiniger“, für die Zeile unter dem Namen. */
export const vorlage_text = namen;
export const vorlage_finden = (name: string) => VORLAGEN.flatMap((g) => g.geraete).find((v) => v.name === name) ?? null;
