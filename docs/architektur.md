# Architektur

## Bausteine

```
Seiten (routes/) ─┐
/api/v1/ ─────────┼─> lib/server/pflege.ts ──> PostgreSQL (Drizzle)
                  │         ├──> lib/faellig.ts       rein: wann ist etwas dran
                  │         └──> lib/server/quelle.ts Werte aus Home Assistant
                  └─> lib/server/verbund.ts ──> Styr, Vink, Home Assistant
```

Seiten und Schnittstelle benutzen dieselben Funktionen. Was sich ändert, geht
über `geaendert()` und `melden()` (`lib/server/ereignisse.ts`) an den
Ereignisstrom, davon leben die Integration für Home Assistant und die Alarme
für Vink.

## Tabellen

| Tabelle | Was |
|---|---|
| `benutzer`, `benutzer_bild`, `sitzung`, `einladung`, `passwort_link` | Konten wie in Styr: Passwort (Argon2), OIDC (`oidc_sub`) oder Home Assistant (`ha_benutzer_id`). Von Sitzungen, Einladungen und Links liegt nur der Hash da |
| `raum`, `geraet` | Räume mit Reihenfolge; Geräte mit Art (Farbe und Symbol, `lib/arten.ts`), Kauf, Garantie, Handbuch, Notiz. `ha_geraet_id`: woher es übernommen ist |
| `aufgabe` | je Gerät: Titel, Art der Fälligkeit und ihre Felder, `wichtig`, `aktiv`, Anleitung, Material |
| `aufgabe_foto` | Fotos zur Anleitung, höchstens drei, vom Gerät auf JPEG verkleinert. In der Datenbank, damit sie in der Sicherung stecken |
| `erledigt`, `sprung_verworfen` | je Aufgabe: Tag, Notiz, Kosten in Cent, Quelle, wer, Zählerstand; und welche erkannten Sprünge jemand zurückgenommen hat |
| `material`, `bestellung` | Verbrauchsmaterial mit Bestand (leer = nicht gezählt), auf Wunsch mit dem Zähler eines Geräts; was unterwegs ist oder schon ankam |
| `batteriewechsel`, `batterie_stand` | eigene Wechsel je Gerät aus Home Assistant; was jedes zuletzt gemeldet hat und woher das kam |
| `zugang` | Adresse und Schlüssel von Home Assistant, Styr, Vink, und wer verbunden hat. Eine Zeile je Dienst |
| `api_schluessel` | Schlüssel für `/api/v1/`, nur als Hash. `ha_freigaben` steuert Namen, Kosten und Notizen je Zugang. `fuer` = vom Verbund ausgestellt; `angelegt_von`, `ueber_id` = Herkunft |
| `einstellung`, `haushalt` | einzelne Einstellungen; Kennung der Instanz |
| `push_anmeldung`, `versand` | Geräte für Mitteilungen, je Gerät `woche` und `abend`, und was schon hinausging |

**Was mit den Jahren wächst:** Verlauf, Kosten, Batteriewechsel und Bestellungen bleiben für immer, auch
von entfernten Geräten. Das ist wenig, rund 1 MB für 5.000 Einträge. Groß werden nur die Fotos, etwa
300 KB je Stück. Deshalb kommt der Verlauf beim Rollen Monat für Monat nach (`verlauf_stueck`), und jede
Summe rechnet die Datenbank: Die Seite kennt immer nur einen Teil.

Migrationen in `app/drizzle/`, erzeugt mit `npm run db:generate`, laufen beim
Start.

## Fälligkeit (`lib/faellig.ts`)

| Art | Felder | Rechnung |
|---|---|---|
| `intervall` | `intervallWert`, `intervallEinheit`, `startAm`, `wochentag` | ab dem letzten Erledigen, sonst ab `startAm`, sonst ab dem Anlegen. Nicht ab dem Plan, sonst stauen sich verspätete Aufgaben |
| `saison` | `monate`, `wetter`, `pvMinKwh` | fällig ab dem 1. des Monats, überfällig nach Monatsende. Erledigtes zählt für den Monat, in dem es geschah, dazwischen für den näheren, höchstens 45 Tage im Voraus |
| `zaehler` | `entity`, `schwelle`, `richtung`, `vorwarnung`, `einheit` | Wert gegen Schwelle: `ab` = Countdown, `auf` = Verschleiß |
| `laeufe` | `entity`, `schwelle`, `einheit` | Läufe oder Stunden seit dem letzten Erledigen |
| `vorlauf` | `bezugAufgabeId`, `vorlaufTage` | so viele Tage vor dem nächsten Termin einer anderen Aufgabe |
| `kalender` | `entity`, `vorlaufTage` | so viele Tage vor dem nächsten Termin eines Kalenders aus Home Assistant |

