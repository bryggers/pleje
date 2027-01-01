<p align="center">
  <img src="docs/bilder/symbol-rund.svg" width="88" alt="Pleje-Symbol">
</p>

<h1 align="center">Pleje</h1>

*Pleje* ist Dänisch und heißt Pflege. Die App weiß, was im Haus wann dran ist: Filter tauschen, entkalken, Rauchmelder testen, Hecke schneiden, Batterien wechseln.
Sie rechnet nach Datum, nach Läufen der Spülmaschine oder danach, wie voll ein Filter ist. Zählerstände, Termine, Batterien und Wetter holt sie sich aus Home Assistant.

Bei uns läuft sie seit Dezember 2026. Ein fertiges Produkt ist sie nicht, und die Oberfläche gibt es nur auf Deutsch.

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

## Die Lüftung braucht neue Filter

1. Zweimal im Jahr müssen die Filter raus. Zwei Wochen vorher steht in Pleje „Filter kaufen“, mit Teilenummer und Link.
2. Ein Tipp auf „Bestellt“, später einer auf „Angekommen“. Dann stimmt auch der Bestand.
3. Am Samstag vorher kommt auf Wunsch eine Mitteilung, was in der Woche ansteht. Die Schritte zum Tauschen stehen an der Aufgabe, gern auch mit Fotos.
4. Nach links wischen, erledigt. Pleje zieht die Filter vom Bestand ab und rechnet ab heute wieder ein halbes Jahr.

## Und sonst

- Ist Home Assistant verbunden, schlägt Pleje die Geräte vor, an denen ab und zu etwas zu tun ist. Sagt der Saugroboter selbst, dass seine Bürste noch 187 Stunden hält, gilt das.
- Für alles andere gibt es Vorlagen für 45 Geräte, vom Kaffeevollautomaten bis zur Hecke.
- „Müll rausbringen“ steht am Tag vor der Abholung da, und darunter, welche Tonne es ist. Die Termine kommen aus einem Kalender in Home Assistant. Verschiebt sich einer, verschiebt sich die Aufgabe mit.
- Springt der Zähler der Kaffeemaschine zurück, hat jemand entkalkt. Pleje trägt das dann selbst ein.
- Den Außenwasserhahn zieht Pleje vor den ersten Frost. Zum Ölen der Gartenmöbel nennt es den nächsten trockenen Tag.
- Nach jedem Spülgang zieht Pleje einen Tab ab. Dazu unter **Material › Verbrauch** „mit jedem Lauf“ wählen und den [Zähler aus Home Assistant](docs/verbindungen.md#was-pleje-daraus-macht) angeben.
- Den Bestand siehst du auch direkt beim Gerät. Mit „Erinnern ab“ legst du für jedes Material fest, wie viel noch da sein soll, wenn Pleje ans Nachkaufen erinnert.
- Bei Batterien steht, wie voll sie sind und welches Gerät sich nicht mehr meldet.
- Ein QR-Aufkleber am Gerät führt direkt zu seinen Aufgaben.
- Der Verlauf weiß, wann zuletzt jemand dran war und was es gekostet hat.

## Was man braucht

| Vorhanden | Dann geht |
|---|---|
| nur Docker | Aufgaben nach Datum, Material, Verlauf und Mitteilungen am Samstag und am Abend |
| [Home Assistant](https://github.com/bryggers/pleje-homeassistant) | dazu Geräte, Batterien, Zählerstände, Kalender und Wetter. Die Aufgaben stehen auch dort, als To-do-Liste und im Kalender |
| [Battery Notes](https://github.com/andrew-codechimp/HA-Battery-Notes) in Home Assistant | welche Zelle in ein Gerät gehört, wann sie zuletzt gewechselt wurde und was zu besorgen ist. Ohne steht da, wie voll sie ist, und die Zelle nur, wenn das Gerät sie selbst nennt |
| [Styr](https://github.com/sty-re/styr) | zeigt, wie viele Batterien noch da sind. Fehlende Batterien und Material mit „Erinnern ab“ kommen per Tipp auf die Einkaufsliste |
| [Vink](https://github.com/bryggers/vink) | wichtiges Überfälliges als Alarm aufs Handy, abhaken geht gleich dort |
| [Hus](https://github.com/bryggers/hus) mit der [Pleje-Integration für Home Assistant](https://github.com/bryggers/pleje-homeassistant) | zeigt auf der Seite des Geräts, was zu tun ist. Dort kannst du die Aufgabe auch abhaken |

Wie die Apps zusammenarbeiten, steht bei [Bryggers](https://github.com/bryggers).

## Installieren

**In Home Assistant OS** läuft Pleje als App mit eigener Datenbank und ist sofort mit Home Assistant verbunden. Wie das geht, steht in [pleje-homeassistant](https://github.com/bryggers/pleje-homeassistant).
Läuft Vink auf demselben Gerät, kannst du [beide Apps mit einer Zahl verbinden](docs/verbindungen.md#am-einfachsten-anklopfen).

**Mit Docker** ab 24 und Compose ab 2.20, auf amd64 und arm64.
Ersetze vor dem Kopieren `192.168.1.20` durch die Adresse des Rechners, auf dem Docker läuft. Öffnest du Pleje dort, kannst du `localhost` nehmen.

```sh
mkdir -p pleje/sicherungen && cd pleje
curl -LO https://raw.githubusercontent.com/bryggers/pleje/main/docker/docker-compose.yml
echo 'ORIGIN=http://192.168.1.20:3100' >> .env   # Adresse dieses Rechners
chmod 600 .env
docker compose up -d --wait
```

Öffne genau die Adresse hinter `ORIGIN=` und lege das erste Konto an.

Tippe auf **Aus Vorlagen wählen › Spülmaschine › Ein Gerät anlegen**.
Öffne die Spülmaschine unter **Geräte**, tippe auf **Sieb reinigen** und
trage das Datum der letzten Reinigung ein. Nach **Sichern** siehst du,
wann das Sieb wieder dran ist. Dafür brauchst du kein Home Assistant.

[Verbinde Pleje mit Home Assistant](docs/verbindungen.md#über-home-assistant), indem du die sechsstellige Zahl vergleichst und die Freigaben auswählst. Für Sensoren, Kalender und Fragen an Assist genügen Leserechte.

Die App auf dem Home-Bildschirm und die Mitteilungen brauchen [HTTPS](docs/installation.md#https).

## Anleitungen

- [Installation, HTTPS, OpenID Connect und Sicherung](docs/installation.md)
- [Home Assistant, Styr und Vink verbinden](docs/verbindungen.md)
- [Eigenes Monitoring](docs/monitoring.md)
- [Schnittstelle](docs/api.md) und [Aufbau](docs/architektur.md)

## Entwickeln

Gebaut mit SvelteKit und PostgreSQL. Zum Entwickeln werden Datenbank und Home Assistant nachgespielt. Wie das geht, steht in [CLAUDE.md](CLAUDE.md#entwickeln).

## Lizenz

[AGPL-3.0-or-later](LICENSE), dazu die [Lizenzen der Abhängigkeiten](docs/lizenzen.md).
