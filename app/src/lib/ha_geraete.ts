/**
 * Was von den Geräten aus Home Assistant Pflege braucht, und welche Aufgaben
 * daraus werden. Rein, getestet (tests/ha_geraete.test.ts).
 *
 * Zwei Fragen je Gerät:
 *
 * 1. **Was ist es?** Am sichersten sagt es eine Entity (`vacuum.`, ein Tor als
 *    `cover`), dann die Integration, dann der Name. Dem Namen allein glaubt
 *    Pleje nur an einer Steckdose oder einem Messgerät, und nur, wenn sonst
 *    nichts darin steht: „Steckdose Waschmaschine“ ist eine Waschmaschine,
 *    „Licht Dunstabzug“ eine Lampe. Dazu kommen die Aufgaben aus der Vorlage
 *    (lib/vorlagen.ts).
 * 2. **Was sagt es selbst?** Viele Geräte führen Buch: „Restzeit für
 *    Hauptbürste 187 h“, „Filterverbrauch 62 %“, „Salz fast leer“. Daraus wird
 *    eine Aufgabe, die nach diesem Wert dran ist, und die gleiche aus der
 *    Vorlage entfällt.
 *
 * Lieber eins zu wenig als Unsinn: Was Pleje nicht versteht, schlägt es nicht
 * vor. Über die Suche lässt sich trotzdem jedes Gerät übernehmen.
 */
import { die_ersten } from './aufzaehlen';
import { MELDUNG, tage_bis, wert_text } from './faellig';
import { vorlage_finden, type VorlageAufgabe } from './vorlagen';

export type HaEntity = {
	entity: string;
	/** Der eine Eintrag im Register, zu dem sie gehört. Dasselbe Gerät hat je Integration einen. */
	eintrag: string;
	/** Integration, etwa `roborock`. */
	quelle: string;
	/** Schlüssel der Übersetzung, in jeder Sprache gleich: `main_brush_time_left`. */
	schluessel: string | null;
	name: string;
	stand: string;
	einheit: string | null;
	/** `device_class`. */
	klasse: string | null;
	versteckt: boolean;
	/** Seit wann Home Assistant diesen Stand meldet. */
	seit: string;
	/** climate: `heat`, `cool`, `dry` … */
	betriebsarten?: string[];
	/** ZHA nennt am Batteriesensor, was darin steckt. */
	zelle?: { typ: string; anzahl: number | null };
};

export type HaGeraet = {
	id: string;
	/** Alle Kennungen, wenn mehrere Integrationen dasselbe Gerät führen. */
	ids: string[];
	name: string;
	/** Jemand hat es in Home Assistant selbst so genannt. */
	benannt: boolean;
	hersteller: string | null;
	modell: string | null;
	raum: string | null;
	/** Gehört zu einem anderen Gerät derselben Integration: ein Raum der Heizung, der Bewegungsmelder am Klimagerät. */
	unter: boolean;
	entities: HaEntity[];
};

/** Nach einem Wert, den das Gerät selbst führt. */
export type WertAufgabe = {
	titel: string;
	entity: string;
	richtung: 'ab' | 'auf';
	schwelle: number;
	vorwarnung: number | null;
	einheit: string;
	/** Was es gerade meldet, `null`, wenn es schweigt. */
	jetzt: number | null;
};
export type KalenderAufgabe = { titel: string; kalender: string; vorlauf: number };
export type VorschlagAufgabe = VorlageAufgabe | WertAufgabe | KalenderAufgabe;

export type Vorschlag = {
	/** `device_id` in Home Assistant, `art:…` für mehrere zusammen, `calendar.…` für einen Kalender. */
	id: string;
	/** Weitere Kennungen desselben Geräts: Daran erkennt Pleje, dass es schon da ist. */
	auch: string[];
	name: string;
	/** Die Vorlage dazu, „Saugroboter“, wenn Pleje weiß, was es ist. */
	sorte: string | null;
	/** Schlüssel aus lib/arten.ts. */
	art: string;
	/** Raum aus Home Assistant, sonst der übliche. */
	raum: string;
	aufgaben: VorschlagAufgabe[];
	/** Steht später am Gerät: bei mehreren, welche es sind. */
	notiz: string | null;
};

/** „Restzeit_Hauptbürste“ → „restzeit hauptburste“, „BeverageCountdownDescaling“ → „beverage countdown descaling“. */
export const glatt = (t: string) =>
	t
		.replace(/(\p{Ll}|\d)(\p{Lu}\p{Ll})/gu, '$1 $2')
		.replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
		.toLocaleLowerCase('de')
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/ß/g, 'ss')
		.replace(/[^a-z0-9%]+/g, ' ')
		.trim();

/* --- Was ist es? ----------------------------------------------------------- */

type Sorte = {
	/** Name in lib/vorlagen.ts; ohne Vorlage gibt es nur, was das Gerät selbst sagt. */
	vorlage: string;
	/** Nur ohne Vorlage: Symbol und üblicher Raum. */
	art?: string;
	raum?: string;
	/** So heißt es, wenn der Name es sagt (glatt geschrieben). */
	worte?: RegExp;
	/** Integrationen, die nur solche Geräte kennen. */
	quellen?: RegExp;
	/** Dieselben Integrationen führen noch anderes, etwa die Wallbox zum Auto: Das hier muss das Gerät haben. */
	nur?: (g: HaGeraet) => boolean;
	/** Strenger, wenn allein der Name es sagt. */
	name?: RegExp;
	/** Sagt es allein der Name, spricht das dagegen. */
	ausser?: (g: HaGeraet) => boolean;
	/** Eine Entity, die es beweist. */
	beweis?: (e: HaEntity, g: HaGeraet) => boolean;
	/** Davon hat man viele, und man geht einmal herum: ein Eintrag für alle. */
	gemeinsam?: { eins: string; viele: string; /** In der Notiz steht, welche es sind. */ namen?: true };
	/** Dem Namen auch an einem Temperaturfühler glauben. */
	kalt?: true;
	/** Dem Namen an einer Steckdose nicht glauben. */
	nie_steckdose?: true;
};

const bereich = (e: HaEntity) => e.entity.slice(0, e.entity.indexOf('.'));
const worte_von = (e: HaEntity) => glatt(`${e.schluessel ?? ''} ${e.name}`);
const tor = (klassen: string[]) => (e: HaEntity) => bereich(e) === 'cover' && klassen.includes(e.klasse ?? '');

const RAUCHMELDER: Sorte = {
	vorlage: 'Rauchmelder',
	// Eine Kamera hört nur, dass ein anderer piept.
	beweis: (e, g) => bereich(e) === 'binary_sensor' && (e.klasse === 'smoke' || e.klasse === 'carbon_monoxide' || (e.klasse === 'safety' && /\b(carbon monoxide|kohlenmonoxid)\b/.test(worte_von(e)))) && !g.entities.some((x) => bereich(x) === 'camera'),
	gemeinsam: { eins: 'Rauchmelder', viele: 'Rauchmelder', namen: true }
};

