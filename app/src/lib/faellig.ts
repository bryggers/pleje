/**
 * Wann ist eine Aufgabe fällig? Reine Funktionen ohne Datenbank, damit
 * sie sich testen lassen (tests/faellig.test.ts).
 *
 * Sechs Arten:
 *
 * - `intervall`: alle N Tage, Wochen, Monate oder Jahre, gerechnet ab dem
 *   letzten Erledigen, nicht ab dem Plan. Sonst stauen sich verspätete
 *   Aufgaben. Ohne Erledigen zählt `startAm` (z. B. das Herstelljahr
 *   eines Rauchmelders), sonst der Tag des Anlegens. Was alle sieben Tage
 *   oder öfter dran ist, zählt erst am Tag selbst als fällig. Tägliches
 *   wird nicht überfällig, Abstände in Wochen können einen festen
 *   Wochentag haben.
 * - `saison`: in festen Monaten, z. B. Oktober. Fällig ab dem Ersten,
 *   überfällig erst nach dem Monatsende.
 * - `zaehler`: ein Wert aus HA mit Schwelle, als Countdown (`ab`, etwa
 *   Getränke bis zum Entkalken) oder als Verschleiß (`auf`, etwa 0–100 %).
 * - `laeufe`: nach N Läufen eines Geräts seit dem letzten Erledigen.
 * - `vorlauf`: N Tage vor einer anderen Aufgabe (Ersatzfilter kaufen vor
 *   dem Filtertausch). Einmal erledigt, gilt sie bis zum nächsten Erledigen
 *   der anderen; dann wird sie für deren nächsten Termin wieder fällig.
 * - `kalender`: N Tage vor dem nächsten Termin eines Kalenders aus HA
 *   (Müll hinausbringen am Tag vor der Abholung). Einmal erledigt, gilt sie
 *   bis zum nächsten Termin. Verschiebt sich einer, verschiebt sie sich mit;
 *   ist er vorbei, ist sie es auch.
 *
 * Alle Tage sind Kalendertage in Berlin als `JJJJ-MM-TT`.
 */

export type Art = 'intervall' | 'saison' | 'zaehler' | 'laeufe' | 'vorlauf' | 'kalender';
export type Einheit = 'tage' | 'wochen' | 'monate' | 'jahre';

/** Wie dringend: bestimmt die Gruppe auf „Fällig“ und die Farbe rechts. */
export type Stand = 'ueberfaellig' | 'woche' | 'bald' | 'spaeter' | 'unbekannt';

export type AufgabeRegel = {
	art: string;
	intervallWert?: number | null;
	intervallEinheit?: string | null;
	startAm?: string | null;
	/** intervall in Wochen: fester Wochentag, 1 = Montag … 7 = Sonntag; leer = ab dem letzten Mal. */
	wochentag?: number | null;
	/** Wichtiges wird auch täglich überfällig, sonst käme sein Alarm nie. */
	wichtig?: boolean | null;
	monate?: number[] | null;
	schwelle?: number | null;
	richtung?: string | null;
	vorwarnung?: number | null;
	einheit?: string | null;
	/** saison: nur im Sommer an Tagen mit mindestens so viel PV-Prognose (kWh). */
	pvMinKwh?: number | null;
	/** Heutige PV-Prognose in kWh; null = unbekannt. */
	pvHeute?: number | null;
	/** saison: Wetterregel und die Tagesvorhersage aus HA (leer = unbekannt). */
	wetter?: string | null;
	vorhersage?: Wettertag[];
	/** vorlauf und kalender: so viele Tage vor der Bezugsaufgabe oder dem Termin. */
	vorlaufTage?: number | null;
	/** kalender: was im Kalender steht, auch Vergangenes; `[]` = nichts, leer = unbekannt. */
	termine?: Termin[] | null;
	/** kalender: was davon schon erledigt ist. */
	gedeckt?: Gedeckt | null;
	/** vorlauf: die Bezugsaufgabe, ihre Fälligkeit und seit wann ihr Durchgang läuft. */
	bezug?: Bezug | null;
	/** „Später“: bis zu diesem Tag ruht die Aufgabe. */
	verschobenBis?: string | null;
	/** Tag des Anlegens, Rückfall für `intervall`. */
	angelegtAm: string;
};

export type Bezug = {
	titel: string;
	/** Nächster Termin der Bezugsaufgabe; null, wenn sie keinen Tag hat (Zähler, Läufe). */
	faellig_am: string | null;
	/** Beginn ihres laufenden Durchgangs: letztes Erledigen, sonst `startAm`, sonst Anlage. */
	seit: string;
};