Stände: `ueberfaellig`, `woche` (bis 7 Tage), `bald` (bis 30), `spaeter`,
`unbekannt` (kein Wert). Die Zahl am Tab und am App-Symbol ist überfällig plus
diese Woche.

**Täglich oder wöchentlich:** Bei einem Abstand bis zu sieben Tagen gilt `woche`
erst am Tag selbst, bis dahin `bald`. Sonst stünde die Aufgabe auch frisch erledigt
unter „Diese Woche“, und die Zahl ginge nie auf null. In der Wochenmitteilung steht
sie nur, wenn sie überfällig ist.

- **Tägliches wird nicht überfällig:** Das Gießen von gestern holt niemand nach. Am
  nächsten Tag ist es wieder „heute“. Ausnahme ist als wichtig Markiertes, sonst
  käme sein Alarm nie.
- **Fester Wochentag** (`wochentag`, nur bei Abständen in Wochen): Ohne ihn verschiebt
  jede Verspätung den Termin für immer. Bis zu drei Tage früher oder später gemacht
  zählt für denselben Termin. Noch nie gemacht, ist es am nächsten dieser Tage dran.

**Wetter:** `frost` zieht die Aufgabe ab September vor die erste Frostnacht der
Vorhersage, `trocken` nennt den nächsten trockenen Tag, `frostfrei` wartet bis
Juni, solange Frost angesagt ist. Mit `pvMinKwh` erscheint sie nur an Tagen mit
genug PV-Prognose und nie als überfällig. Ohne Vorhersage zählt allein der Monat.

**Später** (`verschoben_bis`) lässt die Aufgabe bis zu dem Tag ruhen, wichtige
höchstens einen Monat, auch wenn sie erst danach wichtig wird. Es gilt weiter, wenn
jemand nur Titel, Notiz oder Material ändert, und endet mit einem neuen Rhythmus.
**Auslassen** ist ein `erledigt` mit Quelle `uebersprungen`. Bei `saison` steht es unter
einem Tag im ausgelassenen Monat, also oft in der Zukunft: Sonst zählte es für den
Monat davor. **Entfernen** setzt `aktiv = false`, der Verlauf bleibt.

Lässt sich eine Aufgabe nicht rechnen, steht sie auf „unbekannt“, und alle anderen
bleiben, wie sie sind. Ein Tag gilt nur von 1900 bis 2199: „20.12.26“ wird in manchem
Browser zum Jahr 26.

**Vorlauf:** Der Durchgang beginnt mit dem letzten Erledigen der Bezugsaufgabe.
Einmal erledigt, gilt er bis zu deren nächstem Erledigen. Lässt jemand sie im Voraus
aus, beginnt der neue Durchgang an diesem Tag, nicht erst im ausgelassenen Monat. Zieht
der Frost sie vor, ist auch der Vorlauf früher dran. Vorläufe hängen nie aneinander.

**Kalender** (`lib/server/kalender_stand.ts`): Die Termine kommen aus Home Assistant, Pleje liest sie
alle halbe Stunde. Verschiebt die Gemeinde die Müllabfuhr, verschiebt sich die Aufgabe mit. Keine
Abholung darf still ausfallen, im Zweifel erinnert Pleje einmal zu viel.

- **Für welchen Termin sie erledigt ist,** steht als Zahl in `erledigt.zaehler_stand` (Tage seit 1970),
  und es gilt genau der. Der Tag des Abhakens allein genügt nicht: Mittwoch früh gilt es noch für
  mittwochs, abends schon für donnerstags.
- **Welchen jemand meint,** sagt die Ansicht (`termin`): den, der dort stand. Hat ihn inzwischen jemand
  anders abgehakt, ist es dasselbe Mal, auch Stunden oder Tage später (`termin_dafuer` in `pflege.ts`).
- **Ohne `termin`,** etwa aus Home Assistant oder Vink, gilt der, der gerade dran ist, bis eine Stunde nach
  seinem Ende auch der eben vergangene. Ist keiner dran und schon einer abgehakt, der noch kommt, ist es
  dasselbe Mal, damit ein zweiter Haken nicht still für den nächsten zählt. Sonst gilt der nächste, wenn er
  binnen einer Woche dran ist.
