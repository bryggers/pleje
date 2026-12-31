# Pleje – Projektgedächtnis (Kern)

**Pleje** (dänisch *at pleje*: pflegen) ist eine Web-App für den Haushalt, die
weiß, was an Haus und Technik wann zu pflegen ist: Filter, Entkalken,
Rauchmelder, Saisonarbeiten, Batterien. Jeder Haushalt betreibt sie selbst.
Als Name groß („Pleje“), technisch klein (`pleje`).

Diese Datei ist der schlanke Einstieg und enthält nur, was immer gilt.
Fachliches steht in `docs/` und wird bei Bedarf gelesen.

## Stand

| | |
|---|---|
| Stack | SvelteKit 3, Svelte 5, PostgreSQL 18, Drizzle, Node-Adapter |
| Betrieb | Docker-Abbild `ghcr.io/bryggers/pleje` mit Postgres ([docker/docker-compose.yml](docker/docker-compose.yml)) oder als App in Home Assistant ([bryggers/pleje-homeassistant](https://github.com/bryggers/pleje-homeassistant)) |
| Anmeldung | Lokale Konten, OIDC mit jedem Anbieter, Home Assistant (Ingress) |
| Oberfläche | PWA für den Home-Bildschirm, eigene Komponenten nach Apple HIG, deutsch |
| Lizenz | AGPL-3.0-or-later |

Gerüst, Anmeldung und viele Bausteine kommen aus
[Styr](https://github.com/sty-re/styr). Was dort besser gelöst ist, von dort
übernehmen statt neu erfinden.

## Wegweiser

| Datei | Inhalt |
|---|---|
| [docs/architektur.md](docs/architektur.md) | Datenmodell, Fälligkeit, Quellen, Verbund, warum so |
| [docs/api.md](docs/api.md) | `/api/v1/`, der Vertrag mit der HA-Integration, Styr und Vink. Hus liest Aufgaben und Material über die HA-Integration. |
| [docs/oberflaeche.md](docs/oberflaeche.md) | Ansichten, Gesten, Farben |
| [docs/verbindungen.md](docs/verbindungen.md), [docs/installation.md](docs/installation.md), [docs/monitoring.md](docs/monitoring.md) | Anleitungen für Nutzer |
| [docs/offene-punkte.md](docs/offene-punkte.md) | Offene Punkte |
| [docs/aenderungsverlauf.md](docs/aenderungsverlauf.md) | Verlauf, neue Einträge oben |

## Entwickeln

```
cd app
npm ci && cp .env.lokal.example .env && mkdir -p .lokal
npm run dev:db                      # PGlite auf 54345 (eigenes Terminal)
npm run db:migrate && npm run db:testdaten
npm run dev                         # http://127.0.0.1:5195, angemeldet als anna
npm run check && npm test && npm run build
```

PGlite nimmt nur eine Verbindung: Solange der Dev-Server läuft, kommt kein
zweiter Client an die Datenbank.

**SvelteKit 3 weicht von 2 ab**, alles im Repo gelöst: keine
`svelte.config.js` (steht in `vite.config.ts`), `#lib` statt `$lib`,
`src/env.ts` mit `defineEnvVars`, `Handle` aus `@sveltejs/kit/hooks`.

**Der Service Worker wird von Hand angemeldet** (`routes/+layout.svelte`), weil
er hinter Home Assistant Ingress nicht geht. Jede Adresse in der Oberfläche
läuft über `pfad()` aus `lib/pfad.ts`, sonst zeigt sie dort ins Leere.

**Umbenannte Spalten** in zwei Schritten erzeugen (neu daneben, dann alt weg):
`drizzle-kit generate` fragt sonst nach und bricht ohne Terminal ab.

## Regeln

- Antworten auf Deutsch, Bezeichner im Code auch.
- Vor einem Commit `npm run check`, `npm test` und `npm run build`. Danach ein
  Eintrag **oben** in `docs/aenderungsverlauf.md`.
- **Nichts aus einem echten Haushalt ins Repo:** keine Namen, Adressen,
  Geräte-IDs. Beispiele mit `example.net`, Personen heißen Anna und Ben.
- Fälligkeit rechnet nur `lib/faellig.ts` (rein, getestet).
- Werte aus Home Assistant nur über `lib/server/quelle.ts`. Ohne Quelle steht
  eine Aufgabe auf „unbekannt“, nie auf einem Fehler.
- Ändern an Aufgaben, Batterien, Material oder Verbindungen ruft `geaendert()`
  aus `lib/server/ereignisse.ts`, sonst merken es Home Assistant und Vink nicht.
- `/api/v1/` nur erweitern, nichts umbenennen: Integration, Styr und Vink
  hängen daran. Über die Integration nutzt Hus dieselben Felder für die Pflege am Gerät.
- Styr zählt nur Batterien, anderes Material zählt Pleje selbst
  (`lib/server/material.ts`). Auf die Einkaufsliste kommt nur, was jemand per Knopf
  schickt: Batterien und was man auf Vorrat hält (`auf_vorrat()`).
- Pleje schickt selbst nur die Wochen- und die Abendmitteilung. Alarme gehen über Vink.
- Lokal nie gegen eine echte Einkaufsliste und nie mit `HA_SCHREIBEN=1`.