/** Ein Tag im Kalender mit allem, was dort steht („Restmüll und Weihnachtsbäume“). `bis`: Ab dieser Uhrzeit ist er vorbei. */
export type Termin = { tag: string; was: string; bis: string };

/**
 * Welche Termine erledigt sind: genau diese. Kommt danach ein früherer in den Kalender, ist er noch
 * offen. Wusste beim Abhaken niemand, für welchen es war, gilt es für alles bis zum Tag `bis`.
 */
export type Gedeckt = { tage: string[]; bis: string | null };

/** Monate, in denen eine Sonnen-Aufgabe (`pvMinKwh`) drankommen darf. */
export const SOMMER_BIS = 8;

/** Standard-Vorlauf, wenn an der Aufgabe nichts steht. */
export const VORLAUF_TAGE = 14;

/** Derselbe für Termine aus einem Kalender. */
export const KALENDER_VORLAUF = 1;

/** Bis zu diesem Abstand stünde eine Aufgabe immer unter „Diese Woche“, auch frisch erledigt. */
const KURZ_TAGE = 7;

export type Faelligkeit = {
	stand: Stand;
	/** Fälligkeitstag, wo es einen gibt (intervall, saison). */
	faellig_am: string | null;
	/** Tage bis dahin, negativ = überfällig. */
	tage: number | null;
	/** Kurz für rechts in der Zeile: „seit 6 Tagen“, „Mi“, „noch 34 Getränke“. Mit geschützten Leerzeichen, nach außen nur über `schlicht()` (lib/umbruch.ts), wie auch `rhythmus` und `danach`. */
	rechts: string;
	/** Der Rhythmus für die Unterzeile: „alle 6 Monate“, „im Oktober“. */
	rhythmus: string;
	/** Fußnote im Erledigen-Blatt, wo „Danach wieder …, gerechnet ab diesem Tag“ nicht passt. */
	danach?: string;
	/** Zählt erst am Tag selbst: alle sieben Tage oder öfter dran, etwa täglich, oder nach einem Kalender. Daran erinnert Pleje abends. */
	kurz?: true;
	/** Nach einem Kalender: der Tag, um den es geht. Wer abhakt, meint den, der dastand. */
	termin?: string;
	/** Vor dem Frost vorgezogen: erste Frostnacht und ihr Tiefstwert. */
	frost?: { ab: string; min: number };
	/** Mit „Später“ verschoben; `faellig_am` ist dann der neue Tag. */
	verschoben?: true;
};

const ZONE = 'Europe/Berlin';
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const WOCHENTAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
/** In der Reihenfolge von `wochentag`: 1 = Montag … 7 = Sonntag. */
export const WOCHENTAGE_WAHL = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const TAG_MS = 24 * 3600 * 1000;

/** Heute in Berlin als `JJJJ-MM-TT`. */
const TEILE = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Der Kalendertag. Aus Teilen gebaut: Ein Node ohne alle Sprachdaten schreibt jedes Datum amerikanisch. */
export function heute(jetzt = new Date()): string {
	const t = Object.fromEntries(TEILE.formatToParts(jetzt).map((x) => [x.type, x.value]));
	return `${t.year}-${t.month}-${t.day}`;
}

const UHR = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Uhrzeit in Berlin als `HH:MM`. */
export const uhr = (d: Date): string => UHR.format(d);

/** Letzte Sekunde eines Kalendertags in Berlin, auch über die Zeitumstellung. */
export function tagesende(d: string): Date {
	const winter = new Date(`${d}T23:59:59+01:00`);
	return heute(winter) === d ? winter : new Date(`${d}T23:59:59+02:00`);
}

/** `JJJJ-MM-TT` als UTC-Mitternacht, nur zum Rechnen mit Tagen. */
function tag(d: string): Date {
	return new Date(`${d}T00:00:00Z`);
}
function iso(d: Date): string {
	return d.toISOString().slice(0, 10);
}

/** Ein Kalendertag, den es gibt: Der 30. Februar rutschte sonst still in den März. */
export function ist_tag(w: unknown): w is string {
	// Von 1900 bis 2199: „20.12.26“ wird in manchem Browser zum Jahr 26, und damit rechnet hier nichts richtig.
	if (typeof w !== 'string' || !/^(19|20|21)\d{2}-\d{2}-\d{2}$/.test(w)) return false;
	const d = tag(w);
	return !Number.isNaN(d.getTime()) && iso(d) === w;
}

