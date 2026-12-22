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

Auf einem Linux-Host mit Docker, hier in `/opt/pleje`:

```bash
mkdir -p /opt/pleje/ts-state && cd /opt/pleje
# docker-compose.yml, serve.json.example, env.example und die Skripte hierher kopieren
cp serve.json.example serve.json
cp env.example .env && chmod 600 .env   # TS_HOSTNAME und ORIGIN eintragen
```

Den Knoten einmal von Hand anmelden. So liegt kein Auth-Key im Klartext
auf der Platte; die Anmelde-Adresse bleibt gültig, bis jemand sie
öffnet:

```bash
docker run -d --name pleje-ts-init \
  --device /dev/net/tun --cap-add NET_ADMIN --cap-add NET_RAW \
  -v /opt/pleje/ts-state:/var/lib/tailscale \
  --entrypoint tailscaled tailscale/tailscale:latest \
  --state=/var/lib/tailscale/tailscaled.state --socket=/var/run/tailscale/tailscaled.sock
docker exec -d pleje-ts-init tailscale up --hostname=pleje --accept-dns=false
docker exec    pleje-ts-init tailscale status   # zeigt die Anmelde-Adresse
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

Beim ersten Start legt der Datenbank-Dienst ein Passwort in
`./geheim/db_passwort`, Pleje seine VAPID-Schlüssel in
`./geheim/vapid.json`. `./geheim` gehört danach uid 1001 und Gruppe 70,
`./postgres` uid 70. Kein `chown -R` über `/opt/pleje`: Gehört
`./postgres` danach jemand anderem, nimmt Postgres keine neuen
Verbindungen mehr an.

Die Migrationen laufen bei jedem Start von Pleje, vor dem Server.

## Neue Fassung

```bash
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
`.env` und die Compose-Datei, und hält 30 Tage vor.
[push_backup_metrics.sh](push_backup_metrics.sh) meldet das Alter der
jüngsten Sicherung als `pleje_backup_age_seconds` an eine
Prometheus-kompatible Adresse. Einstellungen stehen jeweils im Kopf der
Skripte.

```
10 3 * * * root /opt/pleje/backup_run.sh
0  * * * * root PLEJE_BACKUP_METRIK_URL=http://victoriametrics:8428/api/v1/import/prometheus /opt/pleje/push_backup_metrics.sh
```

Zurückspielen in eine leere Datenbank:

```bash
gunzip -c backup/pleje-db-JJJJMMTT-HHMMSS.sql.gz | docker exec -i pleje-db psql -U pleje -d pleje
```