/** Genaueres zuerst: Ein Waschtrockner ist eine Waschmaschine, ein Luftentfeuchter kein Luftbefeuchter. */
const SORTEN: Sorte[] = [
	// Der Litter-Robot meldet sich als Staubsauger, sein Futterautomat und die Katzen nicht.
	{ vorlage: 'Katzentoilette', worte: /\b(katzen(klo|toilette)|litter ?(box|robot))\b/, beweis: (e) => (e.quelle === 'litterrobot' && bereich(e) === 'vacuum') || (bereich(e) === 'sensor' && /\b(litter (level|weight)|streu ?(stand|fullstand|menge))\b/.test(worte_von(e))) },
	{ vorlage: 'Mähroboter', worte: /\b(mahroboter|rasenroboter|rasenmahroboter|automower|landroid|robot(ic)? (lawn ?)?mower)\b/, beweis: (e) => bereich(e) === 'lawn_mower' },
	{ vorlage: 'Saugroboter', worte: /\b(saugroboter|staubsaugerroboter|wischroboter|saug und wischroboter|robot (vacuum|cleaner)|robovac|roomba)\b/, beweis: (e) => bereich(e) === 'vacuum' || (bereich(e) === 'sensor' && /\b(side|main|rolling) ?brush\b|\b(seiten|haupt)burste\b/.test(worte_von(e))) },
	{ vorlage: 'Staubsauger', worte: /\b(staubsauger|akkusauger|handstaubsauger|stick (vacuum|cleaner)|vacuum cleaner)\b/, beweis: (e) => /^stick_cleaner/.test(e.schluessel ?? '') },
	{ vorlage: 'Spülmaschine', worte: /\b(geschirr)?spul(maschine|er)\b|\bgeschirrspulmaschine\b|\bdish ?washer\b/ },
	{ vorlage: 'Waschmaschine', worte: /\bwasch(maschine|trockner)\b|\bwashing machine\b|\b(clothes )?washer\b|\bwasher dryer\b/ },
	{ vorlage: 'Trockner', worte: /\b(wasche)?trockner\b|\b(tumble |clothes )?dryer\b/ },
	{ vorlage: 'Kaffeevollautomat', worte: /\b(kaffee(maschine|vollautomat|automat|system)|vollautomat|espressomaschine|coffee ?(machine|maker|system)|espresso machine)\b/, quellen: /^(lamarzocco|jura\w*|delonghi\w*)$/ },
	{ vorlage: 'Dunstabzug', worte: /\b(dunstabzug(shaube)?|dunstabzugs?haube|dunsthaube|abzugshaube|((cooker|range|extractor|kitchen) )?hood)\b/ },
	{ vorlage: 'Gefrierschrank', worte: /\b(gefrierschrank|gefriertruhe|tiefkuhl(schrank|truhe|er)?|freezer)\b/, kalt: true },
	{ vorlage: 'Kühlschrank', worte: /\b(kuhlschrank|kuhl(-| )?(und )?gefrier\w*|fridge|refrigerator)\b/, kalt: true },
	{ vorlage: 'Backofen', worte: /\b(backofen|dampfbackofen|oven)\b/ },
	{ vorlage: 'Dampfgarer', worte: /\b(dampfgarer|steamer|steam cooker)\b/ },
	{ vorlage: 'Wasserkocher', worte: /\b(wasserkocher|kettle)\b/ },
	{ vorlage: 'Entfeuchter', worte: /\b(luft)?entfeuchter\b|\bdehumidifier\b/ },
	{ vorlage: 'Luftbefeuchter', worte: /\bluft(be|)feuchter\b|\bluftwascher\b|\bhumidifier\b/ },
	{ vorlage: 'Luftreiniger', worte: /\b(luftreiniger|luftfilter|air ?purifier|purifier|starkvind)\b|^pure$/ },
	// „Brunnen“ allein ist die Pumpe im Garten.
	{ vorlage: 'Trinkbrunnen', worte: /\b((katzen|haustier|hunde)(trink)?brunnen|trinkbrunnen|(water|pet|drinking) fountain|eversweet)\b/ },
	{ vorlage: 'Enthärtungsanlage', worte: /\b(enthartung(sanlage)?|wasserenthart\w*|weichwasser(anlage)?|water softener|softliq\w*|aquahome)\b/, quellen: /^(aquacell|gruenbeck_cloud|bwt_perla|judo\w*|iqua_softener|ecowater\w*)$/, // In ppm oder g/L ist es das Salz im Pool.
		beweis: (e) => !HAUSGERAETE.test(e.quelle) && !/ppm|\/l/i.test(e.einheit ?? '') && /\b(salzvorrat|salt (level|left|remaining|low)|salz niedrig)\b/.test(worte_von(e)) },
	// „Lüftung Bad“ ist der Badlüfter am Relais.
	{ vorlage: 'Lüftungsanlage', worte: /\b((wohnraum|zentral\w* )?luftung(sanlage|sgerat)?|comfoair\w*|vi(to)? ?(air|vent)\w*|ventilation unit|heat recovery( unit)?)\b/, name: /\b(luftungs(anlage|gerat)|(wohnraum|zentral\w* )luftung|kwl|comfoair\w*|vitovent\w*|ventilation unit|heat recovery( unit)?)\b/, quellen: /^(vallox|comfoconnect|flexit(_bacnet)?|systemair\w*|helios\w*|easycontrols\w*|aerosmart|zehnder\w*)$/ },
	{ vorlage: 'Wärmepumpe', worte: /\b(\w*warmepumpe|heat pump|arotherm\w*|vitocal\w*)\b/, quellen: /^(nibe_heatpump|luxtronik2?|heishamon)$/ },
	// Eine Steckdose „Heizung“ ist ein Heizlüfter, „Heizung Bad“ ein Thermostat und der „Boiler“ im Bad ein Warmwasserspeicher.
	{ vorlage: 'Heizung', ausser: (g) => g.entities.some((e) => bereich(e) === 'climate' || bereich(e) === 'water_heater') && !/\b((heiz|gas|ol|pellet)?kessel|(gas)?(therme|brennwert\w*)|(gas|ol|pellet)?heizungsanlage|(gas|ol|pellet|oil) ?(heizung|boiler))\b/.test(ohne_raum(glatt(g.name), g.raum)), worte: /\b((gas|ol|pellet)?heizung(sanlage)?|(heiz)?kessel|gastherme|(gas)?brennwert(therme|gerat|kessel)?|vitodens\w*|(gas|oil|pellet) boiler|boiler|furnace)\b/, quellen: /^(vicare|bsblan|wolflink|guntamatic|ems_esp)$/, nie_steckdose: true },
	{
		vorlage: 'Klimaanlage',
		worte: /\b(klima(anlage|gerat)|split ?klima\w*|air ?con(ditioner|ditioning)?)\b/,
		quellen: /^(daikin|melcloud|sensibo|gree|coolmaster|fujitsu_fglair)$/,
		// Ein Thermostat kann auch „kühlen“, wenn die Wärmepumpe es kann. „dry“ kann nur ein Klimagerät.
		beweis: (e) => bereich(e) === 'climate' && (e.betriebsarten?.includes('dry') ?? false)
	},
	{ vorlage: 'Solaranlage', worte: /\b(solaranlage|pv( |-)?anlage|photovoltaik\w*|wechselrichter|balkonkraftwerk|solar inverter|pv inverter)\b/, quellen: /^(fronius|solaredge(_local)?|sma|enphase_envoy|goodwe|kostal_plenticore|solax|growatt_server|huawei_solar|sungrow\w*|hoymiles_wifi|solarlog|sofar)$/, gemeinsam: { eins: 'Solaranlage', viele: 'Solaranlage' } },
	{ vorlage: 'Garagentor', worte: /\b(garagentor(offner)?|garage door( opener)?)\b/, beweis: tor(['garage', 'gate']) },
	{ vorlage: 'Rollläden', beweis: tor(['shutter']), gemeinsam: { eins: 'Rollladen', viele: 'Rollläden', namen: true } },
	RAUCHMELDER,
	{ vorlage: 'Bewässerung', worte: /\b((garten|rasen)?bewasserung(sanlage|scomputer)?|beregnung(sanlage)?|irrigation|sprinkler(s| system)?)\b/, quellen: /^(opensprinkler|hydrawise|rainbird|rachio|bhyve|netro_watering)$/, gemeinsam: { eins: 'Bewässerung', viele: 'Bewässerung' } },
	{
		vorlage: 'Auto',
		quellen: /^(tesla_fleet|teslemetry|tessie|bmw_connected_drive|bmw_cardata|volkswagencarnet|volkswagen_we_connect_id|myskoda|audiconnect|mbapi2020|renault|volvo|polestar_api|kia_uvo|toyota|subaru|mazda|fordpass|stellantis_vehicles)$/,
		nur: (g) => !g.entities.some((e) => /^(tesla_fleet|teslemetry|tessie)$/.test(e.quelle)) || g.entities.some((e) => bereich(e) === 'lock' || bereich(e) === 'device_tracker' || e.klasse === 'door' || e.klasse === 'lock' || /\b(odometer|mileage|kilometerstand)\b/.test(worte_von(e))),
		// Ein Kilometerstand und Türen: So sagt es auch eine Integration, die Pleje nicht kennt. Ein Roller hat keine Türen.
		beweis: (e, g) => e.einheit === 'km' && /\b(odometer|mileage|kilometerstand)\b/.test(worte_von(e)) && g.entities.some((x) => bereich(x) === 'lock' || x.klasse === 'door' || x.klasse === 'lock')
	},
	{ vorlage: 'Computer und Server', quellen: /^(synology_dsm|qnap|truenas|unraid)$/, gemeinsam: { eins: 'Computer und Server', viele: 'Computer und Server' } },
	{ vorlage: 'USV', worte: /\b(usv|ups)\b/, quellen: /^(nut|apcupsd)$/ },
	{ vorlage: 'Drucker', art: 'drucker', raum: 'Büro', worte: /\b(drucker|printer)\b/, quellen: /^(brother|ipp|syncthru|epson_workforce|hp_printer|canon\w*|kyocera\w*)$/ }
];