/** Tage bis zu einem Datum oder Zeitpunkt aus Home Assistant, nach dem Kalender: heute 0, morgen 1. `null`: Es ist keiner. */
export function tage_bis(wann: string, jetzt = new Date()): number | null {
	const d = ist_tag(wann) ? wann : /^\d{4}-\d{2}-\d{2}T/.test(wann) && !Number.isNaN(Date.parse(wann)) ? heute(new Date(wann)) : null;
	return d === null ? null : tage_zwischen(heute(jetzt), d);
}

/** Tage von a nach b (b − a). */
export function tage_zwischen(a: string, b: string): number {
	return Math.round((tag(b).getTime() - tag(a).getTime()) / TAG_MS);
}

/** Datum plus N Einheiten; der 31. plus ein Monat wird zum Monatsletzten. */
export function plus(d: string, wert: number, einheit: Einheit): string {
	const t = tag(d);
	if (einheit === 'tage') return iso(new Date(t.getTime() + wert * TAG_MS));
	if (einheit === 'wochen') return iso(new Date(t.getTime() + wert * 7 * TAG_MS));
	const monate = einheit === 'jahre' ? wert * 12 : wert;
	const j = t.getUTCFullYear();
	const m = t.getUTCMonth() + monate;
	const ziel_j = j + Math.floor(m / 12);
	const ziel_m = ((m % 12) + 12) % 12;
	const letzter = new Date(Date.UTC(ziel_j, ziel_m + 1, 0)).getUTCDate();
	return iso(new Date(Date.UTC(ziel_j, ziel_m, Math.min(t.getUTCDate(), letzter))));
}

/** Der erste `wochentag` (1 = Montag … 7 = Sonntag) ab diesem Tag, ihn eingeschlossen. */
function wochentag_ab(d: string, wochentag: number): string {
	const ist = tag(d).getUTCDay() || 7;
	return plus(d, (wochentag - ist + 7) % 7, 'tage');
}

/** So viele Tage früher oder später gemacht zählt noch für denselben Termin (steht auch im Blatt der Aufgabe). */
const WOCHENTAG_SPIEL = 3;

/** Der nächste Termin auf dem festen Wochentag nach einem Erledigen. */
export function naechster_wochentag(letzte: string, wochen: number, wochentag: number): string {
	return wochentag_ab(plus(letzte, wochen * 7 - WOCHENTAG_SPIEL, 'tage'), wochentag);
}

export const ist_taeglich = (wert: number | null | undefined, einheit: string | null | undefined) => wert === 1 && einheit === 'tage';

function monatsende(d: string): string {
	const t = tag(d);
	return iso(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)));
}

/** So viele Tage vor einem Monat zählt ein Erledigen schon für ihn. */
const SAISON_VORLAUF_TAGE = 45;

/**
 * Der Erste des Monats, der nach diesem Erledigen als Nächstes dran ist. Es
 * zählt für den Monat, in dem es geschah. Dazwischen zählt es für den
 * näheren, nach vorn höchstens `SAISON_VORLAUF_TAGE`: Klingen für April, Juni
 * und August, Ende April gewechselt, sind im Juni trotzdem wieder dran.
 */
export function naechste_saison(letzte: string, monate: number[], wetter?: string | null): string {
	const jahr = Number(letzte.slice(0, 4));
	const erste = [jahr - 1, jahr, jahr + 1, jahr + 2].flatMap((j) => monate.map((m) => `${j}-${String(m).padStart(2, '0')}-01`));
	const i = erste.findIndex((e) => e > letzte);
	const bis = tage_zwischen(letzte, erste[i]);
	// Im Monat selbst ist `seit` höchstens null.
	const seit = tage_zwischen(monatsende(erste[i - 1]), letzte);
	// Vor dem Frost gemacht, ab September: Das gilt auch für den Dezember. Nur im Herbst zieht der Frost etwas vor.
	const vorlauf = wetter === 'frost' && letzte.slice(5, 7) >= '09' && erste[i].slice(5, 7) >= '09' ? 91 : SAISON_VORLAUF_TAGE;
	return seit > 0 && bis <= vorlauf && bis < seit ? erste[i + 1] : erste[i];
}

/** Der Tag, unter dem ein Auslassen steht: im ausgelassenen Monat, auch wenn der erst kommt oder schon vorbei ist. */
export function tag_des_auslassens(erster: string, h: string): string {
	const ende = monatsende(erster);
	return h < erster ? erster : h > ende ? ende : h;
}

