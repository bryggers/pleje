/**
 * Datenmodell von Pleje (2026-12-20, Phase 1).
 *
 * - `benutzer`, `benutzer_bild`, `sitzung`, `einladung`, `passwort_link`:
 *   wie in Styr. Angemeldet wird mit lokalem Konto, über OIDC oder über
 *   Home Assistant (Ingress).
 * - `haushalt`: die Kennung dieser Instanz. `api_schluessel`: Zugänge für
 *   Home Assistant, Styr und eigene Skripte (docs/api.md).
 * - `raum`: wo etwas steht, für die Gruppen der Geräteliste.
 * - `geraet`: alles, was gepflegt wird. Auch Dinge ohne Strom
 *   (Dachrinne, Garagentor) und Abläufe am Server (Update-Runde): Jede
 *   Aufgabe hängt an genau einem Gerät, das hält die Ansichten einfach.
 * - `aufgabe`: was wann zu tun ist. Vier Arten (lib/faellig.ts):
 *   `intervall`, `saison`, `zaehler`, `laeufe`.
 * - `erledigt`: jedes Erledigen, von Hand oder später von HA erkannt.
 * - `material`, `bestellung`: Verbrauchsmaterial mit Bestand und was
 *   davon unterwegs ist (lib/material.ts).
 * - `batteriewechsel`: Wechsel an Batteriegeräten aus HA (Battery Notes).
 *   Die Geräte selbst liegen in HA, nicht hier.
 */
import {
	boolean,
	customType,
	date,
	index,
	doublePrecision,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	real,
	serial,
	smallint,
	text,
	timestamp,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';
import type { Freigaben } from '../../ha_freigaben';
import { sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

/** `bytea` für das Profilbild; postgres-js liefert und nimmt Bytes. */
const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
	dataType: () => 'bytea'
});

/**
 * Personen. Drei Wege hinein, auch mehrere zugleich:
 * - OpenID Connect: `oidc_sub` ist der unveränderliche Schlüssel aus dem
 *   ID-Token; Name, E-Mail und Bild kommen vom Anbieter.
 * - Lokal: `passwort_hash` (Argon2id, lib/server/passwort.ts).
 * - Home Assistant Ingress: `ha_benutzer_id` (lib/server/ingress.ts).
 */
export const benutzer = pgTable(
	'benutzer',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		oidcSub: text('oidc_sub'),
		haBenutzerId: text('ha_benutzer_id'),
		passwortHash: text('passwort_hash'),
		benutzername: text('benutzername').notNull(),
		anzeigename: text('anzeigename').notNull(),
		email: text('email'),
		/** `picture` vom Anbieter (nur http/https), Quelle für `benutzer_bild`. */
		bildUrl: text('bild_url'),
		/** Letzter gelungener Abgleich mit der Userinfo (lib/server/abgleich.ts). */
		abgeglichenAm: timestamp('abgeglichen_am', { withTimezone: true }),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow(),
		zuletztGesehenAm: timestamp('zuletzt_gesehen_am', { withTimezone: true }),
		/** Aus dem Haushalt entfernt: Die Zeile bleibt für den Verlauf, anmelden geht nicht mehr. */
		entferntAm: timestamp('entfernt_am', { withTimezone: true })
	},
	(t) => [
		uniqueIndex('benutzer_oidc_sub_idx').on(t.oidcSub),
		uniqueIndex('benutzer_ha_benutzer_id_idx').on(t.haBenutzerId),
		// Lokale Konten melden sich mit dem Namen an, groß/klein egal.
		uniqueIndex('benutzer_lokal_name_idx')
			.on(sql`lower(${t.benutzername})`)
			.where(sql`${t.passwortHash} is not null`)
	]
);
export type Benutzer = typeof benutzer.$inferSelect;

/** Einladungslink /einladung/<token>: sieben Tage, einmal; gespeichert ist nur der SHA-256. */
export const einladung = pgTable('einladung', {
	id: uuid('id').primaryKey().defaultRandom(),
	tokenHash: text('token_hash').notNull().unique(),
	angelegtVon: uuid('angelegt_von')
		.notNull()
		.references(() => benutzer.id, { onDelete: 'cascade' }),
	angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow(),
	laeuftAbAm: timestamp('laeuft_ab_am', { withTimezone: true }).notNull(),
	eingeloestVon: uuid('eingeloest_von').references(() => benutzer.id, { onDelete: 'set null' }),
	eingeloestAm: timestamp('eingeloest_am', { withTimezone: true })
});
export type Einladung = typeof einladung.$inferSelect;