/** Zusatz zu einem Gerät, das eine andere Integration führt: Von sich aus sagt sie nicht, was es ist. */
const HELFER = /^(powercalc|battery_notes|ha_washdata|switch_as_x|template|group|utility_meter|statistics|derivative|integration|min_max|threshold|trend|history_stats|filter|unifi|fritz|nmap_tracker|ping|asuswrt|keenetic\w*|tplink_omada|device_tools|spook|mold_indicator|generic_\w+)$/;
/** Integrationen für Haushaltsgeräte: Hier genügt das Wort irgendwo in Name oder Modell. */
const HAUSGERAETE = /^(home_connect(_alt)?|miele|lg_thinq|smartthinq_sensors|electrolux(_status)?|aeg\w*|hon|haier_hon|midea(_ac_lan)?|whirlpool|bauknecht\w*|candy|vesync|philips_airpurifier\w*|philips_ap|dyson_local|hass_dyson|dyson|(ha_)?blueair|coway|petkit|petlibro|mypyllant|myuplink|connectlife|gorenje|homewhiz)$/;
/** Dasselbe, aber hier gibt es auch Steckdosen, die jemand nach dem Gerät darin genannt hat. */
const GEMISCHT = /^(smartthings|tuya|localtuya|tuya_local|switchbot(_cloud)?|matter|xiaomi_miio|xiaomi_home|xiaomi_miot)$/;

/** Wörter an einer Steckdose, die nichts darüber sagen, was darin steckt. */
const FUELLWORT = /\b(steckdosen?|zwischenstecker|stecker|schalter|smart|plug|outlet|socket|switch|strom(messung|verbrauch|zahler)?|messung|messer|verbrauch|leistung|energie|energy|power|meter|monitor(ing)?|status|an der|am|an|in der|im|in|der|die|das|und|the|for|shelly|tasmota|sonoff|tapo|ems|esp|fritz( ?dect)?|hue|ikea|\d+)\b/g;
/** Und an einem Fühler im Kühlschrank. */
const FUEHLERWORT = /\b(temperatur(fuhler|sensor)?|temperature|thermometer|fuhler|sensor|luftfeuchte|feuchte|humidity|tur|door|kontakt)\b/g;
/** Stockwerke, die viele vor den Namen schreiben. */
const STOCKWERK = /\b(eg|og|ug|dg|kg|erdgeschoss|obergeschoss|untergeschoss|dachgeschoss|keller|dachboden|oben|unten|upstairs|downstairs|basement|attic)\b/g;

const ohne_raum = (name: string, raum: string | null) => (raum ? ` ${name} `.replace(` ${glatt(raum)} `, ' ') : name);

const STROM = ['power', 'energy', 'current'];
/** Eine Steckdose hat eine Handvoll Angaben. Was viel mehr sagt, ist das Gerät selbst. */
const STECKDOSE_HOECHSTENS = 25;
/** Schaltet oder misst nur Strom, hat also selbst nichts zu pflegen. */
const ist_steckdose = (g: HaGeraet) => {
	const eigene = g.entities.filter((e) => !HELFER.test(e.quelle));
	return (
		eigene.length <= STECKDOSE_HOECHSTENS &&
		!eigene.some((e) => HAUSGERAETE.test(e.quelle) || ['light', 'cover', 'climate', 'lock', 'camera', 'media_player', 'fan', 'humidifier', 'water_heater', 'siren', 'event', 'alarm_control_panel'].includes(bereich(e))) &&
		g.entities.some((e) => bereich(e) === 'switch' || (bereich(e) === 'sensor' && STROM.includes(e.klasse ?? '')))
	);
};
/** Misst nur, vor allem die Temperatur. */
const ist_fuehler = (g: HaGeraet) => g.entities.some((e) => e.klasse === 'temperature') && g.entities.every((e) => ['sensor', 'binary_sensor', 'update', 'number', 'select', 'button'].includes(bereich(e)));