/** „alle 6 Monate“, „jährlich“, „alle 2 Wochen“. */
export function rhythmus_intervall(wert: number, einheit: Einheit, wochentag?: number | null): string {
	if (einheit === 'wochen' && wochentag) {
		const am = `${WOCHENTAGE_WAHL[wochentag - 1].toLowerCase()}s`;
		return wert === 1 ? am : `alle ${wert}\u00a0Wochen ${am}`;
	}
	if (wert === 1) return { tage: 'täglich', wochen: 'wöchentlich', monate: 'monatlich', jahre: 'jährlich' }[einheit];
	if (einheit === 'monate' && wert === 3) return 'vierteljährlich';
	if (einheit === 'monate' && wert === 6) return 'halbjährlich';
	const namen = { tage: 'Tage', wochen: 'Wochen', monate: 'Monate', jahre: 'Jahre' };
	return `alle ${wert}\u00a0${namen[einheit]}`;
}

export function rhythmus_saison(monate: number[]): string {
	const namen = monate.map((m) => MONATE[m - 1]);
	return `im ${namen.length > 1 ? namen.slice(0, -1).join(', ') + ' und ' + namen.at(-1) : namen[0]}`;
}

/** Datum lesbar: „20. Juni 2027“, im laufenden Jahr ohne Jahr. */
export function datum_lesbar(d: string, bezug: string): string {
	const t = tag(d);
	const jahr = t.getUTCFullYear() === tag(bezug).getUTCFullYear() ? '' : ` ${t.getUTCFullYear()}`;
	return `${t.getUTCDate()}.\u00a0${MONATE[t.getUTCMonth()]}${jahr}`;
}

/** Monat eines Tages: „Dezember“, in einem anderen Jahr „Dezember 2025“. */
export function monat_lesbar(d: string, bezug: string): string {
	return MONATE[tag(d).getUTCMonth()] + (d.slice(0, 4) === bezug.slice(0, 4) ? '' : ` ${d.slice(0, 4)}`);
}

/** Rechts in der Zeile, nach Tagen bis zur Fälligkeit. */
export function rechts_nach_tagen(t: number, faellig_am: string, bezug: string): string {
	if (t < -1) return `seit ${-t}\u00a0Tagen`;
	if (t === -1) return 'seit gestern';
	if (t === 0) return 'heute';
	if (t === 1) return 'morgen';
	if (t < 7) return WOCHENTAGE[tag(faellig_am).getUTCDay()];
	if (t <= 30) return `in ${t}\u00a0Tagen`;
	return datum_lesbar(faellig_am, bezug);
}

export function stand_nach_tagen(t: number): Stand {
	if (t < 0) return 'ueberfaellig';
	if (t <= 7) return 'woche';
	if (t <= 30) return 'bald';
	return 'spaeter';
}

/** Ist dieser Termin schon erledigt? */
export const ist_gedeckt = (tag: string, g: Gedeckt | null | undefined) => !!g && (g.tage.includes(tag) || (g.bis !== null && tag <= g.bis));

/**
 * Termine, für die noch etwas zu tun ist, der nächste zuerst. Ist einer vorbei,
 * holt es niemand nach: Nachmittags ist der Müll schon weg. Was am Tag des
 * Termins selbst dran ist (`vorlauf` 0), hat dafür den ganzen Tag, Wichtiges
 * noch den danach: Erst dann ist es überfällig, und sein Alarm kommt.
 */
export function offene_termine(termine: Termin[], regel: { vorlauf: number; gedeckt?: Gedeckt | null; wichtig?: boolean | null }, jetzt = new Date()): Termin[] {
	const h = heute(jetzt);
	const seit = regel.wichtig ? plus(h, -1, 'tage') : h;
	return termine
		.filter((t) => t.tag > h || (regel.vorlauf === 0 ? t.tag >= seit : t.tag === h && uhr(jetzt) < t.bis))
		.filter((t) => !ist_gedeckt(t.tag, regel.gedeckt))
		.sort((a, b) => (a.tag < b.tag ? -1 : 1));
}

/** Der Termin, für den jemand etwas erledigt hat, als Zahl für `erledigt.zaehler_stand`: Tage seit 1970. */
export const termin_als_zahl = (d: string) => tage_zwischen('1970-01-01', d);
export const zahl_als_termin = (n: number) => plus('1970-01-01', n, 'tage');

/** „Biomüll am Mittwoch“, weiter weg „Altpapier am 29. Januar“. */
export function termin_text(t: Termin, h: string): string {
	return `${t.was} am\u00a0${tage_zwischen(h, t.tag) < 7 ? WOCHENTAGE_LANG[tag(t.tag).getUTCDay()] : datum_lesbar(t.tag, h)}`;
}

