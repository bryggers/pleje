/**
 * Testdaten für die Entwicklung, nur in eine leere Datenbank:
 *
 *   npm run db:testdaten
 *
 * Geräte und Aufgaben kommen aus den Vorlagen (lib/vorlagen.ts), dazu
 * einige nach Werten aus lib/server/probedaten.ts, Erledigtes und
 * Material. Alles ausgedacht; Daten sind relativ zu heute, damit immer
 * etwas fällig ist.
 */
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { aufgabe, bestellung, erledigt, geraet, material, raum } from '../src/lib/server/db/schema.ts';
import { VORLAGEN } from '../src/lib/vorlagen.ts';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL fehlt. Siehe .env.lokal.example');
const verbindung = postgres(url, { max: 1 });
const db = drizzle(verbindung);

if ((await db.select({ id: geraet.id }).from(geraet).limit(1)).length) {
	console.log('Es gibt schon Geräte, nichts angelegt.');
	await verbindung.end();
	process.exit(0);
}

const vor = (tage: number) => new Date(Date.now() - tage * 86400e3).toISOString().slice(0, 10);

/** Welche Vorlagen, und vor wie vielen Tagen ihre Aufgaben zuletzt gemacht wurden. */
const AUSWAHL: Record<string, Record<string, number[]>> = {
	Spülmaschine: { 'Sieb reinigen': [26, 58], Maschinenreiniger: [40] },
	Dunstabzug: { 'Fettfilter reinigen': [57] },
	Kühlschrank: { 'Auswischen und Ablauf prüfen': [70] },
	Dusche: { 'Abfluss reinigen': [12, 44], 'Duschkopf entkalken': [80] },
	Waschmaschine: { 'Trommel bei 60 Grad reinigen': [20] },
	Trockner: { 'Wärmetauscher reinigen': [97] },
	Rauchmelder: { Testen: [300] },
	Heizung: { 'Wasserdruck prüfen': [95] },
	Lüftungsanlage: { 'Filter tauschen': [189] },
	'Computer und Server': { 'Updates einspielen': [27, 60], 'Sicherung probeweise zurückspielen': [90] },
	Außenwasserhahn: {},
	Dachrinne: {},
	Fenster: {},
	Hecke: {},
	Auto: { Hauptuntersuchung: [500], 'Ölstand und Luftdruck prüfen': [60] }
};

const raeume = new Map<string, number>();
async function raum_id(name: string) {
	if (!raeume.has(name)) {
		const [r] = await db.insert(raum).values({ name, reihenfolge: raeume.size }).returning({ id: raum.id });
		raeume.set(name, r.id);
	}
	return raeume.get(name)!;
}

const [filter] = await db.insert(material).values({ name: 'Filterset G4 und F7', bestand: 0 }).returning();
const [kaffee_entkalker] = await db.insert(material).values({ name: 'Entkalker', bestand: 2, erinnernAb: 1 }).returning();
await db.insert(bestellung).values({ materialId: filter.id, menge: 1, bestelltAm: vor(2) });

const alle = VORLAGEN.flatMap((g) => g.geraete);
let zahl = 0;
for (const [name, zuletzt] of Object.entries(AUSWAHL)) {
	const v = alle.find((x) => x.name === name);
	if (!v) throw new Error(`Vorlage „${name}“ gibt es nicht.`);
	const [g] = await db.insert(geraet).values({ name, art: v.art, raumId: await raum_id(v.raum) }).returning({ id: geraet.id });
	for (const a of v.aufgaben) {
		const [n] = await db
			.insert(aufgabe)
			.values({
				geraetId: g.id,
				titel: a.titel,
				wichtig: a.wichtig ?? false,
				notiz: a.notiz ?? null,
				...('alle' in a ? { art: 'intervall', intervallWert: a.alle[0], intervallEinheit: a.alle[1] } : { art: 'saison', monate: a.monate, wetter: a.wetter ?? null }),
				...(name === 'Lüftungsanlage'
					? { materialId: filter.id, materialMenge: 1, anleitung: 'Anlage ausschalten\nDeckel öffnen, beide Filter herausziehen\nNeue Filter einsetzen, Pfeil in Luftrichtung\nFilteranzeige zurücksetzen', teilenummer: 'G4/F7 160er' }
					: {})
			})
			.returning({ id: aufgabe.id });
		zahl++;
		for (const tage of zuletzt[a.titel] ?? []) await db.insert(erledigt).values({ aufgabeId: n.id, am: vor(tage), ...(a.titel === 'Filter tauschen' ? { notiz: 'Beide Filter getauscht.', kostenCent: 3890 } : {}) });
	}
}

