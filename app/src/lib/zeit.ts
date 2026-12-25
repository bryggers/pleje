/**
 * Zeiten so, wie man sie liest: „seit 2 Std. 13 Min.“, „vor 5 Min.“,
 * „Heute“, „Gestern“, „Mo., 15. Dez.“. Immer in Berlin, auch wenn der
 * Mac gerade woanders steht.
 */
const ZONE = 'Europe/Berlin';

const uhr = new Intl.DateTimeFormat('de-DE', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' });
const tag_kurz = new Intl.DateTimeFormat('de-DE', {
	timeZone: ZONE,
	weekday: 'short',
	day: 'numeric',
	month: 'short'
});
const tag_lang = new Intl.DateTimeFormat('de-DE', {
	timeZone: ZONE,
	weekday: 'long',
	day: 'numeric',
	month: 'long',
	year: 'numeric'
});
const stunde_fmt = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', hourCycle: 'h23' });
const schluessel = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

export const als_datum = (d: Date | string) => (typeof d === 'string' ? new Date(d) : d);

export function uhrzeit(d: Date | string): string {
	return uhr.format(als_datum(d));
}

/** JJJJ-MM-TT in Berlin, zum Gruppieren nach Tagen. */
export function tag_schluessel(d: Date | string): string {
	return schluessel.format(als_datum(d));
}

/** „Heute“, „Gestern“ oder „Mo., 15. Dez.“ */
export function tag_name(d: Date | string, jetzt = new Date()): string {
	// In Kalendertagen, nicht 24 Stunden zurück: Zur Zeitumstellung hat ein Tag 23 oder 25.
	const tage = tage_seit(d, jetzt);
	return tage === 0 ? 'Heute' : tage === 1 ? 'Gestern' : tag_kurz.format(als_datum(d));
}

export function tag_ausgeschrieben(d: Date | string): string {
	return tag_lang.format(als_datum(d));
}

/** Zeitpunkt kurz: „14:32“ heute, sonst „Gestern, 14:32“ oder „Mo., 15. Dez., 14:32“. */
export function zeitpunkt(d: Date | string, jetzt = new Date()): string {
	const t = tag_name(d, jetzt);
	return t === 'Heute' ? uhrzeit(d) : `${t}, ${uhrzeit(d)}`;
}

/** Dauer in Worten, grob: „45 Sek.“, „12 Min.“, „2 Std. 13 Min.“, „3 Tg. 4 Std.“ */
export function dauer(ms: number): string {
	const s = Math.max(0, Math.round(ms / 1000));
	if (s < 60) return `${s} Sek.`;
	const m = Math.floor(s / 60);
	if (m < 60) return `${m} Min.`;
	const h = Math.floor(m / 60);
	if (h < 24) return m % 60 ? `${h} Std. ${m % 60} Min.` : `${h} Std.`;
	const t = Math.floor(h / 24);
	return h % 24 ? `${t} Tg. ${h % 24} Std.` : `${t} Tg.`;
}

/** Dauer ausgeschrieben für Vorlesen: „2 Stunden 13 Minuten“. */
export function dauer_vorlesen(ms: number): string {
	// Einzahl für „1“: „1 Stunde 5 Minuten“, nicht „1 Stunden“.
	return dauer(ms)
		.replace(/\b1 Sek\./, '1 Sekunde')
		.replace(/\b1 Min\./, '1 Minute')
		.replace(/\b1 Std\./, '1 Stunde')
		.replace(/\b1 Tg\./, '1 Tag')
		.replace('Sek.', 'Sekunden')
		.replace('Min.', 'Minuten')
		.replace('Std.', 'Stunden')
		.replace('Tg.', 'Tage');
}

/** „vor 5 Min.“, „gerade eben“ */
export function vor(d: Date | string, jetzt = new Date()): string {
	const ms = jetzt.getTime() - als_datum(d).getTime();
	if (ms < 45_000) return 'gerade eben';
	return `vor ${dauer(ms)}`;
}

/** Nächster Zeitpunkt „Stunde:00“ in Berlin, frühestens in einer Stunde (für „Bis morgen früh“). */
export function naechste_stunde_berlin(stunde: number, jetzt = new Date()): Date {
	for (let tage = 0; tage <= 2; tage++) {
		const tag = tag_schluessel(new Date(jetzt.getTime() + tage * 86400000));
		for (const versatz of ['+01:00', '+02:00']) {
			const d = new Date(`${tag}T${String(stunde).padStart(2, '0')}:00:00${versatz}`);
			// formatToParts: de-DE schreibt bei der Stunde allein „08 Uhr“.
			const h = Number(stunde_fmt.formatToParts(d).find((t) => t.type === 'hour')?.value);
			if (h === stunde && tag_schluessel(d) === tag && d.getTime() > jetzt.getTime() + 3600_000) return d;
		}
	}
	return new Date(jetzt.getTime() + 12 * 3600_000);
}

const stunde_berlin = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: 'numeric', hourCycle: 'h23' });

/** Die volle Stunde in Berlin, 0–23. */
export function stunde_in_berlin(jetzt = new Date()): number {
	return Number(stunde_berlin.formatToParts(jetzt).find((t) => t.type === 'hour')?.value ?? 12);
}

/**
 * Liegt die Stunde in der Nachtruhe von `von` bis `bis` (volle Stunden)?
 * Über Mitternacht (22 bis 7) wie am Tag (13 bis 15). Gleich = aus.
 */
export function in_ruhe(von: number | null, bis: number | null, jetzt = new Date()): boolean {
	if (von === null || bis === null || von === bis) return false;
	const h = stunde_in_berlin(jetzt);
	return von < bis ? h >= von && h < bis : h >= von || h < bis;
}

/** „Guten Morgen“ … „Gute Nacht“, nach der Uhrzeit in Berlin. */
export function gruss(jetzt = new Date()): string {
	const h = stunde_in_berlin(jetzt);
	if (h >= 5 && h < 11) return 'Guten Morgen';
	if (h >= 11 && h < 17) return 'Hallo';
	if (h >= 17 && h < 22) return 'Guten Abend';
	return 'Gute Nacht';
}

/** Ganze Tage, grob: „heute“, „gestern“, „seit 3 Tagen“ – für die Ruhe-Serie. */
export function tage_seit(d: Date | string, jetzt = new Date()): number {
	const tag = (x: Date) => new Date(`${tag_schluessel(x)}T12:00:00Z`).getTime();
	return Math.round((tag(jetzt) - tag(als_datum(d))) / 86400_000);
}