/** Zahlen ohne überflüssige Nachkommastellen, deutsch. */
function zahl(n: number): string {
	return new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 }).format(n);
}

/**
 * Die Fälligkeit einer Aufgabe.
 *
 * @param letzte Tag des letzten Erledigens oder null.
 * @param messung Für `zaehler` der aktuelle Wert, für `laeufe` die Läufe
 *   seit dem letzten Erledigen; null = unbekannt (HA nicht erreichbar,
 *   Entity fehlt).
 */
/** Einzahl der Einheiten, die Zähler zeigen („noch 1 Getränk“). */
const EINZAHL: Record<string, string> = { Tage: 'Tag', Läufe: 'Lauf', Getränke: 'Getränk', Updates: 'Update', Tassen: 'Tasse', Waschladungen: 'Waschladung', Stunden: 'Stunde', Seiten: 'Seite' };
export const einheit_text = (n: number, einheit: string) => (n === 1 ? (EINZAHL[einheit] ?? einheit) : einheit);

/** Hier sagt eine Nachkommastelle niemandem etwas, anders als bei 1,4 bar. */
const GANZE = ['%', 's', 'min', 'h', 'Stunden', 'Tage'];

/** „34 Getränke“, „42 %“. Restzeiten nennt manches Gerät in Sekunden: „187 Stunden“ statt „673.214 s“. */
export function wert_text(n: number, einheit: string | null | undefined, /** Noch nicht erreicht: Darauf wird nicht aufgerundet, 79,6 von 80 sind noch nicht 80. */ schwelle = Infinity): string {
	if (einheit === 's' && n >= 120) return wert_text(n / 60, 'min', schwelle / 60);
	if (einheit === 'min' && n >= 120) return wert_text(n / 60, 'Stunden', schwelle / 60);
	const ganz = n >= 1 && GANZE.includes(einheit ?? '');
	const w = !ganz ? n : Math.round(n) >= schwelle ? Math.floor(n) : Math.round(n);
	return `${zahl(w)}${einheit ? `\u00a0${einheit_text(w, einheit)}` : ''}`;
}

/** „Einheit“ eines Sensors, der nur Bescheid sagt, an oder aus: „Salz fast leer“. Eine Zahl stünde da sinnlos. */
export const MELDUNG = 'Meldung';

/** Rhythmus einer Aufgabe nach einem Wert aus Home Assistant. An der Schnittstelle heißt er anders (server/api_v1.ts). */
export const NACH_NUTZUNG = 'nach Nutzung';

/** So lange überstimmt ein Erledigen von Hand einen Zählerstand, der noch nicht nachgezogen hat. */
export const ERLEDIGT_GILT_TAGE = 2;

export function faelligkeit(
	a: AufgabeRegel,
	letzte: string | null,
	messung: number | null = null,
	jetzt = new Date()
): Faelligkeit {
	const h = heute(jetzt);
	const f = mit_wetter(a, nach_regel(a, letzte, messung, jetzt), h);
	const bis = a.verschobenBis;
	if (!bis || bis <= h) return f;
	// Über den Termin hinaus gilt „Später“ nicht: Der danach fiele sonst still aus.
	if (f.termin && bis > f.termin) return f;
	// Verschoben zählt nirgends als fällig, auch nicht unter „Demnächst“.
	return { ...f, stand: 'spaeter', faellig_am: bis, tage: tage_zwischen(h, bis), rechts: `ab ${datum_lesbar(bis, h)}`, verschoben: true };
}

export type Wettertag = { tag: string; min: number; regen: number };

/** Ab diesem Nachttief gilt es als Frost, unter dieser Regenmenge als trocken. */
export const FROST_GRAD = 1;
export const TROCKEN_MM = 0.5;

const WOCHENTAGE_LANG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

/**
 * Wetterregeln für `saison`. Ohne Vorhersage zählt allein der Monat.
 *
 * - `frost`: Herbstaufgaben (ab September) kommen vor die erste Frostnacht
 *   der nächsten fünf Tage.
 * - `trocken`: fällige Aufgaben nennen den nächsten trockenen Tag.
 * - `frostfrei`: Frühjahrsaufgaben warten, solange Frost angesagt ist.
 */
