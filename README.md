<p align="center">
  <img src="docs/bilder/symbol-rund.svg" width="88" alt="Pleje-Symbol">
</p>

<h1 align="center">Pleje</h1>

<p align="center"><b>Was im Haus dran ist.</b><br>
Filter, Entkalken, Rauchmelder, Hecke und Batterien: Pleje weiß, was wann zu pflegen ist,<br>
mit den Werten aus Home Assistant, als App auf iPhone, iPad und Mac.</p>

<p align="center">
  <a href="docs/installation.md">Installieren</a> ·
  <a href="docs/verbindungen.md">Verbinden</a> ·
  <a href="docs/api.md">Schnittstelle</a> ·
  <a href="docs/architektur.md">Architektur</a>
</p>

<table align="center">
  <tr>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/bilder/faellig-dunkel.png">
        <img src="docs/bilder/faellig-hell.png" width="150" alt="Fällig: überfällig und diese Woche">
      </picture><br><b>Fällig</b>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/bilder/geraete-dunkel.png">
        <img src="docs/bilder/geraete-hell.png" width="150" alt="Geräte nach Räumen">
      </picture><br><b>Geräte</b>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/bilder/batterien-dunkel.png">
        <img src="docs/bilder/batterien-hell.png" width="150" alt="Batterien: was zu besorgen ist und was leer wird">
      </picture><br><b>Batterien</b>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/bilder/material-dunkel.png">
        <img src="docs/bilder/material-hell.png" width="150" alt="Material: was zu bestellen ist und was da ist">
      </picture><br><b>Material</b>
    </td>
  </tr>
</table>

## Was Pleje kann

- **Fällig:** Pleje öffnet mit dem, was überfällig ist, diese Woche ansteht und demnächst kommt. Die Zahl steht am Tab und am App-Symbol.
- **Vorlagen:** 38 übliche Geräte mit ihren Aufgaben zum Antippen, von der Spülmaschine bis zum Rauchmelder. Danach lässt sich alles ändern.
- **Fünf Rhythmen:** in festem Abstand, in bestimmten Monaten, nach Läufen oder Betriebsstunden, bei einem bestimmten Stand („Filter zu 90 % verbraucht“) oder vor einer anderen Aufgabe („Filter kaufen“ vor „Filter tauschen“).
- **Passende Tage:** Saisonarbeiten richten sich nach dem Wetter: vor dem ersten Frost, an trockenen Tagen, erst wenn kein Frost mehr kommt oder bei Sonne vom Dach.
- **Erledigt, Später, Auslassen:** mit einem Tipp oder Wischen, auf Wunsch mit Datum, Kosten und Notiz, immer mit Rückgängig. Was Home Assistant selbst bemerkt (ein Zähler springt zurück), trägt Pleje von allein ein.
- **Anleitung:** je Aufgabe Schritte, Teilenummer, Link zum Material und Fotos.
- **Material:** Filter, Entkalker und Ähnliches mit Bestand. Was für die nächsten 30 Tage fehlt, steht unter „Bestellen“, bis es angekommen ist.
- **Batterien:** Stand, Zelltyp und letzter Wechsel aller Funkgeräte, dazu, welche Zellen fehlen und welche Geräte verstummt sind.
- **Jahr und Verlauf:** was in den nächsten zwölf Monaten kommt, und was wann gemacht wurde und gekostet hat.
- **QR-Aufkleber:** ans Gerät kleben, scannen, abhaken.
- **Wochenmitteilung:** samstags, was diese Woche ansteht, nur wenn etwas ansteht.

Pleje läuft im Browser und als App auf dem Home-Bildschirm, ohne App Store.
Die Oberfläche ist deutsch.

## Zusammen mit anderen

Pleje geht allein. Mit diesen dreien kann es mehr, und bei jeder genügt es,
sie auf einer Seite zu verbinden:

| | Pleje bekommt | und gibt zurück |
|---|---|---|
| [Home Assistant](https://github.com/bryggers/pleje-homeassistant) | Zählerstände, Batterien, Wetter | Aufgabenliste, Kalender, Sensoren, Ereignisse und Aktionen, Sprachbefehle |
| [Styr](https://github.com/sty-re/styr), Einkaufsliste und Vorrat | wie viele Batterien da sind | fehlende auf die Einkaufsliste, was fällig ist auf die Startseite |
| [Vink](https://github.com/bryggers/vink), Alarme aufs Handy | gewechselte Batterien und Erledigtes, gleich am Alarm eingetragen | wichtige überfällige Aufgaben und leere Batterien ohne Ersatz, dazu Zelltyp und Vorrat am Alarm |

So geht es: [docs/verbindungen.md](docs/verbindungen.md).

## Installieren

**In Home Assistant OS** läuft Pleje als App mit eigener Datenbank und ist
sofort mit Home Assistant verbunden:
[bryggers/pleje-homeassistant](https://github.com/bryggers/pleje-homeassistant).

**Mit Docker**, auf amd64 und arm64:

```sh
curl -LO https://raw.githubusercontent.com/bryggers/pleje/main/docker/docker-compose.yml
docker compose up -d
```

Danach http://localhost:3100 öffnen und das erste Konto anlegen. Eigene
Adresse, HTTPS, Anmeldung über OpenID Connect und Sicherung stehen in
[docs/installation.md](docs/installation.md).

## Entwickeln

Pleje ist eine SvelteKit-App mit PostgreSQL und Drizzle. Zum Entwickeln
braucht es weder einen Postgres-Server noch Home Assistant: PGlite ersetzt
die Datenbank, Probedaten ersetzen die Quellen.

```sh
cd app
npm ci
cp .env.lokal.example .env
mkdir -p .lokal
npm run dev:db          # läuft weiter, zweites Terminal für den Rest
npm run db:migrate
npm run db:testdaten
npm run dev             # http://127.0.0.1:5195
```

Vor einem Commit müssen `npm run check`, `npm test` und `npm run build`
durchlaufen.

| Ordner | Inhalt |
|---|---|
| [app/](app/) | Die App: SvelteKit, Datenbankschema, Migrationen, Tests, Dockerfile |
| [docker/](docker/) | Compose-Datei, dazu ein Beispiel mit Tailscale |
| [docs/](docs/) | Installation, Verbindungen, Schnittstelle, Architektur, Oberfläche |

## Lizenz

[AGPL-3.0-or-later](LICENSE). Die Symbole in der App stammen aus
[Framework7 Icons](https://github.com/framework7io/framework7-icons) (MIT),
mehr in [docs/lizenzen.md](docs/lizenzen.md).