- **Nachgetragen** gilt es für einen früheren, der ab diesem Tag noch offen ist, sonst für den, der auf der
  Ansicht stand. Kannte Pleje den Kalender damals noch nicht, gilt es bis zum Tag danach.
- **Was es war,** kommt beim Abhaken in die Notiz („Biomüll“). In Mitteilungen und im Alarm steht es
  statt des Geräts: „Müll rausbringen (Biomüll)“.
- **Ist der Termin vorbei, ist sie es auch,** ganztägige ab mittags, andere, sobald sie beginnen. Nachmittags
  bringt niemand mehr den Müll hinaus, und eine Mitteilung am Abend wäre falsch. Ohne Vorlauf hat sie den
  ganzen Tag, Wichtiges noch den danach: Erst dann ist es überfällig, und der Alarm kommt.
- **„Später“ geht bis zum Termin,** nicht darüber hinaus. Sonst fiele der nächste mit aus.
- **Sie zählt erst am Tag selbst,** wie Wöchentliches, sonst stünde der Müll immer unter „Diese Woche“.
  Abends erinnert Pleje am ersten Tag und am Abend vor dem Termin, bei langem Vorlauf dazwischen nicht.
  Im Morgen-Überblick steht sie auch noch am Morgen des Termins.
- **Antwortet Home Assistant nicht,** gilt der letzte Stand bis zu zwei Wochen, wie bei den Zählern. Er steht
  in der Tabelle `einstellung` (`kalender:<entity>`) und übersteht auch einen Neustart von Pleje. Nennt Home
  Assistant auf einmal gar keine Termine mehr, gilt er noch drei Stunden: Oft lädt es nach einem Neustart
  erst. Gibt es den Kalender nicht mehr, steht dort „kein Wert“, ein Alarm dazu endet, und in der
  Wochenmitteilung steht es jeden Samstag, bis es jemand richtet.
- **Vergangenes** bleibt dort ein Jahr stehen, denn die meisten Kalender nennen nur, was kommt. Daran hängt
  auch, wann eine Aufgabe „vor dem Müll“ wieder dran ist: Ihr Durchgang beginnt mit jedem Termin neu, auch
  wenn den Müll selbst niemand abhakt.

## Zähler und Läufe ohne Zeitreihen (`lib/server/staende.ts`)

Home Assistant kennt den Verlauf meist nur zehn Tage. Pleje merkt sich deshalb
selbst, was es braucht:

- beim Erledigen den Zählerstand (`erledigt.zaehler_stand`), beim Anlegen den
  Anfang (`aufgabe.zaehler_basis`). Läufe = Stand jetzt minus dieser.
- alle fünf Minuten den letzten Wert (`aufgabe.letzter_wert`). Springt ein
  Countdown hoch oder ein Verschleiß herunter und stand er vorher nahe der
  Fälligkeit, war jemand dran: Pleje trägt es als erledigt mit Quelle `ha` ein
  (`erkennen.ts`), auch wenn der Sprung passierte, während Pleje aus war.
  „Nahe der Fälligkeit“ muss sein, weil manche Geräte täglich schwanken.
  Abgehakt von Hand und Sprung gehören zusammen, wenn der Sprung bis zu sieben
  Tage später kommt oder bis zu zwei Tage vorher war, egal, was zuerst eingetragen ist.
- Fällt ein Zähler auf einmal auf 0, glaubt Pleje es erst beim zweiten Blick: Beim
  Neustart einer Integration steht er oft kurz dort. Hakt gerade dann jemand ab, zählt
  es ab dem Stand davor. Ein oder zwei Läufe weniger als zuletzt sind kein neuer Zähler,
  sondern ein alter Stand nach einem Absturz.

Schweigt ein Zähler (Home Assistant startet neu, die Maschine ist aus), gilt
dieser letzte Wert bis zu zwei Wochen weiter. Sonst wäre Fälliges zwischendurch
nicht fällig und ein Alarm fälschlich behoben. Hat inzwischen jemand abgehakt,
zählt er erst wieder, wenn sich der Zähler seitdem bewegt hat. Eine Entity, die
es nicht mehr gibt, steht sofort auf „kein Wert“, auch wenn sie eine von mehreren ist. Ein Datum aus Home Assistant
(„Nächster Filterwechsel“) rückt auch dann näher, wenn das Gerät schweigt. Eine Meldung wie „Salz fast leer“ gilt nach dem
Abhaken als erledigt, bis das Gerät sie wieder schickt. Solange Home Assistant hochfährt
(`state` in `/api/config`), zählt es wie nicht erreichbar.