/** Was eine Integration für Heizung oder Klima alles führt. Hier geht vor, wie es heißt: „Lüftung“ an ViCare ist keine Heizung. */
const HAUSTECHNIK = ['Entfeuchter', 'Enthärtungsanlage', 'Heizung', 'Klimaanlage', 'Luftbefeuchter', 'Luftreiniger', 'Lüftungsanlage', 'Wärmepumpe'];

/** Eine Lampe, ein Melder oder ein Fühler, der nur nach dem Gerät daneben heißt: „Wassermelder Spülmaschine“. */
const nur_daneben = (g: HaGeraet) =>
	g.entities.every(
		(e) =>
			['light', 'binary_sensor', 'event', 'update', 'scene', 'select', 'number', 'button'].includes(bereich(e)) ||
			['battery', 'temperature', 'humidity', 'moisture', 'illuminance', 'signal_strength', 'voltage'].includes(e.klasse ?? '') ||
			/^(battery_(state|quantity|replacement_description)|light_level|[xyz]_coordinate)$/.test(e.schluessel ?? '')
	);
/** Dasselbe sagt oft schon der Name, außer es lüftet, heizt oder saugt: Die „Dunstabzugshaube mit Licht“ ist keine Lampe. */
const tut_etwas = (g: HaGeraet) => g.entities.some((e) => ['climate', 'fan', 'humidifier', 'vacuum', 'water_heater'].includes(bereich(e)));
const DANEBEN = /\w*(melder|sensor|kontakt|fuhler|taster|thermometer|lampe|licht|leuchte)\b|\b(detector|contact|button|remote|fernbedienung|light|lamp|leak|motion|vibration)\b/;

type Erkannt = { sorte: Sorte; /** Das Gerät selbst, nicht nur seine Steckdose. */ echt: boolean };

function erkennen(g: HaGeraet): Erkannt | null {
	const bewiesen = SORTEN.find((s) => !s.gemeinsam && s.beweis && g.entities.some((e) => s.beweis!(e, g)));
	if (bewiesen) return { sorte: bewiesen, echt: true };
	// Der Rauchmelder über dem Drucker heißt „Rauchmelder Drucker“.
	if (g.entities.some((e) => RAUCHMELDER.beweis!(e, g))) return null;
	const quellen = [...new Set(g.entities.map((e) => e.quelle))].filter((q) => !HELFER.test(q));
	const [name, modell] = [glatt(g.name), glatt(g.modell ?? '')];
	const [dose, fuehler] = [ist_steckdose(g), ist_fuehler(g)];
	const mit_wort = (t: string) => SORTEN.find((s) => !s.gemeinsam && s.worte?.test(t));

	// Bei manchen Integrationen sagt erst das Modell, was es ist: Viessmann hat Heizungen, Lüftungen und Enthärter.
	const nach_quelle = SORTEN.find((s) => !s.gemeinsam && s.quellen && quellen.some((q) => s.quellen!.test(q)));
	if (nach_quelle) {
		if (g.unter || nach_quelle.nur?.(g) === false) return null;
		const technik = HAUSTECHNIK.includes(nach_quelle.vorlage);
		const genauer = [mit_wort(modell), technik ? mit_wort(name) : undefined].find((s) => s && (!technik || HAUSTECHNIK.includes(s.vorlage)));
		// MELCloud führt Klimageräte und Wärmepumpen, nur die zweiten machen Warmwasser.
		const warmwasser = nach_quelle.vorlage === 'Klimaanlage' && g.entities.some((e) => bereich(e) === 'water_heater') ? SORTEN.find((s) => s.vorlage === 'Wärmepumpe') : undefined;
		return { sorte: genauer ?? warmwasser ?? nach_quelle, echt: true };
	}
	if (!dose && !nur_daneben(g) && quellen.some((q) => HAUSGERAETE.test(q) || (GEMISCHT.test(q) && (tut_etwas(g) || !DANEBEN.test(name))))) {
		const s = mit_wort(name) ?? mit_wort(modell);
		if (s && !(s.ausser?.(g) && !quellen.some((q) => HAUSGERAETE.test(q)))) return { sorte: s, echt: true };
	}

	// Sonst heißt es, wie jemand wollte. Es darf nichts weiter dastehen, sonst ist es vielleicht nur die Lampe daran.
	if (g.entities.every((e) => ['light', 'binary_sensor', 'event', 'update', 'scene', 'select', 'number', 'button'].includes(bereich(e)) || e.klasse === 'battery')) return null;
	const marke = new Set(glatt(g.hersteller ?? '').split(' '));
	const kern = ohne_raum(name, g.raum).replace(STOCKWERK, ' ');
	for (const s of SORTEN) {
		if (!s.worte || s.gemeinsam || (dose && s.nie_steckdose) || (fuehler && !dose && !s.kalt) || s.ausser?.(g)) continue;
		if (!dose && !fuehler && s.worte.test(modell)) return { sorte: s, echt: true };
		const rest = kern.replace(s.name ?? s.worte, ' ');
		if (rest === kern) continue;
		const uebrig = (s.kalt ? rest.replace(FUEHLERWORT, ' ') : rest).replace(FUELLWORT, ' ').split(' ').filter((w) => w && !marke.has(w));
		if (!uebrig.length) return { sorte: s, echt: !dose && !fuehler };
	}
	return null;
}

/* --- Was sagt es selbst? ---------------------------------------------------- */

type Teil = {
	muster: RegExp;
	titel: string;
	/** Diese Aufgabe aus der Vorlage entfällt dann. */
	statt?: string;
	/** Nur bei diesen Sorten. */
	nur?: string[];
	/** Prozent heißt hier „so voll ist es“, auch ohne „verbleibend“. */
	fuellstand?: true;
	/** Prozent heißt hier „so voll ist der Müll“. */
	voll?: true;
	/** Nennt das Gerät nur die Stunden seit dem letzten Mal: So viele sind üblich. */
	stunden?: number;
};

const SAUGER = ['Saugroboter', 'Staubsauger'];