/** Link zum Neusetzen des Passworts eines lokalen Kontos: einmal, 24 Stunden. */
export const passwortLink = pgTable('passwort_link', {
	id: uuid('id').primaryKey().defaultRandom(),
	tokenHash: text('token_hash').notNull().unique(),
	benutzerId: uuid('benutzer_id')
		.notNull()
		.references(() => benutzer.id, { onDelete: 'cascade' }),
	angelegtVon: uuid('angelegt_von').references(() => benutzer.id, { onDelete: 'set null' }),
	angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow(),
	laeuftAbAm: timestamp('laeuft_ab_am', { withTimezone: true }).notNull(),
	eingeloestAm: timestamp('eingeloest_am', { withTimezone: true })
});

/** Genau eine Zeile (id 1): die Kennung dieser Instanz für Home Assistant und Styr. */
export const haushalt = pgTable('haushalt', {
	id: smallint('id').primaryKey().default(1),
	instanzId: uuid('instanz_id').notNull().defaultRandom(),
	name: text('name')
});

/** Einzelne Einstellungen des Haushalts (lib/server/einstellung.ts), fehlt eine, gilt der Standard. */
export const einstellung = pgTable('einstellung', {
	schluessel: text('schluessel').primaryKey(),
	wert: text('wert').notNull()
});

/**
 * Schlüssel für `/api/v1/` (docs/api.md). Sie gehören dem Haushalt, nicht
 * einer Person: Was darüber erledigt wird, trägt den Namen des Schlüssels
 * („Home Assistant“). Gespeichert ist nur der SHA-256.
 */
export const apiSchluessel = pgTable('api_schluessel', {
	id: uuid('id').primaryKey().defaultRandom(),
	name: text('name').notNull(),
	hash: text('hash').notNull().unique(),
	/** Die ersten Zeichen, zum Wiedererkennen. */
	anfang: text('anfang').notNull(),
	/** `haushalt` (alles) oder `lesen`. */
	bereich: text('bereich').notNull().default('haushalt'),
	/** Freigaben der Integration. Andere Programme behalten ihren eigenen API-Vertrag. */
	haFreigaben: jsonb('ha_freigaben').$type<Freigaben>(),
	/** Vom Verbund ausgestellt für diese App (`styr`); „Trennen“ löscht ihn mit. */
	fuer: text('fuer'),
	/** Über diesen Schlüssel eingetauscht (Home Assistant vermittelt); wird er widerrufen, geht der hier mit. */
	ueberId: uuid('ueber_id').references((): AnyPgColumn => apiSchluessel.id, { onDelete: 'cascade' }),
	angelegtVon: uuid('angelegt_von').references(() => benutzer.id, { onDelete: 'set null' }),
	angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow(),
	zuletztBenutztAm: timestamp('zuletzt_benutzt_am', { withTimezone: true })
});

/**
 * Das Profilbild als Bytes, wie in Styr: Pleje liefert es selbst unter
 * /benutzerbild/[id] aus. So ist es auch da, wenn der Anbieter gerade
 * nicht antwortet, und ein neues Bild kommt mit dem täglichen Abgleich
 * statt erst mit der nächsten Anmeldung.
 */
export const benutzerBild = pgTable('benutzer_bild', {
	benutzerId: uuid('benutzer_id')
		.primaryKey()
		.references(() => benutzer.id, { onDelete: 'cascade' }),
	mime: text('mime').notNull(),
	daten: bytea('daten').notNull(),
	etag: text('etag'),
	geholtAm: timestamp('geholt_am', { withTimezone: true }).notNull().defaultNow(),
	/** Selbst hochgeladen, nicht vom Anbieter; der Abgleich fasst es nicht an. */
	eigen: boolean('eigen').notNull().default(false)
});

export const sitzung = pgTable(
	'sitzung',
	{
		/** SHA-256 der Sitzungs-ID; im Klartext steht sie nur im Cookie. */
		id: text('id').primaryKey(),
		benutzerId: uuid('benutzer_id')
			.notNull()
			.references(() => benutzer.id, { onDelete: 'cascade' }),
		laeuftAbAm: timestamp('laeuft_ab_am', { withTimezone: true }).notNull(),
		refreshToken: text('refresh_token'),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('sitzung_benutzer_idx').on(t.benutzerId)]
);

