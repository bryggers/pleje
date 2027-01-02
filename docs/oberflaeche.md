# Oberfläche

Grundlage sind Apples Human Interface Guidelines, iPhone zuerst, iPad und Mac
mit Seitenleiste. Rahmen, Blätter und Wischzeile kommen aus
[Styr](https://github.com/sty-re/styr); wo Pleje abweicht, steht es hier.

## Bereiche

| Tab | Was |
|---|---|
| **Fällig** | drei Ansichten (`FaelligAnsicht`): **Fällig** mit Überfällig, Diese Woche, Demnächst (30 Tage; Tägliches und Wöchentliches bis zum Tag selbst), darunter „Bestellen“ (nur, wenn etwas fehlt oder unterwegs ist) und die Kachel Batterien mit dem Einkaufszettel; nichts fällig: „Alles gepflegt“ mit gezeichnetem Haken. **Jahr**: die nächsten zwölf Monate. **Verlauf** (`/faellig/verlauf`): nach Monat, Kosten des Jahres (im Januar auch die des alten) und je Monat; ältere Monate kommen beim Rollen nach, auch beim Gerät. Batteriewechsel stehen mit drin, Tägliches je Monat in einer Zeile („23-mal“), auch beim Gerät |
| **Geräte** | nach Raum, mit Suche (`/` springt hinein); je Gerät die nächste Aufgabe und eine Zahl, wenn etwas fällig ist. Auf der Geräteseite Pflege, das Material dafür (dieselben Zeilen wie im Tab „Material“, ohne den Namen des Geräts), Angaben und Verlauf |
| **Batterien** | Besorgen (Zettel, nur wenn Pleje Zelltypen kennt), Ohne Lebenszeichen, Leer oder bald, Alle anderen; Balken mit Prozent, oder „leer“ und „gut“, wenn das Gerät nicht mehr sagt. Ohne Home Assistant: woher die Stände kämen |
| **Material** | „Bestellen“ (Knopf „Bestellt“, dann „Angekommen“; was man auf Vorrat hält, erst „Auf die Liste“ in Styr, dann „Auffüllen“), darunter alles andere mit Bestand; ein Tipp öffnet Bestand, Nachschub und Verbrauch; ＋ legt neues an, auf Wunsch gleich mit Zähler oder an einer Aufgabe ohne Material |

Einstellungen am Profilbild: Konto, Mitteilungen, Verbindungen, Schlüssel,
Personen, Aufkleber. Am iPhone fahren sie als Blatt vom Profilbild herunter, ab
768 px sind sie eine Seite. Jede Verbindung hat dasselbe Blatt
(`VerbindungBlatt`): Server und Schlüssel, „Verbinden“ prüft, darunter „So
geht’s“ mit Link auf die richtige Seite drüben.

Unter **Schlüssel** öffnet **Freigaben für Home Assistant** dieselben vier
Schalter wie die Bestätigung mit der sechsstelligen Zahl. Änderungen,
Namen bei Erledigungen, Kosten und Notizen lassen sich getrennt freigeben.

**Links in andere Apps** (Home Assistant, Styr, Vink, Paperless) bekommen
`onclick={nach_safari}` (`lib/nach_safari.ts`). Vom Home-Bildschirm aus öffnete iOS sie
sonst in einem Fenster innerhalb von Pleje, ohne die Anmeldung aus Safari. Direkt in eine
andere App vom Home-Bildschirm führt in iOS kein Link. Handbücher und Bezugsquellen
bleiben gewöhnliche Links, damit iOS die App des Ladens öffnen kann.

**Anfang:** Ohne Geräte zeigt „Fällig“ statt „Alles gepflegt“, womit man beginnt. Ist Home Assistant
verbunden, steht das zuerst, mit den Namen der ersten Geräte, dann Vorlagen und eigenes Gerät. Vorlagen
(`/geraete/vorlagen`) sind eine Liste zum Antippen mit einem Knopf, der die Zahl nennt.

**Aus Home Assistant** (`/geraete/home-assistant`) sieht aus wie die Vorlagen, nur ist hier schon alles
ausgewählt: Was dort steht, gibt es im Haus wirklich. Unter dem Namen stehen die ersten drei Aufgaben, die eiligste
zuerst, und der Rest als Zahl; sind es genau vier, stehen alle da. Die Suche geht über alle Geräte, auch über die, an
denen Pleje nichts findet. Nach „Verbinden“ steht im selben Blatt, was gefunden wurde, und ein Tipp führt hin.

**Aufgabe anlegen** (`AufgabeBlatt`): „Dran“ ist ein Auswahlmenü, kein
Segment, weil es sechs Rhythmen gibt. Bei Wochen kommt der Wochentag dazu, „egal“
rechnet ab dem letzten Mal. Den Wert aus Home Assistant sucht man wie
in der Suche von iOS: tippen, Treffer mit heutigem Stand antippen.

**In Home Assistant** (Ingress) fehlen Mitteilungen und „Abmelden“: Beides geht
dort nicht oder gehört Home Assistant. Nur wer sich in der Seitenleiste mit einem
Konto von Pleje angemeldet hat, kann sich auch abmelden. Danach gilt wieder sein
Konto aus Home Assistant.

**Wer nicht hineinkommt,** liest, woran es liegt und wo man es ändert:

- **Falsche Adresse** (`AdressHinweis.svelte`): Passt `ORIGIN` nicht zur Adresse im
  Browser, lehnt Pleje jedes Formular ab. Das steht auf den Seiten vor der Anmeldung
  und auf der Fehlerseite nach einem 403, mit der Zeile für die `.env` oder, bei der
  App in Home Assistant, mit deren Einstellung. In der Seitenleiste steht es nie.
- **„Noch kein Zugang“** in der Seitenleiste nennt die Einstellung der App, wie sie in
  Home Assistant heißt (`lib/ha_app.ts`). Um eine Einladung zu bitten, hülfe nicht:
  Ihr Link führt an die eigene Adresse von Pleje, und in der Seitenleiste bliebe es
  dabei. Wurde die Person aus dem Haushalt entfernt, steht dort stattdessen, dass
  jemand sie zurückholen kann.

**Heute noch offen** (`OffenBlatt`): geht nach einem Tipp auf die Abendmitteilung auf.
Je Aufgabe eine Zeile mit Kreis wie in Erinnerungen: Ein Tipp hakt ab, noch einer nimmt
es zurück. Ist alles abgehakt, schließt es sich von selbst.

**„Zuletzt gemeldet: …“** steht unten, wenn iOS den Tipp auf eine Mitteilung wohl
verschluckt hat, „Ansehen“ führt hin. Von selbst springt Pleje nicht: Angetippt und
weggewischt sieht für die App gleich aus ([architektur.md](architektur.md), „Mitteilungen“).

## Suche

Tab und ⌘F oder Strg+F zeigen den Fokusring um das Suchfeld. Ist ein Blatt offen,
sucht die Tastenkombination nur dort. Gibt es kein Suchfeld, bleibt sie beim Browser.
Ein Tipp oder Klick lässt den Ring weg. Auch / führt in die Gerätesuche.

## Gesten

- Aufgabe nach links wischen: heute erledigt, Hinweis mit Rückgängig. Bis der Server
  geantwortet hat, ist die Zeile blass, und dauert es, dreht sich darin ein Kringel.
- Auf der Geräteseite eine Aufgabe tippen: Blatt „Erledigt“ mit Datum
  (darf zurückliegen, nie in der Zukunft), Kosten und Notiz.
- Batterie nach links wischen: Wechsel heute eingetragen, mit Rückgängig. Was nicht aus Battery Notes kommt, lässt sich dort
  auch ausblenden; unten auf der Seite steht dann, wie viele es sind, und „Wieder zeigen“.
  Die Zeile gleitet in ihre neue Gruppe, bei reduzierter Bewegung springt sie.

## Wie es sich anfühlt

Blätter, Zeilen und Seitenwechsel sollen sich verhalten wie in iOS. Dafür gibt es eigene Bausteine, die Begründung steht im
Kopf jeder Datei:

| Baustein | Wofür |
|---|---|
| `lib/zug.ts`, `lib/feder.ts`, `lib/lauf.ts` | ein Finger zieht etwas: ab wann es ein Zug ist, Tempo, Gummiband, Feder auf dem Compositor |
| `lib/dialog.ts`, `lib/blattzug.ts` | wie Blätter kommen, gehen und sich unterwegs greifen lassen |
| `lib/uebergang.ts`, `lib/ebenen.ts` | Schieben zwischen den Ebenen, die Leiste unten bleibt stehen |
| `lib/gleiten.ts` | wie eine Zeile kommt und geht und der Rest aufrückt |
| `lib/zurueck.ts`, `lib/verlauf.svelte.ts` | Zurückwischen schließt zuerst das Blatt, „‹ …“ findet die Liste wieder. Führt eine Mitteilung woandershin, gehen vorher alle Blätter zu |
| `lib/haptik.ts`, `lib/eingabe.ts` | der spürbare Tipp, die Eingabetaste |
| `lib/zeile.ts`, `lib/wo_war.ts` | die angetippte Zeile bleibt grau, jeder Bereich merkt sich zehn Minuten, wo man war |
| `lib/nachschub.svelte.ts`, `ListenEnde.svelte` | eine lange Liste kommt beim Rollen nach. Wer zurückkommt, findet sie so lang vor, wie sie war, und Frisches holt sie in einem Zug |
| `Formblatt.svelte`: `fragt`, `ruht`, `tippen` | nachfragen vor dem Verwerfen, mit `fragt` auch ohne Knopf rechts, „Sichern“ grau ohne Änderung, gleich mit Tastatur |
| `lib/fokus.ts`, `lib/ansage.ts`, `lib/vorlesen.ts` | VoiceOver: wohin der Fokus geht, wenn eine Zeile geht, was angesagt wird, eine Zeile als ein Satz |
| `lib/auftrag.ts` | was gerade zum Server unterwegs ist. Ein Auftrag gehört keiner Seite |
| `lib/still.ts`, `lib/nachlesen.ts` | nachladen, ohne die Seite zu riskieren |
| `lib/seitenwechsel.ts` | ohne Netz steht da, was dort zuletzt stand, oder die App bleibt, wo sie ist |
| `lib/umbruch.ts` | Zahl und Einheit bleiben in einer Zeile |
| `lib/gemeint.ts` | ein Klick gilt nur dem, worauf der Finger kam, auch wenn beim Loslassen etwas anderes dort liegt |
| `lib/tippen.ts`, `lib/stelle.ts` | der zweite Tipp eines Doppeltipps: „Wirklich löschen?“ gilt erst, wenn man es lesen konnte, und wo eben noch „Rückgängig“ stand, gilt eine halbe Sekunde lang nichts |
| `lib/doppelklick.ts` | ein Doppelklick gilt dem, was der erste Klick traf, und eine gehaltene Taste drückt einmal |
| `lib/fallen.ts`, `lib/frist.ts` | eine Datei, die ins Fenster fällt, ersetzt die App nicht. Ein Formular wartet höchstens 15 Sekunden auf Antwort |
| `lib/neue_fassung.ts` | nach einem Update lädt der nächste Wechsel ganz neu |

Was man dabei leicht wieder kaputtmacht:

- **Ein Datumsfeld am Mac** meldet in Chromium jede Ziffer, erst das Jahr 2, dann 20. Safari meldet es erst mit Enter oder
  wenn das Feld den Fokus verliert, also auch mit dem Klick auf „Abbrechen“.
- **Haptik** gibt iOS seit 26.5 nur, wenn der Finger selbst ein Label trifft, zu dem ein `<input switch>` gehört. Aus Code
  ausgelöst bleibt es stumm. Der Schalter muss im Label liegen, sonst tut der Knopf mit VoiceOver nichts. Und das Label muss
  den Tipp überleben: Baut ihn jemand im selben Augenblick neu, ist nichts zu spüren.
- **Ansagen** nur über `ansagen()`. Ein `role="status"`, das erst mit seinem Text erscheint, bleibt in Safari stumm, und
  derselbe Text zweimal auch. Ausnahmen: `role="alert"` für Fehler im Blatt, `aria-live` an einem Knopf, der nur sein Wort
  wechselt („Wirklich löschen?“). Beim Ausführen heißt er wieder wie zuvor, dann steht es auf `off`, und eine Ansage sagt, was
  daraus wurde. Es spricht immer das oberste offene Blatt: Was dahinter liegt, gibt es für die Vorlesestimme nicht.
- **Knöpfe, die während des Sendens ruhen,** bekommen `aria-disabled`, nicht `disabled`: Sonst verlieren sie den Fokus, und
  VoiceOver beginnt wieder oben. Der zweite Tipp muss dann im Code abgefangen sein.
- **Die Leiste steht im Dokument nach dem Inhalt,** in einer Zeile kommen die Wischknöpfe zuletzt. So liest VoiceOver
  von oben nach unten. Ab 768 px rückt `grid-area` die Leiste nach links.
- **Namen für Felder** stehen am Feld (`aria-label`), der Text daneben ist `aria-hidden`. In Blättern macht das
  `feldnamen` in `Formblatt.svelte` von selbst. Einen Namen, den ein Feld selbst mitbringt, lässt es stehen.
- **Der Doppeltipp auf das, was ein Blatt öffnet,** zählt 350 ms ab dem ersten Aufsetzen (`lib/dialog.ts`). Ein Tastendruck
  dazwischen hebt ihn auf: Nach Escape gilt der erste Tipp auf die Rückfrage.
- **Eine Wischzeile mit Fokus** schließt beim Rollen erst nach zwei Bildern: WebKit rollt den Knopf bisweilen erst danach
  ins Bild. Unter dem Finger schließt schon die erste Bewegung der Seite.
- **Blätter haben `overflow: clip`,** nicht `hidden`: Sonst rollt Safari den Dialog zum Knopf mit dem Fokus, während das Blatt
  noch draußen ist, und alles kommt zu hoch herein.
- **In einem Blatt, das hereinfährt, rollt nichts** (`kommt` in `lib/lauf.ts`). Ein Rollbereich hat in WebKit eine eigene Ebene, und
  die bleibt leer, solange sie neben dem Schirm liegt: Das Blatt kam nach dem Start der App manchmal ohne Inhalt herein.
- **Jede Unschärfe hinter der Leiste braucht im Seitenwechsel ihren eigenen Namen** (`rand-fein`, `rand-weich`). Liegt sie in einem
  Element, das selbst einen trägt, sieht sie nichts mehr dahinter, und der Text an der Leiste springt auf scharf.
- **Kommen die Daten einer Seite nicht,** lädt SvelteKit alles neu, und das kommt dann auch nicht. Deshalb läuft jeder Abruf
  durch `lib/still.ts` (`begleiten` im Layout). Gemerktes gilt nur, bis jemand etwas ändert: Jedes `POST` vergisst es.
- **`invalidate` ohne Netz** ersetzt die ganze Seite durch die Fehlerseite, samt dem, was in einem Blatt getippt war. Deshalb
  immer `laden()` aus `lib/nachlesen.ts` nehmen.
- **Ein laufendes Nachladen verwirft SvelteKit,** sobald das nächste beginnt oder ein Schritt im Verlauf ein Blatt schließt, und
  meldet trotzdem, es sei fertig. Eben Abgehaktes stand so kurz wieder da. `lib/still.ts` sieht deshalb nach, ob neue Daten da
  sind, wartet sonst auf das nächste oder fragt noch einmal.
  Wechselt gerade jemand die Seite, wartet es, bis er da ist. Sonst fragte es nach der, die er verlässt, und hat er dort eben ein
  Gerät gelöscht, stünde „Das gibt es nicht mehr“ da.
- **Legt etwas Neues an und die Antwort bleibt aus,** gilt der Knopf erst wieder, wenn die Liste neu dasteht. Sonst legt der
  zweite Tipp dasselbe noch einmal an.
- **Nach dem Warten** nichts mehr aus den Daten der Seite lesen: Sie gehören dann vielleicht schon zu einer anderen.
- **Startbilder** im Kopf der Seite ohne `device-height` ([WebKit 326500](https://bugs.webkit.org/show_bug.cgi?id=326500)).

Bei „Bewegung reduzieren“ bleiben die Leiste und ihre Zeichen auch beim Rollen und Drücken gleich groß.

## Titel

In den Bereichen steht der große Titel auf der Höhe des Profilbilds, auf Unterseiten unter „‹ …“
(`Seite.svelte`). Links oben steht in den Bereichen deshalb kein Knopf. Passt der Titel nicht neben die
Knöpfe, steht er darunter.

## Wörter

- **„Löschen“**, wenn es danach weg ist (Gerät, Aufgabe, Material, Foto), **„entfernen“**,
  wenn es nur aus einer Liste geht (Person, sie lässt sich zurückholen).
- **Immer derselbe Wortlaut:** „Erneut versuchen“, „… gibt es nicht mehr.“, „Link kopiert“ als
  Hinweis, ohne Netz „Keine Verbindung zu Pleje.“ und, wenn nur die Antwort ausbleibt, „Pleje
  antwortet nicht. Ob es ankam, ist noch unklar.“
- **„Fertig“ steht im Kopf eines Blatts rechts**, „Abbrechen“ links. Nur bei „Schlüssel“ bleibt
  „Fertig“ links, rechts steht dort „Anlegen“.
- **Eine Aufgabe nach einem Wert aus Home Assistant** kommt „nach Nutzung“ dran. In der
  [Schnittstelle](api.md) heißt ihr Rhythmus weiter `Zähler aus HA`, dort lesen ihn Programme.
- **Zahl und Einheit bleiben in einer Zeile**, und der Punkt zwischen zwei Angaben steht an ihrem
  Ende, nicht am Anfang der nächsten. Dafür sorgt ein geschütztes Leerzeichen, bei eigenen Texten dort, wo sie entstehen, bei
  Titeln und Notizen beim Anzeigen (`lib/umbruch.ts`). In der Schnittstelle, in Mitteilungen, in
  der Datenbank und in der Suche steht ein gewöhnliches, dort vergleicht sie vielleicht jemand.

## Farbe

Akzent Pflaume wie das Symbol, fest: hell `#6E3B7E` (8,1:1 auf Weiß), dunkel
`#C49AD6` (7,2:1 auf `#1C1C1E`). Der Hauptknopf trägt `--akzent-voll` und
`--text-auf-voll`, im Dunkeln Weiß auf `#7D4A8E`. Bei erhöhtem Kontrast im
Dunkeln ist die Schrift dunkel auf hellem Grund. Ruhende Knöpfe und der
Platzhalter der Suche nutzen `--text-zweit` auf `--ruhend` (hell 4,72:1, dunkel 4,86:1).

Die Knöpfe in der Zeile tragen den Akzent auf einer leichten Tönung
(`--akzent-leise`, im Dunkeln `#482B50`, 5,15:1). Die Seite „Keine Verbindung“
im Service Worker enthält die Hauptknopffarben direkt, damit sie auch ohne Netz laden.

Beim Wischen steht „Erledigt“ oder „Gewechselt“ in Weiß auf `--erledigt`
(`#237E37`, 5,11:1). Der Batteriebalken zeigt den Stand mit `--schwere-behoben-flaeche`,
`--schwere-warnung` oder `--schwere-kritisch`.

Arten der
Geräte als farbige Quadrate wie in den iOS-Einstellungen
(`lib/arten.ts`, `ArtSymbol.svelte`). Überfällig rot, diese Woche
orange, immer mit Text („seit 6 Tagen“), nie Farbe allein.

## Symbol

`app/static/symbol.svg`: ein Ölkännchen, weiß auf Pflaume.
PNGs mit `sh werkzeuge/symbol-erzeugen.sh alle`, Startbilder mit
`python3 werkzeuge/startbilder-erzeugen.py`.