/** Genaueres zuerst: „Seitenbürste“ vor „Bürste“, „Wasserfilter“ vor „Filter“. */
const TEILE: Teil[] = [
	{ muster: /\b(side|edge) ?brush|seitenburste|kantenburste/, titel: 'Seitenbürste tauschen', nur: SAUGER, stunden: 200 },
	{ muster: /\b(cleaning|maintenance) brush|burstenwartung|reinigungsburste/, titel: 'Bürste der Station reinigen', nur: SAUGER },
	{ muster: /\b(main|rolling|roll|roller|primary) ?brush|hauptburste|rollburste|\broller left|\brolle links/, titel: 'Hauptbürste tauschen', nur: SAUGER, stunden: 300 },
	{ muster: /\bsensors? ?(dirty|time|left|life|remaining|used)|sensorzeit|sensorreinigung|sensoren|unit care|pflegeeinheit/, titel: 'Bürsten und Sensoren reinigen', nur: ['Saugroboter'], stunden: 30 },
	{ muster: /\b(mop(ping)?|duster cloth|cleaning pad)\b|\b(mopp|wischtuch|wischtucher|wischpad|staubtuch|rundwischer)/, titel: 'Wischtücher tauschen', nur: ['Saugroboter'] },
	{ muster: /\bstrainer|schmutzfanger/, titel: 'Sieb der Station reinigen', nur: ['Saugroboter'] },
	{ muster: /\bsilver ion|silberionen/, titel: 'Silberionen-Einsatz tauschen', nur: ['Saugroboter'] },
	{ muster: /\b(dust ?bag|staubbeutel)/, titel: 'Staubbeutel wechseln', nur: SAUGER },
	{ muster: /\bdetergent|clean(ing)? (solution|fluid)|reinigungs(mittel|losung|flussigkeit)/, titel: 'Reinigungsmittel nachfüllen', nur: ['Saugroboter'], fuellstand: true },
	{ muster: /\b(blades?|klingen?|schneidklinge|messer|schneidmesser)\b/, titel: 'Klingen tauschen', nur: ['Mähroboter'] },
	{ muster: /\bi ?dos\b|twin ?dos|\bdetergent|waschmittel/, titel: 'Waschmittel nachfüllen', nur: ['Waschmaschine'], fuellstand: true },
	{ muster: /\bsoftener|weichspuler/, titel: 'Weichspüler nachfüllen', nur: ['Waschmaschine'], fuellstand: true },
	{ muster: /\b(hood|grease|fett) ?filter|fettfilter/, titel: 'Fettfilter reinigen' },
	{ muster: /\bwater ?filter|wasserfilter/, titel: 'Wasserfilter tauschen' },
	{ muster: /\bfresh air filter|frischluftfilter/, titel: 'Frischluftfilter tauschen' },
	{ muster: /\bpre ?filter|vorfilter/, titel: 'Vorfilter reinigen', statt: 'Vorfilter absaugen' },
	{ muster: /\bcoarse dust filter|grobstaubfilter/, titel: 'Grobstaubfilter tauschen', statt: 'Filter tauschen' },
	{ muster: /\bfine dust filter|feinstaubfilter/, titel: 'Feinstaubfilter tauschen', statt: 'Filter tauschen' },
	{ muster: /\b(activated )?carbon filter|(aktiv)?kohlefilter|charcoal filter/, titel: 'Aktivkohlefilter tauschen', statt: 'Kohlefilter tauschen' },
	{ muster: /\bhepa/, titel: 'HEPA-Filter tauschen', statt: 'Filter tauschen' },
	{ muster: /filter/, titel: 'Sieb reinigen', nur: ['Spülmaschine'] },
	{ muster: /filter/, titel: 'Flusensieb und Einspülkammer reinigen', nur: ['Waschmaschine'] },
	{ muster: /filter/, titel: 'Flusenfilter gründlich reinigen', nur: ['Trockner'] },
	{ muster: /filter/, titel: 'Fettfilter reinigen', nur: ['Dunstabzug'] },
	{ muster: /filter/, titel: 'Filter reinigen', nur: ['Klimaanlage', 'Entfeuchter', 'Staubsauger'] },
	{ muster: /filter/, titel: 'Filter tauschen', nur: ['Saugroboter'], stunden: 150 },
	{ muster: /filter/, titel: 'Filter tauschen', nur: ['Trinkbrunnen'], stunden: 720 },
	{ muster: /\bpump|pumpe\b/, titel: 'Pumpe reinigen', nur: ['Trinkbrunnen'], stunden: 720 },
	{ muster: /filter/, titel: 'Filter tauschen' },
	{ muster: /\b(salt|salz)|regenerationsmittel|regenerant/, titel: 'Salz nachfüllen', nur: ['Spülmaschine', 'Enthärtungsanlage'], fuellstand: true },
	{ muster: /\brinse ?(aid|refill)|klarspuler/, titel: 'Klarspüler nachfüllen', nur: ['Spülmaschine'], fuellstand: true },
	{ muster: /\bpower ?disk/, titel: 'PowerDisk tauschen', nur: ['Spülmaschine'], fuellstand: true },
	{ muster: /\bmachine (care|clean)|maschinenpflege|maschinenreinig/, titel: 'Maschinenreiniger', nur: ['Spülmaschine'] },
	{ muster: /\bdescal|entkalk|calc ?n ?clean|limescale/, titel: 'Entkalken' },
	{ muster: /\b(milk|cappu|milch)\w* ?(system|rinse|clean|spulung|reinigung)|milchsystem/, titel: 'Milchsystem reinigen', nur: ['Kaffeevollautomat'] },
	{ muster: /\b(should be cleaned|cleaning (need|due|alert|overdue)|countdown cleaning|reinigungsbedarf|reinigung (fallig|empfohlen|uberfallig)|geratereinigung)/, titel: 'Reinigungsprogramm', nur: ['Kaffeevollautomat'] },
	{ muster: /\b(drum|trommel)\b/, titel: 'Trommel tauschen', nur: ['Drucker'], fuellstand: true },
	{ muster: /\bcapture box|auffangbehalter|waste (ink|toner)|resttoner/, titel: 'Auffangbehälter tauschen', nur: ['Drucker'], fuellstand: true },
	{ muster: /\b(toner|tonerstand|inks?|tinte|tintenstand|cartridge|patrone|kartusche|black|schwarz|cyan|magenta|yellow|gelb|tri ?color|dreifarb)\b/, titel: 'Patrone tauschen', nur: ['Drucker'], fuellstand: true },
	{ muster: /\b(cartridge|kartusche)\b/, titel: 'Kartusche tauschen', fuellstand: true },
	{ muster: /\b(wartung|maintenance|service)\b/, titel: 'Warten lassen', nur: ['Enthärtungsanlage', 'Heizung', 'Wärmepumpe', 'Lüftungsanlage'] },
	{ muster: /\b(oil|ol) ?(inspection|service|change|wechsel)|olwechsel/, titel: 'Ölwechsel', nur: ['Auto'] },
	{ muster: /\b(service|inspection|inspektion|wartung|maintenance)\b/, titel: 'Inspektion', nur: ['Auto'] },
	{ muster: /\bwaste ?(drawer|bin)|abfall(schublade|behalter)/, titel: 'Abfallschublade leeren', nur: ['Katzentoilette'], voll: true },
	{ muster: /\bbag\b|beutel/, titel: 'Beutel wechseln', nur: ['Katzentoilette'] },
	{ muster: /\bodou?r|geruchs/, titel: 'Geruchsfilter tauschen', nur: ['Katzentoilette'] },
	{ muster: /\b(litter|streu\w*)\b/, titel: 'Streu nachfüllen', nur: ['Katzentoilette'], fuellstand: true },
	{ muster: /\bdesiccant|trockenmittel/, titel: 'Trockenmittel tauschen' }
];