/** Nach Werten aus Home Assistant, die Zahlen dazu stehen in den Probedaten. */
const NACH_WERTEN: [string, string, string, Omit<typeof aufgabe.$inferInsert, 'geraetId'>][] = [
	['Kaffeevollautomat', 'kaffee', 'Küche', { titel: 'Entkalken', art: 'zaehler', entity: 'sensor.kaffeemaschine_getraenke_bis_entkalken', schwelle: 0, richtung: 'ab', vorwarnung: 50, einheit: 'Getränke', materialId: kaffee_entkalker.id, materialMenge: 1 }],
	['Mähroboter', 'maeher', 'Draußen', { titel: 'Klingen tauschen', art: 'zaehler', entity: 'sensor.maehroboter_klingen_verschleiss', schwelle: 90, richtung: 'auf', vorwarnung: 80, einheit: '%' }],
	['Drucker', 'drucker', 'Büro', { titel: 'Patronen', art: 'zaehler', entity: 'sensor.drucker_schwarz, sensor.drucker_cyan, sensor.drucker_magenta, sensor.drucker_gelb', schwelle: 10, richtung: 'ab', vorwarnung: 25, einheit: '%', notiz: 'Es zählt die leerste der vier Patronen.' }],
	['Spülmaschine', '', '', { titel: 'Salz und Klarspüler', art: 'laeufe', entity: 'sensor.spuelmaschine_zyklen', schwelle: 60, einheit: 'Läufe' }]
];
for (const [name, art, raumname, werte] of NACH_WERTEN) {
	const vorhanden = (await db.select().from(geraet)).find((g) => g.name === name);
	const id = vorhanden?.id ?? (await db.insert(geraet).values({ name, art, raumId: await raum_id(raumname) }).returning({ id: geraet.id }))[0].id;
	await db.insert(aufgabe).values({ ...werte, geraetId: id });
	zahl++;
}

// Mit jedem Lauf der Spülmaschine und mit jeder Tasse Kaffee eins weniger.
const kennung = async (name: string) => (await db.select().from(geraet)).find((g) => g.name === name)!.id;
await db.insert(material).values([
	{ name: 'Spülmaschinentabs', bestand: 8, geraetId: await kennung('Spülmaschine'), entity: 'sensor.spuelmaschine_zyklen', erinnernAb: 10 },
	{ name: 'Kaffee', bestand: 70, einheit: 'Tassen', geraetId: await kennung('Kaffeevollautomat'), entity: 'sensor.kaffeemaschine_tassen', erinnernAb: 40 }
]);

// „Filter kaufen“ zwei Wochen vor „Filter tauschen“.
const lueftung = (await db.select().from(geraet)).find((g) => g.name === 'Lüftungsanlage')!;
const tauschen = (await db.select().from(aufgabe)).find((a) => a.geraetId === lueftung.id)!;
await db.insert(aufgabe).values({ geraetId: lueftung.id, titel: 'Filter kaufen', art: 'vorlauf', bezugAufgabeId: tauschen.id, vorlaufTage: 14 });

console.log(`${raeume.size} Räume, ${(await db.select().from(geraet)).length} Geräte, ${zahl + 1} Aufgaben angelegt.`);
await verbindung.end();
