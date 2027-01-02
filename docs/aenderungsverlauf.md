# Änderungsverlauf

Neue Einträge **oben** anfügen, Format: `- JJJJ-MM-TT: **Titel.** Text`

- 2027-01-02: **0.5.9 · Besser lesbare Knöpfe und Suche.** Hauptknöpfe sind im Dunkeln kräftig und beim Warten grau. Ein Rahmen zeigt, wo du mit der Tastatur suchst. Die Einträge darunter beschreiben alles einzeln.

- 2027-01-02: **Wischknöpfe mit der Tastatur.** Wer mit der Tastatur auf „Erledigt“ oder „Gewechselt“ springt, sieht den Knopf auch dann, wenn die Seite dafür rollen muss. Nach Escape gilt schon der erste Tipp auf die Rückfrage.

- 2027-01-02: **Geräte übernehmen.** Der Knopf über der Leiste bleibt beim Rollen bis zum unteren Rand scharf.

- 2027-01-02: **Pflaume im Dunkeln.** Knöpfe in der Zeile sind leicht getönt. Beim Übernehmen von Geräten wird der Knopf grau, während Pleje speichert. „Erneut versuchen“ hat auch ohne Netz die Farbe der App.

- 2027-01-02: **Suche und Knöpfe.** Tab und ⌘F zeigen, wo du suchst, auch im Blatt. Mit „Bewegung reduzieren“ bleiben die Zeichen der Leiste beim Drücken gleich groß. Hauptknöpfe tragen auch im Dunkeln kräftiges Pflaume und werden beim Warten grau. „Erledigt“ und „Gewechselt“ sind auf dunklerem Grün besser lesbar.

- 2027-01-01: **0.5.8 · Freigaben für Home Assistant.** Neue Verbindungen dürfen zunächst lesen. Änderungen, Namen, Kosten und Notizen gibst du einzeln frei. Unter **Einstellungen › Schlüssel** kannst du das später ändern.
  - Die Integration zeigt heute fällige und erledigte Aufgaben, die nächste Fälligkeit, fehlendes Material, ausstehende Lieferungen, Geräte mit Wartungsbedarf und den Verbindungsstand. Sensoren je Gerät und Aufgabe gibt es auf Wunsch.
  - Assist unterscheidet heute, diese Woche und überfällig. Für Messwerte und Wetter nutzt die Integration auf Wunsch ein eigenes Lesekonto.

- 2027-01-01: **0.5.7 · Home Assistant ohne Schlüsselkopie verbinden.** Öffne **Einstellungen › Home Assistant › Integration einrichten**. Gib in Home Assistant die Adresse von Pleje ein und lass das Schlüsselfeld leer. Vergleiche die sechsstellige Zahl in beiden Apps und bestätige den Zugriff.

- 2026-12-31: **0.5.6 · Styr und Vink nach dem Trennen wiederfinden.** Trennst du die Verbindung in Styr oder Vink, bietet Pleje die App unter **Gefunden** wieder an. Die Einstellungen können dabei offen bleiben.
  - Startet die andere App später, öffne die Einstellungen erneut, sobald beide Apps laufen. Pleje sucht dann sofort wieder.
  - Bei API-Anfragen lehnt Pleje einen fehlerhaft übermittelten Schlüssel auch dann ab, wenn du im Browser angemeldet bist.

- 2026-12-31: **0.5.5 · Vink trennen und wieder verbinden.** Wenn du in Vink
  trennst, sendet Pleje keine Entwarnung mehr mit dem gerade widerrufenen
  Schlüssel. Das verhindert eine falsche Warnung in Vink. In den Einstellungen
  sucht Pleje nach dem Trennen sofort wieder nach der anderen App.

- 2026-12-31: **0.5.4 · Vink in Home Assistant ohne Kopieren verbinden.**
  Laufen beide Apps auf demselben Home Assistant, erkennt Pleje jetzt Vink ab
  0.6.5. Tippe in Vink unter **Profilbild › Apps** bei Pleje auf **Verbinden**.
  Zeigen beide Apps dieselbe Zahl, tippe in Pleje auf **Erlauben**. Dann tauschen
  die Apps die Schlüssel selbst aus. Bestehende Verbindungen bleiben erhalten.

- 2026-12-31: **Werkzeuge für Datenbankmigrationen.** Beim Erzeugen von Migrationen
  nutzt der TypeScript-Lader dieselbe esbuild-Version wie Vite. Das betrifft nur
  die Entwicklung. Wer Pleje betreibt, muss nichts ändern.

- 2026-12-30: **0.5.3 · Anmeldedienste, eigene Zertifikate und mehr Schutz.** Als Fassung und als Abbild.
  - Stand eine Verbindung auf „keine Verbindung“ oder „einseitig“, merkte sich Pleje das eine halbe Minute. Wer in der
    Zeit etwas repariert hatte und neu lud, sah weiter den Fehler. Jetzt merkt es sich nur noch, was geht.
  - Ohne Home Assistant steht unter „Batterien“, dass die Stände von dort kommen. Bisher klang es nach einer Störung.
  - Durfte der eingetragene Schlüssel nur lesen, blieb nach dem Trennen offen, dass Styr oder Vink Pleje noch kennt.
    Jetzt steht da: „Trenne dort auch.“
  - Die Suche nach den anderen Apps blieb manchmal leer, wenn eine davon fehlt und der Rechner lange nach ihrem Namen
    sucht. Jetzt findet sie die übrigen.
  - In Firefox lässt sich eine Zeile jetzt mit der Maus aufziehen. Bisher trug der Browser stattdessen den Verweis
    davon.
  - Nach einem falschen Passwort steht auf der Anmeldeseite jetzt, was hilft, wenn du es vergessen hast.
  - Anmelden über einen Anbieter (OIDC):
    - Mit Authelia ging es nur, wenn beim Client zwei Werte von Hand gesetzt waren. Jetzt findet Pleje selbst heraus, wo
      der Anbieter das Secret haben will, und fragt noch einmal ohne `offline_access`, wenn der Client das dort nicht
      darf.
    - Mit `OIDC_GRUPPEN` fragt Pleje jetzt selbst nach den Gruppen. Bei Authelia und Pocket ID musste dafür bisher
      `groups` in `OIDC_SCOPES` stehen. Darf der Client es dort nicht, bleibt alles wie bisher.
    - Kennt Pleje die Stelle nicht, die das Zertifikat ausgestellt hat, oder lehnt der Anbieter die Scopes ab, steht das
      jetzt da. Im Log nennt schon die erste Zeile den Grund.
    - Wer in Authelia gesperrt wurde, hieß in Pleje danach „Unbekannt“. Jetzt bleibt der Name.
  - Zertifikate aus einer eigenen Stelle, etwa von Caddy mit `tls internal`, kennt Pleje mit `NODE_EXTRA_CA_CERTS`. Die
    Anleitung sagt, wie. Bisher hieß es nur, unter der Adresse antworte niemand.
  - Ein neues Passwort nimmt auf allen anderen Geräten jetzt auch die Mitteilungen weg. Bisher kamen sie dort weiter an,
    auch bei jemandem, der das alte Passwort kannte.
  - Lief beim Entfernen einer Person gerade noch eine Anfrage von ihr, konnte sie sich damit selbst wieder einladen oder
    ihr Gerät für Mitteilungen eintragen. Das geht nicht mehr.
  - Fünf falsche Passwörter sperrten den Benutzernamen überall. Wer ihn kannte, sperrte die Person also auch zu Hause
    aus. Jetzt ist nur dort Pause, wo geraten wurde, und überall erst nach fünfzig Versuchen. Aus dem Internet zählt bei
    IPv6 der ganze Anschluss. Wer einen Proxy im Haus umgeht, teilt sich den Zähler nicht mehr mit den anderen.
  - Ohne Anmeldung nimmt Pleje höchstens 100 kB an. Ist es aus dem Internet zu erreichen, ließ es sich bisher mit großen
    Anfragen zum Absturz bringen.
  - Steht der Anbieter im Internet, holt Pleje das Profilbild nicht mehr aus dem Heimnetz.
  - Passwörter und Schlüssel stehen in keiner Fehlermeldung im Log mehr. `METRIK_URL`, `VM_URL` und `VMALERT_URL` dürfen
    Name und Passwort enthalten (`http://name:passwort@server`), das ging bisher nicht.
  - Steht im Passwort von `DATABASE_URL` ein / oder ?, das kodiert sein müsste, sagt Pleje das beim Start. Bisher stand
    im Log nur ein Fehler mit einem Stück davon.
  - Die Seite „Kein Zugang“ nennt nicht mehr, welche Gruppen und E-Mail-Adressen hineindürfen. Die sah dort jeder.
  - Das Beispiel mit Tailscale ist neu. Es ergänzt die normale Compose-Datei, braucht keinen Auth-Key und kommt nach
    einem Stromausfall von selbst wieder. Wer das alte benutzt, kann umsteigen oder ersetzt dort nur
    `sidecar_waechter.sh`: Den Stromausfall behebt erst die neue Fassung.
  - Die Anleitung zeigt jetzt die Zeilen, mit denen ein Proxy in einem anderen Container Pleje erreicht, und sagt, dass
    „Abmelden“ nur für Pleje gilt, nicht beim Anbieter.