/** Zählt mit, wie viel schon weg ist: „used“, „verbraucht“, „Bedarf“. Geht vor, denn „filter_life“ heißt bei manchen „Filter time used“. */
const VERBRAUCHT = /\b(used|usage|use|utili[sz]ation|verbraucht\w*|\w*verbrauch|genutzt\w*|\w*nutzung\w*|wear|\w*verschleiss|abnutzung|age|alter|run ?time|laufzeit|duration|(?!lebens|rest)\w*dauer|operating (time|hours)|betriebs(zeit|stunden)|since|seit|elapsed|total|gesamt\w*|counter|zahler|need|\w*bedarf)\b/;
/** Sagt, wie viel noch übrig ist. Geht noch weiter vor. */
const UBRIG = /\b(left|remain(s|ing)?|rest\w*|verbleib\w*|ubrig\w*)\b/;
const REST = /\b(left|remain(s|ing)?|rest\w*|verbleib\w*|ubrig\w*|life|lifetime|lifespan|lebensdauer|available|verfugbar\w*|condition|zustand|next|nachst\w*|time to|zeit bis|due|fallig\w*|upcoming|anstehend\w*|until|bis|in|days|tage|countdown|change|wechsel|\w+wechsel)\b/;
/** Hat zwar das Wort, ist aber keine Pflege. */
const NIE = /\b(reset|zurucksetz\w*|filter ?pump\w*|\w*trocknung|drying|trocken(zeit|dauer)|counterfeit|refills|warnzeit|pages|\w*seiten|install\w*)\b/;
/** Auch nicht, solange nicht „verbleibend“ dabeisteht. */
const NICHT = /\b(last|letzt\w*|zuletzt|interval\w*|installed|eingebaut|vorhanden|present|attached|angebracht|setting|einstellung|setpoint|sollwert|temperature|temperatur|blockage|consumption|sound|language|area|flache|warning|km|distance|strecke)\b/;

/** Womit Home Assistant Zeit angibt, und ab wann es bald so weit ist. */
const ZEIT: Record<string, { einheit: string; vorwarnung: number; je_stunde: number }> = {
	d: { einheit: 'Tage', vorwarnung: 14, je_stunde: 1 / 24 },
	h: { einheit: 'Stunden', vorwarnung: 10, je_stunde: 1 },
	min: { einheit: 'min', vorwarnung: 600, je_stunde: 60 },
	s: { einheit: 's', vorwarnung: 36_000, je_stunde: 3600 }
};
const PROZENT_VORWARNUNG = 15;
const GETRAENKE_VORWARNUNG = 10;

const zahl = (stand: string) => (stand.trim() === '' || Number.isNaN(Number(stand)) ? null : Number(stand));

type MitRang = WertAufgabe & { /** Klein: darunter stellt man sich am meisten vor. */ rang: number };

function wert_aufgabe(e: HaEntity, teil: Teil, worte: string): MitRang | null {
	const kern = { titel: teil.titel, entity: e.entity };
	const meldung = (jetzt: number | null): MitRang => ({ ...kern, richtung: 'auf', schwelle: 1, vorwarnung: null, einheit: MELDUNG, jetzt, rang: 6 });
	if (bereich(e) === 'binary_sensor') {
		// „problem“ heißt: an, wenn etwas zu tun ist. Ohne Klasse nur, wenn der Name es sagt.
		const bittet = e.klasse === 'problem' || (e.klasse === null && /\b(replace|ersetzen|wechseln|tauschen|clean(ing)? (required|reminder)|refill|needed|erforderlich|low|empty|leer|niedrig|reminder|erinnerung|full|voll|polluted|verschmutzt)\b/.test(worte));
		return bittet ? meldung(e.stand === 'on' ? 1 : e.stand === 'off' ? 0 : null) : null;
	}
	// So meldet Home Connect ein Ereignis (lib/server/ha.ts › als_zahl).
	if (/^(off|present|confirmed)$/i.test(e.stand)) return meldung(/^off$/i.test(e.stand) ? 0 : 1);
	if (e.klasse === 'enum') return null;
	if (e.klasse === 'timestamp' || e.klasse === 'date') {
		const tage = tage_bis(e.stand);
		// „unknown“: Es weiß selbst nicht, wann. Schweigt es nur gerade, kommt der Tag wieder.
		if ((tage === null && e.stand !== 'unavailable') || !REST.test(worte)) return null;
		return { ...kern, richtung: 'ab', schwelle: 0, vorwarnung: 14, einheit: 'Tage', jetzt: tage, rang: 1 };
	}
	const jetzt = zahl(e.stand);
	if (jetzt === null && e.stand !== 'unavailable') return null;
	const verbraucht = teil.voll || (VERBRAUCHT.test(worte) && !UBRIG.test(worte));
	const zeit = ZEIT[e.einheit ?? ''];
	if (zeit) {
		// Tage ohne ein Wort dazu zählen herunter: „Filterwechsel 23 d“.
		if (!verbraucht) return REST.test(worte) || e.einheit === 'd' ? { ...kern, richtung: 'ab', schwelle: 0, vorwarnung: zeit.vorwarnung, einheit: zeit.einheit, jetzt, rang: e.einheit === 'd' ? 0 : 2 } : null;
		if (!teil.stunden) return null;
		const voll = teil.stunden * zeit.je_stunde;
		return { ...kern, richtung: 'auf', schwelle: voll, vorwarnung: voll * 0.9, einheit: zeit.einheit, jetzt, rang: 5 };
	}
	// „BeverageCountdownDescaling“: Getränke bis zum Entkalken, ohne Einheit.
	if (!e.einheit && /\bcountdown\b/.test(worte) && /\b(beverage|getranke?|cups?|tassen)\b/.test(worte)) return { ...kern, richtung: 'ab', schwelle: 0, vorwarnung: GETRAENKE_VORWARNUNG, einheit: 'Getränke', jetzt, rang: 2 };
	if (e.einheit !== '%' || (jetzt !== null && (jetzt < 0 || jetzt > 100))) return null;
	return verbraucht
		? { ...kern, richtung: 'auf', schwelle: 100, vorwarnung: 100 - PROZENT_VORWARNUNG, einheit: '%', jetzt, rang: 4 }
		: teil.fuellstand || REST.test(worte) || /filter/.test(worte)
			? { ...kern, richtung: 'ab', schwelle: 0, vorwarnung: PROZENT_VORWARNUNG, einheit: '%', jetzt, rang: 3 }
			: null;
}

type MitErsatz = WertAufgabe & { statt: string };

/** So viele Entities gehen an eine Aufgabe (lib/aufgabe_form.ts › entities_gueltig). */
const HOECHSTENS = 10;

