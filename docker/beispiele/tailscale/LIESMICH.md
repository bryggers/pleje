# Pleje im Tailnet

Pleje mit HTTPS, ohne Reverse-Proxy und ohne offenen Port: Ein
Tailscale-Container meldet sich als eigener Knoten im Tailnet an, holt
das Zertifikat und reicht die Anfragen an Pleje weiter. Pleje hängt an
seinem Netz-Namensraum (`network_mode: service:pleje-ts`). Erreichbar ist
es dann für alle Geräte im Tailnet unter
`https://<TS_HOSTNAME>.<tailnet>.ts.net`, auch als App auf dem
Home-Bildschirm mit Mitteilungen.

| Container | Was |
|---|---|
| `pleje-ts` | Tailscale-Sidecar mit `tailscale serve` auf Port 443 |
| `pleje` | Die Anwendung, Port 3000 im Namensraum des Sidecars |
| `pleje-db` | PostgreSQL 18, kein Port nach außen |

## Einrichten

Auf einem Linux-Host mit Docker Engine ab 24 und Compose ab 2.20, hier in
`/opt/pleje`. In der Admin-Konsole von Tailscale müssen MagicDNS und
HTTPS-Zertifikate eingeschaltet sein (unter „DNS“).

```bash
git clone --depth 1 https://github.com/bryggers/pleje.git pleje-quelle
mkdir -p /opt/pleje/ts-state
cp pleje-quelle/docker/beispiele/tailscale/* /opt/pleje/
cd /opt/pleje
cp serve.json.example serve.json
cp env.example .env && chmod 600 .env   # TS_HOSTNAME und ORIGIN eintragen
```

Den Knoten einmal von Hand anmelden. So liegt kein Auth-Key im Klartext
auf der Platte:

```bash
docker run -d --name pleje-ts-init \
  --device /dev/net/tun --cap-add NET_ADMIN --cap-add NET_RAW \
  -v /opt/pleje/ts-state:/var/lib/tailscale \
  --entrypoint tailscaled tailscale/tailscale:latest \
  --state=/var/lib/tailscale/tailscaled.state --socket=/var/run/tailscale/tailscaled.sock
docker exec -d pleje-ts-init tailscale up --hostname=pleje --accept-dns=false
docker exec    pleje-ts-init tailscale status   # zeigt die Anmelde-Adresse
```

Öffne die Adresse und melde den Knoten an. Fehlt sie noch, wiederhole den letzten
Befehl. Nach der Anmeldung nennt er statt der Adresse den Knoten. Entferne den
Init-Container erst dann, sonst war die Anmeldung umsonst:

```bash
docker rm -f pleje-ts-init
```

`--hostname` muss zu `TS_HOSTNAME` passen. In der Admin-Konsole danach
„Disable key expiry“ für den Knoten, sonst fällt er nach 180 Tagen aus
dem Tailnet. Wer lieber einen Auth-Key nimmt, trägt `TS_AUTHKEY` in
`.env` ein und lässt den Init-Container weg.

Dann starten:

```bash
docker compose up -d
curl -s https://pleje.tailnet-name.ts.net/gesundheit   # ok
```

Fehlt die Anmeldung noch, steht ein neuer Link in `docker compose logs pleje-ts`.

Beim ersten Start legt der Datenbank-Dienst ein Passwort in
`./geheim/db_passwort`, Pleje seine VAPID-Schlüssel in
`./geheim/vapid.json`. `./geheim` gehört danach uid 1001 und Gruppe 70,
`./postgres` uid 70. Kein `chown -R` über `/opt/pleje`: Gehört
`./postgres` danach jemand anderem, nimmt Postgres keine neuen
Verbindungen mehr an.

Die Migrationen laufen bei jedem Start von Pleje, vor dem Server.

## Mit den anderen Apps verbinden

