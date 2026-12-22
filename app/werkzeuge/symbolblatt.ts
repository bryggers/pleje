/**
 * Zeigt alle Gerätearten mit ihrem Symbol als Seite, zum Ansehen:
 * `node --experimental-strip-types werkzeuge/symbolblatt.ts <ziel.html>`
 */
import { writeFileSync } from 'node:fs';
import { ARTEN } from '../src/lib/arten.ts';
import { SYMBOLE, type Symbolpfad } from '../src/lib/symbole.ts';

const pfad = (p: Symbolpfad) => {
	const o = typeof p === 'string' ? { d: p } : p;
	const v = 'versatz' in o && o.versatz ? ` transform="translate(${o.versatz.join(' ')})"` : '';
	return `<path d="${o.d}"${v}${'gerade' in o && o.gerade ? ' fill-rule="evenodd"' : ''}/>`;
};
const kacheln = Object.values(ARTEN).map((a) => {
	const s = SYMBOLE[a.symbol] as { strich: Symbolpfad; gefuellt?: Symbolpfad };
	return `<figure><div style="background:${a.farbe}"><svg viewBox="0 0 56 56">${pfad(s.gefuellt ?? s.strich)}</svg></div><figcaption>${a.name}</figcaption></figure>`;
});
writeFileSync(
	process.argv[2],
	`<!doctype html><meta charset="utf-8"><title>Pleje Symbole</title><style>body{font:13px system-ui;display:flex;flex-wrap:wrap;gap:14px;padding:20px;background:#fff}figure{margin:0;width:96px;text-align:center}div{width:64px;height:64px;border-radius:15px;margin:0 auto 6px;display:grid;place-items:center}svg{width:40px;height:40px;fill:#fff}</style>${kacheln.join('')}`
);
