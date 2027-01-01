# Pleje verbinden

Unter **Profilbild › Verbindungen** verbindest du Pleje mit Home Assistant, Styr
und Vink. Aufgaben nach Datum laufen auch ohne Verbindung.

| Verbindung | Pleje bekommt | Die andere Seite bekommt |
|---|---|---|
| Home Assistant | Geräte, Batterien, Zählerstände, Kalender, Wetter, PV-Prognose | Aufgabenliste, Kalender, Sensoren, Ereignisse, Aktionen |
| Styr | Vorrat an Batterien, was auf der Einkaufsliste steht | per Knopf fehlende Batterien und Tabs auf der Einkaufsliste, eine Kachel „zu pflegen“ auf der Startseite |
| Vink | gewechselte Batterien und Erledigtes, am Alarm eingetragen | Alarme für wichtige überfällige Aufgaben und Batterien ohne Ersatz, dazu Zelltyp und Vorrat am Alarm |
| [Hus](https://github.com/bryggers/hus) über Home Assistant | was du in Hus abhakst oder wieder öffnest | Aufgaben und Material auf der Seite des Geräts |

Für die Anzeige in Hus genügt die [Pleje-Integration in Home Assistant](https://github.com/bryggers/pleje-homeassistant).
Zum Abhaken und Zurücknehmen erlaube **Änderungen in Pleje**.
[Verbinde Hus mit demselben Home Assistant](https://docs.brygge.rs/hus-verbinden/).
Heißt das Gerät in beiden Apps gleich, fragt Hus auf der Geräteseite, ob es
dasselbe ist. Sonst wählst du es unter **Einstellungen › Raum › Gerät › Pflege** aus.

**Einmal genügt.** Bei Styr und Vink stellt Pleje der anderen App gleich einen
eigenen Schlüssel aus und meldet sich dort an. Du musst drüben nichts mehr
eintragen. Trennen wirkt auf beiden Seiten. Auch bei offenen Einstellungen erscheint die andere App wieder unter **Gefunden**.

## Am einfachsten: anklopfen

Öffne dein Profilbild und tippe unter **Gefunden** bei Styr oder Vink auf
**Verbinden**. Vergleiche die Adresse und die Zahl in der anderen App. Tippe
dort auf **Erlauben**, wenn die Zahlen übereinstimmen. Fehlt die App beim
ersten Öffnen, öffne die Einstellungen erneut, sobald beide Apps laufen.

**Auf demselben Home Assistant** finden sich Pleje ab 0.5.4 und
[Vink ab 0.6.5](https://github.com/bryggers/vink-homeassistant) direkt.
Öffne in Vink **Profilbild › Apps**. Tippe unter **Gefunden** bei Pleje
auf **Verbinden**. Öffne Pleje in der Seitenleiste von Home Assistant.
Zeigen beide Apps dieselbe zweistellige Zahl, tippe in Pleje auf **Erlauben**.
Die Apps tauschen ihre Schlüssel selbst aus. Der Pleje-Port kann geschlossen bleiben.

**Mit Docker** genügt auf einem Rechner ein gemeinsamer Hostname
oder eine IP mit den Standardports (Styr 3000, Pleje 3100, Vink 3300, Kvit 3400).
Auch getrennte Namen wie `pleje.example.net` und `vink.example.net` gehen.
Beide Adressen müssen aus den Containern erreichbar sein. Dann finden sich die Apps selbst:

1. In Pleje auf dein Profilbild. Unter **Gefunden** steht, wer antwortet.
   **Verbinden** antippen, Pleje zeigt eine Zahl.
2. Die andere App fragt nach, auch mit einer Mitteilung, wenn du sie dort
   eingeschaltet hast. Steht dort dieselbe Zahl, **Erlauben** antippen.

Aus Styr und Vink geht es genauso. Antwortet fünf Minuten lang niemand, gilt die
Zahl nicht mehr, dann einfach noch einmal anklopfen.

Die Adresse steht dabei. Verbinde und erlaube nur, was du kennst: Unter einer
geteilten Domain, etwa `pleje.duckdns.org`, kann `vink.duckdns.org` jemand anderem
gehören.

Fehlt **Gefunden**, prüfe die Ports und die Namen. Aus einem Container
verweist `localhost` auf ihn selbst. Verwende eine Adresse, die beide Apps
erreichen können. Auf einem Rechner hilft ein gemeinsames Docker-Netz,
[ohne](https://github.com/bryggers/.github/blob/main/ZUSAMMEN.md#eine-app-läuft-schon)
oder [im alten Aufbau mit `pleje-ts`](../docker/beispiele/tailscale/ALTE-FASSUNG.md#mit-den-anderen-apps-verbinden).
Auch `pleje-mueller.duckdns.org`
genügt nicht, weil sich `vink-mueller` jeder holen könnte. Dann geht es wie unten mit
einem Schlüssel.

## Docker und Home-Assistant-Apps zusammen

Die Seitenleiste von Home Assistant öffnet Pleje über eine persönliche
Ingress-Adresse. Diese Adresse gehört nie in eine andere App. Zum Verbinden
muss jeder Server den anderen direkt erreichen, auch für den Rückweg.

- **Pleje als App, Styr oder Vink in Docker.** Öffne in der Konfiguration der
  Pleje-App den Bereich **Netzwerk**. Weise `3000/tcp` zum Beispiel den freien
  Port `3100` zu. Trage bei **Öffentliche Adresse (ORIGIN, optional)** die
  direkte Adresse ein, etwa `http://192.168.1.20:3100` im vertrauenswürdigen
  Heimnetz oder die HTTPS-Adresse deines Reverse-Proxys. Die Felder erscheinen
  erst mit den Schaltern **Deaktivierte Ports einblenden** und
  **Nicht verwendete optionale Konfigurationsoptionen einblenden**.
  Speichere und starte die App neu.
  Verbinde dann in Pleje den Docker-Dienst über seine aus Home Assistant
  erreichbare Adresse und den passenden Schlüssel von unten.
- **Pleje in Docker, Styr als App.** Weise in der Styr-App dem Webserver
  einen freien Host-Port zu und setze dort die direkte Adresse. Auch dort
  zeigen erst die beiden Schalter von oben die Felder. Verbinde
  Styr in Pleje über diese Adresse. Für den Rückweg muss die Styr-App
  Pleje unter dessen `ORIGIN` oder `EIGENE_ADRESSE` erreichen. `PLEJE_PORT` darf
  dafür nicht nur an `127.0.0.1` gebunden sein.
- **Beide als Apps auf demselben Home Assistant.** Tippe unter **Gefunden**
  bei Styr oder Vink auf **Verbinden**. Vergleiche die Zahl in beiden Apps und
  bestätige die Verbindung. Dafür brauchst du keine zusätzlichen Ports.

Gib Ports nur im eigenen Netz oder für den Reverse-Proxy frei. Nach der
gemeinsamen Anleitung lauschen die Docker-Dienste nur auf `127.0.0.1`.
[So gibst du sie im Heimnetz frei](https://github.com/bryggers/.github/blob/main/ZUSAMMEN.md#docker-dienste-im-heimnetz-freigeben).
Wenn der Rückweg fehlt, prüfe die Adressen aus Sicht der jeweiligen Gegenstelle.
Ein Supervisor-Hostname ist in einem externen Docker-Netz meist unbekannt.
Bei unterschiedlichen Namen und Ports verbindest du die Apps mit Schlüsseln.
Sieh dir die Adresse an, die Pleje nach dem Anlegen des Schlüssels zum Kopieren
anbietet. Für einen anderen Rechner muss es die direkte sein. Ein Name wie
`pleje:3000` oder `58ade7f9-pleje:3000` ist die interne aus `EIGENE_ADRESSE` und
passt nur für Dienste im gemeinsamen Netz. Steht nur sie da, trägst du die
direkte von Hand ein.

Prüfe anschließend in beiden Apps unter **Verbindungen**, ob die jeweils
andere erreichbar ist. Steht dort **einseitig**, oder fehlt Pleje in der
anderen App, obwohl hier „verbunden“ steht, erreicht Pleje die andere App,
aber der Rückweg fehlt. Prüfe Port und direkte Adresse von Pleje. Es
kann auch sein, dass Pleje in der anderen App getrennt oder sein Schlüssel
dort widerrufen wurde. Öffne danach die Verbindung in Pleje und verbinde
erneut. Solange die Serveradresse der anderen App gleich bleibt, kannst du
das Schlüsselfeld leer lassen.

## Über Home Assistant

Läuft Pleje in Docker, bleibt es dort. Öffne in Pleje **Einstellungen ›
Home Assistant › Integration einrichten** oder gehe direkt zu
[Pleje im Marketplace](https://my.home-assistant.io/redirect/marketplace_repository/?owner=bryggers&repository=pleje-homeassistant&category=integration).

1. Installiere die Integration. Falls die Einrichtung nicht von selbst startet,
   öffne **Einstellungen › Geräte & Dienste › Integration hinzufügen › Pleje**.
2. Gib die Adresse ein, unter der Home Assistant Pleje erreicht. Lass den
   Schlüssel leer und öffne den Link neben der Zahl.
3. Vergleiche die Zahlen. Stimmen sie überein, wähle in Pleje die Freigaben
   und tippe auf **Erlauben**. Die Zahl gilt fünf Minuten.
4. Bestätige in Home Assistant. Wenn du Änderungen erlaubt hast, kannst du
   jetzt auch den Zugriff von Pleje auf Home Assistant und die Verbindung
   zu Styr einzeln einschalten. Beide sind zunächst aus.

Läuft Pleje als App in Home Assistant, bestätige die gefundene Integration.
Die App bekommt ihre Messwerte bereits vom Supervisor.

### Was Home Assistant lesen und ändern darf

Neue Verbindungen dürfen Aufgaben, Geräte, Batterien und Material lesen.
Für die Übersicht, den Kalender und Fragen an Assist genügt das. Die Titel
von Aufgaben, Geräten und Räumen bleiben sichtbar. Schreibe persönliche
Angaben deshalb lieber in die Notizen.

| Zusätzliche Freigabe | Was sie erlaubt |
|---|---|
| Änderungen in Pleje | Aufgaben abhaken, verschieben oder auslassen, Erledigungen zurücknehmen, Material und Batterien verwalten und Apps verbinden |
| Namen bei Erledigungen | Wer etwas erledigt hat, im Verlauf und in den Ereignissen |
| Kosten im Verlauf | Beträge bei erledigten Aufgaben |
| Notizen in Aufgaben, Kalender und Verlauf | Die persönlichen Notizen aus diesen drei Bereichen |

Alle vier Schalter sind bei der Kopplung aus. Ändere sie jederzeit in Pleje
unter **Einstellungen › Schlüssel › Freigaben für Home Assistant** beim
passenden Schlüssel. Bei der App heißt er **Home Assistant (App)**.
Für vorhandene Verbindungen bleibt die Berechtigung zum Ändern erhalten,
wenn sie schon erteilt war. Die drei persönlichen Angaben bleiben ohne
Freigabe privat. Bereits übertragene Angaben können im Verlauf von Home
Assistant bleiben.

Bei älteren Versionen kannst du einen eigenen Schlüssel unter
**Einstellungen › Schlüssel** anlegen. Wähle **nur lesen** für die Anzeige
oder **alles** für Änderungen. Nutze einen eigenen Schlüssel je Programm.
Die Freigaben gelten für alle, die denselben Schlüssel verwenden.

### Was Pleje aus Home Assistant liest

Wenn du Messwerte in Docker brauchst, erlaube **Änderungen in Pleje** und
wähle in Home Assistant **Einstellungen › Geräte & Dienste › Pleje ›
Konfigurieren**. Schalte **Pleje darf Zustände in Home Assistant lesen** ein.
Gib die Adresse an, unter der dein Pleje-Server Home Assistant erreicht.

Home Assistant legt ein Lesekonto namens „Pleje“ an. Es kann alle Zustände
und Attribute sowie Geräte und Räume sehen. Pleje nutzt sie für Batterien,
Zähler, Wetter und ausgewählte Kalender. Das Konto darf keine Geräte
steuern. Die Integration stellt ihre bisherigen Konten beim Start auf
Leserechte um. Manuell eingerichtete Zugänge und der Supervisor behalten
ihre eigenen Rechte.

Die beiden Richtungen sind unabhängig. Wenn du später **Änderungen in Pleje**
ausschaltest, bekommt Pleje weiter Messwerte. Unter **Verbindungen › Home
Assistant** kannst du den Abruf trennen. Widerrufst du den Schlüssel, entfernt
Pleje auch den darüber eingerichteten Zugang. Entfernst du die Integration,
löscht Home Assistant das Lesekonto.

### Sensoren und Sprachsteuerung

Home Assistant zeigt getrennt, was heute fällig und was heute erledigt ist.
Überfälliges zählt separat. Ausgelassene Aufgaben und Batteriewechsel zählen
nicht als erledigte Aufgaben. Das nächste Fälligkeitsdatum ist der früheste
bekannte Termin ab heute. Ein Gerät mit mehreren fälligen oder überfälligen
Aufgaben zählt einmal. Bei Aufgaben ohne Datum gilt der Stand des Zählers.

Ein bestellter Filter fehlt bis zur Lieferung, muss aber nicht erneut bestellt
werden. **Fehlendes Material** zählt die Artikel, **Ausstehende Lieferungen**
die offenen Bestellungen. **Verbindung von Pleje zu Home Assistant** zeigt, ob Pleje
Zustände abrufen kann. **Live-Verbindung** überwacht in der anderen Richtung,
ob Home Assistant Ereignisse von Pleje empfängt.

Unter **Konfigurieren** kannst du **Sensor pro Aufgabe** und **Sensor pro
Gerät** unabhängig einschalten. Beide sind zunächst aus.

Frag Assist zum Beispiel „Was ist heute in Pleje fällig?“, „Welche Wartungen
stehen diese Woche an?“ oder „Was ist in Pleje überfällig?“. Diese Woche
reicht von heute bis einschließlich Sonntag. Für Zähler ohne festen Termin
fragst du „Was ist in Pleje fällig?“.

## Home Assistant ohne Integration

Pleje kann Home Assistant auch nur lesen.

**1. Eigenen Benutzer anlegen (empfohlen).** Ein Token darf alles, was sein
Benutzer darf. Pleje braucht keine Administratorrechte.

1. In Home Assistant als Administrator: **Einstellungen › Personen**, dort
   zu **Benutzer** und **Benutzer hinzufügen**.
2. Anzeigename und Benutzername „pleje“, ein Passwort vergeben.
3. **Administrator** aus lassen. **Nur lokaler Zugriff** ebenfalls aus
   lassen, wenn Pleje Home Assistant über ein VPN oder das Internet
   erreicht: Sonst weist Home Assistant es ab.
4. **Erstellen**.

**2. Token erstellen.** In einem privaten Browserfenster als dieser Benutzer
anmelden, sonst gehört der Token zu dir.

1. Links unten auf den Namen klicken (am Handy vorher das Menü öffnen), dann
   oben auf **Sicherheit**.
2. Ganz unten bei **Langlebige Zugriffstoken** auf **Token erstellen**, als
   Name „Pleje“.
3. Den Token kopieren. Er beginnt mit `eyJ`, gilt zehn Jahre und ist nur
   dieses eine Mal zu sehen.

**3. In Pleje eintragen.** Unter **Verbindungen › Home Assistant** Adresse und
Token einsetzen, **Verbinden**.

### Was Pleje daraus macht

Nach dem Verbinden steht im selben Blatt, was Pleje gefunden hat: Geräte zum
Übernehmen und Batterien. Ein Tipp führt hin. Später findest du beides unter
**Profilbild › Verbindungen › Home Assistant**, die Geräte auch unter
**Geräte › Aus Home Assistant übernehmen**.

- **Geräte:** Pleje schlägt vor, woran ab und zu etwas zu tun ist, mit dem Raum aus Home
  Assistant und den Aufgaben dazu. Alles ist ausgewählt, ein Tipp nimmt es heraus. Angelegt wird erst mit
  **Übernehmen**.
  - Nennt ein Gerät selbst, wie es steht, kommt die Aufgabe danach dran: „Hauptbürste noch 187 Stunden“,
    „Patrone noch 8 %“, „Salz fast leer“. Sonst gelten übliche Abstände, dieselben wie bei den Vorlagen, und sie
    zählen ab dem Übernehmen.
  - Rauchmelder und Rollläden stehen als ein Gerät da, denn man geht einmal herum. In der Notiz steht, welche es sind.
  - Heißt ein Kalender nach der Müllabfuhr, kommt „Müll rausbringen“ am Tag davor dazu.
  - Lampen, Steckdosen und Sensoren lässt Pleje weg. Eine Steckdose, die nur „Waschmaschine“ heißt, hält es für die
    Waschmaschine. Über die Suche findest du jedes andere Gerät und übernimmst es ohne Aufgaben.
  - Steht bei einem Gerät **Vielleicht schon da**, gibt es in Pleje schon eins von dieser Art unter anderem Namen. Es ist dann
    nicht ausgewählt.
  - Doch nicht gewollt? **Rückgängig** im Hinweis nimmt alles wieder weg, was eben entstand.
  - Steht bei „Geräte“ dauernd „Home Assistant nennt sie gerade nicht“, fehlt meist Websocket: Nur darüber nennt Home
    Assistant seine Geräte und Räume. Ein Reverse-Proxy davor muss es durchlassen.
  - Danach gehört das Gerät Pleje: Umbenennen, Verschieben und Löschen ändert in Home Assistant nichts, und ein neuer Name
    dort ändert hier nichts.
- **Kalender:** Eine Aufgabe „nach einem Kalender“ ist so viele Tage vor jedem Termin dran, wie du
  einstellst. So steht „Müll rausbringen“ am Tag vor der Abholung da, auch wenn die sich verschiebt.
- **Zähler und Stände:** Beim Anlegen einer Aufgabe „nach Läufen oder Stunden“
  oder „bei einem bestimmten Stand“ sucht das Blatt in allen Zahlen aus Home
  Assistant.
- **Material je Lauf:** Spülmaschinentabs und Ähnliches zählt Pleje mit jedem Lauf
  herunter und erinnert, bevor sie ausgehen. Dafür im Tab **Material** bei
  **Verbrauch** „mit jedem Lauf“ wählen und den Zähler der Maschine suchen. Er
  muss mit jedem Lauf um eins steigen. Das geht auch mit Kaffee, wenn die Maschine
  ihre Tassen zählt, und mit Waschmittel in Waschladungen. Was gezählt wird, trägst
  du bei **Einheit** ein.
- **Material je Aufgabe:** Zählt die Maschine herunter, etwa „noch 40 Getränke bis
  zum Entkalken“, erkennt Pleje am Sprung zurück, dass jemand entkalkt hat, und
  zieht den Tab selbst ab. Dafür bei **Verbrauch** die Aufgabe „Entkalken“ wählen.
- **Batterien** liest Pleje von den Geräten, die in Home Assistant einen Stand melden, in Prozent oder nur „leer“ und „gut“.
  Was sich auflädt (Handy, Saugroboter, Auto, Hausspeicher), lässt es weg. Steht doch etwas Falsches da: nach links
  wischen, **Ausblenden**.
  - Welche Zelle hineingehört und wann sie zuletzt gewechselt wurde, weiß die Integration
    [Battery Notes](https://github.com/andrew-codechimp/HA-Battery-Notes). Läuft sie, gehen ihre Angaben vor, und Pleje zeigt
    auch, was zu besorgen ist. Mit **Batteriewechsel zurückmelden** setzt Pleje dort das Datum,
    wenn der Zugang das erlaubt. Mit dem Lesekonto der Integration bleibt der Wechsel in Pleje.
  - Lief Battery Notes schon, als Pleje dazukam, zeigt Pleje nur die Geräte, die dort stehen. Mit **Auch Geräte ohne
    Battery Notes** im Blatt der Verbindung kommen die übrigen dazu.
- **Wetter:** Pleje nimmt die erste Wetter-Entität. Eine andere wählst du im
  selben Blatt, ebenso die PV-Prognose (kWh für heute).

## Styr mit Schlüssel

**Von Pleje aus:**

1. In Styr auf dein Profilbild, dann auf **Siri und Kurzbefehle** (am Mac:
   **Kurzbefehle**). **Neuer Schlüssel …**, Name „Pleje“, Bereich **Haushalt
   (API v1)**. Vorgegeben ist „Nur Einkaufsliste“, damit geht es nicht.
2. In Pleje unter **Verbindungen › Styr** Adresse und Schlüssel einsetzen,
   **Verbinden**.

**Von Styr aus:** In Pleje unter **Verbindungen › Schlüssel** einen Schlüssel
„Styr“ anlegen, der **alles** darf, und in Styr unter **Einstellungen ›
Verbindungen** eintragen.

Damit Pleje Batterien im Vorrat erkennt, muss der Zelltyp im Namen stehen,
etwa „Batterien CR2032“ oder „AAA Batterie“, und die Einheit „Stück“ sein. Ein
Wechsel bucht die Zellen aus. Auf die Einkaufsliste kommt nur, was jemand per
Knopf schickt.

## Vink mit Schlüssel

1. In Vink auf dein Profilbild, dann auf **Schlüssel**. **Neuer Schlüssel …**,
   als Zweck **Pleje**.
2. In Pleje unter **Verbindungen › Vink** Adresse und Schlüssel einsetzen,
   **Verbinden**.

Pleje meldet dann überfällige Aufgaben, die als **wichtig** markiert sind, und
leere Batterien, für die weder Zellen im Vorrat liegen noch etwas auf der
Einkaufsliste steht. Erledigst du sie, verschwindet der Alarm.

Am Alarm zu einer schwachen Batterie zeigt Vink, welche Zelle hineingehört und
ob noch eine da ist. Den Wechsel trägst du gleich dort ein, ebenso erledigte
Aufgaben.

Wer diese Alarme schon mit vmalert oder Alertmanager baut
([monitoring.md](monitoring.md)), schaltet **Überfälliges melden** aus. Sonst
kommt alles doppelt.

## Wenn es nicht klappt

| Pleje sagt | Was hilft |
|---|---|
| Unter dieser Adresse antwortet niemand | Adresse prüfen. Der **Server** von Pleje muss sie erreichen, nicht nur dein Handy. In einem Container geht `localhost` nicht, und Namen auf `.local` oft auch nicht |
| … antwortet kein Home Assistant / kein Styr / kein Vink | Die Adresse gehört zu etwas anderem |
| Die Adresse leitet weiter | Die Adresse nehmen, die nach dem Öffnen oben im Browser steht; oft fehlt nur `https://` |
| … kennt diesen Token / Schlüssel nicht | Neu kopieren, oder er wurde gelöscht: neuen anlegen |
| Home Assistant weist Pleje ab (403) | Nach zu vielen falschen Versuchen sperrt Home Assistant Adressen, siehe `ip_bans.yaml` dort |
| Er braucht den Bereich „Haushalt“ | In Styr einen neuen Schlüssel mit **Haushalt (API v1)** anlegen |
| Diese Adresse kennt Vink nicht | Die andere App kennt sich unter einer anderen Adresse. Dort `ORIGIN` prüfen, oder von Hand verbinden |
| Verbunden, nur in eine Richtung | Die andere App erreicht Pleje nicht. Stimmt `ORIGIN`? Sieht sie Pleje unter einer anderen Adresse, gehört die in `EIGENE_ADRESSE`. Von einem anderen Rechner aus darf `PLEJE_PORT` nicht nur an `127.0.0.1` gebunden sein |

## Ändern und trennen

- **Neuer Schlüssel, gleiche Adresse:** nur das Schlüsselfeld ausfüllen.
- **Neue Adresse:** auch den Schlüssel neu eingeben. Pleje schickt den alten
  nie an eine andere Adresse.
- **Trennen:** im selben Blatt ganz unten. Schlüssel, die du selbst angelegt
  hast, löschst du danach in der anderen App.

Gesicherte Schlüssel liegen in der Datenbank von Pleje und erscheinen im
Browser nie wieder.
