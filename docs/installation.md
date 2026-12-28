# Installation

Drei Wege. Alle bringen ihre Datenbank mit.

| Weg | Wann |
|---|---|
| [App in Home Assistant](https://github.com/bryggers/pleje-homeassistant) | Home Assistant OS oder Supervised. Am wenigsten zu tun, und Zählerstände, Kalender, Batterien und Wetter sind sofort da |
| Docker Compose | eigener Server oder NAS, amd64 oder arm64 |
| Docker mit Tailscale | HTTPS ohne offenen Port: [docker/beispiele/tailscale/](../docker/beispiele/tailscale/LIESMICH.md) |

## Docker Compose

```sh
mkdir pleje && cd pleje
curl -LO https://raw.githubusercontent.com/bryggers/pleje/main/docker/docker-compose.yml
docker compose up -d
```

Pleje läuft dann unter http://localhost:3100. Beim ersten Start erzeugen die
Container das Datenbank-Passwort und die Schlüssel für Mitteilungen und legen
sie im Volume `geheim` ab.

Wer Pleje über die Adresse des Servers öffnet, schreibt sie vorher in eine
`.env` neben der Compose-Datei. Sonst lehnt Pleje das Sichern ab, weil die
Anfrage von einer fremden Seite zu kommen scheint:

```sh
ORIGIN=http://192.168.1.20:3100
```

## Das erste Konto

Beim ersten Öffnen fragt Pleje nach Name, Benutzername und Passwort. Danach
kommt niemand mehr ohne Einladung hinein. Weitere Personen lädst du unter
**Einstellungen › Personen** ein: Der Link gilt einmal und sieben Tage.
Passwort vergessen? Dort gibt es auch einen Link zum neuen Passwort.

## HTTPS

Für die App auf dem Home-Bildschirm und die Mitteilungen braucht das
iPhone HTTPS. Pleje gehört dafür hinter einen Reverse-Proxy (Caddy, Nginx
Proxy Manager, Traefik) oder nimmt Tailscale wie im Beispiel. `ORIGIN` ist dann
die öffentliche Adresse, etwa `https://pleje.example.net`.

Caddy genügt eine Zeile je App:

```
pleje.example.net {
	reverse_proxy 127.0.0.1:3100
}
```

Hinter einem Proxy außerdem `ADDRESS_HEADER=x-forwarded-for` setzen. Sonst sieht
Pleje nur dessen Adresse, und zwanzig falsche Passwörter von einem Gerät sperren
die Anmeldung für alle. Ohne Proxy weglassen, denn dann könnte jeder eine Adresse
erfinden. Aus demselben Grund den Port nur für den Proxy öffnen, wenn er auf
demselben Rechner läuft: `PLEJE_PORT=127.0.0.1:3100`. Stehen zwei Proxys
hintereinander, zusätzlich `XFF_DEPTH=2`.

Auf dem iPhone dann in Safari **Teilen › Zum Home-Bildschirm**, Pleje von dort
öffnen und unter **Einstellungen** die Mitteilungen einschalten.

**Ein dauerhaft dunkles Symbol** gibt es auf Wunsch. Öffne in Safari die Adresse von Pleje
mit `/dunkel/akzent.html` am Ende. Wähle „Akzent“ oder „Ganz in Farbe“ und tippe dann auf
**Teilen › Zum Home-Bildschirm**. Dieser Eintrag bleibt auch im hellen Stil dunkel.
Dein bisheriger Eintrag bleibt erhalten. Prüfe Anmeldung und Mitteilungen im neuen Eintrag.

## Anmeldung über OpenID Connect

Geht mit jedem Anbieter (Authentik, Keycloak, Pocket ID). Rückruf-Adresse
dort: `https://pleje.example.net/anmelden/rueckruf`.

```sh
OIDC_ISSUER=https://auth.example.net/application/o/pleje/
OIDC_CLIENT_ID=pleje
OIDC_CLIENT_SECRET=…
OIDC_NAME=Mein SSO
```

Diese Werte kommen in der Compose-Datei unter `environment`. Mit OIDC ist die
Anmeldung mit Passwort aus, `LOKALE_KONTEN=an` lässt beides zu. Wer sich
anmelden darf, ohne eingeladen zu sein, regeln `OIDC_GRUPPEN`, `OIDC_EMAILS`
oder `OIDC_ANMELDUNG=alle`.

## Alle Einstellungen

Stehen mit Erklärung in [app/src/env.ts](../app/src/env.ts) und als Vorlage in
[app/.env.example](../app/.env.example). Pflicht ist keine: `DATABASE_URL`
baut der Container aus dem erzeugten Passwort.

## Aktualisieren

```sh
docker compose pull && docker compose up -d
```

Die Datenbank passt Pleje beim Start selbst an.

## Sicherung

```sh
docker compose exec db pg_dump -U pleje pleje | gzip > pleje-$(date +%F).sql.gz
```

Zurückspielen in eine leere Datenbank:

```sh
docker compose stop pleje
docker compose exec db sh -c 'dropdb -U pleje pleje && createdb -U pleje pleje'
gunzip -c pleje-2026-12-22.sql.gz | docker compose exec -T db psql -U pleje pleje
docker compose start pleje
```

Fotos liegen mit in der Datenbank und machen fast ihre ganze Größe aus: 400 davon
sind 130 MB, in jeder Sicherung. Ein Skript für jede Nacht, das die
Sicherung auch prüft, liegt beim Beispiel mit Tailscale
([backup_run.sh](../docker/beispiele/tailscale/backup_run.sh)).
