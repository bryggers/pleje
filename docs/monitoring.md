# Für Haushalte mit eigenem Monitoring

Alles hier ist freiwillig. Pleje kommt ohne aus.

## Zahlen aus Pleje

Es gibt zwei Wege. Einer genügt, mit beiden steht alles doppelt da.

**Pleje schickt sie.** Mit `METRIK_URL` gehen sie alle fünf Minuten im
Prometheus-Textformat dorthin, etwa an VictoriaMetrics
(`http://victoriametrics:8428/api/v1/import/prometheus`). Leer heißt aus.

**Prometheus holt sie ab**, unter `/metrics`. Dafür in Pleje unter
**Einstellungen › Schlüssel** einen Schlüssel anlegen, der nur lesen darf:

```yaml
scrape_configs:
  - job_name: pleje
    scheme: https
    authorization:
      credentials: pleje_…
    static_configs:
      - targets: ['pleje.example.net']
```

Im selben Docker-Netz geht auch `pleje:3000` mit `scheme: http`. Ohne Schlüssel
kommt nichts heraus, denn in den Zahlen stehen Namen von Aufgaben und Geräten.
Pleje rechnet höchstens einmal je Minute neu, öfter abholen bringt nichts.

| Metrik | |
|---|---|
| `pleje_aufgaben{stand}` | Aufgaben je Stand (`ueberfaellig`, `woche`, `bald`, `spaeter`, `unbekannt`) |
| `pleje_aufgabe_ueberfaellig{aufgabe_id,aufgabe,geraet}` | 1 je überfällige wichtige Aufgabe |
| `pleje_batterien{art}` | `alle`, `leer`, `bald`, `still` |
| `pleje_batterie_ohne_ersatz{zelltyp}` | Zellen, die für leere Batterien fehlen: weder im Vorrat noch auf der Liste |
| `pleje_quelle_ok{quelle}` | 1, wenn Home Assistant (`ha`) und Styr (`styr`) zuletzt geantwortet haben |
| `pleje_metriken_zeitstempel` | Frische dieser Zahlen |

Regeln daraus für vmalert oder Prometheus:

```yaml
groups:
  - name: pleje
    rules:
      - alert: PflegeUeberfaellig
        expr: last_over_time(pleje_aufgabe_ueberfaellig[15m]) == 1
        for: 1h
        labels: { severity: warning }
        annotations:
          summary: "{{ $labels.geraet }}: {{ $labels.aufgabe }} ist überfällig"
      - alert: BatterieOhneErsatz
        expr: last_over_time(pleje_batterie_ohne_ersatz[15m]) > 0
        for: 30m
        labels: { severity: warning }
        annotations:
          summary: "{{ $labels.zelltyp }}: {{ $value }} Zellen fehlen"
      - alert: PlejeMeldetKeineZahlen
        expr: absent_over_time(pleje_metriken_zeitstempel[20m])
        for: 10m
        labels: { severity: warning }
```

Wer Vink direkt verbindet, braucht die ersten beiden nicht.

## Werte aus VictoriaMetrics

Mit `VM_URL` liest Pleje auch VictoriaMetrics (oder Prometheus):

- **Läufe rückwirkend:** Trägst du nach, dass etwas vor drei Wochen gemacht
  wurde, kennt Home Assistant den Zählerstand von damals meist nicht mehr,
  VictoriaMetrics schon.
- **Zurückgesprungene Zähler** findet Pleje dann auch, wenn es zu dem Zeitpunkt
  gar nicht lief.
- **Eigene Abfragen:** Eine Aufgabe kann statt an einer Entität an einer Abfrage
  hängen: `vm:` vor dem Ausdruck im Feld `entity` der Tabelle `aufgabe`. Bei
  Läufen steht `$DAUER` für die Zeit seit dem letzten Erledigen, etwa
  `vm:sum_over_time(pumpe_laeuft[$DAUER:15m]) / 4`. Eine Oberfläche dafür gibt es
  nicht.

Erwartet werden die Namen, die Home Assistant beim Schreiben im
InfluxDB-Format vergibt (`<Einheit>_value{entity_id="…"}`).

## Stumme Geräte aus vmalert

Mit `VMALERT_URL` gelten Batteriegeräte als „ohne Lebenszeichen“, für die gerade
ein Alarm `ZigbeeGeraetStumm` oder `HomematicGeraetStumm` läuft (Label `device`
= Name des Geräts). Ohne zählt, was Home Assistant als nicht verfügbar meldet.

## Mitteilungen über Home Assistant

`GET /ha/ueberblick` mit `Authorization: Bearer <UEBERBLICK_SCHLUESSEL>` liefert:

| Feld | Was |
|---|---|
| `morgen` | ein fertiger Satz zu Aufgaben, die heute wegen Frost oder Sonne dran sind, zu Wöchentlichem an seinem Tag und zu Material, das zur Neige geht, sonst `keine`. Gedacht für einen REST-Sensor |
| `abend` | Tägliches und Wöchentliches, das noch niemand abgehakt hat: `[{"id": 7, "titel": "Blumen gießen"}]` |

Abends schickt Pleje selbst eine Mitteilung ([architektur.md](architektur.md#mitteilungen)).
`abend` ist für alle, die sie lieber aus Home Assistant bekommen, etwa weil Pleje dort als
App läuft: abends mit `rest_command` holen, eine Mitteilung mit einem Knopf je
Aufgabe schicken, auf den Knopf hin `pleje.complete_task` mit `task_id` aufrufen. Die
App von Home Assistant kann solche Knöpfe auch auf dem iPhone, Mitteilungen aus dem
Browser können es dort nicht.