export const raum = pgTable('raum', {
	id: serial('id').primaryKey(),
	name: text('name').notNull(),
	/** Reihenfolge in der Geräteliste, klein zuerst. */
	reihenfolge: smallint('reihenfolge').notNull().default(0)
});
export type Raum = typeof raum.$inferSelect;

export const geraet = pgTable(
	'geraet',
	{
		id: serial('id').primaryKey(),
		name: text('name').notNull(),
		raumId: integer('raum_id').references(() => raum.id, { onDelete: 'set null' }),
		/** Schlüssel aus lib/arten.ts: Symbol und Farbe der Zeile. */
		art: text('art').notNull().default('sonstiges'),
		gekauftAm: date('gekauft_am'),
		garantieBis: date('garantie_bis'),
		/** Dokument-ID in Paperless (Beleg), Link wird daraus gebaut. */
		paperlessId: integer('paperless_id'),
		handbuchUrl: text('handbuch_url'),
		/** Gerät in HA (device_id), für Phase 2. */
		haGeraetId: text('ha_geraet_id'),
		notiz: text('notiz'),
		/** false = entfernt: ausgeblendet, Verlauf und Kosten bleiben. */
		aktiv: boolean('aktiv').notNull().default(true),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('geraet_raum_idx').on(t.raumId)]
);
export type Geraet = typeof geraet.$inferSelect;

/**
 * Verbrauchsmaterial zu Aufgaben (Filter, Entkalker), seit 2026-12-22 mit
 * eigenem Bestand hier statt in Styr. Teilenummer und Link stehen an der
 * Aufgabe (Anleitung). Was bei jedem Lauf eines Geräts weniger wird
 * (Spülmaschinentabs), hängt statt an einer Aufgabe an dessen Zähler.
 */