Mit `VM_URL` geht beides auch rückwirkend ([monitoring.md](monitoring.md)).

**Zwei Tage Ruhe nach dem Erledigen:** Viele Geräte melden den neuen Stand erst
bei der nächsten Benutzung. So lange gilt, was jemand eingetragen hat.

## Mitteilungen

Zwei, je Gerät einzeln einzuschalten, und beide nur, wenn es etwas gibt. Alarme
gehen über Vink.

| | Wann | Was |
|---|---|---|
| **Woche** (`woche.ts`) | Samstag, 9 Uhr | Fälliges und Überfälliges, was zur Neige geht, leere Batterien |
| **Abend** (`abend.ts`) | täglich, 19 Uhr | Tägliches und Wöchentliches, das noch niemand abgehakt hat |

- **Abends nur, was noch offen ist:** Eine Mitteilung, die jeden Tag kommt, liest nach
  einer Woche niemand mehr. Wer tagsüber abhakt, hört nichts.
- **Unterwegs wartet sie:** Kennt Home Assistant die Person (über ihr Konto, sonst über
  den Namen) und ist sie nicht zu Hause, kommt die Mitteilung beim Heimkommen,
  längstens bis 22 Uhr. Im Urlaub kommt also keine.
- **Ein Tipp öffnet `/faellig?offen`:** ein Blatt mit dem, was offen ist, je Aufgabe ein
  Tipp zum Abhaken. Knöpfe auf der Mitteilung selbst kann Web Push auf dem iPhone nicht.
- **Von allein verschwindet sie nicht:** iOS erlaubt keine unsichtbaren Pushes zum
  Aufräumen. Ist alles abgehakt, nimmt Pleje sie weg, sobald es auf dem Gerät aufgeht.
- **Der Tipp auf iPhone und iPad:** Der Service Worker nennt iOS mit `navigate` die Adresse,
  und iOS öffnet sie selbst. Über `notificationclick` geht der Tipp dort verloren, sobald
  Pleje schon läuft (WebKit 268797); andere Browser nehmen diesen Weg weiter. Lag Pleje
  stundenlang im Hintergrund, lässt iOS manchmal auch die Adresse fallen. Darum fragt die
  Seite, wenn sie wieder nach vorn kommt, den Server (`/push/zuletzt`), was dieses Gerät
  seitdem bekam, und bietet das Neueste an, das nicht mehr in der Mitteilungszentrale liegt
  (`lib/angetippt.ts`). Der Server hält das nur im Speicher.
- **Gleiche Marke ersetzt auf iOS nichts.** Der Service Worker nimmt die vorige deshalb
  selbst weg. In den ersten 30 Sekunden lässt iOS das nicht zu.
- `versand` verhindert, dass eine doppelt kommt, auch nach einem Neustart. War Pleje zur
  vollen Stunde aus oder klappte das Nachsehen nicht, holt es sie nach. Antwortet Home
  Assistant am Samstag gerade nicht, wartet die Wochenmitteilung bis 11 Uhr darauf, sonst
  fehlten die leeren Batterien.
- Der gebaute Service Worker beginnt mit `import`. Er wird deshalb als Modul angemeldet
  (`lib/push.ts › worker_anmelden`), sonst lehnt ihn jeder Browser ab.

## Quellen

Alle Abrufe haben ein Zeitlimit und 30 Sekunden Zwischenspeicher
(`abruf.ts`). Fällt eine Quelle aus, gilt bei Zählern der letzte Wert, sonst
steht die Aufgabe auf „unbekannt“; keine Seite scheitert daran.

Pleje liest die ganze Zustandsliste (`/api/states`), nicht `/api/template`: Das
verlangt in Home Assistant einen Administrator, und Pleje soll ohne auskommen.

Die Integration richtet auf Wunsch ein Lesekonto ein. Die Verbindung trägt die
Kennung des vermittelnden Schlüssels in `zugang.ueber_id`. Pleje abonniert
die Tagesvorhersage mit `weather/subscribe_forecast` über `ha_socket.ts`
und sendet über dieses Konto keine Änderungen an Battery Notes. Widerruft
jemand den Schlüssel, entfernt dieselbe Transaktion den vermittelten Token.

