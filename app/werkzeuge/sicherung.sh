# Läuft in postgres:18-alpine. Die Compose-Datei enthält dieses Skript vollständig.
set -eu
umask 077
export PGHOST=db PGUSER="$PGDATABASE" PGCONNECT_TIMEOUT=10
export PGPASSWORD="$(cat /geheim/db_passwort)"
cd /sicherungen

fehler() { echo "Sicherung: $*" >&2; exit 1; }
pruefen() {
    pg_restore --list "$1/daten.dump" > /tmp/inhalt
    grep -q ' TABLE public ' /tmp/inhalt || fehler "Keine Tabellen im Dump."
    pg_restore --file=/dev/null "$1/daten.dump"
    test -s "$1/geheim/db_passwort" || fehler "Datenbank-Passwort fehlt."
}
sichern() {
    tag=$(date +%F)
    ziel="$PGDATABASE-$tag"
    test ! -e "$ziel" || fehler "Für heute gibt es schon eine Sicherung."
    teil=$(mktemp -d .teil-XXXXXXXX)
    trap 'rm -rf "$teil"' EXIT
    pg_dump --format=custom --file="$teil/daten.dump"
    cp -a /geheim "$teil/geheim"
    pruefen "$teil"
    (cd "$teil" && sha256sum daten.dump geheim/* > SHA256SUMS)
    mv -T "$teil" "$ziel"
    trap - EXIT
    echo "$ziel gesichert."
    # Nur eigene, abgeschlossene Stände. Fremde Dateien bleiben liegen.
    find . -mindepth 1 -maxdepth 1 -type d -name "$PGDATABASE-[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]" -mtime +29 |
    while IFS= read -r alt; do
        test -f "$alt/SHA256SUMS" && test -f "$alt/daten.dump" || continue
        test -d "$alt/geheim" && test ! -L "$alt/geheim" || continue
        rm -f "$alt/daten.dump" "$alt/SHA256SUMS" "$alt/geheim/db_passwort" "$alt/geheim/vapid.json"
        rmdir "$alt/geheim" "$alt" 2>/dev/null || echo "Weitere Dateien bleiben in $alt."
    done
}
zurueck() {
    case "$1" in
        [0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]) ;;
        *) fehler "Datum als JJJJ-MM-TT angeben." ;;
    esac
    ziel="$PGDATABASE-$1"
    (cd "$ziel" && sha256sum -c SHA256SUMS >/dev/null)
    pruefen "$ziel"
    # Die neue Datenbank hat ihr eigenes, bereits gültiges Passwort.
    anzahl=$(psql -XAt -v ON_ERROR_STOP=1 -c "select count(*) from pg_tables where schemaname not in ('pg_catalog','information_schema')")
    test "$anzahl" = 0 && test ! -e /geheim/vapid.json || fehler "Nur in eine leere Installation zurückspielen."
    if test -f "$ziel/geheim/vapid.json"; then
        cp -p "$ziel/geheim/vapid.json" /geheim/vapid.json.neu
        chown 1001:1001 /geheim/vapid.json.neu
        chmod 600 /geheim/vapid.json.neu
    fi
    pg_restore --exit-on-error --single-transaction --no-owner --no-acl -d "$PGDATABASE" "$ziel/daten.dump"
    if test -f "$ziel/geheim/vapid.json"; then mv /geheim/vapid.json.neu /geheim/vapid.json; fi
    echo "$ziel wiederhergestellt."
}
case "$1" in
    jetzt) sichern ;;
    zurueck) zurueck "${2:-}" ;;
    nacht)
        while :; do
            if test "$(date +%H)" = 03 && test ! -d "$PGDATABASE-$(date +%F)"; then
                sh "$0" jetzt
            fi
            sleep 300
        done ;;
    *) fehler "Erwartet jetzt, zurueck oder nacht." ;;
esac