export const material = pgTable(
	'material',
	{
		id: serial('id').primaryKey(),
		name: text('name').notNull(),
		/** null = noch nicht gezählt. */
		bestand: integer('bestand'),
		/** Worin gezählt wird, etwa „Tassen“ oder „Waschladungen“. null = Stück. */
		einheit: text('einheit'),
		/** Zu diesem Gerät gehört es. Was eine Aufgabe braucht, steht ohnehin bei deren Gerät. */
		geraetId: integer('geraet_id').references(() => geraet.id, { onDelete: 'set null' }),
		/** Zähler in HA, der mit jedem Lauf um eins wächst; je Lauf geht eins vom Bestand ab. */
		entity: text('entity'),
		/** Bis zu diesem Zählerstand sind die Läufe abgezogen. null = ab dem nächsten, den HA meldet. */
		letzterWert: doublePrecision('letzter_wert'),
		/** Wann der Zähler zuletzt antwortete, ohne Antwort: seit wann gezählt werden soll. */
		letzterWertAm: timestamp('letzter_wert_am', { withTimezone: true }),
		/** Ans Nachkaufen erinnern, wenn nur noch so viele da sind. null = nur, wenn eine Aufgabe es braucht. */
		erinnernAb: smallint('erinnern_ab'),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [uniqueIndex('material_name_idx').on(sql`lower(${t.name})`)]
);
export type MaterialZeile = typeof material.$inferSelect;

export const aufgabe = pgTable(
	'aufgabe',
	{
		id: serial('id').primaryKey(),
		geraetId: integer('geraet_id')
			.notNull()
			.references(() => geraet.id, { onDelete: 'cascade' }),
		titel: text('titel').notNull(),
		/** `intervall`, `saison`, `zaehler`, `laeufe` oder `vorlauf` (lib/faellig.ts). */
		art: text('art').notNull(),
		/** intervall: alle N Einheiten (`tage`, `wochen`, `monate`, `jahre`). */
		intervallWert: smallint('intervall_wert'),
		intervallEinheit: text('intervall_einheit'),
		/** intervall: Bezugstag, solange nichts erledigt ist (z. B. Herstelljahr). */
		startAm: date('start_am'),
		/** intervall in Wochen: fester Wochentag, 1 = Montag … 7 = Sonntag. null = ab dem letzten Mal. */
		wochentag: smallint('wochentag'),
		/** saison: Monate 1–12, z. B. [10]. */
		monate: smallint('monate').array(),
		/** saison: nur an Tagen mit so viel PV-Prognose (kWh), nur im Sommer. */
		pvMinKwh: smallint('pv_min_kwh'),
		/** saison: `frost`, `trocken` oder `frostfrei` (lib/faellig.ts). */
		wetter: text('wetter'),
		/** zaehler/laeufe: Entity in HA. */
		entity: text('entity'),
		/** zaehler: fällig bei dieser Schwelle; laeufe: nach so vielen Läufen. */
		schwelle: real('schwelle'),
		/** zaehler: `ab` (Countdown, fällig bei ≤ Schwelle) oder `auf` (Verschleiß, ≥). */
		richtung: text('richtung'),
		/** zaehler: ab hier „demnächst“. */
		vorwarnung: real('vorwarnung'),
		/** Einheit des Zählerwerts für die Anzeige („Getränke“, „%“). */
		einheit: text('einheit'),
		/** vorlauf: die Aufgabe, vor der diese erledigt sein muss (etwa Filter kaufen vor Filter tauschen). */
		bezugAufgabeId: integer('bezug_aufgabe_id').references((): AnyPgColumn => aufgabe.id, { onDelete: 'set null' }),
		/** vorlauf: so viele Tage vor der Fälligkeit der Bezugsaufgabe. */
		vorlaufTage: smallint('vorlauf_tage'),
		/** Wichtig: später Alarm `PflegeUeberfaellig` über Vink (Phase 4). */
		wichtig: boolean('wichtig').notNull().default(false),
		aktiv: boolean('aktiv').notNull().default(true),
		/** „Später“: bis zu diesem Tag nicht fällig. */
		verschobenBis: date('verschoben_bis'),
		notiz: text('notiz'),
		/** Anleitung: ein Schritt je Zeile. */
		anleitung: text('anleitung'),
		teilenummer: text('teilenummer'),
		materialUrl: text('material_url'),
		/** Verbrauchsmaterial und Menge je Mal. */
		materialId: integer('material_id').references(() => material.id, { onDelete: 'set null' }),
		materialMenge: smallint('material_menge'),
		/**
		 * zaehler/laeufe: letzter Wert aus HA (lib/server/staende.ts). Daran
		 * erkennt Pleje einen Sprung, auch ohne VictoriaMetrics.
		 */
		letzterWert: doublePrecision('letzter_wert'),
		letzterWertAm: timestamp('letzter_wert_am', { withTimezone: true }),
		/** laeufe: Zählerstand, ab dem gezählt wird, solange noch nichts erledigt ist. */
		zaehlerBasis: doublePrecision('zaehler_basis'),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('aufgabe_geraet_idx').on(t.geraetId)]
);
export type Aufgabe = typeof aufgabe.$inferSelect;

/** Fotos zur Anleitung, am Gerät des Nutzers auf JPEG verkleinert, höchstens drei. */
export const aufgabeFoto = pgTable(
	'aufgabe_foto',
	{
		id: serial('id').primaryKey(),
		aufgabeId: integer('aufgabe_id')
			.notNull()
			.references(() => aufgabe.id, { onDelete: 'cascade' }),
		daten: bytea('daten').notNull(),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('aufgabe_foto_idx').on(t.aufgabeId)]
);

export const erledigt = pgTable(
	'erledigt',
	{
		id: serial('id').primaryKey(),
		aufgabeId: integer('aufgabe_id')
			.notNull()
			.references(() => aufgabe.id, { onDelete: 'cascade' }),
		am: date('am').notNull(),
		notiz: text('notiz'),
		/** Kosten in Cent, leer = keine Angabe. */
		kostenCent: integer('kosten_cent'),
		/** Abgezogenes Material und Menge, für Rückgängig. */
		materialId: integer('material_id').references(() => material.id, { onDelete: 'set null' }),
		materialMenge: smallint('material_menge'),
		/** Zählerstand beim Erledigen. laeufe: Die nächsten zählen ab hier. zaehler: Leer, sobald er sich seitdem bewegt hat. */
		zaehlerStand: doublePrecision('zaehler_stand'),
		/** „Später“ galt bis dahin; Rückgängig setzt es wieder. */
		verschobenBis: date('verschoben_bis'),
		/** Nur alte Zeilen: Bis 2026-12-22 lag Material im Vorrat von Styr. */
		styrBuchung: text('styr_buchung'),
		/** `hand` oder `ha` (von HA erkannt, Phase 2). */
		quelle: text('quelle').notNull().default('hand'),
		benutzerId: uuid('benutzer_id').references(() => benutzer.id, { onDelete: 'set null' }),
		/** Name des Schlüssels, wenn es über die Schnittstelle kam („Home Assistant“). */
		ueber: text('ueber'),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('erledigt_aufgabe_am_idx').on(t.aufgabeId, t.am)]
);
export type Erledigt = typeof erledigt.$inferSelect;

/** Von HA erkannt und wieder zurückgenommen: Der Sprung an diesem Tag zählt nicht noch einmal (erkennen.ts). */
export const sprungVerworfen = pgTable(
	'sprung_verworfen',
	{
		aufgabeId: integer('aufgabe_id')
			.notNull()
			.references(() => aufgabe.id, { onDelete: 'cascade' }),
		am: date('am').notNull()
	},
	(t) => [primaryKey({ columns: [t.aufgabeId, t.am] })]
);

/** Bestelltes Material; ohne `angekommen_am` noch unterwegs. */
export const bestellung = pgTable(
	'bestellung',
	{
		id: serial('id').primaryKey(),
		materialId: integer('material_id')
			.notNull()
			.references(() => material.id, { onDelete: 'cascade' }),
		menge: smallint('menge').notNull(),
		bestelltAm: date('bestellt_am').notNull(),
		angekommenAm: date('angekommen_am'),
		/** Aus einer erledigten Kauf-Aufgabe entstanden, für Rückgängig. */
		erledigtId: integer('erledigt_id').references(() => erledigt.id, { onDelete: 'set null' }),
		benutzerId: uuid('benutzer_id').references(() => benutzer.id, { onDelete: 'set null' }),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('bestellung_material_idx').on(t.materialId)]
);

export const batteriewechsel = pgTable(
	'batteriewechsel',
	{
		id: serial('id').primaryKey(),
		/** device_id in HA. */
		haGeraetId: text('ha_geraet_id').notNull(),
		/** Name zur Zeit des Wechsels, falls das Gerät später umbenannt wird. */
		name: text('name').notNull(),
		zelltyp: text('zelltyp'),
		anzahl: smallint('anzahl'),
		am: date('am').notNull(),
		/** Wechseldatum in Battery Notes vorher, für Rückgängig (nur mit HA_SCHREIBEN). */
		vorherAm: date('vorher_am'),
		/** In HA eingetragen (Battery Notes). */
		inHa: boolean('in_ha').notNull().default(false),
		/** Buchung in Styr (Zellen aus dem Vorrat entnommen), für Rückgängig. */
		styrBuchung: text('styr_buchung'),
		/** `hand` (gewischt) oder `ha` (Battery Notes hat einen Anstieg erkannt, lib/server/pflege.ts). */
		quelle: text('quelle').notNull().default('hand'),
		/**
		 * Zurückgenommen, aber in Battery Notes nicht rückgängig zu machen (es
		 * gab vorher kein Datum). Die Zeile bleibt, damit die Übernahme aus HA
		 * den Wechsel nicht gleich wieder anlegt; angezeigt wird sie nicht.
		 */
		verworfen: boolean('verworfen').notNull().default(false),
		benutzerId: uuid('benutzer_id').references(() => benutzer.id, { onDelete: 'set null' }),
		/** Name des Schlüssels, wenn es über die Schnittstelle kam. */
		ueber: text('ueber'),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('batteriewechsel_geraet_idx').on(t.haGeraetId, t.am)]
);
export type Batteriewechsel = typeof batteriewechsel.$inferSelect;

/**
 * Was ein Batteriegerät zuletzt gemeldet hat (batterie_stand.ts). Verstummt es kurz
 * danach, ist die Batterie meist ganz leer: Ohne das gälte sie gerade dann
 * nicht mehr als leer.
 */
export const batterieStand = pgTable('batterie_stand', {
	haGeraetId: text('ha_geraet_id').primaryKey(),
	name: text('name').notNull(),
	zelltyp: text('zelltyp'),
	anzahl: smallint('anzahl'),
	/** Woher: leer = Battery Notes, `sensor` = Prozent von einem Sensor, `meldung` = der sagt nur leer (0) oder gut (100). */
	quelle: text('quelle'),
	/** Ihre Entity in Battery Notes und die, aus der es liest. Schweigt das Gerät, steht dort nur noch die erste, auch seine Kennung nicht. */
	entity: text('entity'),
	liestAus: text('liest_aus'),
	/** Letzter gemeldeter Stand in Prozent und wann. */
	stand: smallint('stand').notNull(),
	am: timestamp('am', { withTimezone: true }).notNull(),
	/** Wann der Stand zuletzt nicht knapp war. Liegt das nach einem Wechsel, hat sich die neue Batterie schon gemeldet. */
	hochAm: timestamp('hoch_am', { withTimezone: true }),
	/** Zuletzt in Home Assistant gesehen, auch ohne Wert. */
	gesehenAm: timestamp('gesehen_am', { withTimezone: true }).notNull()
});
export type BatterieStand = typeof batterieStand.$inferSelect;

/**
 * Geräte für Mitteilungen (Web Push), wie in Vink: eine Zeile je Gerät,
 * der Endpunkt ist eindeutig. Auf dem iPhone nur aus der Home-Bildschirm-App.
 */
export const pushAnmeldung = pgTable(
	'push_anmeldung',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		benutzerId: uuid('benutzer_id')
			.notNull()
			.references(() => benutzer.id, { onDelete: 'cascade' }),
		endpunkt: text('endpunkt').notNull(),
		p256dh: text('p256dh').notNull(),
		auth: text('auth').notNull(),
		geraetename: text('geraetename'),
		/** Was dieses Gerät bekommt: samstags die Woche, abends, was noch offen ist. */
		woche: boolean('woche').notNull().default(true),
		abend: boolean('abend').notNull().default(true),
		angelegtAm: timestamp('angelegt_am', { withTimezone: true }).notNull().defaultNow(),
		zuletztBenutztAm: timestamp('zuletzt_benutzt_am', { withTimezone: true }),
		letzterFehler: text('letzter_fehler')
	},
	(t) => [uniqueIndex('push_anmeldung_endpunkt').on(t.endpunkt)]
);
export type PushAnmeldung = typeof pushAnmeldung.$inferSelect;

