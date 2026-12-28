// Aus app/ starten: node werkzeuge/gemeinsam.mjs [--pruefen] ../../vink ../../kvit ../../styr
// Ohne weitere Ordner wird nur die Quelle bearbeitet.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const hier = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const pruefen = args[0] === '--pruefen';
if (pruefen) args.shift();
const dateien = [
	'src/lib/nachbar.ts', 'src/lib/server/klopfen.ts', 'src/lib/server/kurz.ts',
	'tests/nachbar.test.ts', 'tests/klopfen_gemeinsam.ts', 'tests/gemeinsam.test.ts'
];
const inhalt = new Map(dateien.map((pfad) => [pfad, readFileSync(resolve(hier, pfad))]));
const sha256 = Object.fromEntries([...inhalt].map(([pfad, daten]) =>
	[pfad, createHash('sha256').update(daten).digest('hex')]));
const quelle = 'https://github.com/bryggers/pleje/tree/main/app';
inhalt.set('gemeinsam.json', Buffer.from(JSON.stringify({ quelle, sha256 }, null, 2) + '\n'));

for (const ziel of [hier, ...args.map((ordner) => resolve(ordner, 'app'))]) {
	const { name } = JSON.parse(readFileSync(resolve(ziel, 'package.json'), 'utf8'));
	if (ziel !== hier && !['kvit', 'vink', 'styr'].includes(name)) throw Error('Unbekanntes Ziel: ' + ziel);
	for (const [pfad, daten] of inhalt) {
		const ort = resolve(ziel, pfad);
		if (ziel === hier && pfad !== 'gemeinsam.json') continue;
		if (!pruefen) writeFileSync(ort, daten);
		if (!readFileSync(ort).equals(daten)) throw Error(ort + ' weicht von Pleje ab');
	}
}

// Der Dienst läuft auch mit älteren App-Abbildern. Zum Installieren reicht
// weiterhin eine Compose-Datei. Compose braucht doppelte Dollarzeichen.
const skript = readFileSync(resolve(hier, 'werkzeuge/sicherung.sh'), 'utf8').trimEnd()
	.split('\n').map((zeile) => zeile && '      ' + zeile.replaceAll('$', () => '$$')).join('\n');
for (const ziel of [hier, ...args.map((ordner) => resolve(ordner, 'app'))]) {
	const pfad = resolve(ziel, '../docker/docker-compose.yml');
	const alt = readFileSync(pfad, 'utf8');
	const block = /(\n  nachtprogramm:\n    content: \|\n)(?:      .*\n|\n)*/;
	const neu = alt.replace(block, (_, kopf) => kopf + skript + '\n');
	if (!block.test(alt)) throw Error('Sicherung fehlt: ' + pfad);
	if (!pruefen) writeFileSync(pfad, neu);
	if (readFileSync(pfad, 'utf8') !== neu) throw Error('Sicherung weicht ab: ' + pfad);
}
