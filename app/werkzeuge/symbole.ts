/**
 * Holt die Symbole aus Framework7 Icons und schreibt `src/lib/symbole.ts`
 * (aus Styr übernommen). Aufruf im Ordner `app/`:
 *
 *   node --experimental-strip-types werkzeuge/symbole.ts
 *
 * Ein neues Symbol: unten eine Zeile eintragen, laufen lassen, die
 * erzeugte Datei mit einchecken. Links steht der Name in Pleje, rechts
 * der Name bei Framework7 (https://framework7.io/icons/), wenn es eine
 * gefüllte Fassung gibt, als zweiter Eintrag.
 *
 * Pleje lädt die Symbole nicht zur Laufzeit und hat kein Paket dafür:
 * Es stecken nur die Pfade der Symbole in der App, die sie benutzt.
 */
import { writeFileSync } from 'node:fs';

const FASSUNG = 'v5.0.5';
const QUELLE = `https://raw.githubusercontent.com/framework7io/framework7-icons/${FASSUNG}/package/svg/`;

/** Strichstärke der Umrissfassung im Raster 56 × 56, so dick wie die Linien der übrigen Symbole. */
const STRICH = 3.4;

const SYMBOLE: Record<string, [strich: string, gefuellt?: string]> = {
	// Die vier Bereiche
	faellig: ['calendar_today'],
	geraete: ['house', 'house_fill'],
	batterien: ['battery_25'],
	material: ['cube_box', 'cube_box_fill'],

	// Stände und Quellen
	warnung: ['exclamationmark_triangle', 'exclamationmark_triangle_fill'],
	info: ['info_circle', 'info_circle_fill'],
	erledigt: ['checkmark_circle', 'checkmark_circle_fill'],
	zaehler: ['gauge'],
	wiederholen: ['arrow_2_circlepath'],
	kalender: ['calendar'],
	sanduhr: ['hourglass'],
	'ohne-netz': ['wifi_slash'],

	// Knöpfe und Marken
	person: ['person_crop_circle', 'person_crop_circle_fill'],
	haken: ['checkmark_alt'],
	kreuz: ['xmark'],
	plus: ['plus'],
	stift: ['pencil'],
	teilen: ['square_arrow_up'],
	extern: ['arrow_up_right_square'],
	notiz: ['doc_text'],
	suche: ['search'],
	leeren: ['xmark_circle_fill'],
	geraet: ['device_phone_portrait'],
	rechner: ['desktopcomputer'],

	// Arten von Geräten (lib/arten.ts)
	'art-kueche': ['flame', 'flame_fill'],
	'art-wasser': ['drop', 'drop_fill'],
	'art-luft': ['wind'],
	'art-kalt': ['snow'],
	'art-warm': ['thermometer'],
	'art-werkzeug': ['wrench', 'wrench_fill'],
	'art-garten': ['leaf_arrow_circlepath'],
	'art-regen': ['cloud_rain', 'cloud_rain_fill'],
	'art-strom': ['bolt', 'bolt_fill'],
	'art-server': ['rectangle_stack', 'rectangle_stack_fill'],
	'art-funk': ['antenna_radiowaves_left_right'],
	'art-drucker': ['printer', 'printer_fill'],
	'art-batterie': ['battery_100'],
	'art-auto': ['car_fill'],
	'art-kamera': ['videocam', 'videocam_fill'],
	'art-solar': ['sun_max', 'sun_max_fill'],
	'art-domain': ['globe'],

	// Richtungen
	'winkel-links': ['chevron_left'],
	'winkel-rechts': ['chevron_right'],
	seitenleiste: ['sidebar_left']
};

/** Abgerundetes Rechteck und Kreis als Teilpfade im Raster 56 × 56. */
const r = (x: number, y: number, b: number, h: number, e = 2) =>
	`M${x + e} ${y}h${b - 2 * e}a${e} ${e} 0 0 1 ${e} ${e}v${h - 2 * e}a${e} ${e} 0 0 1 ${-e} ${e}h${-(b - 2 * e)}a${e} ${e} 0 0 1 ${-e} ${-e}v${-(h - 2 * e)}a${e} ${e} 0 0 1 ${e} ${-e}z`;