### Geräte übernehmen

Geräte, Entities und Räume nennt Home Assistant nur über Websocket (`lib/server/ha_register.ts`). Lesen darf sie
jeder Benutzer. Pleje fragt einmal, legt auf und frischt die Listen nach fünf Minuten im Hintergrund auf. Antwortet
Home Assistant darauf nicht, gelten die letzten einen Tag weiter: Keine Seite wartet darauf, nur die zum Übernehmen fragt
immer frisch. Ist Pleje eben erst gestartet, gibt es noch keine Listen, dann wartet eine Seite bis zu drei Sekunden.
`lib/ha_zusammen.ts` macht daraus Geräte: Dasselbe steht je Integration einmal im Register, zusammen
gehört, was eine Kennung oder Adresse teilt.

`lib/ha_geraete.ts` fragt zweierlei, ohne Datenbank und Netz:

- **Was ist es?** Zuerst zählt, was eine Entity beweist (`vacuum.`, ein Tor als `cover`), dann die Integration, dann
  der Name. An einer Steckdose gilt der Name nur, wenn sonst nichts darin steht: „Steckdose Waschmaschine“ ja,
  „Licht Dunstabzug“ nein. Teile eines anderen Geräts (ein Raum der Heizung, die Wallbox am Auto) und alles, was nur
  nach dem Gerät daneben heißt („Wassermelder Spülmaschine“), stehen allein in der Suche. Die Aufgaben kommen aus der
  Vorlage.
- **Was sagt es selbst?** Aus Schlüssel und Name einer Entity wird eine Aufgabe nach diesem Wert (`TEILE`), die gleiche aus
  der Vorlage entfällt. Ob ein Wert herunterzählt oder hinauf, entscheiden Wörter wie „left“ und „used“. Ist es nicht
  klar, gibt es keine Aufgabe. Ein Sensor, der nur an oder aus kennt, bekommt die Einheit `Meldung`, dann steht statt
  einer Zahl „jetzt“ oder „in Ordnung“ da.

Lieber eins zu wenig als Unsinn: Alles ist ausgewählt, also muss jeder Vorschlag stimmen. Angelegt wird in einer
Transaktion mit gesperrter Tabelle (`ha_uebernehmen.ts`), damit zweimal Tippen nichts doppelt anlegt. „Rückgängig“
löscht das Angelegte ganz, außer es ist schon etwas daran abgehakt.
`geraet.ha_geraet_id` merkt sich die `device_id`, bei mehreren zusammen `art:rauch`. Daran erkennt Pleje, was schon da
ist. Von Hand Angelegtes erkennt es am Namen, ebenso alles, dessen Kennung Home Assistant nicht mehr kennt: Neu
aufgesetzt, vergibt es neue. Heißt die Waschmaschine in Pleje anders, steht sie als „Vielleicht schon da“ in der Liste und
ist nicht ausgewählt.

### Batterien

Sie kommen aus Battery Notes (`sensor.*_battery_plus`) und aus den Batteriesensoren der Geräte
(`lib/ha_batterien.ts`). Was Battery Notes führt, geht vor. Was sich auflädt, bleibt weg: Das sagen die Integration und
was das Gerät sonst noch kann. Wer Battery Notes hatte, bevor Pleje dazukam, hat dort ausgesucht, was zählt, und
sieht nur das, bis jemand es umstellt. Hat Pleje ohne angefangen, kommt Battery Notes später nur dazu. Was zuerst da
war, merkt sich Pleje beim ersten Blick (`batterien_alle`), damit ein kurz abgeschaltetes Battery Notes nicht den
ganzen Haushalt umstellt. Ist es gerade dann nicht geladen, wartet Pleje damit. Solange es fehlt, gelten die Sensoren,
und die Zelle, die es zuletzt genannt hat. `batterien_weg` sind die ausgeblendeten.

Woher eine Batterie kommt, steht in `batterie_stand.quelle`. Nennt Home Assistant seine Geräte nicht, gilt damit weiter,
was sie zuletzt gemeldet haben, wie lange das auch dauert, und keine steht als verstummt da. Was noch nie etwas gemeldet
hat, seit Pleje es kennt, zählt nicht als „ohne Lebenszeichen“: Sonst käme jeden Samstag eine Mitteilung wegen der
Weihnachtsdeko in der Kiste.

