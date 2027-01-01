# Schnittstelle von Pleje

`/api/v1/` ist die versionierte JSON-Schnittstelle für die
Home-Assistant-Integration, für Styr und für eigene Skripte. Aufbau und
Schreibweise wie in Styr: deutsche Feldnamen, Tage als `JJJJ-MM-TT`, Fehler
als `{"fehler": "…"}`.

## Anmeldung

`Authorization: Bearer pleje_…`. Schlüssel gibt es unter **Einstellungen ›
Schlüssel**; Pleje speichert nur den SHA-256 und zeigt den Schlüssel einmal.

| Bereich | Erlaubt |
|---|---|
| `haushalt` | alles unter `/api/v1/`, `GET /metrics` |
| `lesen` | nur `GET`, auch `/metrics` |
| `klopfen` | nur, sich zu verbinden, fünf Minuten lang. Entsteht beim [Anklopfen](#anklopfen), nicht von Hand |

- Ohne gültigen Schlüssel **401**, mit zu wenig Rechten **403**. Ausnahmen sind
  [Anklopfen](#anklopfen) und [Home Assistant verbinden](#home-assistant-verbinden).
- Ein Schlüssel öffnet nur `/api/` und `/metrics`, keine Seite. Eine angemeldete
  Sitzung darf `/api/v1/` ebenfalls benutzen, `/metrics` nicht.
- Falsche Eingaben **400**, Unbekanntes **404**, „geht gerade nicht“ **409**.

### Persönliche Angaben für Home Assistant

Die Integration sendet bei jedem Abruf `X-Pleje-Client: home-assistant`, auch
bei Ereignissen. Die Kopplung speichert die Freigaben am Schlüssel. Sie
gelten dann auch ohne diesen Header. Für Schlüssel namens „Home Assistant“
und „Home Assistant (App)“ gelten ohne eigene Auswahl dieselben privaten
Voreinstellungen. Bei anderen Schlüsseln ohne gespeicherte Freigaben
aktiviert der Header diese Voreinstellungen nur für die jeweilige Anfrage.

Ohne die jeweilige Freigabe liefert Pleje `wer`, `kosten` und `notiz` als
`null`. Das gilt auch für Aufgaben in der Tagesübersicht, Antworten nach
Änderungen und `wer` in `aufgabe_erledigt`. Kalenderbeschreibungen lassen
Notizen weg. Titel, Gerätenamen, Räume und Anleitungen bleiben sichtbar.
Änderst du Freigaben, schließt Pleje den Ereigniskanal dieses Schlüssels.
Beim Wiederverbinden gelten die neuen Rechte.

## Überblick

**`GET /api/v1/info`**

```json
{ "app": "pleje", "version": "0.3.0", "instanz_id": "uuid", "haushalt_name": null,
  "link": "https://pleje.example.net", "ha_pfad": null, "bereich": "haushalt",
  "funktionen": { "home_assistant": true, "styr": true, "vink": false, "web_push": true, "metriken": false, "oidc": false } }
```

`link` ist die Adresse für Browser oder `null` (nur über Home Assistant
erreichbar). `ha_pfad` ist die Seite in Home Assistant, wenn Pleje dort als App
läuft (`/app/<slug>`), sonst `null`. `bereich` ist, was der benutzte Schlüssel darf
(`null` bei einer Sitzung). Beim Schlüssel vom [Anklopfen](#anklopfen) steht dazu `klopft_bei`,
die App, bei der es klopft, oder `null`, wenn bei keiner mehr. `funktionen` sagt, was eingerichtet ist, nicht ob es gerade
antwortet.

**`GET /api/v1/heute`**

```json
{ "heute": "2026-12-22", "ha_verbunden": true,
  "zahlen": { "ueberfaellig": 1, "woche": 2, "bald": 4, "spaeter": 50, "unbekannt": 1, "jetzt": 3 },
  "wichtig_ueberfaellig": 0,
  "aufgaben": [ "… Aufgaben mit Stand ueberfaellig oder woche, dringend zuerst" ],
  "naechste": { "…": "die nächste Aufgabe mit Termin, oder null" },
  "batterien": { "bekannt": true, "alle": 43, "leer": 0, "bald": 2, "still": 3 },
  "material": { "bestellen": 1, "unterwegs": 0 } }
```

`ha_verbunden` ist wahr, wenn Pleje Zustände aus Home Assistant abrufen konnte.
Ohne Verbindung und bei einem Ausfall ist es falsch.
`jetzt` = `ueberfaellig` + `woche`. `batterien.bekannt` ist falsch, wenn Home
Assistant nicht verbunden ist oder nicht antwortet; die Zahlen sind dann 0.

## Aufgaben

Eine Aufgabe:

```json
{ "id": 9, "titel": "Filter tauschen", "art": "intervall", "wichtig": true,
  "geraet": { "id": 6, "name": "Lüftung", "art": "luft" }, "raum": "Hauswirtschaft",
  "stand": "spaeter", "faellig_am": "2027-04-25", "tage": 124,
  "text": "25. April 2027", "rhythmus": "halbjährlich",
  "letzte": null, "verschoben": false, "notiz": null,
  "material": { "id": 1, "name": "Filterset", "menge": 1, "bestand": null, "unterwegs": 0, "fehlt": 1 },
  "anleitung": { "schritte": ["Deckel öffnen"], "teilenummer": null, "url": null },
  "auslassbar": true, "pfad": "/geraete/6" }
```

| Feld | Werte |
|---|---|
| `art` | `intervall`, `saison`, `zaehler`, `laeufe`, `vorlauf`, `kalender` |
| `stand` | `ueberfaellig`, `woche` (in sieben Tagen oder jetzt dran; Tägliches und Wöchentliches erst am Tag selbst), `bald` (30 Tage), `spaeter`, `unbekannt` (kein Wert aus Home Assistant) |
| `faellig_am`, `tage` | `null` bei Aufgaben nach Zähler oder Läufen, und wenn im Kalender kein Termin steht; `tage` negativ = überfällig |
| `rhythmus` | „halbjährlich“, „im Oktober“, bei `kalender` der nächste Termin: „Biomüll am Mittwoch“ |
| `text` | fertig zum Anzeigen: „seit 6 Tagen“, „noch 34 Getränke“ |
| `termin` | nur bei `kalender`: der Tag, um den es geht, oder `null` |
| `letzte` | Tag des letzten Erledigens oder `null` |
| `material`, `raum`, `notiz` | dürfen `null` sein |

- **`GET /api/v1/aufgaben`** (`?stand=ueberfaellig,woche`) → `{ "heute", "aufgaben": [Aufgabe] }`, dringend zuerst.
- **`GET /api/v1/aufgaben/{id}`** → `{ "aufgabe": Aufgabe }`
- **`POST /api/v1/aufgaben/{id}/erledigen`** mit `{ "am"?, "notiz"?, "kosten"?, "ausbuchen"?, "termin"? }`, alles freiwillig. `am` nie in der Zukunft, `kosten` in Euro als Zahl, `ausbuchen` (Standard `true`) zieht Material ab.
  `termin` nur bei `kalender`: der, den das Programm gerade zeigt. Ist er schon abgehakt, kommt derselbe Eintrag zurück. Ohne ihn gilt der, der gerade dran ist. Ist es keiner, gilt noch einmal der abgehakte, solange er nicht vorbei ist, danach der nächste, wenn er binnen einer Woche dran ist. Mit `am` von früher gilt zuerst ein älterer, der noch offen ist.
  → `{ "erledigt_id": 7, "titel", "am", "naechste": { "stand", "faellig_am", "tage", "text" }, "material": "1 × Filter abgezogen." }`
- **`POST /api/v1/aufgaben/{id}/verschieben`** mit `{ "bis": "2026-12-30" }`, `null` hebt es auf → `{ "aufgabe": Aufgabe }`. Bei `kalender` höchstens bis zum `termin`.
- **`POST /api/v1/aufgaben/{id}/auslassen`**, auf Wunsch mit `{ "termin" }` → `{ "erledigt_id": 8, "aufgabe": Aufgabe }`; **409**, wenn `auslassbar` falsch ist.
- **`DELETE /api/v1/erledigt/{id}`** nimmt ein Erledigen (oder Auslassen) zurück → `{ "id": 7, "zurueckgenommen": true }`
- **`GET /api/v1/erledigt`** (`?tage=7`, 1 bis 3650, höchstens 10.000 Einträge) → `{ "eintraege": [ { "id": 7, "art": "erledigt", "aufgabe_id": 9, "am", "titel", "geraet", "geraet_id", "notiz", "kosten": 38.9, "quelle": "hand", "wer": "Anna" } ] }`, neueste zuerst.
  `wer` ist bei Erledigungen über einen Schlüssel dessen Name, etwa „Home Assistant“.
  `art` ist `erledigt` oder `batterie` (dann `aufgabe_id: null`), `quelle` ist `hand`, `ha` (von Home Assistant erkannt) oder `uebersprungen`.
- **`GET /api/v1/kalender`** (`?von=&bis=`, höchstens 400 Tage) → `{ "von", "bis", "eintraege": [ { "id": "9-2027-04-25", "aufgabe_id": 9, "datum", "titel", "geraet", "raum", "art": "faellig", "wichtig", "beschreibung" } ] }`.
  Künftige Termine fortgeschrieben (`faellig`), Vergangenes als `erledigt`. Überfälliges steht auf heute. Zähler und Läufe haben keinen Tag und fehlen.
- **`GET /api/v1/geraete`** → `{ "geraete": [ { "id", "name", "art", "raum", "aufgaben": 5, "faellig": 1, "naechste": { "id", "titel", "stand", "faellig_am", "text" }, "pfad" } ] }`

## Batterien

- **`GET /api/v1/batterien`** →
  `{ "bekannt": true, "styr": true, "zahlen": { "alle", "leer", "bald", "still" }, "batterien": [ { "id": "…", "name", "stand": 7, "meldet": null, "zelltyp": "CR2032", "anzahl": 1, "gewechselt_am", "leer", "bald", "still", "still_seit_tagen", "vorrat": 4, "auf_der_liste": false } ], "zettel": [ { "typ": "CR2032", "menge": 2, "vorrat": 1, "fehlt": 1, "auf_der_liste": false } ] }`.
  `vorrat` zählt die Zellen dieses Typs in Styr und ist `null` ohne Styr. `meldet` ist `leer` oder `gut`, wenn das Gerät keinen
  Stand in Prozent nennt, dann ist `stand` leer. Ohne Battery Notes fehlt meist auch der `zelltyp`.
- **`POST /api/v1/batterien/gewechselt`** mit `{ "id", "am"? }` → `{ "wechsel_id": 3, "name", "hinweise": [] }`
- **`DELETE /api/v1/batteriewechsel/{id}`** → `{ "id": 3, "zurueckgenommen": true }`
- **`POST /api/v1/batterien/auf-die-liste`** setzt fehlende Zellen in Styr auf die Einkaufsliste → `{ "eingetragen": [ { "typ", "menge" } ] }`; **409** ohne Styr.

## Material

- **`GET /api/v1/material`** → `{ "material": [ { "id", "name", "bestand", "einheit": "Tassen", "geraet": { "id", "name" }, "zaehler": "sensor.…", "erinnern_ab": 10, "auf_der_liste": false, "fehlt": 1, "fehlt_insgesamt": 2, "unterwegs": [ { "id", "menge", "bestellt_am" } ], "aufgaben": [ { "titel", "geraet" } ], "teilenummer", "url" } ] }`, Fehlendes zuerst. `bestand: null` = noch nicht gezählt.
  `fehlt_insgesamt` ist der Bedarf abzüglich Bestand. `fehlt` zieht zusätzlich offene Bestellungen ab. Ein Kauf auf Vorrat allein erhöht den Bedarf nicht.
  `einheit` sagt, worin `bestand`, `fehlt_insgesamt`, `fehlt` und `erinnern_ab` zählen, `null` = Stück. `geraet` ist das eingetragene Gerät oder `null`; bei Material einer Aufgabe steht es unter `aufgaben`.
  `zaehler` ist die Entity, mit deren Läufen der Bestand sinkt, sonst `null`. Sind höchstens noch `erinnern_ab` da und nicht genug unterwegs, ist `fehlt` größer als 0 (so viele, bis es wieder darüber liegt). `auf_der_liste` sagt, ob es in Styr offen auf der Einkaufsliste steht, `null` ohne Styr oder wenn es weder `zaehler` noch `erinnern_ab` hat.
- **`PATCH /api/v1/material/{id}`** mit `{ "bestand": 3 }` → `{ "id", "name", "bestand" }`. Läufe bis dahin gelten als abgezogen.
- **`POST /api/v1/material/{id}/bestellen`** mit `{ "menge": 1 }` → `{ "bestellung_id": 4 }`
- **`POST /api/v1/bestellungen/{id}/angekommen`** → `{ "id": 4, "angekommen": true }`

## Ereignisse

**`GET /api/v1/ereignisse`**: Server-Sent Events, alle 25 Sekunden
`: herzschlag`.

| Ereignis | Nutzlast | Wann |
|---|---|---|
| `pflege` | `{}` | Aufgaben, Geräte oder Erledigtes haben sich geändert, oder Home Assistant antwortet wieder |
| `batterien` | `{}` | Wechsel eingetragen oder zurückgenommen, oder Home Assistant antwortet wieder |
| `material` | `{}` | Bestand oder Bestellung geändert |
| `verbund` | `{}` | eine Verbindung zu Home Assistant, Styr oder Vink hat sich geändert oder der Zustandsabruf ist ausgefallen |
| `aufgabe_faellig` | `{aufgabe_id, titel, geraet, raum, stand, wichtig, faellig_am, text}` | eine Aufgabe wird `woche` oder `ueberfaellig` |
| `aufgabe_erledigt` | `{erledigt_id, aufgabe_id, titel, geraet, am, quelle, wer}` | erledigt, von Hand oder von Home Assistant erkannt |
| `batterie_gewechselt` | `{wechsel_id, name, zelltyp, am, quelle}` | Wechsel eingetragen |

Nach dem Verbinden einmal alles neu laden: Verpasstes wird nicht nachgereicht.

## Verbund

Damit sich zwei Apps gegenseitig kennen, genügt eine Eingabe. Die eine meldet
sich mit einem gültigen Schlüssel (Bereich `haushalt`) bei der anderen und
stellt ihr dabei einen eigenen aus. Styr und Vink sprechen dasselbe Protokoll.

**`POST /api/v1/verbund`**

```json
{ "app": "styr", "url": "https://styr.example.net", "schluessel": "styr_…",
  "link": "https://styr.example.net" }
```

| Feld | |
|---|---|
| `app` | `styr`, `vink` oder `home_assistant` (in Styr und Vink entsprechend `pleje`) |
| `url`, `schluessel` | wie der Server die andere App erreicht |
| `link` | Adresse für Browser, freiwillig |
| `brauche_schluessel` | `true`: Der Absender hat sich mit einem geliehenen Schlüssel angemeldet. Die Antwort enthält einen eigenen für ihn (`schluessel`) |
| `leihweise` | `true`: `schluessel` gehört jemand anderem, Home Assistant vermittelt. Pleje meldet sich damit bei der App an und lässt sich einen eigenen geben (`brauche_schluessel`) |
| `deine_url` | nur mit `leihweise`: unter welcher Adresse der Absender Pleje erreicht. Pleje nennt sie der App als seine |
| `ersetzen` | `true`: eine andere, schon verbundene Instanz ablösen |
| `melden` | nur `vink`: ob Pleje seine Alarme dorthin meldet. Ohne Angabe bleibt es, wie es ist, anfangs an |

Pleje fragt unter `url` nach und speichert nur, wenn dort die richtige App
antwortet → `{ "app": "pleje", "instanz_id", "version", "link", "ha_pfad", "gegenseitig": true }`.
`gegenseitig` sagt, ob die andere App Pleje jetzt auch kennt, sonst steht in
`grund` ein Satz dazu. Scheitert das mit einem geliehenen Schlüssel und führte
schon ein eigener zu derselben App, bleibt der eigene. **409**, wenn
schon eine andere Instanz verbunden ist. **422**, wenn unter `url` nicht die
richtige App antwortet. Auf `brauche_schluessel` folgt nie ein Rückruf, sonst
riefen sich zwei Apps im Kreis.

Was ein Schlüssel hier darf:

- Den der Verbund für eine App ausgestellt hat, spricht nur für sie. Für eine
  andere: **403**.
- Jeder, der im Verbund entsteht, hängt an der Person oder dem Schlüssel, über
  den verbunden wurde: Wer die Adresse bestimmt oder die Antwort bekommt, kennt
  ihn. Endet die Herkunft, endet er auch, und Pleje meldet sich dort nicht von
  selbst neu an.
- Ein abgelöster gilt weiter, bis die App den neuen benutzt (`/api/v1/info`
  zählt nicht dazu). Kommt eine Antwort nicht an oder melden sich beide im selben
  Moment, bleibt so niemand mit einem toten Schlüssel zurück.

- **`GET /api/v1/verbund`** → `{ "home_assistant": { "stand", "url", "gegenseitig", "fest" }, "styr": {…, "instanz_id" }, "vink": {…, "instanz_id", "melden": true } }`; `stand` ist `verbunden`, `aus` oder `fehler`. `instanz_id` sagt, welche Installation dort gerade antwortet. Daran und an `stand` sehen Styr und Vink, ob Pleje sie noch kennt und erreicht. `fest` ist auch bei einem Ausfall wahr, wenn der Supervisor die Verbindung verwaltet.
- **`DELETE /api/v1/verbund/{app}`** trennt. Mit der Kopfzeile `x-instanz` nennt die App ihre Kennung: Ist Pleje mit einer anderen Installation verbunden, bleibt diese Verbindung stehen. Pleje trennt erst bei sich und sagt dann der anderen App Bescheid, außer der Aufruf kam mit deren eigenem Schlüssel. Ist der inzwischen abgelöst, galt das Trennen der Verbindung davor und ändert nichts.
- `instanz_id` und `fest` in `GET /api/v1/verbund` und die Kopfzeile `x-instanz` kennt Pleje ab 0.5.0.

## Home Assistant verbinden

`POST /api/v1/home-assistant` nimmt JSON ohne Anmeldung an.
Mit `{"action":"start","app":"pleje"}` erhält die Integration eine sechsstellige
Zahl (`user_code`), einen geheimen `device_code` und die Frist `expires_in` in
Sekunden. Nur die Zahl steht im Link `/home-assistant?code=123456`.
Den Zugriff bestätigt die angemeldete Person in der App.

Mit `{"action":"redeem","app":"pleje","device_code":"…"}` erhält die Integration
einmalig `api_key` für den Bereich `lesen`. Nur mit **Änderungen in Pleje** gilt
`haushalt`. Namen, Kosten und Notizen brauchen jeweils eine eigene Freigabe.
Bis zur Freigabe antwortet die
App mit 202. Bei fehlender Berechtigung oder vollem Schlüsselspeicher gilt 409,
bei Ablehnung, Ablauf oder erneutem Abruf 410 und bei zu vielen Starts 429.
Offene Anfragen verfallen nach fünf Minuten und bei einem Neustart.
Verwende HTTPS oder ein vertrautes privates Netz.

## Anklopfen

Verbinden, ohne einen Schlüssel zu kopieren. Unterscheiden sich die Adressen nur
im Namen (`pleje.example.net`, `vink.example.net`), finden sich die Apps selbst.
Die eine klopft an und gibt einen Schlüssel mit, der nur zum Verbinden taugt. In
der anderen tippt jemand **Erlauben**, dann tauscht sie ihn über den
[Verbund](#verbund) gegen einen eigenen (`brauche_schluessel`). Styr und Vink sprechen
dasselbe Protokoll.

**`GET /api/v1/anklopfen?von=https://vink.example.net`** →
`{ "app": "pleje", "nachbar": true }`. `nachbar` sagt, ob Pleje aufmachte, wenn es
von dort klopft. Mehr erfährt hier niemand.

**`POST /api/v1/anklopfen`**

```json
{ "app": "vink", "url": "https://vink.example.net", "schluessel": "vink_…", "zahl": "47", "wer": "anna" }
```

| Feld | |
|---|---|
| `app` | `styr` oder `vink` (in Styr und Vink entsprechend `pleje`) |
| `url` | die eigene Adresse des Absenders. Sie muss die sein, die Pleje für diesen Nachbarn selbst ausrechnet, sonst **403** |
| `schluessel` | der vom Klopfen. Pleje fragt damit beim Absender nach, und dessen `GET /api/v1/info` muss `"bereich": "klopfen"` und `"klopft_bei": "pleje"` sagen, sonst **422**. Ein anderer Schlüssel genügt nicht. Fehlt `klopft_bei`, ist es eine ältere Fassung, dann zählt der Bereich allein |
| `zahl` | zweistellig, steht auf beiden Bildschirmen, damit man sie vergleicht |
| `wer` | Benutzername dessen, der getippt hat, freiwillig. Heißt hier jemand so, geht die Mitteilung nur an diese Person, sonst an alle |

→ `{ "app": "pleje", "bis": "2026-12-27T10:04:30.000Z" }`. So lange steht die
Frage in Pleje, viereinhalb Minuten. **409**, wenn schon eine andere Instanz
verbunden ist. **429** nach zehnmal Klopfen in zehn Minuten; wer sich nicht
ausweist, zählt nicht mit. Ebenso, wenn Pleje gerade zwanzigmal zugleich beim
Nachbarn nachfragt.

**`DELETE /api/v1/anklopfen`** mit `{ "app", "schluessel" }` heißt: Daraus wird
nichts. Es gilt in beide Richtungen, wenn drüben niemand mehr klopft und wenn dort
jemand ablehnt. Mit `"gescheitert": true` sollte es sein, ging aber nicht. Es zählt
nur der Schlüssel, mit dem geklopft wurde → `{ "app": "pleje", "erledigt": true }`.

Der Schlüssel vom Klopfen öffnet nur `GET /api/v1/info` und den
[Verbund](#verbund) der App, für die er ist, sonst **403**. Eintragen kann sie
sich damit einmal, danach **409**. Als ihre Adresse gilt die, bei der geklopft
wurde, gleich was in `url` steht. Trennt sie damit, endet nur, was über ihn kam.
Er endet nach fünf Minuten, beim Abbrechen und beim Neustart, auch wenn die
Verbindung steht.

## Zahlen für Prometheus

**`GET /metrics`** liefert die Zahlen aus [monitoring.md](monitoring.md) im
Textformat von Prometheus. Pleje rechnet sie höchstens einmal je Minute neu.

## Alarme an Vink

Ist Vink verbunden, schickt Pleje alle fünf Minuten und nach jeder Änderung den
ganzen Stand: `PUT {vink}/api/v1/alarme` mit `{ "alarme": [ … ] }`. Was fehlt,
gilt als behoben. Der Schlüssel in Vink braucht dafür nur den Bereich `melden`.

| Alarm | Labels | Wann |
|---|---|---|
| `PflegeUeberfaellig` | `severity`, `quelle: "pleje"`, `aufgabe_id` | eine wichtige Aufgabe ist überfällig |
| `BatterieOhneErsatz` | `severity`, `quelle: "pleje"`, `zelltyp` | leere Batterie, und weder Zellen im Vorrat noch ein Eintrag auf der Einkaufsliste (nur mit Styr) |