const k = (x: number, y: number, radius: number) =>
	`M${x - radius} ${y}a${radius} ${radius} 0 1 0 ${2 * radius} 0a${radius} ${radius} 0 1 0 ${-2 * radius} 0z`;

/**
 * Selbst gezeichnet, wo Framework7 nichts Passendes hat (Haushaltsgeräte,
 * Haus und Garten). Gefüllt nach „evenodd“: ein Teilpfad in einer Fläche
 * ist ein Loch.
 */
const EIGENE: Record<string, string> = {
	'art-garagentor': 'M28 4L53 20V52H45V24H11V52H3V20Z' + r(14, 28, 28, 6) + r(14, 37, 28, 6) + r(14, 46, 28, 6),
	'art-rolladen': r(5, 3, 46, 10, 3) + r(11, 16, 34, 7) + r(11, 25, 34, 7) + r(11, 34, 34, 7) + r(5, 16, 3.5, 37, 1.5) + r(47.5, 16, 3.5, 37, 1.5) + r(11, 49, 34, 4),
	'art-fenster': r(6, 4, 44, 48, 5) + r(11, 9, 15, 17) + r(30, 9, 15, 17) + r(11, 30, 15, 17) + r(30, 30, 15, 17),
	'art-kaffee': 'M7 22H40V36C40 44 33 48 23.5 48S7 44 7 36ZM40 25C55 23 55 42 39 41L39.5 36C48 37 48 29 40 30Z' + r(14, 5, 5, 13, 2.5) + r(27, 5, 5, 13, 2.5) + r(5, 50, 38, 4),
	'art-backofen': r(5, 5, 46, 46, 7) + k(14, 14, 3) + k(24, 14, 3) + r(33, 12, 12, 4) + r(11, 22, 34, 23, 4),
	'art-dampfgarer': r(5, 21, 46, 32, 7) + r(11, 30, 34, 17, 4) + r(13, 3, 6, 14, 3) + r(25, 3, 6, 14, 3) + r(37, 3, 6, 14, 3),
	'art-spuelmaschine': r(7, 3, 42, 50, 7) + r(13, 9, 30, 5) + r(14, 21, 6, 24, 3) + r(25, 21, 6, 24, 3) + r(36, 21, 6, 24, 3),
	'art-waschmaschine': r(7, 3, 42, 50, 7) + k(15, 11, 3) + r(30, 9, 13, 4) + k(28, 34, 14) + k(28, 34, 8),
	'art-trockner': r(7, 3, 42, 50, 7) + k(15, 11, 3) + r(30, 9, 13, 4) + k(28, 34, 14) + r(20, 27, 4, 14) + r(26, 27, 4, 14) + r(32, 27, 4, 14),
	'art-dusche': 'M7 53V17C7 2 32 1 34 15H29C27 7 12 7 12 17V53ZM20 27C20 11 46 11 46 27Z' + k(24, 34, 3) + k(33, 35, 3) + k(42, 34, 3) + k(21, 45, 3) + k(33, 47, 3) + k(45, 45, 3),
	'art-einfahrt': k(28, 28, 25) + r(15, 17, 5, 22, 2.5) + r(25.5, 12, 5, 32, 2.5) + r(36, 17, 5, 22, 2.5),
	'art-hecke': 'M11 5L19 45H3ZM28 5L36 45H20ZM45 5L53 45H37Z' + r(3, 48, 50, 6, 3),
	'art-maeher': 'M3 34C3 21 14 13 29 13C44 13 53 23 53 34Z' + k(14, 39, 4.5) + k(40, 39, 7) + 'M3 54L7 46L11 54L15 46L19 54L23 46L27 54L31 48L35 54L39 48L43 54L47 46L51 54Z' + r(31, 19, 11, 5),
	'art-saugroboter': k(28, 28, 24.5) + 'M10.42 19.8A19.4 19.4 0 0 1 45.58 19.8A1.7 1.7 0 0 1 42.5 21.24A16 16 0 0 0 13.5 21.24A1.7 1.7 0 0 1 10.42 19.8Z' + k(28, 28, 9) + k(28, 28, 4),
	'art-rauchmelder': r(4, 9, 48, 12, 5) + 'M10 24H46C46 40 38 47 28 47S10 40 10 24Z' + k(28, 34, 4),
	'art-wasserhahn': r(17, 4, 22, 6, 3) + r(25, 11, 6, 9, 1) + 'M4 21H37C47 21 52 27 52 38H41C41 34 39 32 35 32H4Z' + 'M46.5 41C50 46 51 48 51 50.5a4.5 4.5 0 0 1 -9 0C42 48 43 46 46.5 41Z',
	'art-muell': r(20, 3, 16, 10, 4) + r(24.5, 7.5, 7, 5.5, 1) + r(5, 11, 46, 6.5, 3) + 'M9.500 21.500H46.500L43.700 48.700a5 5 0 0 1 -5 4.500H17.300a5 5 0 0 1 -5 -4.500Z' + r(20, 28, 4.5, 18, 2.2) + r(31.5, 28, 4.5, 18, 2.2),
	'art-pumpe': k(23, 33, 18) + k(23, 33, 7) + r(27, 5, 25, 9, 2) + r(6, 52, 34, 4),
	'art-bewaesserung': r(23, 34, 10, 18, 2) + r(14, 50, 28, 5, 2) + k(28, 26, 5) + k(17, 18, 3.5) + k(39, 18, 3.5) + k(28, 10, 3.5) + k(7, 27, 3.5) + k(49, 27, 3.5) + k(10, 8, 3.5) + k(46, 8, 3.5),
	'art-napf': 'M4.8 33.500H51.200C52.8 33.5 53.7 34.7 53.3 36.200L50.1 47.900C49.3 50.7 47.3 52.2 44.4 52.200H11.600C8.7 52.2 6.7 50.7 5.9 47.900L2.7 36.200C2.3 34.7 3.2 33.5 4.8 33.500ZM28 3.500C32.88 10.25 35.88 15.74 35.88 20.62a7.88 7.88 0 0 1 -15.75 0C20.12 15.74 23.12 10.25 28 3.500Z',
	'art-katze': 'M11.2 4.400C12.6 4 14 4.4 15.2 5.500L23.4 13C26.4 12.4 29.6 12.4 32.6 13L40.8 5.500C42 4.4 43.4 4 44.8 4.400C46.5 4.9 47.5 6.4 47.6 8.400L48.3 22.500C48.5 26.6 51 29.2 51 34.400C51 44.9 41 52 28 52S5 44.9 5 34.400C5 29.2 7.5 26.6 7.7 22.500L8.4 8.400C8.5 6.4 9.5 4.9 11.2 4.400Z' + k(18.6, 31.5, 3.3) + k(37.4, 31.5, 3.3) + 'M24.6 38.300H31.400C32.5 38.3 32.9 39.4 32.2 40.200L29.2 43.300C28.5 44 27.5 44 26.8 43.300L23.8 40.200C23.1 39.4 23.5 38.3 24.6 38.300Z',
};