Verstummt ein Gerät, lässt Home Assistant bei Battery Notes alles bis auf den Namen weg, auch die `device_id`. Welches es
ist, sagt dann die Geräteliste, sonst `batterie_stand.entity`, zuletzt der Name, wenn nur eins so heißt (`mit_kennung()` in
`quelle.ts`). Weiß es niemand, steht sie unter `entity:<Entity>`. Ein Wechsel oder dass sie ausgeblendet ist, kann deshalb an
mehreren Kennungen hängen, gesucht wird unter allen (`kennungen()`). Tests müssen das nachstellen: Mit `device_id` an einer
stummen Entity fällt der Fehler nicht auf.
Findet Battery Notes ein Gerät nicht mehr oder ist es nicht geladen, steht `restored` daran. Zählt nur Battery Notes,
steht so eins als verstummt da. Mit allen Sensoren sagen die, was es gibt.

Leer ab 10 %, bald ab 25 %. Der Einkaufszettel zählt die Zellen von allem, was leer oder bald
leer ist, abzüglich Vorrat in Styr. Zuordnung über den Namen: eine Zeile in
Stück, deren Name den Zelltyp als ganzes Wort enthält, AA und AAA bleiben
getrennt. Meldet ein Gerät nach dem Wechsel noch den alten Stand, gilt die
Batterie bis zu 14 Tage als voll (`noch_die_alte()`). Wann Home Assistant den Stand
bekam, sagt das nicht sicher: Es springt mit jedem Neustart. Deshalb merkt sich Pleje,
wann ein Gerät zuletzt mehr als 25 % meldete (`batterie_stand.hoch_am`). Kam seit dem
Wechsel noch nichts Höheres, gilt ein knapper Stand auch dann als der alte, aber nur drei
Tage lang. Trägt jemand den Wechsel am selben Tag von Hand ein, steht die Uhrzeit fest:
Was davor gemeldet wurde, ist sicher der alte. Setzt Home Assistant selbst
ein neues Datum in Battery Notes, übernimmt Pleje es als Wechsel. Bis zu drei Tage auseinander ist es
derselbe, denn das Gerät meldet sich oft erst am nächsten Morgen. Meldet es danach
wieder einen knappen Stand, war es ein Messfehler: Wer dann wischt, macht aus dem Eintrag
den eigenen, und die Zellen gehen nur einmal ab. Ein zurückgenommener Wechsel zählt nicht
mehr, auch wenn sein Datum in Battery Notes stehen bleibt. Antwortet Styr dabei
nicht, wartet Pleje einen Tag, damit die Zellen noch abgebucht werden. War eine Batterie knapp und
verstummt das Gerät dann, bleibt sie leer, bis jemand sie wechselt
(`batterie_stand.ts`): Meist ist sie gerade dann ganz am Ende.

`battery_last_reported` aus Battery Notes taugt nicht für „ohne
Lebenszeichen“: Es springt bei jedem Neustart von Home Assistant auf den Start.

## Material

Erledigen zieht die Menge vom Bestand ab. Reicht er nicht, wird trotzdem
erledigt, nur nichts abgezogen. „Bestellen“ zeigt den Bedarf der nächsten 30
Tage minus Bestand minus Unterwegs. Eine Aufgabe „Filter kaufen“ ruht, solange
genug da oder bestellt ist.

**Je Lauf eins weniger** (`verbrauch_nachziehen()`): Spülmaschinentabs hängen an
keiner Aufgabe, sondern an einem Zähler aus Home Assistant, der mit jedem Lauf
steigt. Pleje merkt sich, bis zu welchem Stand (`material.letzter_wert`) die
Läufe abgezogen sind, und schaut alle fünf Minuten nach.

- Was lief, während Pleje oder Home Assistant aus war, kommt beim nächsten Blick
  nach. Schweigt der Zähler drei Tage, steht das in der Liste.
- Fällt der Zähler, zählt es ab dem neuen Stand, bei ein oder zwei Läufen weniger
  bleibt es beim alten. Steigt er um mehr als einen Lauf je Minute (fünf gehen immer),
  ist er gesprungen, und nichts wird abgezogen. Von 0 aus gehen nie mehr als fünf:
  Sonst leerte ein Zähler, der kurz auf 0 steht, den ganzen Bestand.
- Wer den Bestand zählt, setzt damit auch den Anfang: Läufe bis dahin stecken
  schon darin. Gezählt wird am Ende eines Laufs. Läuft die Maschine gerade, gehört
  der Tab darin also noch mitgezählt.