/** Die Aufgaben, die das Gerät selbst nennt. Je Teil die Angabe, unter der man sich am meisten vorstellt: Tage vor Stunden vor Prozent. */
export function wert_aufgaben(g: Pick<HaGeraet, 'name' | 'entities'>, sorte: string | null): MitErsatz[] {
	const je_titel = new Map<string, { teil: Teil; liste: MitRang[] }>();
	for (const e of g.entities) {
		// Was jemand in Home Assistant versteckt hat, will er nicht sehen.
		if ((bereich(e) !== 'sensor' && bereich(e) !== 'binary_sensor') || e.versteckt || HELFER.test(e.quelle) || e.klasse === 'battery') continue;
		// Ohne den Namen des Geräts: An „Wasserfilter Küche“ ist nicht jeder Wert ein Filter.
		const worte = glatt(`${e.schluessel ?? ''} ${` ${glatt(e.name)} `.replace(` ${glatt(g.name)} `, ' ')}`);
		if (NIE.test(worte) || (NICHT.test(worte) && !UBRIG.test(worte))) continue;
		const teil = TEILE.find((t) => t.muster.test(worte) && (!t.nur || (sorte !== null && t.nur.includes(sorte))));
		const a = teil && wert_aufgabe(e, teil, worte);
		if (a) je_titel.set(teil.titel, { teil, liste: [...(je_titel.get(teil.titel)?.liste ?? []), a] });
	}
	return [...je_titel.values()].map(({ teil, liste }) => {
		const beste = Math.min(...liste.map((a) => a.rang));
		// Vier Patronen, zwei Filter, „fast leer“ und „leer“: Es zählt, was zuerst dran ist.
		const alle = liste.filter((a) => a.rang === beste).slice(0, HOECHSTENS);
		const { rang: _, ...a } = alle[0];
		const werte = alle.map((x) => x.jetzt).filter((x): x is number => x !== null);
		return { ...a, statt: teil.statt ?? teil.titel, entity: alle.map((x) => x.entity).join(', '), jetzt: werte.length ? (a.richtung === 'ab' ? Math.min(...werte) : Math.max(...werte)) : null };
	});
}

/* --- Vorschläge ------------------------------------------------------------- */

/** Kein `mull\w*`: Der Kalender „Familie Müller“ ist keine Müllabfuhr. */
const MUELL = /\b(\w*mue?ll(abfuhr|abholung|entsorgung|kalender|plan|sack|termine?|tonnen?)?|abfall\w*|abfuhr\w*|altpapier|(bio|papier|rest)tonne|gelbe[rn]? (sack|sa?e?cke|tonnen?)|wertstoff\w*|waste|garbage|trash|rubbish|recycling|bin collection)\b/;

/** Der Name ohne den Raum davor: „EG Waschmaschine“ im Raum „EG“ steht in Pleje ohnehin darunter. Nur, wenn noch dasteht, was es ist: Aus „Flur unten“ würde sonst „Unten“. */
function kurzer_name(name: string, raum: string | null, worte?: RegExp): string {
	if (!raum || !name.toLocaleLowerCase('de').startsWith(`${raum.toLocaleLowerCase('de')} `)) return name;
	const rest = name.slice(raum.length + 1).trim();
	return worte?.test(glatt(rest)) ? rest : name;
}

/** „Rauchmelder Küche, Rauchmelder Flur“ → „Küche, Flur“ */
function ohne_gleichen_anfang(namen: string[]): string[] {
	const [wort] = namen[0].split(' ');
	// „Rollladen 1, Rollladen 2“ bleibt, wie es ist: „1, 2“ sagt nichts.
	return namen.length > 1 && namen.every((n) => n.startsWith(`${wort} `) && /\p{L}{2}/u.test(n.slice(wort.length))) ? namen.map((n) => n.slice(wort.length + 1)) : namen;
}

const eng = (t: string) => glatt(t).replace(/[ %]/g, '');
/** Heißt nur wie sein Modell, „Core 300S“ oder „HL-L3230CDW“: Dann ist „Luftreiniger“ oder „Drucker“ der bessere Name. Ein Auto nennen alle nach dem Modell. */
const heisst_wie_modell = (g: HaGeraet) => !g.benannt && ((g.modell !== null && eng(g.modell).includes(eng(g.name))) || /^(?=.*\d{3})(?=.*[A-Z]{2})[A-Z0-9-]{6,}$/.test(g.name));

const gross = (t: string) => t.charAt(0).toLocaleUpperCase('de') + t.slice(1);

function aufgaben_fuer(sorte: Sorte | null, werte: MitErsatz[], g?: HaGeraet): VorschlagAufgabe[] {
	const statt = new Set(werte.map((w) => w.statt));
	const aus_vorlage = (sorte ? (vorlage_finden(sorte.vorlage)?.aufgaben ?? []) : []).filter((a) => !statt.has(a.titel));
	// Ein Elektroauto hat keinen Ölstand.
	const elektrisch = sorte?.vorlage === 'Auto' && g !== undefined && g.entities.some((e) => e.klasse === 'battery' && bereich(e) === 'sensor') && !g.entities.some((e) => /\b(fuel|tank|oil|ol|kraftstoff)\b/.test(worte_von(e)));
	return [...werte.map(({ statt: _, ...w }) => w), ...aus_vorlage.map((a) => (elektrisch && a.titel === 'Ölstand und Luftdruck prüfen' ? { ...a, titel: 'Luftdruck prüfen' } : a))];
}

/**
 * Vorschläge aus allem, was Home Assistant kennt, dazu der Rest zum Suchen.
 * Zwei Steckdosen und WashData an derselben Waschmaschine werden eine, zwei
 * Saugroboter bleiben zwei.
 */