/**
 * Ein Symbol als Text für die erzeugte Datei: der Pfad auf zwei
 * Nachkommastellen und ohne Leerraum. Die wenigen Symbole, die
 * Framework7 selbst gezeichnet hat (Haken, Keule), sind in ihrer Datei
 * verschoben und füllen teils nach der Regel „evenodd“ – beides kommt
 * dann als Objekt mit.
 */
async function symbol(angabe: string): Promise<string> {
	const [name, art] = angabe.split('/');
	const antwort = await fetch(`${QUELLE}${name}.svg`);
	if (!antwort.ok) throw new Error(`${name}: ${antwort.status}`);
	const svg = await antwort.text();
	if (!svg.includes('viewBox="0 0 56 56"')) throw new Error(`${name}: anderes Raster als 56 × 56`);
	const pfade = [...svg.matchAll(/<path\b([^>]*?)\sd="([^"]+)"([^>]*)>/g)];
	if (pfade.length !== 1) throw new Error(`${name}: ${pfade.length} Pfade statt einem`);
	const merkmale = `${pfade[0][1]} ${pfade[0][3]}`;
	const fremd = merkmale.replace(/fill-rule="evenodd"|transform="translate\([^)]*\)"|\//g, '').trim();
	if (fremd || /<g\b/.test(svg)) throw new Error(`${name}: unbekannter Aufbau (${fremd || 'Gruppe'})`);

	const d = pfade[0][2]
		.replace(/-?\d+\.\d+/g, (z) => String(Number(Number(z).toFixed(2))))
		.replace(/\s*([A-Za-z,])\s*/g, '$1')
		.replace(/\s+/g, ' ')
		.trim();
	const versatz = merkmale.match(/transform="translate\(([-\d.]+)[ ,]+([-\d.]+)\)"/);
	const gerade = merkmale.includes('fill-rule="evenodd"');
	if (!versatz && !gerade && !art) return `'${d}'`;
	const teile = [`d: '${d}'`];
	if (versatz) teile.push(`versatz: [${Number(versatz[1])}, ${Number(versatz[2])}]`);
	if (art === 'umriss') teile.push(`umriss: ${STRICH}`);
	else if (gerade) teile.push('gerade: true');
	return `{ ${teile.join(', ')} }`;
}

const zeilen: string[] = [];
for (const [name, [strich, gefuellt]] of Object.entries(SYMBOLE)) {
	const schluessel = /^[a-z]+$/.test(name) ? name : `'${name}'`;
	zeilen.push(`\t// ${strich}${gefuellt ? `, ${gefuellt}` : ''}`);
	zeilen.push(
		gefuellt
			? `\t${schluessel}: { strich: ${await symbol(strich)}, gefuellt: ${await symbol(gefuellt)} },`
			: `\t${schluessel}: { strich: ${await symbol(strich)} },`
	);
}

for (const [name, d] of Object.entries(EIGENE)) {
	zeilen.push('\t// eigene Zeichnung');
	zeilen.push(`\t'${name}': { strich: { d: '${d}', gerade: true } },`);
}

const datei = `/**
 * Symbole aus Framework7 Icons ${FASSUNG}, je Symbol ein Pfad im Raster
 * 56 × 56. ERZEUGT von \`werkzeuge/symbole.ts\` – nicht von Hand ändern,
 * sondern dort eine Zeile eintragen und neu erzeugen.
 *
 * Framework7 Icons, https://github.com/framework7io/framework7-icons
 *
 * The MIT License (MIT)
 *
 * Copyright (c) 2016 Vladimir Kharlampidi
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of
 * this software and associated documentation files (the "Software"), to deal in
 * the Software without restriction, including without limitation the rights to
 * use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
 * the Software, and to permit persons to whom the Software is furnished to do so,
 * subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
 * FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
 * COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
 * IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
 * CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */
/**
 * Meist nur der Pfad. Verschobene oder nach „evenodd“ gefüllte Symbole
 * bringen das mit; \`umriss\` zeichnet den Pfad als Linie dieser Stärke
 * statt als Fläche.
 */
export type Symbolpfad = string | { d: string; versatz?: [number, number]; gerade?: true; umriss?: number };

export const SYMBOLE = {
${zeilen.join('\n')}
} satisfies Record<string, { strich: Symbolpfad; gefuellt?: Symbolpfad }>;

export type Symbolname = keyof typeof SYMBOLE;
`;

writeFileSync(new URL('../src/lib/symbole.ts', import.meta.url), datei);
console.log(`${Object.keys(SYMBOLE).length + Object.keys(EIGENE).length} Symbole, ${Math.round(datei.length / 1024)} kB`);