- 2026-12-30: **0.5.2 · Nach einem Neustart von Home Assistant stimmt dort gleich wieder alles.** Als Fassung und als Abbild.
  - Leere Batterien standen in Home Assistant danach bis zu eine halbe Stunde auf „unbekannt“, und manche Aufgabe mit
    einem Zähler von dort fehlte so lange. Die Integration fragt gleich beim Start, da kennt Pleje die Werte noch nicht.
    Jetzt sieht Pleje alle halbe Minute nach und sagt Bescheid, sobald es wieder geht. An der Integration ändert sich
    nichts.
- 2026-12-30: **0.5.1 · Sichern, umziehen und wieder hineinkommen.** Als Fassung und als Abbild.
  - Wer die Compose-Datei neu lädt, bekommt eine bessere Sicherung:
    - Sie gehört, wem der Ordner `sicherungen` gehört. Bisher gehörte sie root und ließ sich ohne `sudo` nicht kopieren.
      Hat Docker den Ordner angelegt, braucht es einmal `sudo chown -R "$USER" sicherungen`.
    - War der Rechner zwischen 3 und 4 Uhr aus, holt Pleje sie nach. Bisher gab es an dem Tag keine.
    - `sicherung jetzt` geht mehrmals am Tag. Bisher brach es ab, wenn die Nacht schon gesichert war, und vor einem
      Update fehlte der ganze Tag.
    - Die sieben jüngsten bleiben immer. Bisher löschte die erste Nacht nach fünf Wochen Pause alle anderen, genauso wie
      eine Uhr, die vorging.
    - War die Platte beim letzten Schritt voll, hieß es „gesichert“, obwohl sich der Stand nicht zurückspielen ließ.
      Jetzt fällt es auf, und die Nacht versucht es wieder.
    - Mit `SICHERUNGEN` in der `.env` liegt sie in einem anderen Ordner, etwa auf einer zweiten Platte oder einer
      Freigabe.
    - Der Dienst hält sofort an. Bisher wartete Docker bei jedem Anhalten zehn Sekunden auf ihn.
    - Zurück geht es auch auf demselben Rechner. Mit `ersetzen` am Ende sichert der Befehl zuerst, was jetzt da steht,
      und spielt dann den alten Stand ein. Bisher brach er ab, und die Anleitung nannte keinen Weg. Ohne `ersetzen` sagt
      er nur, ob der Stand in Ordnung oder beschädigt ist.
  - Die neue Compose-Datei läuft ab Docker 24 und Compose 2.20, das sind die Fassungen auf einer Synology. Bisher
    brauchte es 25 und 2.24. Neben ihr muss jetzt eine `.env` liegen. Hast du keine, legt `touch .env` eine leere an.
  - Mitteilungen aufs iPhone kamen nicht an, wenn Pleje unter einem Namen läuft, den es nur zu Hause gibt, etwa
    `https://nas.local:3100`. Apple nimmt ihn nicht als Kontakt an. Ohne eigenen `VAPID_SUBJECT` nennt Pleje jetzt
    `https://github.com/bryggers/pleje`. Lehnt ein Push-Dienst ab, steht seine Antwort im Log.
  - Fiel beim allerersten Start der Strom aus, kam Pleje danach auch mit `docker compose up -d` nicht mehr hoch. Die
    neue Datenbank steht jetzt gleich ganz auf der Platte.
  - Auf einer sehr langsamen SD-Karte brach der allererste Start ab, weil Docker nur 80 Sekunden auf die Datenbank
    wartete. Jetzt wartet es gut fünf Minuten.
  - Ein zweiter Ordner auf demselben Rechner ist dieselbe App: `docker compose up -d` übernimmt dort die echte
    Datenbank, `docker compose down -v` löscht sie. Die Anleitung warnt jetzt davor und sagt, wie man eine Sicherung
    stattdessen prüft.
  - Auf Fedora mit dem Docker von dort entstand nie eine Sicherung: SELinux ließ den Dienst nicht in den Ordner. Das
    Beispiel mit Tailscale startete dort gar nicht. Beides geht jetzt.
  - Im Fenster einer Verbindung führt „Öffnen“ nicht mehr auf Namen, die nur Docker kennt, etwa `http://vink:3000`.
  - Steht Docker auf dem Protokoll journald, startet Pleje jetzt auch. Bisher brach es dort ab.
  - In Portainer startet die Compose-Datei mit `ENV_DATEI=stack.env`, und jeder Wert kommt an. Bisher fehlten dort still
    alle, die nicht einzeln in der Datei stehen. Wie es mit Portainer und Dockge geht, steht in der gemeinsamen
    Anleitung.
  - Eine Anmeldung hält 90 Tage ohne Benutzung. Bisher waren es je nach Zeitpunkt nur 45.
  - Öffnet man Pleje über http, obwohl es auf https eingestellt ist, nennt die Seite jetzt die richtige Adresse. Bisher
    riet sie zum Umstellen, und danach ging es unter https nicht mehr.
  - Beim Start schreibt Pleje nichts mehr ins Log, das wie ein Fehler aussieht.
  - Wer mit der App in Home Assistant angefangen hat, nimmt nach Docker mit, was in Pleje steht. Optionen und
    Mitteilungen richtet man dort neu ein. Der Weg steht in der Anleitung.
  - Ab Docker 25 gilt Pleje beim Start nach wenigen Sekunden als gesund statt nach einer halben Minute. Wer alle vier
    Apps nach der gemeinsamen Anleitung startet, wartet entsprechend kürzer.
  - Die Anleitung nennt den Weg zurück auf demselben Rechner, den Weg hinein, wenn die einzige Person ihr Passwort
    vergessen hat, und was beim Umstieg auf OIDC zu tun ist.
  - **Beim Update:** Einmal die [Compose-Datei erneuern](installation.md#die-compose-datei-erneuern). Sonst bleibt es
    bei der bisherigen Sicherung.
- 2026-12-29: **0.5.0 · Geräte aus Home Assistant.** Alles seit 0.4.0 als Fassung, als Abbild und als App für Home
  Assistant: Pleje schlägt vor, welche Geräte Pflege brauchen, zeigt Batterien auch ohne Battery Notes und sagt beim
  Einrichten und Verbinden, woran es liegt. Die Datenbank passt sich beim ersten Start an. Zurück auf 0.4.0 geht, nur
  fehlen dort die Batterien ohne Battery Notes, Aufgaben nach einer Meldung zeigen „0 Meldung“ und manche nach zwei
  Wochen „kein Wert“, und der Saugroboter braucht beim Bearbeiten ein neues Symbol.
- 2026-12-29: **Leer anfangen und verbinden: Fehler behoben.**
  - Öffnete man Pleje unter einer anderen Adresse als der aus `ORIGIN`, stand beim Anlegen des ersten Kontos nur
    „Forbidden“. Jetzt steht da, welche Zeile in die `.env` gehört, bei der App in Home Assistant die Option.
  - Als App in Home Assistant mit einer Adresse, die mit `https` beginnt: Wer Home Assistant über http öffnete, kam mit
    einem Konto von Pleje nicht hinein, die Anmeldung begann immer wieder von vorn.
  - In der Seitenleiste landete, wer vor dem Ende des Ladens auf „Anmelden“ tippte, auf einer leeren Seite. Steht Home
    Assistant hinter einem Proxy, der den Namen aus der Adresszeile nicht oder ohne Port weiterreicht, ließ sich dort
    nichts sichern.
  - Als App in Home Assistant, nur OIDC und keine Adresse eingetragen: Statt gleich zum Anbieter geht es erst auf die
    Seite, die sagt, was fehlt.
  - Wer nach einem Umzug noch über die alte Adresse kommt, erfährt beim ersten Ändern, welche gilt.
  - Über http steht bei den Mitteilungen, dass sie https brauchen. Der Weg zum Home-Bildschirm hilft dann nicht.
  - Trennte man ein zweites Vink oder Styr, das Pleje nie angenommen hatte, endete auch die Verbindung zum ersten. Ganz
    behoben ist das erst, wenn auch die andere App neuer ist als Styr 0.3.0 oder Vink 0.6.1.
  - Trägt man ein anderes Styr oder Vink ein, gilt der Schlüssel des bisherigen nicht mehr.
  - Die Einstellungen fragen die andere App, ob sie Pleje noch kennt und erreicht. Bisher stand dort „verbunden“, auch
    wenn drüben jemand getrennt hatte oder Pleje umgezogen war. Nach einem Umzug meldet sich Pleje dort selbst neu an.
    Vink antwortet darauf erst nach 0.6.1.
  - Bestätigt die andere App das Trennen nicht, etwa weil sie aus ist, sagt Pleje, dass man dort auch trennen muss.
  - Vermittelt Home Assistant und klappt es nicht, bleibt der eigene Schlüssel, und Home Assistant nennt den Grund.
  - Styr nur über `STYR_URL` verbunden: Home Assistant konnte dasselbe Styr nicht unter einer anderen Adresse verbinden.
  - Mit `PLEJE_PORT=127.0.0.1:3100` und ohne `ORIGIN` startete Pleje nicht, die Adresse war ungültig. Mit der neuen
    Compose-Datei gilt `http://localhost:3100`.
  - Eine bloße E-Mail-Adresse in `VAPID_SUBJECT` verhinderte alle Mitteilungen. Jetzt genügt sie, und taugt der Wert gar
    nicht, nimmt Pleje einen eigenen.
  - Die Sicherung im Tailscale-Beispiel nimmt die `docker-compose.override.yml` mit.
- 2026-12-29: **Aus Home Assistant kommen jetzt auch die Geräte.** Bisher ließ sich Home Assistant verbinden, und dann
  stand nichts da: Geräte musste man von Hand anlegen, und Batterien gab es nur mit der Integration Battery Notes.
  - **Geräte übernehmen:** Nach dem Verbinden schlägt Pleje vor, woran ab und zu etwas zu tun ist, mit Raum und Aufgaben. Ein Tipp nimmt
    eins heraus, ein Knopf legt den Rest an. Nennt ein Gerät selbst, wie es steht („Hauptbürste noch 187 Stunden“, „Salz fast
    leer“), kommt die Aufgabe danach dran, sonst nach üblichen Abständen. „Rückgängig“ nimmt alles wieder weg. Später geht es
    unter **Geräte › Aus Home Assistant übernehmen**.
  - **Batterien ohne Battery Notes:** Pleje liest, was die Geräte selbst melden, auch wenn sie nur „leer“ und „gut“
    kennen. Was sich auflädt, bleibt weg, der Rest lässt sich ausblenden. Battery Notes geht weiter vor. Wer es schon hatte, sieht
    dieselben Batterien wie bisher und kann die übrigen im Blatt der Verbindung dazunehmen.
  - **Leer und dann verstummt:** Schwieg ein Gerät aus Battery Notes, nachdem es „leer“ gemeldet hatte, stand es eine Stunde
    doppelt da und danach ohne Stand, und die Zelle fehlte unter „Besorgen“. Jetzt bleibt es leer, bis jemand wechselt.
  - Neue Vorlagen: Dampfgarer, Luftreiniger, Luftbefeuchter, Entfeuchter, USV, Katzentoilette und Trinkbrunnen. Saugroboter
    haben ein eigenes Symbol, auch der aus der Vorlage, solange er noch so heißt.
  - Restzeiten in Sekunden oder Minuten stehen als Stunden da, und ein Datum aus Home Assistant zählt als Tage bis dahin.
  - Fährt Home Assistant gerade hoch, steht das auch da, statt „antwortet nicht“.
- 2026-12-29: **Rückweg beim Verbinden prüfen.** Pleje zeigt die gegenseitige Verbindung erst an, wenn Styr oder Vink sie ausdrücklich bestätigt. Fehlt die Bestätigung, steht dort „einseitig“. Bei unveränderter Serveradresse kannst du die Verbindung ohne erneute Schlüsseleingabe reparieren. Beim Anlegen von Schlüsseln unterscheidet Pleje zwischen direkter und interner Adresse. Die [Anleitung](verbindungen.md) erklärt den Mischbetrieb mit Home-Assistant-Apps.
- 2026-12-28: **Der Titel steht auf der Höhe des Profilbilds.** „Fällig“, „Geräte“, „Batterien“ und „Material“
  standen bisher eine Zeile tiefer, jetzt passt mehr auf den Schirm. Auf iPad und Mac steht der Titel neben „Pleje“ in
  der Seitenleiste auf einer Linie. Reicht der Platz bei sehr großer Schrift nicht, rückt er wieder darunter.
- 2026-12-28: **Symbole für Haustiere und Trinkbrunnen.** Bei einem Gerät stehen jetzt auch eine Katze und ein Napf mit
  Tropfen zur Wahl. Für alles rund ums Tier blieb bisher nur der Schraubenschlüssel.
- 2026-12-28: **0.4.0 · Installation mit Docker Compose.** Die Standarddatei sichert nachts die Datenbank
  und die Schlüssel. Einstellungen stehen in `.env`. Apps auf demselben Rechner finden sich
  auch über ihre Standardports. Die Dateien fürs Anklopfen kommen aus Pleje.
- 2026-12-28: **„Keine im Vorrat“ steht nur noch da, wenn Styr das sagt.** Antwortete Styr nach einem
  Batteriewechsel gerade nicht, hieß es trotzdem „Laut Styr ist keine CR2032 im Vorrat“. Jetzt steht da, dass
  Styr nicht antwortet und nichts abgebucht ist. Kam nur auf das Abbuchen keine Antwort, bittet Pleje, dort
  nachzusehen.
- 2026-12-28: **Dunkles Symbol für den Home-Bildschirm.** Wer das Symbol auch im hellen Stil dunkel haben möchte,
  öffnet in Safari `/dunkel/farbe.html` und fügt das Zeichen in der App-Farbe hinzu.
  Das bisherige Symbol bleibt unverändert.
- 2026-12-28: **Beim Anklopfen nachgebessert.**
  - Klopfte eine App, während Pleje offen war, und man tippte auf die Mitteilung davon, ging die Frage zu, statt
    stehen zu bleiben.
  - Kam auf „Erlauben“ keine Antwort an, obwohl es geklappt hat, blieb das unklar. Jetzt fragt Pleje nach und sagt es.
  - „Fertig“ wartet nicht mehr auf die Seite dahinter.
  - Der Einmalschlüssel gilt nur noch bei der App, bei der es klopft, und nur, bis sie verbunden ist. Vorher ließ
    sich damit auch bei einer anderen klingeln und danach noch einmal.
- 2026-12-27: **Mit Maus und Tastatur durchgegangen.**
  - „Später“ in Safari: Wer ein Datum tippte und dann doch „Abbrechen“ oder Escape drückte, verschob die Aufgabe
    trotzdem. In Chrome kam man mit den Pfeiltasten nicht ins nächste Jahr. Beides geht jetzt.
  - Stand ein Blatt offen und kam eine Mitteilung dazwischen, führte der Tipp darauf zum anderen Gerät, das Blatt
    aber blieb, und „Sichern“ schrieb ins falsche. Jetzt geht es vorher zu und fragt, wenn etwas getippt ist.
  - Ein Doppelklick gilt dem, was der erste Klick traf, und nicht dem, was danach an derselben Stelle liegt. Eine
    gehaltene Taste drückt einmal. In „Heute noch offen“ hakte Enter sonst im Takt ab und wieder zurück.
  - Escape bricht das Ziehen einer Zeile ab. Bisher war sie nach dem Loslassen trotzdem erledigt.
  - Unter „Erledigt“ warf „Aufgabe bearbeiten“ eine getippte Notiz ohne Nachfrage weg. Nach dem Sichern der Anleitung
    fragte Escape dafür, obwohl nichts mehr offen war.
  - Kommt „Rückgängig“, während ein Blatt offen ist, lässt es sich auch dort drücken. Geht das Blatt erst danach auf,
    wartet der Hinweis darunter.
  - Bei langsamer Leitung reißt „Neues Gerät“ niemanden mehr von der Seite weg, auf der er inzwischen ist.
  - Hängt die Leitung beim Anmelden, sagt Pleje das nach 15 Sekunden. Bisher stand der Knopf über eine Minute grau da.
  - `/` springt auch auf einer deutschen Tastatur in die Suche, und nach dem Kreuz im Suchfeld schreibt man gleich weiter.
  - Fällt eine Datei ins Fenster, öffnet der Browser sie nicht mehr anstelle von Pleje. Gedruckt wird nur der Inhalt,
    ohne Seitenleiste.
- 2026-12-27: **Anklopfen statt Schlüssel kopieren.** Unterscheiden sich die Adressen nur im Namen, findet
  Pleje Styr und Vink selbst. „Verbinden“ antippen, in der anderen App die Zahl vergleichen und erlauben,
  fertig. Umgekehrt klopfen Styr und Vink auch bei Pleje an ([Verbinden](verbindungen.md)). Beide brauchen
  dafür ihre nächste Fassung, bei älteren steht wenigstens die Adresse schon da.
- 2026-12-27: **Nach einer Änderung steht da, was gilt.**
  - Wer zwei Aufgaben kurz nacheinander abhakte, sah die erste noch einmal aufblitzen. Und ging ein Blatt
    zu, während Pleje nachlud, blieb dahinter der alte Stand stehen, etwa die Zahl an „Fällig“.
  - Wer nach dem Abhaken kurz in eine andere App wechselte, sah die Zeile danach noch einmal dastehen.
  - Riss das Netz gleich nach dem Abhaken oder Auffüllen kurz ab, blieb der alte Bestand stehen, etwa „noch
    8 da“ statt 13. Jetzt lädt Pleje nach, sobald es wieder geht.
  - Wer in der Anleitung die Fotoauswahl abbrach, verlor das ganze Blatt. Jetzt bleibt es offen.
  - Lud ein Foto noch hoch, während es eine neue Fassung von Pleje gab, ging es beim Weitertippen still verloren.
  - Riss am iPad oder Mac in den Einstellungen die Verbindung gleich nach dem Anlegen eines Schlüssels ab,
    lud die Seite neu, und er war weg, obwohl er nur dieses eine Mal zu sehen ist. Jetzt bleibt sie stehen.
  - Ging die Antwort auf „Person einladen“ oder „Anlegen“ verloren, stand die Einladung oder der Schlüssel
    nicht in der Liste, und der zweite Tipp legte noch einen an. Jetzt lädt die Liste erst neu.
  - Kam „Sichern“ durch, während Pleje noch fragte, ob die Änderungen verworfen werden sollen, blieb die
    Frage allein stehen. Jetzt geht sie mit dem Blatt zu.
  - Herunterziehen und gleich weitertippen meldet nicht mehr „Keine Verbindung zu Pleje“.
  - Lange Listen gehen etwas schneller auf.
- 2026-12-26: **0.3.0.** Alles seit 0.2.1 als Fassung, als Abbild und als App für Home Assistant:
  Aussehen und Bedienung wie bei einer App von iOS 27, Aufgaben nach einem Kalender, VoiceOver, Pleje
  ohne Netz und der ganze Verlauf. Einzustellen ist nichts, und eine Migration gibt es nicht. Zurück
  auf 0.2.1 geht, nur haben Aufgaben nach einem Kalender dort „kein Wert“ und lassen sich nicht ändern.
- 2026-12-26: **Nach einem Kalender: Keine Abholung fällt still aus.**
  - Hakte jemand ab, was auf einem anderen Gerät schon abgehakt war, galt das für die nächste Abholung,
    und an die erinnerte dann niemand. Jetzt gilt ein Haken für den Termin, der dastand, und aus Home
    Assistant für den, der gerade dran ist.
  - Pleje merkt sich die Termine auch über einen Neustart. Schweigt Home Assistant um 19 Uhr, kommt die
    Abendmitteilung trotzdem. Gibt es den Kalender dort nicht mehr, steht das samstags in der Mitteilung.
  - Mit „gestern“ nachgetragen, gilt es für die Abholung danach, wenn sie noch offen ist. „Später“ geht nur
    bis zum Termin.
  - Am Morgen der Abholung steht sie noch im Morgen-Überblick. Bei langem Vorlauf kommt die
    Abendmitteilung am ersten und am letzten Abend, nicht jeden Tag.
  - Hängt Home Assistant, dauert das Abhaken keine halbe Minute mehr.
  - Programme können beim Abhaken den `termin` nennen ([Schnittstelle](api.md)).
- 2026-12-26: Für Mitteilungen lässt sich nur noch ein Push-Dienst im Netz eintragen, keine Adresse im Haus.
- 2026-12-26: Der eigene Kalender von Pleje steht nicht zur Wahl, wenn eine Aufgabe nach einem Kalender
  gehen soll. Sie stünde selbst darin und rückte alle halbe Stunde einen Tag vor.
- 2026-12-26: Über dem Verlauf bleibt die Summe des alten Jahres bis Ende Januar stehen, unter der des
  neuen. Bisher verschwand sie mit dem ersten Eintrag im Januar.
- 2026-12-26: **Aufgaben nach einem Kalender.** „Müll rausbringen“ ist am Tag vor der Abholung dran, und
  welche Tonne es ist, steht darunter. Die Termine kommen aus einem Kalender in Home Assistant. Verschiebt
  sich einer, verschiebt sich die Aufgabe mit. Ist er vorbei, wartet sie auf den nächsten, statt überfällig
  zu werden. Geräte können jetzt auch „Müll“ sein.
- 2026-12-25: **Der Verlauf reicht bis zum ersten Eintrag zurück.** Bisher hörte er nach 500 Einträgen
  auf, beim Gerät nach 50, ohne es zu sagen. Und die Summen darüber zählten nur, was dastand. Jetzt
  kommen ältere Monate beim Rollen nach, und gezählt wird alles. Der Kalender für Home Assistant
  kennt auch Monate, die lange her sind.
- 2026-12-25: Beim Einspielen einer neuen Fassung ist Pleje nur noch kurz weg. War eine Seite offen,
  wartete der Server bisher auf seine eigene Datenbank, bis Docker ihn nach zehn Sekunden abbrach.
- 2026-12-25: Im Verlauf eines Geräts steht das Datum auf derselben Höhe wie die Aufgabe, auch wenn
  darunter nichts weiter steht.
- 2026-12-25: Ein zweiter Tipp auf „Rückgängig“ öffnet nicht mehr, was darunter liegt.
- 2026-12-25: Am iPad ist die Zahl am ausgewählten Bereich wieder zu lesen, sie stand grau auf der
  Farbe. Unter kleinen Blättern ist kein leerer Streifen mehr, und in der schmalen Leiste steht der
  Vorname statt eines abgeschnittenen Namens.
- 2026-12-25: **VoiceOver ist auch in einem offenen Blatt zu hören.** Was Pleje dort ansagte,
  etwa „Foto gelöscht.“, ging bisher verloren. „Wirklich?“ liest beim zweiten Tipp nicht mehr
  den alten Knopf vor, sondern sagt, was geschehen ist.
- 2026-12-25: **Der Jahreswechsel ist durchgespielt.**
  - Am 1. Januar steht über dem Verlauf weiter das alte Jahr, bis im neuen etwas erledigt ist,
    statt „2027: 0 Einträge“.
  - Wer „Dezember 2026“ im Jahresplan über Mitternacht offen lässt, landet danach im Jahresplan
    und nicht auf einer Fehlerseite.
  - „Gestern“ stimmt auch am Tag nach der Zeitumstellung.
- 2026-12-25: **Blätter und Seitenwechsel laufen ruhig.** Nachgesehen Bild für Bild in Safaris Motor.
  - Ein Blatt kam manchmal leer herein und füllte sich erst, als es stand. Und es sprang los, statt
    anzulaufen.
  - Bei jedem Seitenwechsel wurde der Text dicht über der Leiste kurz scharf und dann wieder weich.
  - Wer aus den Einstellungen auf eine Seite ging und zurück, sah zwei Bewegungen übereinander.
  - Unter „Material“ rückt weich in die andere Liste, was angekommen ist.
  - Am iPad fehlte der Seitenleiste auf dem Rückweg zu einer gerollten Liste oben ein Stück.
  - War das Netz nur eine Sekunde weg, blieb in Chrome und auf Android ein Tipp manchmal bis zu
    zwanzig Sekunden ohne Wirkung. Safari und das iPhone waren nicht betroffen.
- 2026-12-25: **Pleje sieht aus und bewegt sich wie eine App von iOS 27.**
  - Karten sind runder, einzeilige Zeilen überall gleich hoch, Trennlinien enden vor dem Rand.
    Überschriften stehen in normaler Schrift über dem Text statt in Großbuchstaben. Schalter
    und Umschalter haben die neue, längliche Form und gleiten. Das Jahr ist eine Karte.
  - Die angetippte Zeile bleibt grau, bis die Seite da ist, und blendet beim Zurückkommen aus.
    Dauert ein Wechsel länger als 0,8 Sekunden, dreht sich oben ein Kringel. „‹ …“ und die
    Knöpfe oben stehen still, nur der Inhalt schiebt.
  - Jeder Bereich merkt sich zehn Minuten lang, wo man war. Noch ein Tipp auf ihn führt an
    seinen Anfang.
  - Wer ein Blatt mit Getipptem schließt, wird gefragt: „Änderungen verwerfen“ oder „Weiter
    bearbeiten“. „Sichern“ ist grau, solange es nichts zu sichern gibt. Neue Geräte, Aufgaben
    und neues Material öffnen gleich mit Tastatur.
- 2026-12-25: **Dieselbe Sache heißt überall gleich, und Zeilen brechen besser um.**
  - Die beiden Mitteilungen sagen, was kommt: „Woche im Voraus“ (samstags, 9 Uhr) und „Heute
    noch offen“ (abends, 19 Uhr). Aufgaben, die an einem Wert aus Home Assistant hängen,
    kommen „nach Nutzung“ dran.
  - „Löschen“ heißt, dass es danach weg ist (Gerät, Aufgabe, Material, Foto), „entfernen“,
    dass es nur aus einer Liste geht. „Fertig“ steht im Kopf eines Blatts rechts.
  - Was kopiert ist, steht unten als Hinweis, etwa „Link kopiert“. Ging es nicht, steht das
    jetzt auch da. Im Dunkeln hebt er sich von einem offenen Blatt ab.
  - Zahl und Einheit bleiben in einer Zeile, und kein Absatz endet mit einem einzelnen Wort.
  - Das Blatt „Home Assistant“ fragt nicht mehr nach ungesicherten Änderungen, wenn dort nur
    etwas umgestellt wurde, das sofort gilt.
  - An der [Schnittstelle](api.md) ändert sich nichts.
- 2026-12-25: **Ohne Netz bleibt Pleje stehen.** Tippte man im Keller auf einen anderen
  Bereich, wich bisher die ganze App einer leeren Seite „Keine Verbindung“, ohne Leiste und
  ohne Weg zurück.
  - Jetzt steht da, was dort zuletzt stand, mit der Uhrzeit dazu. Auch „‹ …“ führt ohne Netz
    zur Liste zurück. War man in dem Bereich noch nicht oder hat sich seitdem etwas geändert,
    bleibt Pleje, wo es ist, und sagt warum.
  - Eben aufgewacht ist das Netz oft ein, zwei Sekunden später da. So lange versucht es
    Pleje, und der Tipp gilt.
  - Auch was man beim Start antippt, bevor die App ganz da ist, geht nicht mehr verloren.
- 2026-12-25: **Pleje lässt sich mit VoiceOver flüssig bedienen.** Zu sehen ist kein Unterschied.
  - Wer etwas abhakt, hört, was daraus wurde, und steht danach auf der nächsten Zeile. Bisher
    begann VoiceOver wieder oben auf der Seite. Nach „Rückgängig“ steht man wieder auf der
    Aufgabe.
  - Jede Seite beginnt mit ihrem Titel, nicht mit der Leiste unten. Eine Batterie, ein Feld
    oder „Überfällig, 3 Aufgaben“ ist ein Satz statt zwei bis vier Stücken.
  - „Wirklich entfernen?“ und ein neuer Schlüssel waren nicht zu hören, manche Hinweise doppelt.
  - Neu laden geht auch ohne Ziehen: Am Ende der Seite findet VoiceOver „Aktualisieren“.
  - Mit Tastatur beginnt Tab beim Inhalt, danach kommt die Leiste. Was dabei ins Bild rückt,
    liegt nicht mehr halb unter ihr.
- 2026-12-25: **Bedient sich am iPhone wie eine App von iOS.** Am Aussehen ändert sich nichts.
  - **Blätter** folgen dem Finger, auch aus ihrem Inhalt heraus, federn und lassen sich
    mitten in der Bewegung wieder greifen. Ein kurzer Schnipp schließt. Wischzeilen und das
    Herunterziehen ebenso.
  - **Zurückwischen** bei offenem Blatt schließt nur das Blatt. Bisher war die Seite
    darunter mit weg, samt allem, was schon getippt war.
  - **Seitenwechsel:** Die Leiste unten bleibt stehen. Ein Tipp auf „‹ …“ gilt auch mitten in
    der Bewegung und führt nach einem Abstecher in einen anderen Bereich wieder zur Liste,
    an dieselbe Stelle. Wer sehr schnell zurückging, sah manchmal die falsche Seite, und ein
    Tipp gleich nach dem Öffnen führte in Safari wieder auf dieselbe.
  - **Tastatur:** Ein Feld in der unteren Hälfte eines Blatts verschwindet nicht mehr
    dahinter. Die Eingabetaste führt am iPhone und iPad ins nächste Feld und sichert erst im
    letzten. Vorher schickte sie das ganze Blatt ab.
  - **Abhaken** ist wieder zu spüren, seit iOS 26.5 war es stumm. Die Zeile zeigt sofort,
    dass etwas läuft, und kommt zehn Sekunden lang keine Antwort, sagt Pleje es.
  - **Das Profilbild** steht wieder über den Einstellungen und schließt sie. Es war hinter
    dem Blatt verschwunden, und zum Schließen war nichts mehr da.
  - Bei großer Schrift, quer und mit „Kontrast erhöhen“ ist wieder alles zu lesen und zu
    treffen.
- 2026-12-25: **Was man eintippt, geht nicht mehr verloren.**
  - Wacht Pleje ohne Netz auf, bleibt die Seite stehen, mit allem, was in einem Blatt schon
    getippt war. Bisher stand nach ein paar Sekunden nur noch eine Fehlerseite da.
  - Wer unter „Material“ eine Menge eintrug und „Sichern“ tippte, dem fehlte sie ohne ein
    Wort. Jetzt fragt Pleje, ob aufgefüllt oder bestellt wurde.
  - Lehnt Pleje etwas ab, rückt die Meldung ins Bild. In langen Blättern stand sie oft weit
    oben, und „Sichern“ wirkte tot.
  - „Später › Bis“ galt schon mit dem ersten angetippten Tag, jetzt erst, wenn der Kalender
    zugeht. Lange Notizen wurden still gekürzt. Kosten gehen auch als „1.234,50 €“, Handbuch
    und Link auch ohne `https://`.
- 2026-12-25: **Eine offene App bleibt auf dem Stand.** Nach einem Update holt sie sich die
  neue Fassung beim nächsten Tipp selbst, bisher erst, wenn jemand sie wegwischte. Und bleibt
  sie über Nacht offen, heißt am Morgen nicht mehr „heute“, was gestern war.
- 2026-12-24: **Die Leiste unten sitzt am iPhone fest in der Mitte.** In einer
  Schwester-App mit derselben Leiste lag einmal ihre linke Hälfte neben dem Schirm:
  Safari hatte die Verschiebung, mit der sie zentriert war, doppelt gerechnet. Jetzt
  kommt sie ohne aus. Zu sehen ist sonst kein Unterschied.
- 2026-12-24: **Ein Tipp auf die Mitteilung führt am iPhone und iPad ans Ziel**, auch wenn
  Pleje schon läuft. Bisher kam es dann nur nach vorn und zeigte, was zuletzt offen war
  ([WebKit 268797](https://bugs.webkit.org/show_bug.cgi?id=268797)). Jetzt nennt die
  Mitteilung ihr Ziel, und iOS öffnet es selbst, ab iOS 18.4. Lag Pleje stundenlang im
  Hintergrund, lässt iOS das Ziel manchmal trotzdem fallen. Dann steht unten „Zuletzt
  gemeldet: …“ mit „Ansehen“. Am iPhone gilt es, sobald Pleje einmal ganz geschlossen und
  neu geöffnet wurde.
- 2026-12-24: **Links in andere Apps öffnen Safari.** Wer Pleje vom Home-Bildschirm
  öffnet und nach Vink, Styr, Home Assistant oder Paperless wechselt, landete dort in
  einem Fenster innerhalb von Pleje und war nicht angemeldet. Jetzt übernimmt Safari, ab
  iOS 17 und bei Adressen mit `https`. Im Browser ändert sich nichts.
- 2026-12-24: **0.2.1.** Alles seit 0.2.0 als Fassung, als Abbild und als App für Home
  Assistant: Mitteilungen gehen auch auf neuen Geräten, dazu die Abendmitteilung,
  Material, das mit jedem Lauf weniger wird, „Erinnern ab“, feste Wochentage,
  `/metrics` und die beiden Durchgänge gegen Fehler. Einzustellen ist nichts, die
  Migrationen 0018 bis 0022 laufen beim ersten Start. Sie ergänzen nur Spalten.
- 2026-12-24: **Zweite Runde gegen Fehler**, mit rund 1.900 zufälligen Abläufen über
  Monate hinweg (`tests/zustand.test.ts`):
  - **Batterien:** Zwischen 0 und 1 Uhr galt eine leere weiter als voll, weil ein Tag in
    Weltzeit mit einem in Berlin verglichen wurde. Hielt Home Assistant einen Messfehler
    für einen Wechsel, wurde der echte danach verschluckt. Wer abends wechselt, dessen
    Batterie gilt nicht mehr nach drei Tagen wieder als leer. Ein zurückgenommener Wechsel
    zählt nicht mehr, auch wenn sein Datum in Battery Notes steht, und wer zurücknimmt und
    neu wischt, bucht die Zellen wieder ab.
  - **Zähler:** Wieder Fälliges verschwand, sobald die Maschine aus war. Zähler mit
    kleinem Bereich (14 Läufe, 30 Tage) werden wieder erkannt. Eine kurze 0 beim Abhaken
    oder am Tag des Anlegens macht nichts mehr überfällig, und ein Zähler, der über Nacht
    auf 0 steht, leert keinen Vorrat.
  - **Vor dem Frost:** Der Kalender nannte Erledigtes doppelt, Aufgaben im Januar fielen
    aus. Zieht der Frost etwas vor, ist auch „Filter kaufen“ früher dran. Fällt die
    Vorhersage aus, gilt nach einem Tag allein der Monat.
  - **„Diesmal auslassen“** zweimal nacheinander wirkte nur einmal.
  - **Push:** Reißt die Verbindung zum Push-Dienst mitten in seiner Antwort ab, wartete
    Pleje für immer. Jetzt nach acht Sekunden nicht mehr, und bei einer kurzen Störung
    versucht es das gleich noch einmal.
  - **Abmelden** kam in Safari manchmal nicht an, die Mitteilungen waren trotzdem schon
    aus. Jetzt endet beides zusammen oder gar nicht.
- 2026-12-24: **Ein Durchgang nur gegen Fehler**, am Server und in der Oberfläche:
  - **Mitteilungen auf neuen Geräten** ließen sich seit 0.2.0 nicht einschalten: Der
    Browser lehnte den Service Worker ab. Der Schalter steht jetzt nur auf „an“, wenn
    Pleje das Gerät wirklich kennt, und wer sich abmeldet, bekommt dort keine mehr.
  - **Batterien** galten nach einem von Hand eingetragenen Wechsel für immer als voll.
    Jetzt höchstens zwei Wochen lang, und nur, bis sich die neue meldet. Ein Wechsel, den
    abends jemand einträgt und morgens Home Assistant erkennt, ist einer. Migration 0022.
  - **Ein vertipptes Jahr** („20.12.26“ wird in manchem Browser zum Jahr 26) legte jede
    Seite lahm, und eine Abfrage des Kalenders bis 9999 hielt den Server an.
  - **Zweimal getippt** ist einmal erledigt, und der zweite Tipp trifft nicht mehr die
    nächste Aufgabe, die unter den Finger rückt. Erkennt Home Assistant das Entkalken und
    hakt es danach jemand ab, zählt das auch nur einmal.
  - **Eine abgebrochene Wischgeste** (Zurück-Geste, Anruf) oder ein zweiter Finger daneben
    erledigte die Aufgabe trotzdem.
  - **Rückgängig ohne Netz:** Der Knopf bleibt stehen, statt samt Seite zu verschwinden.
    Kommt die App aus dem Hintergrund, wartet sie, bis das Netz da ist. Getipptes und
    offene Blätter bleiben dabei stehen.
  - **Aufgaben mit mehreren Monaten** ließen einen aus: Wer die Klingen für „April, Juni
    und August“ erst nach dem 17. April wechselte, sah den Juni nie. Ein Erledigen zählt
    jetzt für den Monat, in dem es geschah, dazwischen für den näheren.
  - **Jahresplan und Kalender** sagen dasselbe wie „Fällig“: Nach „Filter kaufen“ fehlten
    alle weiteren Käufe, vor dem Frost Vorgezogenes stand doppelt.
  - **Zähler, die kurz auf 0 stehen** oder einen Lauf zurückfallen, tragen nichts mehr ein,
    leeren keinen Vorrat und beenden keinen Alarm. An einem entfernten Gerät zählt nichts
    mehr weiter.
  - **„Später“** gilt weiter, wenn jemand nur Titel oder Notiz ändert, und endet, wenn Home
    Assistant das Erledigen erkennt. „Diesmal auslassen“ und „Auslassen“ zählen einmal.
  - **Wochen- und Abendmitteilung** fielen aus oder ließen die leeren Batterien weg, wenn
    die Datenbank oder Home Assistant in diesem Moment nicht antwortete.
  - **Vink:** Ein Alarm endet nicht mehr beim Neustart und bleibt nicht mehr stehen, wenn
    Vink beim Ausschalten weg war oder Pleje einen neuen Schlüssel bekam.
  - **Bestellt, aufgefüllt, rückgängig:** Aus „nicht gezählt“ wird dabei kein „keins da“
    mehr, und „Bestellt“ doppelt getippt zählt keine Packung dazu, die nie kam.
  - Zwei Räume gleichen Namens oder ein Gerät mit zwei Batterien brachen die Seite ab.
    Lange Namen brechen um, statt den Schalter daneben aus dem Bild zu schieben.
  - Konten: Als App in Home Assistant entsteht das erste Konto nur dort, nicht über den
    offenen Port. Wer von außen Passwörter rät, sperrt niemanden mehr am Ändern seines
    eigenen. Kopfzeilen gegen fremdes Einrahmen. Mitteilungen gehen nur an Push-Dienste
    über https. Namen mit Umlauten aus Home Assistant stimmen.
- 2026-12-23: **Abendmitteilung.** Ist um 19 Uhr noch etwas Tägliches oder Wöchentliches
  offen, meldet sich Pleje. Ein Tipp öffnet es, ein zweiter hakt es ab
  ([architektur.md](architektur.md#mitteilungen)). Wer laut Home Assistant unterwegs ist,
  bekommt sie beim Heimkommen, längstens bis 22 Uhr. In den Einstellungen gibt es dafür
  einen eigenen Schalter. **Wer die Wochenmitteilung schon anhat, bekommt auch diese**,
  bis er sie ausschaltet. Beide kommen jetzt zur vollen Stunde statt bis zu fünf Minuten
  später. Migration 0021.
- 2026-12-23: **Tägliches im Verlauf gebündelt.** Was täglich abgehakt wird, steht je
  Monat in einer Zeile, etwa „23-mal“. Einzeln wären es 365 Zeilen im Jahr, und beim
  Gerät, das die letzten 50 zeigt, stünde nach sieben Wochen nichts anderes mehr. Mit
  Notiz oder Kosten bleibt es eine eigene Zeile. Die Schnittstelle liefert weiter jedes
  einzelne Mal.
- 2026-12-23: **Wochentag für Wöchentliches, und abends, was noch offen ist.**
  Aufgaben mit einem Abstand in Wochen können jetzt an einem festen Tag dran sein,
  etwa samstags. Bisher rechnete jede Verspätung weiter, und der Termin wanderte
  durch die Woche. Tägliches wird nicht mehr überfällig, am nächsten Tag steht
  wieder „heute“ da; nur als wichtig Markiertes wird es weiterhin, sonst käme sein
  Alarm nie. Für Mitteilungen über Home Assistant liefert `/ha/ueberblick` dazu
  Wöchentliches an seinem Tag und neu unter `abend`, was noch niemand abgehakt hat
  ([monitoring.md](monitoring.md)). Migration 0020.
- 2026-12-23: **Tägliches und Wöchentliches zählt erst am Tag selbst.** Solche
  Aufgaben standen immer unter „Diese Woche“, auch gleich nach dem Erledigen, und die
  Zahl am Tab ging nie auf null. Bei einem Abstand bis zu sieben Tagen stehen sie jetzt
  bis zum Tag selbst unter „Demnächst“, auch für Home Assistant und Styr. In der
  Wochenmitteilung stehen sie nur, wenn sie überfällig sind. Ist nichts fällig, aber
  in den nächsten sieben Tagen etwas dran, sagt „Alles gepflegt“ jetzt „Heute ist
  nichts dran“.
- 2026-12-23: **„Fällig“ springt nicht mehr.** Erledigt man eine Aufgabe, rückten nur
  die Zeilen derselben Gruppe weich nach, die Gruppen darunter sprangen. Auch bei
  „Rückgängig“ gleitet jetzt alles. Dafür fiel `animate:flip` weg wie bei den Batterien.
- 2026-12-23: **Batterien gleiten in ihre neue Gruppe.** Nach „Gewechselt“ und nach
  „Rückgängig“ sprang die Zeile bisher, jetzt sieht man, wohin sie geht. Ohne
  `animate:flip`: Damit sprang die Gruppe darunter.
- 2026-12-22: **Kaffee und Waschmittel mitzählen.** Material hat jetzt eine Einheit,
  etwa „Tassen“ oder „Waschladungen“, und ein Gerät, bei dem es steht. Bisher stand
  es nur dort, wenn eine Aufgabe des Geräts am selben Zähler hing. Wer einen Zähler
  wählt, bekommt das Gerät vorgeschlagen. Im Tab „Material“ steht hinter dem Bestand
  das Gerät statt „eins je Lauf“. Migration 0019 trägt bei vorhandenem Material das
  Gerät ein, bei dem es schon stand. Neu in der Schnittstelle: `einheit` und
  `geraet`.
- 2026-12-22: **„Erinnern ab“ für jedes Material.** Bisher ging das nur bei dem, was
  je Lauf weniger wird. Jetzt auch bei Tabs, die beim Entkalken oder Reinigen der
  Kaffeemaschine abgehen, und bei allem, was man selbst zählt. Das Feld steht beim
  Bestand. Was es hat, kommt auch per Knopf auf die Einkaufsliste in Styr. Ohne
  bleibt es wie bisher: Filter stehen unter „Bestellen“, wenn eine Aufgabe sie
  braucht. Wer ein Material von „mit jedem Lauf“ wieder auf „trage ich selbst ein“
  stellt, behält die Erinnerung.
- 2026-12-22: **Material auch beim Gerät.** Unter der Pflege steht jetzt, was dafür
  da ist: Filter bei der Lüftung, Spülmaschinentabs bei der Spülmaschine, mit
  denselben Knöpfen wie im Tab „Material“. Zuordnen muss man nichts
  ([architektur.md](architektur.md#material)). Dabei behoben: Hing eine Kauf-Aufgabe
  an einem anderen Gerät als die Aufgabe, für die sie einkauft, nannte die
  Geräteseite sie fällig, obwohl das Material schon da war.
- 2026-12-22: **Spülmaschinentabs auf die Einkaufsliste.** Was je Lauf weniger wird,
  kommt wie Batterien per Knopf auf die Liste in Styr, mit Rückgängig und nie
  doppelt. Solange es dort offen steht, ruht die Erinnerung. Sie heißt jetzt „Geht
  zur Neige“ statt „Nachkaufen“: Sie kommt auch, wenn schon gekauft, aber noch nicht
  aufgefüllt ist.
- 2026-12-22: **Spülmaschinentabs mitzählen.** Material kann jetzt mit jedem Lauf
  eines Geräts weniger werden: Bestand eingeben, den Zähler aus Home Assistant
  wählen, fertig ([architektur.md](architektur.md#material)). Sind nur noch so viele
  da wie bei „Erinnern ab“, steht es unter „Bestellen“, in der Wochenmitteilung und
  in der Zeile für die Morgenmeldung. „Bestand auffüllen“ rechnet eine neue Packung
  dazu, auch bei allem anderen Material. Dabei behoben:
  - „Sichern“ traf auf der Seite „Material“ manchmal das falsche Blatt: Es sicherte
    das zuletzt oben geöffnete statt des sichtbaren.
  - Nach „Wie viel hast du bestellt?“ ging der Knopf nicht mehr, auch mit richtiger
    Menge.
  - In den Blättern fehlte die Linie über Knöpfen in einer Karte.
- 2026-12-22: **`/metrics` für Prometheus.** Dieselben Zahlen, die Pleje an
  `METRIK_URL` schickt, holt sich Prometheus jetzt auch selbst ab, mit einem
  Schlüssel, der nur lesen darf ([monitoring.md](monitoring.md)). Pleje rechnet
  dafür höchstens einmal je Minute, egal wie oft gefragt wird. Auf beiden Wegen
  steht jetzt dabei, was jede Zahl bedeutet.
- 2026-12-22: **Trennen, während sich eine App anmeldet.** Am Ende kennen sich
  beide oder keiner. Vorher hielt sich in seltenen Fällen eine Seite noch für
  verbunden, oder Pleje behielt einen Schlüssel für eine Verbindung, die es nicht
  mehr gab. Dazu:
  - Die andere App erfährt vom Trennen immer, auch wenn Pleje die Verbindung
    gerade neu prüft.
  - Alarme, die Pleje beim Trennen von Vink noch sammelt, kommen nicht hinterher.
  - Wird der Schlüssel widerrufen, über den Home Assistant vermittelt, stellt
    Pleje keinen neuen mehr aus, auch wenn das Anmelden schon läuft.
- 2026-12-22: **Zweimal unabhängig geprüft, alle Funde behoben.** Jeder mit Test:
  - Wer entfernt wird, kommt nicht über eigene Einladungen, Passwort-Links,
    Schlüssel oder eingerichtete Verbindungen zurück. Offene Ereignisströme
    enden sofort.
  - Von Sitzungen liegt nur noch der Hash in der Datenbank (angemeldet bleibt,
    wer es ist), und gescheiterte Abfragen stehen ohne ihre Werte im Log.
  - Die Bremse zählt Versuche vor dem Prüfen und gilt auch beim Ändern des
    Passworts.
  - Verbund: Schlüssel einer App ändern nur die eigene Verbindung, jeder endet mit
    seiner Herkunft, und Trennen erfahren immer beide. Melden sich beide Apps im
    selben Moment, bleibt keine mit einem toten Schlüssel zurück.
  - Schweigt ein Zähler, gilt sein letzter Wert. Erledigen in dieser Zeit zählt
    richtig, und Alarme in Vink bleiben stehen, bis wirklich etwas behoben ist.
    Verstummt eine knappe Batterie, bleibt sie leer.
  - Rückgängig hält: Erkanntes und Batteriewechsel kommen nicht wieder, „Später“
    gilt danach weiter.
- 2026-12-22: **0.2.0, erste Fassung für andere.** Pleje entstand für einen
  einzelnen Haushalt und ist jetzt so weit, dass jeder es betreiben kann:
  - Anmeldung mit lokalen Konten, OpenID Connect oder über Home Assistant, mit
    Einladungen und Links zum neuen Passwort.
  - Aufgaben nach Werten aus Home Assistant und vor anderen Aufgaben in der App
    anlegen, mit Suche nach dem passenden Wert. Vorlagen für 38 übliche Geräte.
  - Schnittstelle `/api/v1/` mit Schlüsseln und Ereignisstrom, dazu eine
    Integration und eine App für Home Assistant.
  - Verbund mit Styr und Vink: einmal verbinden, beide kennen sich.
  - Zählerstände und Läufe ohne eigene Zeitreihen-Datenbank.
  - Abbild und Compose-Datei, die ohne Vorbereitung starten.
  - Alle Seiten und Blätter hell und dunkel mit axe geprüft, ohne Befund.