**Auf Vorrat** (`auf_vorrat()`) hält man, was je Lauf weniger wird oder ein
„Erinnern ab“ (`erinnern_ab`) hat, egal, was es verbraucht. So geht es auch für die
Tabs der Kaffeemaschine, die beim Erledigen von „Entkalken“ und „Reinigen“ abgehen.

- Ab `erinnern_ab` gilt es als knapp: Es steht unter „Bestellen“, in der
  Wochenmitteilung und in der Zeile für die Morgenmeldung, bis genug da oder
  bestellt ist. Einen Alarm in Vink gibt es dafür nicht, der käme auch nachts.
- Mit Styr kommt es per Knopf auf die Einkaufsliste, erkannt am gleichen Namen.
  Solange es dort offen steht, ruhen die Mitteilungen. Ist es abgehakt, kommen sie
  wieder, bis jemand den Bestand auffüllt: Dass etwas gekauft ist, sagt nicht, wie
  viel.
- „Auffüllen“ ist eine Bestellung, die am selben Tag ankam. Ihre Menge ist beim
  nächsten Mal der Vorschlag.

**Beim Gerät** (`am_geraet()`) steht, was eine seiner Aufgaben braucht und was dort
eingetragen ist (`material.geraet_id`). Wählt man einen Zähler, schlägt das Blatt
das Gerät vor: Home Assistant stellt dessen Namen voran, „Waschmaschine
Zyklusanzahl“.

**Einheit** (`material.einheit`): Gezählt wird immer in ganzen Schritten des
Zählers, also bei Kaffee in Tassen und bei Waschmittel in Waschladungen, nicht in
Gramm oder Litern. Die Einheit sagt das dazu. Pleje rechnet damit nicht. Wie viele
Tassen eine Packung ergibt, trägt man beim Auffüllen ein, danach ist es der
Vorschlag.

Gezählt wird bewusst nicht in Styr. Auch auf die Einkaufsliste kommt nur, was man
auf Vorrat hält: Tabs kauft man im Laden. Filter bestellt man einzeln im Netz,
dafür hat eine Einkaufsliste weder Link noch „unterwegs“, und beim Einkaufen
stünden sie im Weg.

## Verbund (`lib/server/verbund.ts`)

Beschrieben in [api.md](api.md). Warum so:

- **Direkt statt über Home Assistant:** Pleje und Styr brauchen einander auch,
  wenn Home Assistant neu startet, und nicht jeder hat eines.
- **Eigene Schlüssel je App:** Trennen widerruft genau diesen, und im Verlauf
  steht, wer etwas eingetragen hat.
- **Prüfen vor dem Sichern:** Gesichert wird nur, was unter der Adresse
  wirklich antwortet. Einen gespeicherten Schlüssel schickt Pleje nie an eine
  neue Adresse, Umleitungen folgt es nicht.
- Schlüssel anderer Apps liegen im Klartext in der Datenbank, denn Pleje muss
  sich damit anmelden. In den Browser gehen sie nie zurück, und ins Log auch
  nicht: Drizzle schreibt die Werte einer gescheiterten Abfrage in die Meldung,
  `log.ts` nimmt sie heraus.
- **Zwei zugleich:** Melden sich beide Apps im selben Moment oder trennt jemand
  mitten in einer Anmeldung, kennen sich am Ende beide oder keiner. Dafür gilt:
  - Verbindung und Schlüssel ändern sich nur zusammen, in einer Transaktion
    hinter einer Sperre (`verbund_sperren()`). Darin fragt Pleje nie die andere
    App, und `annehmen()` wartet nie auf ein eigenes Anmelden: Sonst warteten
    zwei Apps aufeinander.
  - Trennen nimmt, was dann dasteht, und die andere App erfährt es immer. Wer
    sich danach neu anmeldet, wartet, bis sie es weiß.
  - Eine Zusage zählt nur, wenn es den mitgegebenen Schlüssel noch gibt. Sonst
    hat inzwischen jemand getrennt oder widerrufen.
  - Welchen von mehreren neuen Schlüsseln die andere App behält, weiß Pleje erst,
    wenn sie ihn benutzt. Vorher löscht es keinen, den sie noch halten könnte.

  Geprüft mit echten Servern an einer echten Postgres, mit zufälligen Pausen vor
  jeder Abfrage und jedem Aufruf. Die Fälle daraus stehen in
  `tests/wettlauf.test.ts`.