function mit_wetter(a: AufgabeRegel, f: Faelligkeit, h: string): Faelligkeit {
	if (a.art !== 'saison' || !a.wetter || !f.faellig_am) return f;
	const tage = (a.vorhersage ?? []).filter((t) => t.tag >= h);
	const monat = (d: string) => tag(d).getUTCMonth() + 1;
	const faellig = h >= f.faellig_am;

	if (a.wetter === 'frost') {
		// Nur im Herbst, und nur was dieses Jahr noch offen ist.
		if (monat(h) < 9 || monat(f.faellig_am) < 9 || f.faellig_am.slice(0, 4) > h.slice(0, 4)) return f;
		const nacht = tage.find((t) => tage_zwischen(h, t.tag) <= 5 && t.min <= FROST_GRAD);
		if (!nacht) return f;
		const rhythmus = `Frost ab ${WOCHENTAGE_LANG[tag(nacht.tag).getUTCDay()]}`;
		const frost = { ab: nacht.tag, min: nacht.min };
		if (f.stand === 'ueberfaellig') return { ...f, rhythmus, frost };
		const bis = nacht.tag > h ? plus(nacht.tag, -1, 'tage') : h;
		const t = tage_zwischen(h, bis);
		const rechts = t === 0 ? 'heute' : t === 1 ? 'bis morgen' : `bis ${WOCHENTAGE[tag(bis).getUTCDay()]}`;
		return { ...f, stand: 'woche', faellig_am: bis, tage: t, rechts, rhythmus, frost };
	}

	if (a.wetter === 'trocken' && faellig) {
		const t = tage.find((x) => tage_zwischen(h, x.tag) <= 5 && x.regen < TROCKEN_MM && x.min > FROST_GRAD);
		if (!t) return f;
		const d = tage_zwischen(h, t.tag);
		const wann = d === 0 ? 'heute' : d === 1 ? 'morgen' : WOCHENTAGE[tag(t.tag).getUTCDay()];
		return { ...f, rechts: `${wann} trocken` };
	}

	if (a.wetter === 'frostfrei' && faellig && monat(h) <= 6 && tage.some((t) => t.min <= FROST_GRAD)) {
		return { ...f, stand: 'bald', tage: null, rechts: 'wartet, noch Frost' };
	}

	return f;
}

