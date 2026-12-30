// Aus app/ starten: node werkzeuge/gemeinsam.mjs [--pruefen] ../../vink ../../kvit ../../styr
// Ohne weitere Ordner wird nur die Quelle bearbeitet.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const hier = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const pruefen = args[0] === '--pruefen';
if (pruefen) args.shift();
const dateien = [
	'src/lib/adresse.ts', 'src/lib/nachbar.ts', 'src/lib/server/klopfen.ts', 'src/lib/server/kurz.ts',
	'tests/adresse.test.ts', 'tests/nachbar.test.ts', 'tests/klopfen_gemeinsam.ts', 'tests/gemeinsam.test.ts'
];
const inhalt = new Map(dateien.map((pfad) => [pfad, readFileSync(resolve(hier, pfad))]));
const sha256 = Object.fromEntries([...inhalt].map(([pfad, daten]) =>
	[pfad, createHash('sha256').update(daten).digest('hex')]));
const quelle = 'https://github.com/bryggers/pleje/tree/main/app';
// Der Dienst läuft auch mit älteren App-Abbildern. Zum Installieren reicht
// weiterhin eine Compose-Datei. Compose braucht doppelte Dollarzeichen. Er steht
// im entrypoint und nicht unter `configs`: Das kennt erst Compose 2.24, und auf
// einer Synology läuft 2.20.
const skript = readFileSync(resolve(hier, 'werkzeuge/sicherung.sh'), 'utf8').trimEnd()
	.split('\n').map((zeile) => (zeile && '        ' + zeile.replaceAll('$', () => '$$')) + '\n').join('');
const sicherung = createHash('sha256').update(skript).digest('hex');
inhalt.set('gemeinsam.json', Buffer.from(JSON.stringify({ quelle, sha256, sicherung }, null, 2) + '\n'));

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

const compose = [hier, ...args.map((ordner) => resolve(ordner, 'app'))].flatMap((ziel) =>
	['docker/docker-compose.yml', 'docker/beispiele/komplett/docker-compose.yml'].map((pfad) => resolve(ziel, '..', pfad)));
for (const pfad of compose.filter(existsSync)) {
	const alt = readFileSync(pfad, 'utf8');
	// Anfang, Ende und Start müssen genau einmal da sein. Fehlte eins, sicherte der Container still nichts.
	const block = /(\n        cat > \/nachtprogramm <<'ENDE'\n)(?:        (?!ENDE\n).*\n|\n)*(        ENDE\n        exec sh \/nachtprogramm "\$\$@"\n)/g;
	if (alt.match(block)?.length !== 1) throw Error('Sicherung fehlt: ' + pfad);
	const neu = alt.replace(block, (_, kopf, ende) => kopf + skript + ende);
	if (!pruefen) writeFileSync(pfad, neu);
	if (readFileSync(pfad, 'utf8') !== neu) throw Error('Sicherung weicht ab: ' + pfad);
}
