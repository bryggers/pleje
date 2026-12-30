# Läuft in postgres:18-alpine. Die Compose-Datei enthält dieses Skript vollständig.
set -eu
umask 077
export PGHOST=db PGUSER="$PGDATABASE" PGCONNECT_TIMEOUT=10
export PGPASSWORD="$(cat /geheim/db_passwort)"
cd /sicherungen
trap 'exit 130' HUP INT TERM

fehler() { echo "Sicherung: $*" >&2; exit 1; }
pruefen() {
    pg_restore --list "$1/daten.dump" > /tmp/inhalt
    grep -q ' TABLE public ' /tmp/inhalt || fehler "Keine Tabellen im Dump."
    pg_restore --file=/dev/null "$1/daten.dump"
    test -s "$1/geheim/db_passwort" || fehler "Datenbank-Passwort fehlt."
}
# Die zweite am selben Tag, etwa vor einem Update, bekommt die Uhrzeit dazu, eine dritte in derselben Minute
# wartet auf die nächste.
benennen() {
    while ziel="$PGDATABASE-$(date +%F)"; test ! -e "$ziel" || ziel="$ziel-$(date +%H%M)"; test -e "$ziel"; do
        test -n "${gesagt:-}" || echo "$ziel gibt es schon, gleich geht es weiter."
        gesagt=ja; sleep 5
    done
}
sichern() {
    # Gewartet wird vor dem Dump: Was bis dahin eingetragen ist, steckt dann mit darin.
    benennen
    wem=$(stat -c %u:%g .)
    teil=$(mktemp -d .teil-XXXXXXXX) || fehler "In den Ordner sicherungen lässt sich nichts schreiben."
    trap 'rm -rf "$teil"' EXIT
    trap 'exit 130' HUP INT TERM
    # Wem der Ordner sicherungen gehört, der kann alles darin kopieren, auch den Rest nach einem Stromausfall.
    : > "$teil/daten.dump"
    chown -R "$wem" "$teil" 2>/dev/null || true
    pg_dump --format=custom --file="$teil/daten.dump"
    cp -a /geheim "$teil/geheim"
    # Das Passwort lässt sich dort nur lesen. So scheiterte es, den Ordner ein zweites Mal an dieselbe Stelle zu kopieren.
    chmod u+w "$teil"/geheim/* 2>/dev/null || true
    pruefen "$teil"
    # Gleich nachgelesen: Ist die Platte voll, schreibt sha256sum hier nichts und meldet trotzdem Erfolg.
    (cd "$teil" && sha256sum daten.dump geheim/* > SHA256SUMS && sha256sum -c SHA256SUMS >/dev/null)
    chown -R "$wem" "$teil" 2>/dev/null || true
    # Erst ganz auf die Platte, dann der Name. Fällt gleich danach der Strom aus, ist der Stand vollständig.
    sync "$teil"/daten.dump "$teil"/SHA256SUMS "$teil"/geheim/*
    # Noch einmal, falls gerade zwei zugleich sichern.
    benennen
    mv -T "$teil" "$ziel"
    trap - EXIT
    echo "$ziel gesichert."
}
aufraeumen() {
    # Nur eigene, abgeschlossene Stände. Fremde und umbenannte bleiben liegen, die sieben jüngsten auch:
    # War der Rechner wochenlang aus oder geht die Uhr vor, wären sonst alle auf einmal weg.
    tag="$PGDATABASE-[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]"
    find . -mindepth 1 -maxdepth 1 -type d \( -name "$tag" -o -name "$tag-[0-9][0-9][0-9][0-9]" \) > /tmp/eigene
    sort /tmp/eigene | tail -n 7 > /tmp/bleiben
    find . -mindepth 1 -maxdepth 1 -type d \( -name "$tag" -o -name "$tag-[0-9][0-9][0-9][0-9]" \) -mtime +29 |
    while IFS= read -r alt; do
        ! grep -qxF "$alt" /tmp/bleiben || continue
        test -f "$alt/SHA256SUMS" && test -f "$alt/daten.dump" || continue
        test -d "$alt/geheim" && test ! -L "$alt/geheim" || continue
        rm -f "$alt/daten.dump" "$alt/SHA256SUMS" "$alt/geheim/db_passwort" "$alt/geheim/vapid.json" "$alt/geheim/ca.crt"
        rmdir "$alt/geheim" "$alt" 2>/dev/null || echo "Weitere Dateien bleiben in $alt."
    done
}
# Brach ein Zurückspielen hart ab, liegt noch eine Datenbank daneben. Weg damit, bevor es eng wird, außer es läuft gerade eins.
reste() (
    exec 9< /geheim/db_passwort
    flock -n 9 || exit 0
    for rest in neu alt; do dropdb --if-exists --force "$PGDATABASE-$rest" 2>/dev/null || true; done
)
# Beide Namen in einem Zug tauschen: Bricht es ab, steht alles noch da. Die App verliert hier kurz die Verbindung.
tauschen() {
    dropdb --if-exists --force "$PGDATABASE-alt" 2>/dev/null
    # Verbinden sich gerade viele zugleich, klappt es manchmal erst beim zweiten Mal.
    for versuch in 1 2 3; do
        psql -Xq1 -v ON_ERROR_STOP=1 -d postgres -o /dev/null -c "lock table pg_database in access exclusive mode" \
            -c "select pg_terminate_backend(pid, 5000) from pg_stat_activity where datname = '$PGDATABASE'" \
            -c "alter database \"$PGDATABASE\" rename to \"$PGDATABASE-alt\"" \
            -c "alter database \"$PGDATABASE-neu\" rename to \"$PGDATABASE\"" && return
        echo "Versuch $versuch von 3 ging nicht."
    done
    return 1
}
zurueck() {
    ziel="$PGDATABASE-${1#"$PGDATABASE"-}"
    case "$ziel" in
        */* | "$PGDATABASE-") fehler "Welche? Vorhanden: $(ls -d "$PGDATABASE"-* 2>/dev/null | tr '\n' ' ')" ;;
    esac
    test -d "$ziel" || fehler "$ziel gibt es nicht. Vorhanden: $(ls -d "$PGDATABASE"-* 2>/dev/null | tr '\n' ' ')"
    test -s "$ziel/SHA256SUMS" || fehler "$ziel ist unvollständig."
    (cd "$ziel" && sha256sum -c SHA256SUMS >/dev/null 2>&1) || fehler "$ziel ist beschädigt."
    pruefen "$ziel"
    spaeter=$(ls -d "$ziel"-[0-9]* 2>/dev/null | tr '\n' ' ')
    anzahl=$(psql -XAt -v ON_ERROR_STOP=1 -c "select count(*) from pg_tables where schemaname not in ('pg_catalog','information_schema')")
    if test "$anzahl" != 0 || test -e /geheim/vapid.json; then
        test "${2:-}" = ersetzen || fehler "$ziel ist in Ordnung, aber hier stehen schon Daten. Mit „ersetzen“ am Ende sichert der Befehl sie und spielt dann diesen Stand ein."
        # Die Sperre endet mit diesem Programm, auch wenn es hart abbricht.
        exec 9< /geheim/db_passwort
        flock -n 9 || fehler "Es läuft schon ein anderes Zurückspielen."
        # In Klammern, denn dort heißt ziel anders.
        if test "$anzahl" != 0; then (sichern); fi
    fi
    # Daneben einspielen: Was hier steht, geht erst weg, wenn der andere Stand ganz drin ist.
    trap 'rm -f /geheim/vapid.json.zurueck; dropdb --if-exists --force "$PGDATABASE-neu" 2>/dev/null; echo "Sicherung: Hier steht noch, was vorher da war." >&2' EXIT
    dropdb --if-exists --force "$PGDATABASE-neu" 2>/dev/null
    createdb "$PGDATABASE-neu"
    pg_restore --exit-on-error --single-transaction --no-owner --no-acl -d "$PGDATABASE-neu" "$ziel/daten.dump"
    if test -f "$ziel/geheim/vapid.json"; then
        cp -p "$ziel/geheim/vapid.json" /geheim/vapid.json.zurueck
        chown 1001:1001 /geheim/vapid.json.zurueck
        chmod 600 /geheim/vapid.json.zurueck
    fi
    tauschen
    trap - EXIT
    if test -f /geheim/vapid.json.zurueck; then mv /geheim/vapid.json.zurueck /geheim/vapid.json; fi
    dropdb --if-exists --force "$PGDATABASE-alt"
    echo "$ziel wiederhergestellt. Läuft die App schon, jetzt neu starten."
    test -z "$spaeter" || echo "Von diesem Tag gibt es auch spätere: $spaeter"
}
case "$1" in
    jetzt) reste; sichern; aufraeumen ;;
    zurueck) zurueck "${2:-}" "${3:-}" ;;
    nacht)
        # Nach 3 Uhr. War der Rechner da aus, sobald er wieder läuft. Nach einem Fehler erst in einer
        # Stunde wieder: Auf einer vollen Platte machte jeder Versuch auch den Datenbanken den Platz streitig.
        # Mit wait lässt sich der Dienst sofort anhalten, sonst wartet Docker jedes Mal zehn Sekunden.
        while :; do
            sleep 300 & wait $!
            if test "$(date +%H)" -ge 3 && ! ls "$PGDATABASE-$(date +%F)"*/SHA256SUMS >/dev/null 2>&1; then
                sh "$0" jetzt || { echo "Sicherung: In einer Stunde der nächste Versuch." >&2; sleep 3300 & wait $!; }
            fi
        done ;;
    *) fehler "Erwartet jetzt, zurueck oder nacht." ;;
esac