function nach_regel(
	a: AufgabeRegel,
	letzte: string | null,
	messung: number | null = null,
	jetzt = new Date()
): Faelligkeit {
	const h = heute(jetzt);

	if (a.art === 'intervall') {
		const wert = a.intervallWert ?? 1;
		const einheit = (a.intervallEinheit ?? 'monate') as Einheit;
		const gemacht = letzte ?? a.startAm;
		const basis = gemacht ?? a.angelegtAm;
		const fest = einheit === 'wochen' ? a.wochentag : null;
		const nach_abstand = plus(basis, wert, einheit);
		const kurz = tage_zwischen(basis, nach_abstand) <= KURZ_TAGE;
		// Noch nie gemacht: am nächsten dieser Wochentage, nicht erst einen Abstand später.
		let faellig_am = !fest ? nach_abstand : gemacht ? naechster_wochentag(gemacht, wert, fest) : wochentag_ab(basis, fest);
		// Tägliches holt niemand nach: Am nächsten Tag ist es wieder „heute“.
		if (ist_taeglich(wert, einheit) && !a.wichtig && faellig_am < h) faellig_am = h;
		const t = tage_zwischen(h, faellig_am);
		const rhythmus = rhythmus_intervall(wert, einheit, fest);
		return {
			stand: kurz && t > 0 ? 'bald' : stand_nach_tagen(t),
			faellig_am,
			tage: t,
			rechts: rechts_nach_tagen(t, faellig_am, h),
			rhythmus,
			...(fest ? { danach: `Danach wieder ${rhythmus}.` } : {}),
			...(kurz ? { kurz } : {})
		};
	}

	if (a.art === 'saison' && a.pvMinKwh != null) return sonne(a, letzte, h);

	if (a.art === 'saison') {
		const monate = [...(a.monate ?? [])].sort((x, y) => x - y);
		if (!monate.length) return unbekannt('ohne Monat');
		const rhythmus = rhythmus_saison(a.monate ?? []);
		// Ohne Erledigtes zählt der erste Monat seit dem Anlegen: Er wird
		// überfällig und springt nicht still ins nächste Jahr.
		const jahr0 = tag(h).getUTCFullYear() - 1;
		const erster_seit_anlage = () =>
			[0, 1, 2, 3].flatMap((n) => monate.map((m) => `${jahr0 + n}-${String(m).padStart(2, '0')}-01`)).find((e) => monatsende(e) >= a.angelegtAm);
		const faellig_am = letzte ? naechste_saison(letzte, monate, a.wetter) : erster_seit_anlage();
		if (!faellig_am) return unbekannt(rhythmus);
		const t = tage_zwischen(h, faellig_am);
		if (h > monatsende(faellig_am)) {
			const seit = tage_zwischen(monatsende(faellig_am), h);
			return { stand: 'ueberfaellig', faellig_am, tage: -seit, rechts: rechts_nach_tagen(-seit, faellig_am, h), rhythmus };
		}
		if (h >= faellig_am) return { stand: 'woche', faellig_am, tage: 0, rechts: 'diesen Monat', rhythmus };
		return {
			stand: stand_nach_tagen(t),
			faellig_am,
			tage: t,
			rechts: t <= 30 ? rechts_nach_tagen(t, faellig_am, h) : MONATE[tag(faellig_am).getUTCMonth()] + (tag(faellig_am).getUTCFullYear() === tag(h).getUTCFullYear() ? '' : ` ${tag(faellig_am).getUTCFullYear()}`),
			rhythmus
		};
	}

	if (a.art === 'zaehler') {
		const rhythmus = NACH_NUTZUNG;
		const danach = 'Danach wieder nach Nutzung.';
		if (messung === null || a.schwelle == null) return { ...unbekannt(rhythmus), danach };
		const ab = a.richtung !== 'auf';
		const wert = ab ? wert_text(Math.max(messung - a.schwelle, 0), a.einheit) : wert_text(messung, a.einheit, messung < a.schwelle ? a.schwelle : undefined);
		const erreicht = ab ? messung <= a.schwelle : messung >= a.schwelle;
		const vorab = a.vorwarnung != null && (ab ? messung <= a.vorwarnung : messung >= a.vorwarnung);
		const rechts = a.einheit === MELDUNG ? (erreicht ? 'jetzt' : 'in Ordnung') : ab ? `noch ${wert}` : wert;
		// Gerade von Hand erledigt, HA meldet aber noch den alten Stand (die
		// Kaffeemaschine zählt erst nach dem nächsten Bezug neu): zwei Tage
		// lang gilt das Erledigen.
		if ((erreicht || vorab) && letzte && tage_zwischen(letzte, h) <= ERLEDIGT_GILT_TAGE) {
			return { stand: 'spaeter', faellig_am: null, tage: null, rechts: 'erledigt', rhythmus, danach };
		}
		return {
			stand: erreicht ? 'ueberfaellig' : vorab ? 'woche' : 'spaeter',
			faellig_am: null,
			tage: null,
			rechts: erreicht && ab ? 'jetzt' : rechts,
			rhythmus,
			danach
		};
	}

	if (a.art === 'laeufe') {
		// Läufe eines Geräts oder Betriebsstunden (`einheit`: „Std.“) seit dem letzten Erledigen.
		const n = a.schwelle ?? 0;
		const e = a.einheit ?? 'Läufe';
		const rhythmus = `alle ${zahl(n)}\u00a0${e}`;
		if (messung === null || !n) return unbekannt(rhythmus);
		const rest = n - messung;
		const stand: Stand = rest <= 0 ? 'ueberfaellig' : rest <= n * 0.2 ? 'woche' : rest <= n * 0.5 ? 'bald' : 'spaeter';
		const rechts = rest === 0 ? 'jetzt' : rest < 0 ? `${zahl(-rest)}\u00a0${einheit_text(-rest, e)} drüber` : `noch ${zahl(rest)}\u00a0${einheit_text(rest, e)}`;
		return { stand, faellig_am: null, tage: null, rechts, rhythmus };
	}

	if (a.art === 'vorlauf') {
		const n = a.vorlaufTage ?? VORLAUF_TAGE;
		const b = a.bezug;
		const rhythmus = b ? `${n}\u00a0${n === 1 ? 'Tag' : 'Tage'} vor „${b.titel}“` : 'ohne Bezug';
		const danach = b ? `Danach wieder ${n}\u00a0${n === 1 ? 'Tag' : 'Tage'} vor dem nächsten „${b.titel}“.` : undefined;
		if (!b || !b.faellig_am) return { ...unbekannt(rhythmus), danach };
		// Seit dem letzten Erledigen der Bezugsaufgabe schon erledigt: für diesen Durchgang erledigt.
		if (letzte && letzte > b.seit) return { stand: 'spaeter', faellig_am: null, tage: null, rechts: 'erledigt', rhythmus, danach };
		const faellig_am = plus(b.faellig_am, -n, 'tage');
		const t = tage_zwischen(h, faellig_am);
		return { stand: stand_nach_tagen(t), faellig_am, tage: t, rechts: rechts_nach_tagen(t, faellig_am, h), rhythmus, danach };
	}

	if (a.art === 'kalender') {
		const n = a.vorlaufTage ?? KALENDER_VORLAUF;
		const rhythmus = n === 0 ? 'am Termin' : `${n}\u00a0${n === 1 ? 'Tag' : 'Tage'} vor dem Termin`;
		const danach = 'Danach wieder zum nächsten Termin im Kalender.';
		if (!a.termine) return { ...unbekannt(rhythmus), danach };
		// Was vor dem Anlegen war, hat niemand versäumt.
		const [naechster] = offene_termine(a.termine.filter((x) => x.tag >= a.angelegtAm), { vorlauf: n, gedeckt: a.gedeckt, wichtig: a.wichtig }, jetzt);
		if (!naechster) return { stand: 'spaeter', faellig_am: null, tage: null, rechts: 'kein Termin', rhythmus, danach };
		const faellig_am = plus(naechster.tag, -n, 'tage');
		const t = tage_zwischen(h, faellig_am);
		// Wie Wöchentliches erst am Tag selbst, sonst stünde der Müll immer unter „Diese Woche“.
		const stand = t > 0 && t <= KURZ_TAGE ? 'bald' : stand_nach_tagen(t);
		// Bei langem Vorlauf nicht jeden Abend: am ersten Tag, und noch einmal kurz vor dem Termin.
		const kurz = t === 0 || tage_zwischen(h, naechster.tag) <= 1;
		return { stand, faellig_am, tage: t, rechts: rechts_nach_tagen(t, faellig_am, h), rhythmus: termin_text(naechster, h), danach, termin: naechster.tag, ...(kurz ? { kurz } : {}) };
	}

	return unbekannt('unbekannte Art');
}

