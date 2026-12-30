# Tailscale mit `pleje-ts`, der alte Aufbau

Für Installationen nach der früheren Fassung dieses Beispiels: mit der
`docker-compose.yml` aus diesem Ordner und den Containern `pleje-ts`, `pleje` und
`pleje-db`. Neu richtest du Pleje [anders](LIESMICH.md) ein.

## Wenn Pleje nicht mehr antwortet

Pleje hängt hier am Netz des Tailscale-Containers. Startet der allein neu, bleibt
Pleje im alten Netz zurück. Nach einem Stromausfall startet Docker bis Fassung 28
Pleje manchmal gar nicht erst. Beides behebt im Ordner mit der `docker-compose.yml`:

```sh
docker compose up -d && docker compose restart pleje
```

[sidecar_waechter.sh](sidecar_waechter.sh) macht das per Cron alle fünf Minuten von
selbst, nach 0.5.2 auch nach einem Stromausfall. Läuft er bei dir schon, ersetz ihn
durch die neue Fassung.

```
*/5 * * * * root /opt/pleje/sidecar_waechter.sh
```

## Umsteigen

Im [neuen Aufbau](LIESMICH.md) kommt Pleje nach jedem Neustart von selbst wieder, und es
sichert sich nachts selbst. Adresse, Konten, Anmeldungen und Einträge bleiben. Rechne
mit ein paar Minuten, in denen Pleje aus ist.

Zuerst im alten Ordner, während Pleje noch läuft. `neu` ist der neue Ordner, den es noch
nicht gibt:

```bash
umask 077
alt=$PWD neu=~/bryggers/pleje
stand=$neu/sicherungen/pleje-$(date +%F)
mkdir -p "$stand/geheim"
docker compose exec -T pleje-db pg_dump -U pleje -Fc pleje > "$stand/daten.dump" &&
sudo cat geheim/db_passwort > "$stand/geheim/db_passwort" &&
sudo cat geheim/vapid.json > "$stand/geheim/vapid.json" &&
(cd "$stand" && sha256sum daten.dump geheim/* > SHA256SUMS) &&
grep -v -E '^(TS_|EIGENE_ADRESSE=)' .env > "$neu/.env" &&
docker compose down && cd "$neu" && ls "$stand"
```

Stehen am Ende `SHA256SUMS`, `daten.dump` und `geheim` da, führst du in derselben Bash den
ersten Block aus der [neuen Anleitung](LIESMICH.md#einrichten) aus. Statt den Container
neu anzumelden, übernimmst du das Gerät und spielst dann den Stand ein:

```bash
docker compose run --rm --entrypoint sh -v "$alt/ts-state:/alt:ro" tailscale -c 'cp -a /alt/. $TS_STATE_DIR/' &&
docker compose run --rm sicherung zurueck "$(basename "$stand")" &&
docker compose up -d
```

Heißt das Gerät bei dir nicht `pleje`, trag den Namen vorher in `tailscale.yml` bei
`TS_HOSTNAME` und in der `.env` bei `ORIGIN` ein. Hattest du die `docker-compose.yml` oder
die `docker-compose.override.yml` geändert, etwa für ein weiteres Docker-Netz, übernimm
das in die neue `docker-compose.override.yml`. Es gehört jetzt an `pleje`, nicht an
`pleje-ts`. Mit Apps im Netz `bryggers` meldet sich Pleje unter seinem neuen Namen von
selbst wieder an.

Läuft alles, nimmst du die alten Einträge aus dem Cron und löschst irgendwann den alten
Ordner. Bis dahin kommst du zurück, indem du im neuen Ordner `docker compose down` und
im alten `docker compose up -d` ausführst.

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
Neustart, siehe [oben](#wenn-pleje-nicht-mehr-antwortet).

## Neue Fassung

```bash
sudo bash backup_run.sh &&
docker compose pull pleje && docker compose up -d pleje
```

Wer selbst baut, legt die Quellen nach `./app`, schaltet `build: ./app`
in der Compose-Datei ein und nimmt `docker compose up -d --build pleje`.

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
S=20261230-031000   # die Zeit aus dem Dateinamen
sudo sh -c "cp /pfad/zum/alten/ordner/backup/*$S* ." && sudo chown "$USER" *$S* &&
mv env-$S.bak .env && mv docker-compose-$S.yml.bak docker-compose.yml
test ! -e docker-compose-$S.override.yml.bak || mv docker-compose-$S.override.yml.bak docker-compose.override.yml
gzip -t geheim-$S.tar.gz pleje-db-$S.sql.gz &&
sudo tar xzf geheim-$S.tar.gz &&
docker compose up -d --wait pleje-db &&
gunzip -c pleje-db-$S.sql.gz | docker compose exec -T pleje-db psql -q -o /dev/null -v ON_ERROR_STOP=1 -U pleje -d pleje &&
docker compose up -d
```

### Zurück auf die vorige Fassung

Das geht im selben Ordner mit der Sicherung von vorher. Trag die alte Nummer in `.env` ein,
etwa `PLEJE_IMAGE=ghcr.io/bryggers/pleje:…`, dann:

```sh
S=20261230-031000   # die Zeit aus dem Dateinamen
sudo gzip -t backup/pleje-db-$S.sql.gz &&
docker compose down && sudo mv postgres postgres.vorher &&
docker compose up -d --wait pleje-db &&
sudo gunzip -c backup/pleje-db-$S.sql.gz | docker compose exec -T pleje-db psql -q -o /dev/null -v ON_ERROR_STOP=1 -U pleje -d pleje &&
docker compose up -d
```
