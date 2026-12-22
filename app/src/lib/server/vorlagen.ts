/** Geräte aus Vorlagen anlegen (lib/vorlagen.ts), mit Räumen und Aufgaben. */
import { max } from 'drizzle-orm';
import { db } from './db';
import { aufgabe, geraet, raum } from './db/schema';
import { geaendert } from './ereignisse';
import { vorlage_finden, type Vorlage } from '#lib/vorlagen';

const klein = (t: string) => t.trim().toLocaleLowerCase('de');

/** Namen, die es schon gibt: Die bietet die Auswahl nicht noch einmal an. */
export const geraete_namen = async () => (await db.select({ name: geraet.name, aktiv: geraet.aktiv }).from(geraet)).filter((g) => g.aktiv).map((g) => g.name);

export async function vorlagen_anlegen(namen: string[]): Promise<number> {
	const vorhanden = new Set((await geraete_namen()).map(klein));
	const neu = [...new Set(namen)].map(vorlage_finden).filter((v): v is Vorlage => v !== null && !vorhanden.has(klein(v.name)));
	if (!neu.length) return 0;
	await db.transaction(async (tx) => {
		const raeume = new Map((await tx.select().from(raum)).map((r) => [klein(r.name), r.id]));
		let [{ n: reihe }] = await tx.select({ n: max(raum.reihenfolge) }).from(raum);
		for (const v of neu) {
			let raumId = raeume.get(klein(v.raum));
			if (raumId === undefined) {
				reihe = (reihe ?? 0) + 1;
				[{ id: raumId }] = await tx.insert(raum).values({ name: v.raum, reihenfolge: reihe }).returning({ id: raum.id });
				raeume.set(klein(v.raum), raumId);
			}
			const [g] = await tx.insert(geraet).values({ name: v.name, art: v.art, raumId }).returning({ id: geraet.id });
			await tx.insert(aufgabe).values(
				v.aufgaben.map((a) => ({
					geraetId: g.id,
					titel: a.titel,
					wichtig: a.wichtig ?? false,
					notiz: a.notiz ?? null,
					...('alle' in a
						? { art: 'intervall', intervallWert: a.alle[0], intervallEinheit: a.alle[1] }
						: { art: 'saison', monate: a.monate, wetter: a.wetter ?? null })
				}))
			);
		}
	});
	geaendert('pflege');
	return neu.length;
}
