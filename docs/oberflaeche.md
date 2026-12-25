# Oberfläche

Grundlage sind Apples Human Interface Guidelines, iPhone zuerst, iPad und Mac
mit Seitenleiste. Rahmen, Blätter und Wischzeile kommen aus
[Styr](https://github.com/sty-re/styr); wo Pleje abweicht, steht es hier.

## Bereiche

| Tab | Was |
|---|---|
| **Fällig** | drei Ansichten (`FaelligAnsicht`): **Fällig** mit Überfällig, Diese Woche, Demnächst (30 Tage; Tägliches und Wöchentliches bis zum Tag selbst), darunter „Bestellen“ (nur, wenn etwas fehlt oder unterwegs ist) und die Kachel Batterien mit dem Einkaufszettel; nichts fällig: „Alles gepflegt“ mit gezeichnetem Haken. **Jahr**: die nächsten zwölf Monate. **Verlauf** (`/faellig/verlauf`): nach Monat, Kosten des Jahres und je Monat, Batteriewechsel stehen mit drin, Tägliches je Monat in einer Zeile („23-mal“), auch beim Gerät |
| **Geräte** | nach Raum, mit Suche (`/` springt hinein); je Gerät die nächste Aufgabe und eine Zahl, wenn etwas fällig ist. Auf der Geräteseite Pflege, das Material dafür (dieselben Zeilen wie im Tab „Material“, ohne den Namen des Geräts), Angaben und Verlauf |
| **Batterien** | Besorgen (Zettel), Ohne Lebenszeichen, Leer oder bald, Alle anderen; Balken mit Prozent |
| **Material** | „Bestellen“ (Knopf „Bestellt“, dann „Angekommen“; was man auf Vorrat hält, erst „Auf die Liste“ in Styr, dann „Auffüllen“), darunter alles andere mit Bestand; ein Tipp öffnet Bestand, Nachschub und Verbrauch; ＋ legt neues an, auf Wunsch gleich mit Zähler oder an einer Aufgabe ohne Material |

Einstellungen am Profilbild: Konto, Mitteilungen, Verbindungen, Schlüssel,
Personen, Aufkleber. Am iPhone fahren sie als Blatt vom Profilbild herunter, ab
768 px sind sie eine Seite. Jede Verbindung hat dasselbe Blatt
(`VerbindungBlatt`): Server und Schlüssel, „Verbinden“ prüft, darunter „So
geht’s“ mit Link auf die richtige Seite drüben.

**Links in andere Apps** (Home Assistant, Styr, Vink, Paperless) bekommen
`onclick={nach_safari}` (`lib/nach_safari.ts`). Vom Home-Bildschirm aus öffnete iOS sie
sonst in einem Fenster innerhalb von Pleje, ohne die Anmeldung aus Safari. Direkt in eine
andere App vom Home-Bildschirm führt in iOS kein Link. Handbücher und Bezugsquellen
bleiben gewöhnliche Links, damit iOS die App des Ladens öffnen kann.

**Anfang:** Ohne Geräte zeigt „Fällig“ statt „Alles gepflegt“, womit man beginnt:
Vorlagen, eigenes Gerät, Home Assistant. Vorlagen (`/geraete/vorlagen`) sind
eine Liste zum Antippen mit einem Knopf, der die Zahl nennt.

**Aufgabe anlegen** (`AufgabeBlatt`): „Dran“ ist ein Auswahlmenü, kein
Segment, weil es fünf Rhythmen gibt. Bei Wochen kommt der Wochentag dazu, „egal“
rechnet ab dem letzten Mal. Den Wert aus Home Assistant sucht man wie
in der Suche von iOS: tippen, Treffer mit heutigem Stand antippen.

**In Home Assistant** (Ingress) fehlen Mitteilungen und Abmelden: Beides geht
dort nicht oder gehört Home Assistant.

**Heute noch offen** (`OffenBlatt`): geht nach einem Tipp auf die Abendmitteilung auf.
Je Aufgabe eine Zeile mit Kreis wie in Erinnerungen: Ein Tipp hakt ab, noch einer nimmt
es zurück. Ist alles abgehakt, schließt es sich von selbst.

**„Zuletzt gemeldet: …“** steht unten, wenn iOS den Tipp auf eine Mitteilung wohl
verschluckt hat, „Ansehen“ führt hin. Von selbst springt Pleje nicht: Angetippt und
weggewischt sieht für die App gleich aus ([architektur.md](architektur.md), „Mitteilungen“).

## Gesten

- Aufgabe nach links wischen: heute erledigt, Hinweis mit Rückgängig. Bis der Server
  geantwortet hat, ist die Zeile blass, und dauert es, dreht sich darin ein Kringel.
- Auf der Geräteseite eine Aufgabe tippen: Blatt „Erledigt“ mit Datum
  (darf zurückliegen, nie in der Zukunft), Kosten und Notiz.
- Batterie nach links wischen: Wechsel heute eingetragen, mit Rückgängig.
  Die Zeile gleitet in ihre neue Gruppe, bei reduzierter Bewegung springt sie.

## Wie es sich anfühlt

Blätter, Zeilen und Seitenwechsel sollen sich verhalten wie in iOS. Dafür gibt es eigene Bausteine, die Begründung steht im
Kopf jeder Datei:

| Baustein | Wofür |
|---|---|
| `lib/zug.ts`, `lib/feder.ts`, `lib/lauf.ts` | ein Finger zieht etwas: ab wann es ein Zug ist, Tempo, Gummiband, Feder auf dem Compositor |
| `lib/dialog.ts`, `lib/blattzug.ts` | wie Blätter kommen, gehen und sich unterwegs greifen lassen |
| `lib/uebergang.ts`, `lib/ebenen.ts` | Schieben zwischen den Ebenen, die Leiste unten bleibt stehen |
| `lib/zurueck.ts`, `lib/verlauf.svelte.ts` | Zurückwischen schließt zuerst das Blatt, „‹ …“ findet die Liste wieder |
| `lib/haptik.ts`, `lib/eingabe.ts` | der spürbare Tipp, die Eingabetaste |
| `lib/auftrag.ts` | was gerade zum Server unterwegs ist. Ein Auftrag gehört keiner Seite |
| `lib/still.ts`, `lib/nachlesen.ts` | nachladen, ohne die Seite zu riskieren |
| `lib/neue_fassung.ts` | nach einem Update lädt der nächste Wechsel ganz neu |

Was man dabei leicht wieder kaputtmacht:

- **Haptik** gibt iOS seit 26.5 nur, wenn der Finger selbst ein Label trifft, zu dem ein `<input switch>` gehört. Aus Code
  ausgelöst bleibt es stumm. Der Schalter muss im Label liegen, sonst tut der Knopf mit VoiceOver nichts. Und das Label muss
  den Tipp überleben: Baut ihn jemand im selben Augenblick neu, ist nichts zu spüren.
- **Blätter haben `overflow: clip`,** nicht `hidden`: Sonst rollt Safari den Dialog zum Knopf mit dem Fokus, während das Blatt
  noch draußen ist, und alles kommt zu hoch herein.
- **`invalidate` ohne Netz** ersetzt die ganze Seite durch die Fehlerseite, samt dem, was in einem Blatt getippt war. Deshalb
  immer `laden()` aus `lib/nachlesen.ts` nehmen.
- **Nach dem Warten** nichts mehr aus den Daten der Seite lesen: Sie gehören dann vielleicht schon zu einer anderen.
- **Startbilder** im Kopf der Seite ohne `device-height` ([WebKit 326500](https://bugs.webkit.org/show_bug.cgi?id=326500)).

## Farbe

Akzent Pflaume wie das Symbol, fest: hell `#6E3B7E` (8,1:1 auf Weiß), dunkel
`#C49AD6` (7,3:1 auf `#1C1C1E`), als Fläche dunkel `#7D4A8E`. Arten der
Geräte als farbige Quadrate wie in den iOS-Einstellungen
(`lib/arten.ts`, `ArtSymbol.svelte`). Überfällig rot, diese Woche
orange, immer mit Text („seit 6 Tagen“), nie Farbe allein.

## Symbol

`app/static/symbol.svg`: ein Ölkännchen, weiß auf Pflaume.
PNGs mit `sh werkzeuge/symbol-erzeugen.sh alle`, Startbilder mit
`python3 werkzeuge/startbilder-erzeugen.py`.