/**
 * Einmalige Versände, z. B. `woche-2026-12-26` oder `abend-2026-12-24-<Person>`.
 * Die Zeile wird *vor* dem Schicken angelegt: Eine Mitteilung lieber verlieren
 * als doppelt schicken (Neustart, zwei Läufe gleichzeitig).
 */
export const versand = pgTable('versand', {
	schluessel: text('schluessel').primaryKey(),
	am: timestamp('am', { withTimezone: true }).notNull().defaultNow(),
	/** Was rausging, oder warum nichts. */
	ergebnis: text('ergebnis')
});

/**
 * Zugänge zu Home Assistant (`ha`) und Styr (`styr`) aus den
 * Einstellungen. Fehlt eine Zeile, gelten HA_URL und HA_TOKEN bzw. STYR_URL
 * und STYR_SCHLUESSEL aus der Umgebung. Leere Felder heißen: getrennt,
 * auch wenn die Umgebung etwas anderes sagt.
 */
export const zugang = pgTable('zugang', {
	dienst: text('dienst').$type<'ha' | 'styr' | 'vink'>().primaryKey(),
	url: text('url'),
	schluessel: text('schluessel'),
	/** Adresse für den Browser, wenn der Server eine andere benutzt (HA-App). */
	link: text('link'),
	/** Kennung der Gegenseite; so fällt auf, wenn unter der Adresse eine andere steht. */
	instanzId: text('instanz_id'),
	/** Hat die andere App uns auch schon verbunden? */
	gegenseitig: boolean('gegenseitig').notNull().default(false),
	/** Der Schlüssel gehört noch Home Assistant, das vermittelt hat; beim nächsten Anmelden gegen einen eigenen tauschen. */
	geliehen: boolean('geliehen').notNull().default(false),
	/** Darf sich Pleje dort von selbst (wieder) anmelden? Nicht, nachdem jemand den Schlüssel der anderen App widerrufen hat. */
	nachholen: boolean('nachholen').notNull().default(true),
	/**
	 * Wer die Verbindung eingerichtet hat, eine Person oder ein Schlüssel. Der
	 * Schlüssel, den Pleje der anderen App ausstellt, endet mit ihnen: Wer die
	 * Adresse bestimmt hat, konnte ihn dort auch mitlesen.
	 */
	angelegtVon: uuid('angelegt_von').references(() => benutzer.id, { onDelete: 'set null' }),
	ueberId: uuid('ueber_id').references(() => apiSchluessel.id, { onDelete: 'set null' }),
	geaendertAm: timestamp('geaendert_am', { withTimezone: true }).notNull().defaultNow()
});
