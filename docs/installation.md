# Installation

Drei Wege. Alle bringen ihre Datenbank mit.

| Weg | Wann |
|---|---|
| [App in Home Assistant](https://github.com/bryggers/pleje-homeassistant) | Home Assistant OS oder Supervised. Am wenigsten zu tun, und Zählerstände, Kalender, Batterien und Wetter sind sofort da |
| Docker Compose | eigener Server, amd64 oder arm64 |
| Docker mit Tailscale | HTTPS ohne offenen Port: [docker/beispiele/tailscale/](../docker/beispiele/tailscale/LIESMICH.md) |

Läuft Pleje schon in Docker, kannst du [Home Assistant über die Integration verbinden](verbindungen.md#über-home-assistant). Du wählst in Pleje, welche zusätzlichen Angaben Home Assistant bekommt.

## Docker Compose

Du brauchst ein Linux mit 64 Bit, Docker Engine ab 24 und Compose ab 2.20.
`docker version` und `docker compose version` zeigen beide. Fehlt ein Befehl oder
ist eine Fassung zu alt, nimm Docker aus dem
[Paketverzeichnis von Docker](https://docs.docker.com/engine/install/). Das Snap-Paket, das Ubuntu
beim Installieren anbietet, findet die Dateien nur im eigenen Home-Ordner. Woanders
heißt es „no configuration file provided: not found“. Alle
Einstellungen gehören in die `.env` neben der Compose-Datei. Statt der Befehlszeile
gehen auch [Portainer oder Dockge](https://github.com/bryggers/.github/blob/main/ZUSAMMEN.md#mit-portainer-oder-dockge).

Ersetze `192.168.1.20` durch die Adresse deines Servers. Der letzte Befehl
wartet, bis die App bereit ist.

```sh
mkdir -p pleje/sicherungen && cd pleje
curl -LO https://raw.githubusercontent.com/bryggers/pleje/main/docker/docker-compose.yml
echo 'ORIGIN=http://192.168.1.20:3100' >> .env   # Adresse dieses Rechners
chmod 600 .env
docker compose up -d --wait
```

`ORIGIN` ist die Adresse, unter der du Pleje im Browser öffnest. Stimmt sie nicht,
lehnt Pleje das Sichern ab, weil die Anfrage von einer fremden Seite zu kommen
scheint. Läuft der Browser auf demselben Rechner, ist es `http://localhost:3100`.

Beim ersten Start erzeugen die Container das Datenbank-Passwort und die Schlüssel
für Mitteilungen und legen sie im Volume `geheim` ab. Geht dabei der Rechner aus und
Pleje kommt danach nicht hoch, führst du `docker compose up -d` noch einmal aus.
Hilft das nicht, startest du den Rechner neu und versuchst es wieder. Bringt auch das
nichts, fängst du mit `docker compose down -v` von vorn an. Das löscht alles, was
schon in Pleje steht.

## Das erste Konto

Beim ersten Öffnen fragt Pleje nach Name, Benutzername und Passwort. Danach
kommt niemand mehr ohne Einladung hinein. Weitere Personen lädst du unter
**Einstellungen › Personen** ein: Der Link gilt einmal und sieben Tage.
Passwort vergessen? Dort gibt es auch einen Link zum neuen Passwort.

### Niemand kommt mehr hinein

Hat die einzige Person ihr Passwort vergessen, entsteht der Link auf dem Server,
im Ordner mit der Compose-Datei. `anna` und die Adresse vorher anpassen:

```sh
docker compose exec -T db psql -U pleje -d pleje -Atc "
with t as (select replace(gen_random_uuid()::text, '-', '') t),
p as (update benutzer set entfernt_am = null where lower(benutzername) = lower('anna') and passwort_hash is not null returning id),
l as (insert into passwort_link (token_hash, benutzer_id, laeuft_ab_am)
  select encode(sha256(t::bytea), 'hex'), id, now() + interval '1 hour' from t, p returning 1)
select 'https://pleje.example.net/passwort/' || t from t, l"
```

Der Link gilt einmal und eine Stunde. Hatte jemand die Person entfernt, ist sie
damit wieder da. Bleibt die Ausgabe leer, stimmt der Benutzername nicht, oder die
Person hat kein Passwort. Ist OIDC eingerichtet, gilt der Link nur mit
`LOKALE_KONTEN=an` in der `.env`. Im alten Aufbau mit `pleje-ts` heißt `db` dort `pleje-db`.
Welche Namen es gibt, zeigt

```sh
docker compose exec -T db psql -U pleje -d pleje -Atc 'select benutzername from benutzer'
```

Hat niemand ein Passwort, etwa nach dem [Umzug aus der App in Home
Assistant](#von-der-app-in-home-assistant-nach-docker) oder weil es den OIDC-Anbieter
nicht mehr gibt, lädst du dich auf demselben Weg selbst ein. Steht noch OIDC in
der `.env`, nimmst du diese Zeilen vorher heraus und führst `docker compose up -d` aus,
sonst zeigt der Link kein Formular. Auch hier die Adresse anpassen:

```sh
docker compose exec -T db psql -U pleje -d pleje -Atc "
with t as (select replace(gen_random_uuid()::text, '-', '') t),
e as (insert into einladung (token_hash, angelegt_von, laeuft_ab_am)
  select encode(sha256(t::bytea), 'hex'), b.id, now() + interval '1 hour'
  from t, (select id from benutzer where entfernt_am is null limit 1) b returning 1)
select 'https://pleje.example.net/einladung/' || t from t, e"
```

Unter dem Link legst du ein Konto mit Passwort an. Das alte entfernst du danach unter
**Einstellungen › Personen**.

Heißt es dort „Diesen Benutzernamen gibt es schon“, gehört der Name deinem früheren Konto mit
Passwort. Der erste Befehl oben holt es zurück.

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
demselben Rechner läuft: `PLEJE_PORT=127.0.0.1:3100`. Stehen zwei Proxys hintereinander,
zusätzlich `XFF_DEPTH=2`.

**Proxy in einem Container:** Er leitet an `http://pleje:3000` weiter und braucht dafür
Plejes Docker-Netz. Das kommt in seine Compose-Datei, bei Caddy so:

```yaml
services:
  caddy:
    networks: [default, pleje_default]
networks:
  pleje_default:
    external: true
```

Die Zeile mit `PLEJE_PORT` bleibt auch dann stehen, sonst ist der Port im ganzen Heimnetz
offen.

**Nur im Heimnetz:** Zeigt der Name auf eine Adresse wie `192.168.1.20`, bekommt
Caddy das Zertifikat nur über die
[DNS-Challenge](https://caddyserver.com/docs/automatic-https#dns-challenge),
denn von außen ist der Rechner nicht zu erreichen. Eine FRITZ!Box verwirft
solche Namen ab Werk, und im WLAN findet kein Gerät Pleje. Trag den ganzen Namen
dort unter **Heimnetz › Netzwerk › Netzwerkeinstellungen** beim
DNS-Rebind-Schutz als Ausnahme ein. Je nach FRITZ!OS steckt der hinter „weitere
Einstellungen“ oder „Erweiterte Netzwerkeinstellungen ändern“.

Auf dem iPhone dann in Safari **Teilen › Zum Home-Bildschirm**, Pleje von dort
öffnen und unter **Einstellungen** die Mitteilungen einschalten.

**Ein dauerhaft dunkles Symbol** gibt es auf Wunsch. Öffne in Safari die Adresse von Pleje
mit `/dunkel/farbe.html` am Ende. Prüfe das farbige Symbol und tippe auf
**Teilen › Zum Home-Bildschirm**. Dieser Eintrag bleibt auch im hellen Stil dunkel.
Dein bisheriger Eintrag bleibt erhalten. Prüfe Anmeldung und Mitteilungen im neuen Eintrag.

## Anmeldung über OpenID Connect

Geht mit jedem Anbieter (Authentik, Authelia, Keycloak, Pocket ID). Rückruf-Adresse
dort: `https://pleje.example.net/anmelden/rueckruf`. Erlaube dem Client die Scopes `openid`,
`profile`, `email` und `offline_access`, für `OIDC_GRUPPEN` auch `groups`.

```sh
OIDC_ISSUER=https://auth.example.net/application/o/pleje/
OIDC_CLIENT_ID=pleje
OIDC_CLIENT_SECRET=…
OIDC_NAME=Mein SSO
```

Diese Werte kommen in die `.env` neben der Compose-Datei. Enthält einer `$` oder
ein Leerzeichen mit `#`, setzt du ihn in einfache Anführungszeichen. Mit OIDC ist die
Anmeldung mit Passwort aus, `LOKALE_KONTEN=an` lässt beides zu. Wer sich
anmelden darf, ohne eingeladen zu sein, regeln `OIDC_GRUPPEN`, `OIDC_EMAILS`
oder `OIDC_ANMELDUNG=alle`. Die erste Anmeldung in einem leeren Pleje legt immer das erste
Konto an, auch ohne passende Gruppe. Melde dich also gleich nach dem Start selbst an.

Wer beim Anbieter gesperrt wird oder aus der Gruppe fällt, bleibt in Pleje angemeldet. Sofort
beendet das nur **Entfernen** unter **Einstellungen › Personen**. Umgekehrt gilt **Abmelden** nur
für Pleje: Beim Anbieter bleibst du angemeldet, und wer Pleje auf diesem Gerät wieder öffnet, ist
je nach Anbieter ohne Passwort als du drin.

**Gibt es schon Konten mit Passwort,** ordnet Pleje sie dem Anbieter nicht zu.
Wer sich darüber anmeldet, bekommt ein neues Konto. So steigt ihr um:

1. Setze neben den Werten für OIDC auch `LOKALE_KONTEN=an`. Sonst kommt niemand
   mehr hinein.
2. Lade unter **Einstellungen › Personen** jede Person noch einmal ein, auch
   dich selbst.
3. Jede meldet sich ab, öffnet ihren Link und tippt unter dem Formular auf
   **Mit … annehmen**. Das Formular selbst legt wieder ein Konto mit Passwort
   an. Danach schaltet jede auf ihren Geräten die Mitteilungen wieder ein.
4. Sind alle drin, entfernst du die alten Konten und nimmst `LOKALE_KONTEN=an`
   wieder heraus. Hatte ein altes Konto Styr oder Vink verbunden, verbindest du
   danach neu.

## Eigene Zertifizierungsstelle

Kommen die Zertifikate im Haus aus einer eigenen Stelle, etwa von Caddy mit `tls internal`,
kennt Pleje sie nicht und erreicht nichts, was dahinter liegt: Home Assistant, den Anbieter für
die Anmeldung und die anderen Apps. Lege ihr Stammzertifikat als `ca.crt` neben die
Compose-Datei (bei Caddy liegt es unter `/data/caddy/pki/authorities/local/root.crt`) und führe
dort aus:

```sh
chmod 644 ca.crt
docker compose cp ca.crt pleje:/geheim/ca.crt
printf '\nNODE_EXTRA_CA_CERTS=/geheim/ca.crt\n' >> .env
docker compose up -d
```

Die Sicherung spielt `ca.crt` nicht zurück. Nach einem Umzug auf einen neuen Rechner führst du
dort die Zeile mit `docker compose cp` und danach `docker compose restart pleje` noch einmal
aus.

## Alle Einstellungen

Stehen mit Erklärung in [app/src/env.ts](../app/src/env.ts) und als Vorlage in
[app/.env.example](../app/.env.example). Pflicht ist keine: `DATABASE_URL`
baut der Container aus dem erzeugten Passwort.

## Aktualisieren

Hast du mit 0.5.0 oder früher angefangen, erneuerst du zuerst einmal die
[Compose-Datei](#die-compose-datei-erneuern). Danach jedes Mal, im Ordner mit der
`docker-compose.yml`:

```sh
docker compose run --rm sicherung jetzt &&
docker compose pull && docker compose up -d
```

Scheitert die Sicherung, bleibt es bei der alten Fassung. Mit eigener Datenbank
sicherst du dort und lässt die erste Zeile weg.

Die Datenbank passt Pleje beim Start selbst an. Zurück auf die alte Fassung geht
es nur mit der Sicherung von vorher: die alte Nummer in die `.env`, etwa
`PLEJE_IMAGE=ghcr.io/bryggers/pleje:0.5.0`, dann
[zurückspielen](#eine-sicherung-zurückspielen). Solange die Zeile dasteht, bleibt es bei dieser Fassung, auch beim Aktualisieren. Willst du
wieder die neueste, nimmst du sie vorher heraus.

Das alte Abbild bleibt liegen, etwa 50 MB. `docker image prune -f` löscht es,
zusammen mit solchen Resten anderer Dienste auf dem Rechner. Mit einer festen
Nummer in der `.env` löschst du das alte mit
`docker image rm ghcr.io/bryggers/pleje:0.5.0`.

### Die Compose-Datei erneuern

In ihr steckt die nächtliche Sicherung, und das Aktualisieren ändert sie nicht.
Eigene Änderungen daran kommen vorher in die `.env` oder in eine
`docker-compose.override.yml`.

**Nur für die Standarddatei.** Läuft Pleje im
[alten Aufbau mit `pleje-ts`](../docker/beispiele/tailscale/ALTE-FASSUNG.md), bleibst du bei
dessen Datei und aktualisierst, wie es dort steht. Sonst im Ordner mit der
`docker-compose.yml`:

```sh
{ test -e docker-compose.yml.vorher || cp docker-compose.yml docker-compose.yml.vorher; } &&
mkdir -p sicherungen && touch .env &&
curl -fsSLO https://raw.githubusercontent.com/bryggers/pleje/main/docker/docker-compose.yml &&
docker compose up -d
sudo chown -R "$USER" sicherungen && chmod -R u+w sicherungen
```

Die alte Datei liegt danach als `docker-compose.yml.vorher` daneben. Fehlt dir etwas
Eigenes, steht es dort.

## Sicherung

Hast du mit 0.5.0 oder früher angefangen, gilt dieser Abschnitt erst, wenn du die
[Compose-Datei erneuert](#die-compose-datei-erneuern) hast.

Mit der Standarddatei läuft ein dritter Dienst. Er sichert jede Nacht nach 3 Uhr
die mitgelieferte Datenbank und das Volume `geheim` in den Ordner `sicherungen`.
War der Rechner da aus, holt er es kurz nach dem Einschalten nach. Er prüft jede
Sicherung und löscht danach, was 30 Tage alt ist. Die sieben jüngsten bleiben immer.
Von Hand, etwa vor einem Update, geht es mit
`docker compose run --rm sicherung jetzt`. Die Meldungen stehen in
`docker compose logs sicherung`. Ist die Platte voll, steht auch dort nichts.
Sieh deshalb ab und zu mit `ls sicherungen` nach, ob es einen Stand von heute gibt.

Fotos liegen mit in der Datenbank und machen fast ihre ganze Größe aus: 400 davon
sind 130 MB, in jeder Sicherung.

Ein anderer, eigener Ordner, etwa auf einer zweiten Platte, steht in der `.env`:
`SICHERUNGEN=/mnt/platte/pleje`. Leg ihn vorher selbst an, sonst gehört er root. Er
ist dann überall gemeint, wo hier `sicherungen` steht. Die Platte muss eingehängt
sein, bevor Docker startet, sonst landet alles ohne Meldung auf der Systemplatte.
`findmnt -T /mnt/platte/pleje` zeigt, wo es wirklich liegt. Auf einer Freigabe mit
Samba geht es genauso, mit NFS nur, wenn root dort schreiben darf
(`no_root_squash`). Probier es gleich mit `docker compose run --rm sicherung jetzt`.

Fällt mitten im Sichern der Strom aus, bleibt ein Ordner `.teil-…` liegen, den nur
`ls -A sicherungen` zeigt. Läuft gerade keine Sicherung, löscht ihn
`rm -rf sicherungen/.teil-*`.

Kopiere `sicherungen/`, deine `.env` und die Compose-Dateien, auch eine
`docker-compose.override.yml`, regelmäßig verschlüsselt auf einen anderen
Rechner. Auf eine zweite Platte geht es im Ordner der App mit
`cp -rf sicherungen .env docker-compose*.yml /mnt/kopie/pleje/`, auch jedes weitere Mal. Den
Zielordner legst du vorher an.

Die Dateien enthalten Schlüssel. Lesen darf sie nur, wem der Ordner
`sicherungen` gehört. Hat Docker ihn angelegt, ist das root. Dann führst du hier
einmal `sudo chown -R "$USER" sicherungen` aus, das gilt auch für die nächsten.
Auf FAT, exFAT, NTFS und Netzfreigaben hilft das nicht: Dort liest sie, wer die Platte
oder Freigabe öffnen darf.
Für eine externe Datenbank brauchst du eine eigene Sicherung.

### Eine Sicherung zurückspielen

`ls sicherungen` zeigt, was es gibt. Hinter `zurueck` kommt, was hinter `pleje-`
steht. Die zweite Sicherung eines Tages, etwa die vor einem Update, trägt auch die
Uhrzeit. Auf **demselben Rechner**:

```sh
docker compose run --rm sicherung zurueck 2026-12-28-0915 ersetzen &&
docker compose up -d --force-recreate
```

Mit `ersetzen` sichert der erste Befehl zuerst, was jetzt da steht. Der alte Stand
kommt erst an dessen Stelle, wenn er ganz eingespielt ist. Was jemand in diesen Sekunden
einträgt, geht verloren. Personen, Passwörter, Anmeldungen und Schlüssel sind danach wieder
die von damals: Wen du seitdem entfernt hast, den entfernst du noch einmal. Es braucht Platz für eine weitere Sicherung und für die
Datenbank ein zweites Mal. Fällt dabei der Strom aus, führst du beide Befehle noch
einmal aus.

Passt alles, sicherst du gleich noch einmal mit `docker compose run --rm sicherung jetzt`.
Sonst ist der jüngste Stand bis zur Nacht der, den du gerade verworfen hast.

**Startet die Datenbank nicht mehr, oder scheitert schon das Sichern,** gib ihr nach einem
Stromausfall zuerst ein paar Minuten, und sieh mit `df -h` nach, ob die Platte voll ist.
Dann machst du Platz, etwa mit `docker image prune -f`, und versuchst es noch einmal.
Hilft beides nicht, prüfst du die Sicherung, die du haben willst:

```sh
(cd sicherungen/pleje-2026-12-28-0915 && sha256sum -c SHA256SUMS)
```

Steht hinter jeder Datei `OK`, löschst du die Datenbank mit `docker compose down -v` und
führst die beiden Befehle noch einmal aus. Alles, was seit dieser Sicherung dazukam, ist
dann weg. Der Ordner `sicherungen` bleibt liegen.

### Eine Sicherung prüfen

Ohne `ersetzen` liest `docker compose run --rm sicherung zurueck 2026-12-28-0915`
den ganzen Stand und meldet, ob er in Ordnung oder beschädigt ist. Solange hier
Daten stehen, ändert der Befehl nichts.

**Probier sie nicht in einem zweiten Ordner auf demselben Rechner aus.** Der Name
`pleje` steht fest in der Compose-Datei, deshalb gehört auch der zweite Ordner zu
deinem laufenden Pleje: `docker compose up -d` übernimmt dort die echte Datenbank,
`docker compose down -v` löscht sie. Ein zweites, eigenes Pleje braucht vor dem
ersten Start in seiner `.env` `COMPOSE_PROJECT_NAME=pleje-zwei`, einen anderen Port,
etwa `PLEJE_PORT=3199`, und das passende `ORIGIN`. Steht dort `SICHERUNGEN`, nimmt
es einen anderen Ordner, sonst sichert nachts nur eins von beiden. Steht in einer
mitkopierten `docker-compose.override.yml` das Netz `bryggers`, nimmst du es dort
heraus. Sonst heißen für die anderen Apps beide `pleje`.

### Auf einen neuen Rechner umziehen

Läuft der alte noch, führst du dort zuerst
`docker compose run --rm sicherung jetzt && docker compose down` aus. Sonst fehlt, was seit
der Nacht dazukam, und beide schicken Mitteilungen.

Dann kopierst du die Dateien vor dem ersten Start auf den neuen. Steht in der
`docker-compose.override.yml` ein gemeinsames Netz, legst du es zuerst an, etwa mit
`docker network create bryggers`. Heißt der Rechner jetzt anders, änderst du `ORIGIN` in
der `.env`, ebenso einen Pfad in `SICHERUNGEN`. Dann spielst du den jüngsten Stand ein:

```sh
docker compose run --rm sicherung zurueck 2026-12-28-0915 &&
docker compose up -d --force-recreate
```

**Hast du nur den Ordner `sicherungen`,** folgst du der
[Installation](#docker-compose) bis vor `docker compose up -d` und legst ihn
dann in den Ordner der App. Was sonst in der `.env` stand, trägst du neu ein.
Dann kommen die beiden Befehle darüber.

Die Geräte behalten ihre Mitteilungen, die Schlüssel dafür stecken in der Sicherung.
Bei einer neuen Adresse legst du Pleje auf jedem Telefon neu auf den Home-Bildschirm und
schaltest die Mitteilungen dort wieder ein. In Home Assistant trägst du die neue Adresse über
**Neu konfigurieren** ein.

## Von der App in Home Assistant nach Docker

Kommt später ein eigener Rechner für Docker dazu, nimmst du mit, was in Pleje steht.
Die Optionen der App, etwa OIDC, trägst du neu in die `.env` ein, und die Mitteilungen
schaltet jede Person unter der neuen Adresse wieder ein. Umgekehrt geht es nicht.

1. In Home Assistant unter **Einstellungen › System › Backups** ein Backup anlegen, in
   dem die App Pleje steckt, und herunterladen. Fragt Home Assistant dabei nach dem
   Verschlüsselungscode, gib ihn ein. Danach die App anhalten.
2. Auf dem neuen Rechner der [Installation](#docker-compose) folgen, bis vor
   `docker compose up -d`. Das Backup kommt als `Backup.tar` in denselben Ordner.
3. Dort die Daten einspielen und Pleje starten:

   ```sh
   umask 077
   tar -xOf Backup.tar 58ade7f9_pleje.tar.gz | tar -xzO data/backup/pleje.dump > pleje.dump &&
   docker compose up -d --wait db &&
   docker compose exec -T db pg_restore -U pleje -d pleje --exit-on-error --single-transaction --no-owner --no-acl < pleje.dump &&
   docker compose up -d --wait
   ```

   Meldet er `already exists`, lief Pleje hier schon einmal. Dann löschst du mit
   `docker compose down -v`, was dort schon steht, und führst den Block noch einmal aus.

4. Dein Konto aus der Seitenleiste hat kein Passwort. Hast du noch kein zweites,
   [lädst du dich auf dem Server selbst ein](#niemand-kommt-mehr-hinein).
5. In Home Assistant unter **Einstellungen › Geräte & Dienste › Pleje** im Menü ⋮ **Neu
   konfigurieren** wählen und die neue Adresse und einen neuen Schlüssel eintragen. Den
   legst du in Pleje unter **Einstellungen › Schlüssel** an. Wähle **nur lesen**
   für die Anzeige oder **alles**, wenn du auch Aufgaben abhaken oder Verbindungen einrichten möchtest.
   Entitäten und Automationen bleiben. Danach die App deinstallieren. Nur angehalten startet
   sie mit dem nächsten Neustart wieder, und die Integration wechselt zu ihr zurück. Neue
   Fassungen der Integration holst du ab jetzt im Marketplace.
6. Soll Pleje wieder Messwerte bekommen, erlaube **Änderungen in Pleje**. Schalte
   unter **Konfigurieren** das Lesekonto für Home Assistant ein. Die Verbindung
   zu Styr kannst du dort getrennt wählen. [So funktionieren die Freigaben](verbindungen.md#über-home-assistant).
7. Läuft alles, löschst du `Backup.tar` und `pleje.dump`, auch das Backup unter deinen
   Downloads. Darin stehen Schlüssel, und verschlüsselt ist es dort nicht mehr.

## Alternative mit eigener Sicherung

```sh
umask 077
docker compose exec -T db pg_dump -U pleje pleje | gzip > pleje-$(date +%F).sql.gz
```

Zurückspielen. Was jetzt in Pleje steht, ist danach weg:

```sh
gunzip -t pleje-2026-12-22.sql.gz &&
docker compose stop pleje &&
docker compose exec -T db sh -c 'dropdb -U pleje pleje && createdb -U pleje pleje' &&
gunzip -c pleje-2026-12-22.sql.gz | docker compose exec -T db psql -U pleje pleje &&
docker compose start pleje
```

Für den [alten Aufbau mit `pleje-ts`](../docker/beispiele/tailscale/ALTE-FASSUNG.md#sicherung) gibt es
[backup_run.sh](../docker/beispiele/tailscale/backup_run.sh). Es sucht den
Container `pleje-db` und den Ordner `geheim`, beides gibt es nur dort.
