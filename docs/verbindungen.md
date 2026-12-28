# Pleje verbinden

Alle Verbindungen stehen unter **Profilbild › Verbindungen** und sind
freiwillig: Aufgaben nach Datum laufen immer.

| Verbindung | Pleje bekommt | Die andere Seite bekommt |
|---|---|---|
| Home Assistant | Zählerstände, Kalender, Batterien, Wetter, PV-Prognose | Aufgabenliste, Kalender, Sensoren, Ereignisse, Aktionen |
| Styr | Vorrat an Batterien, was auf der Einkaufsliste steht | per Knopf fehlende Batterien und Tabs auf der Einkaufsliste, eine Kachel „zu pflegen“ auf der Startseite |
| Vink | gewechselte Batterien und Erledigtes, am Alarm eingetragen | Alarme für wichtige überfällige Aufgaben und Batterien ohne Ersatz, dazu Zelltyp und Vorrat am Alarm |

**Einmal genügt.** Bei Styr und Vink stellt Pleje der anderen App gleich einen
eigenen Schlüssel aus und meldet sich dort an. Du musst drüben nichts mehr
eintragen. Trennen wirkt ebenfalls auf beiden Seiten.

## Am einfachsten: anklopfen

Ein Beispiel für Pleje und Vink. Auf einem Rechner genügt ein gemeinsamer Hostname
oder eine IP mit den Standardports (Styr 3000, Pleje 3100, Vink 3300, Kvit 3400).
Auch getrennte Namen wie `pleje.example.net` und `vink.example.net` gehen.
Beide Adressen müssen aus den Containern erreichbar sein. Prüfe vor dem Verbinden
die angezeigte Adresse und vergleiche die Zahl auf beiden Seiten. Dann finden sich die Apps selbst:

1. In Pleje auf dein Profilbild. Unter **Gefunden** steht, wer antwortet.
   **Verbinden** antippen, Pleje zeigt eine Zahl.
2. Die andere App fragt nach, auch mit einer Mitteilung, wenn du sie dort
   eingeschaltet hast. Steht dort dieselbe Zahl, **Erlauben** antippen.

Aus Styr und Vink geht es genauso. Antwortet fünf Minuten lang niemand, gilt die
Zahl nicht mehr, dann einfach noch einmal anklopfen.

Die Adresse steht dabei. Verbinde und erlaube nur, was du kennst: Unter einer
geteilten Domain, etwa `pleje.duckdns.org`, kann `vink.duckdns.org` jemand anderem
gehören.

Fehlt **Gefunden**, läuft Pleje unter einer IP-Adresse, die Namen passen nicht
zusammen, oder der Server erreicht die andere App nicht. Auch `pleje-mueller.duckdns.org`
genügt nicht, weil sich `vink-mueller` jeder holen könnte. Dann geht es wie unten mit
einem Schlüssel.

## Über Home Assistant

Mit der [Integration für Home Assistant](https://github.com/bryggers/pleje-homeassistant)
richtest du alles in einem Schritt ein:

1. In Pleje unter **Verbindungen › Schlüssel** einen Schlüssel „Home Assistant“
   anlegen, der **alles** darf. Schlüssel und Adresse kopieren.
2. In Home Assistant unter **Einstellungen › Geräte & Dienste › Integration
   hinzufügen** die Integration **Pleje** wählen und beides einsetzen.
3. Im nächsten Schritt das Häkchen bei **Pleje darf … aus Home Assistant lesen**
   lassen. Home Assistant legt dafür einen eigenen Benutzer ohne
   Administratorrechte an.
4. Ist die Integration von Styr auch da, steht darunter **Pleje und Styr
   miteinander verbinden**.

Läuft Pleje als App in Home Assistant, entfallen die Schritte 1 bis 3: Die App
wird gefunden, du bestätigst nur.

Was die Integration kann, steht in ihrem README.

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
- **Batterien** kommen aus der Integration
  [Battery Notes](https://github.com/andrew-codechimp/HA-Battery-Notes). Ohne sie
  ist der Tab leer. Mit **Batteriewechsel zurückmelden** setzt Pleje dort auch
  das Datum.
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
| Verbunden, nur in eine Richtung | Die andere App erreicht Pleje nicht. Stimmt `ORIGIN`? Sieht sie Pleje unter einer anderen Adresse, gehört die in `EIGENE_ADRESSE` |

## Ändern und trennen

- **Neuer Schlüssel, gleiche Adresse:** nur das Schlüsselfeld ausfüllen.
- **Neue Adresse:** auch den Schlüssel neu eingeben. Pleje schickt den alten
  nie an eine andere Adresse.
- **Trennen:** im selben Blatt ganz unten. Schlüssel, die du selbst angelegt
  hast, löschst du danach in der anderen App.

Gesicherte Schlüssel liegen in der Datenbank von Pleje und erscheinen im
Browser nie wieder.