- **Jeder Schlüssel hat eine Herkunft:** Er endet mit der Person oder dem
  Schlüssel, über den verbunden wurde. Wer jemanden aus dem Haushalt entfernt,
  widerruft damit alles, was die Person ausgestellt hat oder wohin sie es
  geschickt hat.

**Anklopfen (`lib/server/klopfen.ts`)** spart das Kopieren der Schlüssel. Es geht
ohne Anmeldung, deshalb zählt nur, wer wirklich nebenan wohnt und gerade klopft:
Pleje rechnet die Adresse des Nachbarn aus der eigenen aus (`lib/nachbar.ts`) und
fragt dort nach, ob der Schlüssel einer vom Klopfen ist. Ein Fremder kann so weder
eine Frage auf den Bildschirm bringen noch Pleje eine Adresse seiner Wahl abrufen
lassen, und wer irgendeinen Schlüssel des Nachbarn hat, auch nicht.

- **Wer auf „Verbinden“ tippt, vertraut der Adresse daneben,** und nur dort klopft
  es. „Erlauben“ schützt die App, bei der es klopft. Was unter der Nachbaradresse
  steht, könnte sich auch selbst eintragen. Deshalb tauscht Pleje nur einen ganzen
  Namen: Aus `pleje-mueller.duckdns.org` wird kein `vink-mueller.duckdns.org`, das
  könnte sich jeder holen. `vink.duckdns.org` kann trotzdem jemand Fremdem gehören.
- **Der Schlüssel vom Klopfen ist ein Einmalschlüssel.** Er hat den Bereich
  `klopfen` und taugt nur dazu, sich einmal einzutragen, und zwar mit der Adresse,
  bei der geklopft wurde. Beim „Erlauben“ wird er gegen einen eigenen getauscht, auf
  demselben Weg wie ein geliehener von Home Assistant. Er endet immer, nach fünf
  Minuten oder beim Abbrechen.
- **Geht es nach dem „Erlauben“ schief,** steht hier wieder, was vorher dastand.
- **Abbrechen gewinnt,** auch wenn drüben im selben Augenblick jemand erlaubt. Klopfen
  und Abbrechen laufen nacheinander, sonst stünde nach einem Doppeltipp hier eine
  andere Zahl als drüben.
- **Eine Absage geht bis zu viermal hinaus,** wenn sie nicht ankommt. Sie trennt nur,
  was über dieses Klopfen kam: Bis dahin kann längst wieder jemand verbunden haben.
- **Im Speicher, nicht in der Datenbank,** steht, wer klopft. Nach einem Neustart
  klopft man noch einmal.
- **Pleje hält sonst keine Leitung zum Browser offen.** Solange eine App anklopfen
  könnte, hält jede offene Seite eine (`components/Klopft.svelte`), sonst käme die
  Frage erst beim nächsten Öffnen. Sind alle verbunden, gibt es sie nicht mehr.

`lib/nachbar.ts`, `lib/server/klopfen.ts`, `lib/server/kurz.ts` und ihre Tests sind in
Kvit, Pleje, Styr und Vink gleich. Was hier anders ist, steht in `lib/server/klopfen_hier.ts`.

## Hinter Home Assistant Ingress (`lib/server/ingress.ts`)

Pleje liegt dann unter einem Pfad, der sich je Sitzung ändert. SvelteKit rechnet
Bilder und Skripte relativ, alles andere setzt `pfad()` (Browser) und
`antwort_fuer_ingress()` (Umleitungen, Cookies) davor. Die Köpfe
`X-Ingress-Path` und `X-Remote-User-*` gelten nur von der Adresse des
Supervisors, sonst könnte sich jeder als jeder ausgeben.

- **OIDC gibt es dort nicht.** Der Anbieter schickt an die eigene Adresse von Pleje
  zurück, die Cookies für den Versuch liegen aber bei Home Assistant.
- **Eine eigene Sitzung geht vor** (`locals.sitzung`): Wer sich in der Seitenleiste mit
  einem Konto von Pleje anmeldet, bleibt darin, bis er sich abmeldet, auch wenn sein
  Konto aus Home Assistant inzwischen Zugang hat.
- **Der Service Worker gehört Home Assistant,** samt dessen Anmeldung beim Push-Dienst.
  `lib/push.ts` fasst beides dort nicht an. Sonst kündigte „Abmelden“ die Mitteilungen
  von Home Assistant.