/**
 * Saison mit Sonne (Pyrolyse): ab dem ersten Monat bis Ende August, fällig
 * nur an Tagen mit genug PV-Prognose. Außerhalb des Sommers hat sie keinen
 * Sinn, deshalb wird sie nie überfällig, sondern wartet auf den nächsten.
 * Ein Erledigen gilt für sein Kalenderjahr.
 */
function sonne(a: AufgabeRegel, letzte: string | null, h: string): Faelligkeit {
	const ab = Math.min(...(a.monate?.length ? a.monate : [6]));
	const rhythmus = `im Sommer ab ${a.pvMinKwh}\u00a0kWh PV`;
	const danach = 'Danach wieder im nächsten Sommer.';
	const jahr = tag(h).getUTCFullYear();
	const monat = tag(h).getUTCMonth() + 1;
	const vorbei = monat > SOMMER_BIS || (letzte !== null && tag(letzte).getUTCFullYear() >= jahr);
	const faellig_am = `${vorbei ? jahr + 1 : jahr}-${String(ab).padStart(2, '0')}-01`;
	const t = tage_zwischen(h, faellig_am);
	if (t > 0) {
		const stand: Stand = t <= 30 ? 'bald' : 'spaeter';
		const rechts = t <= 30 ? rechts_nach_tagen(t, faellig_am, h) : MONATE[ab - 1] + (vorbei ? ` ${jahr + 1}` : '');
		return { stand, faellig_am, tage: t, rechts, rhythmus, danach };
	}
	const sonnig = a.pvHeute != null && a.pvHeute >= a.pvMinKwh!;
	return sonnig
		? { stand: 'woche', faellig_am, tage: 0, rechts: 'heute sonnig', rhythmus, danach }
		: { stand: 'bald', faellig_am, tage: null, rechts: 'wartet auf Sonne', rhythmus, danach };
}

function unbekannt(rhythmus: string): Faelligkeit {
	return { stand: 'unbekannt', faellig_am: null, tage: null, rechts: 'kein Wert', rhythmus };
}

/** Tägliches, Wöchentliches und was am Kalender hängt: heute oder schon länger dran, und noch niemand hat es abgehakt. */
export const noch_offen = (f: Faelligkeit) => !!f.kurz && (f.stand === 'woche' || f.stand === 'ueberfaellig');

/** Reihenfolge der Stände: dringend zuerst. */
export const STAND_RANG: Record<Stand, number> = { ueberfaellig: 0, woche: 1, bald: 2, spaeter: 3, unbekannt: 4 };

/**
 * Sortierschlüssel innerhalb eines Stands: Tage, wo es sie gibt, sonst
 * ans Ende der Gruppe.
 */
export function vergleichen(a: Faelligkeit, b: Faelligkeit): number {
	return STAND_RANG[a.stand] - STAND_RANG[b.stand] || (a.tage ?? 999) - (b.tage ?? 999);
}