export function vorschlaege(geraete: HaGeraet[], kalender: { entity: string; name: string }[] = []): { vorschlaege: Vorschlag[]; weitere: { id: string; auch: string[]; name: string; raum: string | null }[] } {
	const fertig: Vorschlag[] = [];
	const benutzt = new Set<string>();
	type Fund = Erkannt & { g: HaGeraet; werte: MitErsatz[]; dazu?: string[] };
	const funde: Fund[] = [];

	for (const g of geraete) {
		const r = erkennen(g);
		if (r) funde.push({ ...r, g, werte: wert_aufgaben(g, r.sorte.vorlage) });
	}
	for (const g of geraete) {
		if (funde.some((f) => f.g === g)) continue;
		// „Roborock S8 Dock“ ist die Station von „Roborock S8“, in Home Assistant ein eigenes Gerät.
		const zu = funde.find((f) => f.echt && g.name.startsWith(`${f.g.name} `) && g.entities.some((e) => f.g.entities.some((x) => x.quelle === e.quelle)));
		const der_station = zu ? wert_aufgaben(g, zu.sorte.vorlage) : [];
		// Sagt sie nichts, ist es vielleicht nur die Lampe im selben Raum: „Flur Deckenlampe“ neben dem Roboter „Flur“.
		if (zu && der_station.length) {
			const titel = new Set(zu.werte.map((w) => w.titel));
			zu.werte.push(...der_station.filter((w) => !titel.has(w.titel)));
			zu.dazu = [...(zu.dazu ?? []), ...g.ids];
			benutzt.add(g.id);
			continue;
		}
		const werte = wert_aufgaben(g, null);
		if (werte.length) {
			// Was es ist, weiß Pleje nicht, wohl aber, dass ein Filter zu tauschen ist.
			benutzt.add(g.id);
			fertig.push({ id: g.id, auch: g.ids, name: g.name, sorte: null, art: art_nach_teil(werte), raum: g.raum ?? 'Ohne Raum', aufgaben: aufgaben_fuer(null, werte), notiz: null });
		}
	}

	for (const s of SORTEN.filter((x) => !x.gemeinsam)) {
		const alle = funde.filter((f) => f.sorte === s);
		const v = vorlage_finden(s.vorlage);
		// Zuerst die Geräte selbst, dann ihre Steckdosen: Die gehören zu einem davon, wenn der Raum nicht dagegen spricht.
		const gruppen: Fund[][] = alle.filter((f) => f.echt).map((f) => [f]);
		for (const f of alle.filter((x) => !x.echt)) {
			const dazu = gruppen.find(([x]) => x.g.raum === f.g.raum) ?? gruppen.find(([x]) => x.g.raum === null || f.g.raum === null);
			if (dazu) dazu.push(f);
			else gruppen.push([f]);
		}
		for (const gruppe of gruppen) {
			const [haupt] = gruppe;
			const werte = [...new Map(gruppe.flatMap((f) => f.werte).map((w) => [w.titel, w])).values()];
			const aufgaben = aufgaben_fuer(s, werte, haupt.g);
			if (!aufgaben.length) continue;
			for (const f of gruppe) benutzt.add(f.g.id);
			const raum = gruppe.map((f) => f.g.raum).find(Boolean) ?? v?.raum ?? s.raum ?? 'Ohne Raum';
			// Bei zweien wüsste niemand, welches welches ist.
			const umbenannt = haupt.echt && gruppen.length === 1 && s.vorlage !== 'Auto' && heisst_wie_modell(haupt.g);
			fertig.push({
				id: haupt.g.id,
				auch: gruppe.flatMap((f) => [...f.g.ids, ...(f.dazu ?? [])]),
				sorte: s.vorlage,
				name: haupt.echt && !umbenannt ? gross(kurzer_name(haupt.g.name, haupt.g.raum, s.worte)) : s.vorlage,
				art: v?.art ?? s.art ?? 'sonstiges',
				raum,
				aufgaben,
				// Danach sucht, wer den Filter oder die Patrone bestellt.
				notiz: umbenannt ? haupt.g.name : null
			});
		}
	}

	for (const s of SORTEN) {
		if (!s.gemeinsam) continue;
		// Was schon für sich steht, zählt nicht noch einmal mit: ein Garagentor, das sich als Rollladen meldet.
		const alle = geraete.filter((g) => !benutzt.has(g.id) && (g.entities.some((e) => s.beweis?.(e, g) || (s.quellen?.test(e.quelle) ?? false)) || (!s.beweis && s.worte?.test(glatt(g.name)) && (ist_steckdose(g) || g.entities.some((e) => bereich(e) === 'valve')))));
		if (!alle.length) continue;
		for (const g of alle) benutzt.add(g.id);
		const v = vorlage_finden(s.vorlage)!;
		const namen = [...new Set(alle.map((g) => g.name))].sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
		const raeume = [...new Set(alle.map((g) => g.raum))];
		fertig.push({
			id: `art:${v.art}`,
			auch: alle.flatMap((g) => g.ids),
			name: alle.length === 1 ? s.gemeinsam.eins : s.gemeinsam.viele,
			sorte: s.vorlage,
			art: v.art,
			raum: alle.length === 1 && raeume[0] ? raeume[0] : v.raum,
			aufgaben: aufgaben_fuer(s, []),
			notiz: s.gemeinsam.namen && alle.length > 1 ? `${alle.length} Stück: ${ohne_gleichen_anfang(namen).join(', ')}`.slice(0, 2000) : null
		});
	}

	const muell = kalender.filter((k) => MUELL.test(glatt(k.name)) || MUELL.test(glatt(k.entity.slice(9))));
	if (muell.length) {
		fertig.push({
			id: 'art:muell',
			auch: muell.map((k) => k.entity),
			name: 'Mülltonnen',
			sorte: null,
			art: 'muell',
			raum: 'Draußen',
			// Je Tonne ein Kalender, oder einer für alle: Dann steht im Termin, welche es ist.
			aufgaben: muell.slice(0, 6).map((k) => ({ titel: muell.length === 1 ? 'Müll rausbringen' : `${k.name} rausbringen`, kalender: k.entity, vorlauf: 1 })),
			notiz: null
		});
	}

	const weitere = geraete
		.filter((g) => !benutzt.has(g.id))
		.map((g) => ({ id: g.id, auch: g.ids, name: g.name, raum: g.raum }))
		.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
	return { vorschlaege: fertig.sort((a, b) => a.raum.localeCompare(b.raum, 'de') || a.name.localeCompare(b.name, 'de', { numeric: true })), weitere };
}

/** Ohne bekannte Sorte sagt das Teil, welches Symbol passt. */
function art_nach_teil(werte: WertAufgabe[]): string {
	const t = werte.map((w) => w.titel).join(' ');
	return /Bürste|Staubbeutel/.test(t) ? 'sonstiges' : /Salz|Wasserfilter|Kartusche/.test(t) ? 'wasser' : /Entkalken/.test(t) ? 'kueche' : /Filter|filter/.test(t) ? 'luft' : 'sonstiges';
}

/** Wie eilig ein Wert ist: 0 = jetzt, 1 = bald, 2 = nicht, 3 = ohne Wert. */
const eile = (a: VorschlagAufgabe) => {
	if (!('entity' in a) || a.jetzt === null) return 3;
	const erreicht = (w: number | null) => w !== null && (a.richtung === 'ab' ? a.jetzt! <= w : a.jetzt! >= w);
	return erreicht(a.schwelle) ? 0 : erreicht(a.vorwarnung) ? 1 : 2;
};

/** „Hauptbürste tauschen (noch 187 Stunden)“ */
function aufgabe_text(a: VorschlagAufgabe): string {
	if (!('entity' in a) || a.jetzt === null) return a.titel;
	if (eile(a) === 0) return `${a.titel} (jetzt)`;
	if (a.einheit === MELDUNG) return a.titel;
	const wert = wert_text(a.jetzt, a.einheit);
	return a.richtung === 'ab' ? `${a.titel} (noch ${wert})` : `${a.titel} (${wert} verbraucht)`;
}

/** Bei gleicher Eile zuerst, was früher so weit ist: Ölwechsel in 21 Tagen vor Inspektion in 118. */
const frueher = (a: VorschlagAufgabe, b: VorschlagAufgabe) => ('entity' in a && 'entity' in b && a.richtung === 'ab' && b.richtung === 'ab' && a.einheit === b.einheit ? (a.jetzt ?? 0) - (b.jetzt ?? 0) : 0);

/** Für die Zeile unter dem Namen: was als Erstes dran ist, vorn. Ein Saugroboter hat sieben Aufgaben, so viel liest dort niemand. */
export const aufgaben_text = (alle: VorschlagAufgabe[]): string => die_ersten([...alle].sort((a, b) => eile(a) - eile(b) || frueher(a, b)).map(aufgabe_text));