Der Sidecar holt nur Anfragen herein. Nach draußen geht Pleje über das
Docker-Netz und den DNS des Rechners und kennt die Namen aus dem Tailnet
deshalb meist nicht. Laufen Styr oder Vink nach demselben Beispiel auf diesem
Rechner, hilft ein gemeinsames Docker-Netz. Lege neben `docker-compose.yml`
eine `docker-compose.override.yml` an.

```yaml
services:
  pleje-ts:
    networks: [default, bryggers]
networks:
  bryggers:
    external: true
```

In `.env` kommt der Name des Sidecars in diesem Netz dazu:

```env
EIGENE_ADRESSE=http://pleje-ts:3000
```

Dann das Netz anlegen und neu starten:

```bash
docker network inspect bryggers >/dev/null 2>&1 || docker network create bryggers
docker compose up -d
```

Mach dasselbe in den anderen Ordnern mit `styr-ts` und `vink-ts`. In Pleje stehen
die Apps danach unter **Gefunden**, etwa mit `styr-ts:3000`.

Compose legt den Sidecar dabei neu an. Ist Pleje danach nicht erreichbar, hilft ein
Neustart, siehe [Wenn der Sidecar neu startet](#wenn-der-sidecar-neu-startet).

## Neue Fassung

```bash
sudo bash backup_run.sh &&
docker compose pull pleje && docker compose up -d pleje
```

Wer selbst baut, legt die Quellen nach `./app`, schaltet `build: ./app`
in der Compose-Datei ein und nimmt `docker compose up -d --build pleje`.

## Wenn der Sidecar neu startet

Startet `pleje-ts` neu (Host-Neustart, Update), bleibt `pleje` im alten
Namensraum hängen: Beide melden `Up`, Pleje ist trotzdem nicht erreichbar.
`docker compose restart pleje` behebt das. [sidecar_waechter.sh](sidecar_waechter.sh)
erledigt das per Cron alle fünf Minuten von selbst:

```
*/5 * * * * root /opt/pleje/sidecar_waechter.sh
```

## Sicherung

[backup_run.sh](backup_run.sh) schreibt täglich einen geprüften
`pg_dump` nach `./backup` (oder `PLEJE_BACKUP_ZIEL`), dazu `./geheim`,
`.env` und die Compose-Dateien, und hält 30 Tage vor.
[push_backup_metrics.sh](push_backup_metrics.sh) meldet das Alter der
jüngsten Sicherung als `pleje_backup_age_seconds` an eine
Prometheus-kompatible Adresse. Einstellungen stehen jeweils im Kopf der
Skripte.

```
10 3 * * * root bash /opt/pleje/backup_run.sh
0  * * * * root PLEJE_BACKUP_METRIK_URL=http://victoriametrics:8428/api/v1/import/prometheus bash /opt/pleje/push_backup_metrics.sh
```

Zurückspielen in einem leeren Ordner, neben den Compose-Dateien, `serve.json` und der
gesicherten `.env`. Läuft Pleje auf diesem Rechner noch, hältst du es vorher in seinem
Ordner mit `docker compose down` an. Zum Ausprobieren taugt das nicht: Der neue Ordner
nimmt ihm die Container weg, und was jemand einträgt, landet dort. Kopier auch
`ts-state` mit, dann bleibt es derselbe Knoten. Gibt es den Ordner nicht mehr, löschst
du den alten Knoten in der Admin-Konsole, sonst heißt der neue `pleje-1`, und öffnest
nach dem letzten Befehl den Link aus `docker compose logs pleje-ts`. Steht in der
`docker-compose.override.yml` das Netz `bryggers`, legst du es vorher mit
`docker network create bryggers` an. Zuerst kommt `geheim`, dann nur die Datenbank, dann
der Rest:

```sh
sudo tar xzf geheim-….tar.gz &&
docker compose up -d --wait pleje-db &&
gunzip -c pleje-db-….sql.gz | docker compose exec -T pleje-db psql -q -U pleje -d pleje &&
docker compose up -d
```
