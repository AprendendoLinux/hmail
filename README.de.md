<p align="right">
  <a href="README.md"><img src="site/publico/img/br.svg" width="28" height="20" alt=""> Português</a>
  &nbsp;|&nbsp;
  <a href="README.en.md"><img src="site/publico/img/us.svg" width="28" height="20" alt=""> English</a>
  &nbsp;|&nbsp;
  <img src="site/publico/img/de.svg" width="28" height="20" alt=""> <b>Deutsch</b>
</p>

# Hmail

Ein neues Webmail, entworfen für mailcow. Es läuft in einem eigenen Container und spricht mit mailcow nur über Standardprotokolle (IMAP, SMTP, ManageSieve, CardDAV und CalDAV), ohne dort etwas zu ändern.

**Version 0.29.0.** Kostenlos und quelloffen, unter der [MIT](LICENSE)-Lizenz. Überblick, Handbuch und Installationsanleitung: <https://hmail.henrique.tec.br/de/>

> [!IMPORTANT]
> **Problem gefunden oder eine Idee?** Schreiben Sie in den Feedback-Bereich auf unserer Website: **<https://hmail.henrique.tec.br/de/feedback/>**
>
> Meldungen nehmen wir nur dort entgegen. Ein Konto ist nicht nötig: Name und E-Mail-Adresse genügen. Die Issues auf GitHub sind abgeschaltet, und das Projekt nimmt keine Pull Requests an.

**[Demo ausprobieren](https://hmail.henrique.tec.br/demo?l=de)**, ganz ohne Anmeldung: ein eigenes Postfach mit erfundenen Daten. Es läuft in Ihrem Browser, und nichts, was Sie schreiben, wird gesendet.

![Posteingang](site/publico/img/de/entrada.webp)

![Schreiben](site/publico/img/de/escrever.webp)

![Konversation mit Anhang](site/publico/img/de/conversa.webp)

![Dunkles Design](site/publico/img/de/tema-escuro.webp)

![Kalender](site/publico/img/de/agenda.webp)

![Aufgaben](site/publico/img/de/tarefas.webp)

![Notizen](site/publico/img/de/notas.webp)

![Sicherheit](site/publico/img/de/seguranca.webp)

![Verwaltung](site/publico/img/de/painel-servidor.webp)

Der Code, seine Kommentare, die Tests und das Log des Servers sind auf brasilianischem Portugiesisch. Die Oberfläche, die von Hmail gesendeten E-Mails und die Website gibt es auf Portugiesisch, Englisch und Deutsch.

## So funktioniert es

| Teil | Wo | Aufgabe |
|---|---|---|
| Server | `servidor/` (Go) | Anmeldung nach Domain, Synchronisierung, Aktionen, Versand, Kontakte und Bild-Proxy |
| Filter | mailcow (Sieve) | Die Regeln jeder Person, von mailcow selbst gespeichert und ausgeführt |
| Oberfläche | `interface/` (React + TypeScript) | Alles, was man sieht; sie ist in den Server eingebettet |
| Index | MySQL 8 oder MariaDB 10.11 | Kopfzeilen, Konversationen, Farben der Labels und Profile (Name, Foto, Signaturen, Sicherheits-E-Mail-Adresse), Zwei-Faktor-Authentifizierung und Passkeys, die Notizen, die geplanten Nachrichten und die Einstellungen der Verwaltung. Wird er gelöscht, entstehen die Nachrichten aus mailcow neu; der Rest ist verloren |

- **Label = IMAP-Ordner.** Eine Nachricht mit zwei Labels hat in zwei Ordnern eine Kopie; Hmail zeigt nur eine und hält Gelesen, Stern und Löschen in allen gleich. Sie erscheint auch in Outlook und auf dem Smartphone.
- **Beim Archivieren geht nichts verloren:** Die letzte Kopie wird nie gelöscht, sie kommt nach `Archive`. Bevor Hmail eine Kopie löscht, prüft es auf dem Server, dass eine andere existiert.
- **Echtzeit:** Dovecot meldet Änderungen in allen Ordnern (NOTIFY). Ein Durchlauf alle 20 Sekunden, solange jemand Hmail nutzt, fängt verpasste Meldungen auf und stellt hängende Verbindungen wieder her.
- **Hinweise auf neue Nachrichten:** Jede Person aktiviert Desktop-Benachrichtigung und Ton unter *Einstellungen > Allgemein*, in jedem Browser einzeln. Hmail muss in einem Tab geöffnet sein, und HTTPS ist nötig.
- **Konversationen oder einzelne Nachrichten:** Jede Person wählt unter *Einstellungen > Allgemein* oder in den Schnelleinstellungen.
- **Schnelleinstellungen (Zahnrad):** Dichte, Design, Art des Posteingangs (Standard, Wichtiges, Ungelesenes oder Markiertes zuerst, sortierter Eingang und mehrere Posteingänge), Lesebereich rechts oder unten und Konversationsansicht.
- **Wichtigkeit:** eine einfache Regel ohne künstliche Intelligenz. Wichtig ist, was von einer Person kommt, der man schon geschrieben hat, oder aus einer Konversation, an der man beteiligt ist, außer Newslettern und automatischen Hinweisen. Wer eine Nachricht als wichtig markiert oder die Markierung entfernt, legt das auch für die nächsten Nachrichten dieses Absenders fest. Das gibt es nur in Hmail, es erscheint nicht in Outlook.
- **Passwort:** Es liegt in der Sitzung verschlüsselt, mit einem Schlüssel, der vom Cookie des Browsers und von `HMAIL_SEGREDO` abhängt.
- **HTML-E-Mails gelten als feindlich:** Bereinigung (DOMPurify), ein Rahmen ohne Skripte und CSP. Externe Bilder werden nur mit Erlaubnis und immer über den Proxy von Hmail geladen.

## Sprache

Hmail öffnet sich in der Sprache des Browsers: brasilianisches Portugiesisch, Englisch oder Deutsch, und Englisch für alle mit einer anderen Sprache. Jede Person kann unter *Einstellungen > Allgemein* eine wählen, und die Auswahl gilt für das Konto. Die von Hmail gesendeten E-Mails (Codes, Links und Hinweise) verwenden dieselbe Sprache.

Die Texte der Oberfläche stehen im Code auf Portugiesisch, in `tr()`, die Übersetzungen in `interface/src/en.ts` und `interface/src/de.ts`. Wer einen Text hinzufügt, übersetzt ihn auch: `node teste/idiomas.mjs` zeigt, was fehlt.

Die deutsche Fassung hat noch niemand mit Deutsch als Muttersprache geprüft. Korrekturen sind willkommen.

## Verwaltung

Sie liegt unter `/admin`, an jeder Adresse von Hmail, mit eigenen Konten (getrennt von den Postfächern).

- **Erster Zugang:** Die Verwaltung fragt nach einem Code, der nur im Log des Containers steht. In Portainer: Container `hmail` > *Logs*. Er ändert sich bei jedem Neustart und gilt nicht mehr, sobald es den ersten Administrator gibt.
- **Was Sie einrichten:** Domains und die Webmail-Adresse jeder Domain, Mailserver (IMAP, SMTP, Filter und Kontakte), mailcow-API, den Absender der E-Mails zur Wiederherstellung und weitere Administratoren. Jeder Punkt lässt sich vor dem Speichern testen, und was Sie speichern, gilt sofort, ohne Neustart.
- **Konten:** zeigt, wer Hmail nutzt und wer die Zwei-Faktor-Authentifizierung aktiviert hat, meldet ein Konto von allen Geräten ab und entfernt mit *Schutz deaktivieren* die Zwei-Faktor-Authentifizierung oder die Passkeys einer Person, etwa wenn sie Smartphone oder Codes nicht mehr hat. Postfächer und Speicherplatz bleiben Sache von mailcow.
- **Mein Profil:** Jeder Administrator hat Vornamen, Nachnamen, Foto und auf Wunsch eine Wiederherstellungs-E-Mail-Adresse. Auch Zwei-Faktor-Authentifizierung, Passkeys und das Passwort der Verwaltung stehen dort, getrennt von denen des Postfachs.
- **Administratoren:** Ein Administrator kann den Schutz eines anderen deaktivieren. Erstellen, Entfernen und Deaktivieren fragen noch einmal nach dem Passwort, wenn die letzte Bestätigung mehr als 15 Minuten her ist.
- **Die Verwaltung hat Vorrang vor der Compose-Datei.** Die `HMAIL_*`-Variablen sind der Anfangsstand; nach dem ersten *Speichern* wirkt eine Änderung von IMAP oder Domains in der Compose-Datei nicht mehr. Die *Übersicht* zeigt, woher die Konfiguration kommt, mit Schaltflächen, um die Werte aus der Compose-Datei zu übernehmen oder zu ihnen zurückzukehren.
- **Geheimnisse:** Der API-Key und das Passwort des Absenderpostfachs liegen mit `HMAIL_SEGREDO` verschlüsselt in der Datenbank und erscheinen nie wieder auf dem Bildschirm. Ändert sich `HMAIL_SEGREDO`, startet Hmail nicht, bis der alte Wert zurück ist oder die Zeile in der Tabelle `ajustes` gelöscht wird.
- **Passwort der Verwaltung verloren?** Klicken Sie bei der Anmeldung zur Verwaltung auf *Passwort vergessen?*, falls Sie eine Wiederherstellungs-E-Mail-Adresse hinterlegt haben. Ohne sie führen Sie `docker exec hmail /hmail esquecer-admins` aus und öffnen `/admin`: Im Log erscheint ein neuer Code. Die Liste der Administratoren beginnt von vorn, samt Profilen und Schutz; die Einstellungen bleiben.

In der Compose-Datei bleiben nur die Daten der Datenbank (`DBSERVER`, `DBPORT`, `DBNAME`, `DBUSER` und `DBPASSWD`), `HMAIL_SEGREDO`, `HMAIL_ESCUTA` und `HMAIL_COOKIE_SEGURO`.

## Anhänge

- Jeder Anhang hat eine Karte mit einer Vorschau der ersten Seite. Ein Klick öffnet die Anzeige im Vollbild: Seiten, Zoom, Suche in PDFs, Drucken und Pfeile zum nächsten Anhang.
- Auch ein Klick auf ein Bild im Text der Nachricht öffnet es dort, außer es ist ein Link.
- Angezeigt werden PDF (auch mit Passwort), Bilder, Word (`.docx`), Excel (`.xlsx`), CSV, Text, Video und Audio. Andere Arten lassen sich herunterladen.
- Alles wird im Browser geöffnet; keine Datei geht an fremde Dienste. Skripte in PDF, HTML, SVG oder Dokumenten laufen nicht.
- Hmail sucht nicht nach Viren: Das ist Aufgabe des Mailservers.

## Schreiben

- Ein Fenster in der Ecke (bis zu drei nebeneinander, minimieren, Vollbild), Antworten in der Konversation, Weiterleiten mit Anhängen, Formatierung, Links, Emojis, Bilder im Text, Signaturen und Vorschläge für Empfänger.
- **Entwürfe** speichern sich selbst im Entwurfsordner von mailcow und lassen sich in Outlook oder auf dem Smartphone fortsetzen, und umgekehrt.
- **Senden rückgängig machen:** Die Nachricht wartet 5 bis 30 Sekunden, bevor sie hinausgeht (jede Person wählt die Zeit oder schaltet es ab). Stoppt der Container in dieser Zeit, sendet er vorher, was noch aussteht; deshalb steht in der Compose-Datei `stop_grace_period: 50s`.
- **Schon beantwortet?** In der Liste ohne Konversationsansicht zeigt ein Pfeil vor dem Namen, was beantwortet wurde, und ein anderer, was weitergeleitet wurde. Das gilt auch für Antworten aus Outlook oder vom Smartphone.
- **Senden und archivieren:** eine optionale Schaltfläche bei Antworten, die die Konversation auch aus dem Posteingang nimmt.
- **Lehnt der Server ab**, kommt die Nachricht zurück in die Entwürfe, mit dem Grund.
- **Senden planen:** über den Pfeil neben „Senden“. Die Nachricht liegt unter *Geplant* und geht zur gewählten Zeit hinaus, auch wenn Hmail im Browser geschlossen ist. Dafür liegt das Passwort bis zum Versand mit `HMAIL_SEGREDO` verschlüsselt in der Datenbank und wird danach gelöscht.
- **Abwesenheitsnotiz:** unter *Einstellungen > Allgemein*, mit erstem und letztem Tag. mailcow antwortet jeder Person höchstens einmal in 4 Tagen; Newsletter und Spam bekommen nichts.
- **Kontakte neben den E-Mails:** wer an der geöffneten Konversation beteiligt ist, die Angaben zu jeder Person und die letzten Nachrichten. Von dort schreiben Sie, legen einen Termin an, bearbeiten oder speichern den Kontakt.
- **Absender (Von):** Jede Person trägt unter *Einstellungen > Profil* ihre weiteren Adressen ein. Ob sie das darf, entscheidet Postfix: Wählen Sie dafür beim Alias in mailcow die Erlaubnis aus, in seinem Namen zu senden.
- Anhänge: bis zu 25 MB pro Nachricht.

## Kalender

- **Es ist der Kalender von mailcow.** Termine, Aufgaben und Farben liegen in SOGo (CalDAV): Was sich in Hmail ändert, erscheint auf dem Smartphone, in Outlook und in SOGo, und umgekehrt. Jedes Postfach braucht DAV-Zugriff.
- **Ansichten:** Tag, 4 Tage, Woche, Monat, Jahr und Terminübersicht, mit Suche, mehreren Kalendern, Farben, Geburtstagen der Kontakte und Feiertagen (Deutschland, USA oder Brasilien, je nach Sprache). Der Kalender des Tages öffnet sich auch neben den E-Mails.
- **Termine:** durch Ziehen anlegen, verschieben und verlängern; Wiederholung (nur dieser, dieser und folgende, alle), Zeitzone, Ort, Besprechungslink und Erinnerungen. *Weitere Optionen* öffnet den Termin im Vollbild, mit formatierter Beschreibung und dem Tab *Zeit finden*.
- **Einladungen:** Gäste bekommen eine E-Mail, die Kalenderprogramme erkennen, und ihre Antworten stehen im Termin. In einer erhaltenen Einladung stehen *Ja*, *Vielleicht* und *Nein* direkt in der Nachricht. Zwischen Konten derselben mailcow sind die belegten Zeiten der Gäste sichtbar. Ohne *Gästeliste ansehen* sehen sich die Gäste weder in Hmail noch in der Einladung; in SOGo und auf dem Smartphone sehen Kollegen derselben mailcow sie trotzdem.
- **Externe Kalender:** über die iCal-Adresse (`.ics`), nur zum Lesen. Die Adresse liegt verschlüsselt in der Datenbank.
- **Erinnerungen:** auf dem Bildschirm, wenn Hmail in einem Tab geöffnet ist; per E-Mail immer (mailcow sendet sie, und nur die erste jedes Termins zählt).
- **Aufgaben im Vollbild:** mehrere Listen nebeneinander, mit Unteraufgaben, Sternen, Fristen, Wiederholung, Drucken und Tastenkürzeln. Reihenfolge und Liste ändern Sie durch Ziehen. Neben den E-Mails schreiben Sie Aufgaben direkt in die Liste, und die <kbd>Eingabetaste</kbd> öffnet die nächste. Auch aus einer E-Mail wird eine Aufgabe. Was ein Datum hat, erscheint im Kalender. Auf dem Smartphone und in SOGo erscheint jede Liste als Kalender; die Frist zeigt nur Hmail.
- **Buchungsseiten:** ein Link, über den jeder eine freie Zeit bucht, ohne Konto. Bestätigt wird mit einem Code per E-Mail, und ein Link dient zum Verlegen oder Absagen. Belegte Zeiten werden nicht angeboten, und niemand sieht den Grund.
  - Buchungen kommen in den Kalender *Terminbuchungen*, den Hmail anlegt und nur mit dem Postfach teilt, das seine Codes sendet. Der Hauptkalender wird nicht geteilt, und kein Passwort wird gespeichert. Wird die letzte Seite deaktiviert, endet die Freigabe.
  - Nötig ist der in der Verwaltung eingestellte Absender. Hat Hmail dessen Postfach angelegt, wird der DAV-Zugriff automatisch aktiviert; sonst aktivieren Sie ihn in mailcow.
  - Die Daten der buchenden Person löscht Hmail 90 Tage nach dem Termin. Der Termin bleibt im Kalender.

## Notizen

- **Im Bereich neben den E-Mails oder im Vollbild:** formatierter Text, Listen mit untergeordneten Einträgen, Farben, Hintergründe, Bilder, Zeichnungen, eigene Labels, Anpinnen, Archivieren, Suche mit Filtern und Tastenkürzel. Jede Notiz wird beim Tippen gespeichert.
- **Wo sie liegen:** in der MySQL-Datenbank von Hmail, weil mailcow keinen Platz für Notizen hat. Sie gehören zur Sicherung der Datenbank und erscheinen nicht in anderen Programmen.
- **Erinnerungen:** Es sind Aufgaben in mailcow (CalDAV), deshalb erscheinen sie auch im Kalender und auf dem Smartphone.
- **Freigabe:** nur zwischen Konten der Domains, die Hmail bedient. Wer eine Notiz bekommt, kann sie ändern; Farbe, Labels, Erinnerung und Archiv gehören jedem selbst. Gleichzeitige Änderungen an verschiedenen Einträgen einer Liste werden zusammengeführt. Jede Person kann Notizen anderer ablehnen.
- **Bilder:** Der Server kodiert sie beim Eingang neu, und nur die Personen der Notiz können sie öffnen. Bis zu 20 pro Notiz und 300 MB pro Konto.
- **Zurückgehen:** die letzten 50 Versionen jeder Notiz. Der Papierkorb löscht nach 7 Tagen endgültig.

## Kontosicherheit

Jede Person verwaltet ihre eigene unter *Einstellungen > Sicherheit*. Änderungen dort fragen noch einmal nach dem Passwort, wenn die letzte Bestätigung mehr als 15 Minuten her ist.

- **Zwei-Faktor-Authentifizierung:** ein 6-stelliger Code aus einer beliebigen Authentifizierungs-App (TOTP), dazu zehn einmalige Wiederherstellungscodes. Auch jeder Code der App gilt nur einmal. Nach fünf Fehlern beginnt man wieder beim Passwort, und pro Konto sind höchstens zehn Fehler in 15 Minuten möglich.
- **Vertrauenswürdige Geräte:** Wer die Option wählt, gibt den Code in diesem Browser 30 Tage lang nicht ein. Ein neues Passwort oder das Abmelden eines Geräts entzieht allen das Vertrauen.
- **Passkeys:** melden mit einem Klick an und zählen als beide Faktoren, weil der Passkey immer prüft, wer die Person ist. Sie brauchen HTTPS und gelten nur an der Adresse, an der sie erstellt wurden.
- **Was wegen der Passkeys gespeichert wird:** mailcow öffnet das Postfach nur mit dem Passwort, und wer einen Passkey nutzt, gibt keines ein. Solange jemand einen Passkey hat, liegt das Passwort des Postfachs deshalb mit `HMAIL_SEGREDO` verschlüsselt in der Datenbank. Mit dem letzten Passkey wird es gelöscht. Wer die Datenbank **und** das Geheimnis hat, kann es lesen: Bewahren Sie beides getrennt auf.
- **Erinnerung:** Wer die Zwei-Faktor-Authentifizierung noch nicht aktiviert hat, sieht einmal pro Woche eine Karte im Posteingang.
- **Das gilt nur für Hmail.** Outlook, Smartphones und andere Programme melden sich bei mailcow weiter nur mit dem Passwort an.
- **Ändert sich `HMAIL_SEGREDO`,** funktionieren Authentifizierungs-Apps, Wiederherstellungscodes und Passkeys nicht mehr. Die Administration gibt jede Person unter *Konten > Schutz deaktivieren* frei.

## Profil, Designs und Tastenkürzel

- **Profil:** Foto, Name und Absenderadressen. Passwort, Sicherheits-E-Mail-Adresse und angemeldete Geräte stehen unter *Einstellungen > Sicherheit*. Das Foto sehen Personen, die dieses Hmail nutzen; es wird nicht mit der E-Mail gesendet.
- **Sicherheits-E-Mail-Adresse:** die Adresse eines anderen Kontos, mit einem Code bestätigt. Sie steht im Wiederherstellungsfeld von mailcow (`pw_recovery_email`).
- **Passwort vergessen?** Die Person gibt ihre Sicherheits-E-Mail-Adresse ein und bekommt dort einen Link und einen Code für ein neues Passwort. Beide gelten 15 Minuten und nur einmal. Hat kein Konto diese Adresse hinterlegt, sagt es der Bildschirm. So lässt sich herausfinden, ob eine Adresse als Sicherheitsadresse dient; dafür sind pro IP nur 10 Anfragen in der Stunde möglich.
- **Passwort ändern** ändert das Passwort des Postfachs in mailcow. Dovecot merkt sich das alte bis zu 5 Minuten, so lange können Outlook und Smartphone sich noch damit anmelden.
- **Designs:** Standard, dunkel, automatisch, 16 Farben, 14 Zeichnungen (fünf ändern sich mit der Tageszeit), 13 Fotos und bis zu 10 eigene Fotos.
- **Tastenkürzel**, aus, bis man sie unter *Einstellungen > Allgemein* aktiviert.

Die [Installationsanleitung](https://hmail.henrique.tec.br/de/installation/#senhas) zeigt, wie Sie das Ändern und Wiederherstellen von Passwörtern aktivieren.

## Suche und Filter

Die Suche versteht Begriffe auf Deutsch, Englisch oder Portugiesisch: `von:`, `an:`, `cc:`, `betreff:`, `hat:anhang` (oder `pdf`, `tabelle`, `dokument`, `bild`, `video`, `zip`), `dateiname:`, `größer:5M`, `kleiner:`, `nach:01.12.2026`, `vor:`, `neuer_als:7t`, `älter_als:`, `in:`, `label:`, `ist:ungelesen`, `list:`, `"Wortfolge"`, `-ausschließen`, `ODER`, `( )` und `{ }`. Kopfzeilen, Namen der Anhänge und der Anfang des Textes kommen aus dem Index, der Rest des Textes aus der Suche von mailcow.

Wird ein Ordner gelöscht und mit demselben Namen neu erstellt, auch durch ein anderes Programm, prüft Hmail, ob die Textsuche von mailcow alle seine Nachrichten findet, und ergänzt fehlende.

Ein Filter ist eine Suche und dazu eine Anweisung, was mit eintreffenden Nachrichten geschieht. Daraus wird ein Sieve-Skript namens `hmail` im Postfach der Person:

- Es arbeitet auch bei geschlossenem Hmail und gilt für Outlook und Smartphone.
- **Weiterleitung:** Unter *Einstellungen > Weiterleitung* geht eine Kopie aller eintreffenden E-Mails an eine andere Adresse, und die Person wählt, was mit der verbleibenden Kopie geschieht: im Posteingang behalten, als gelesen markieren, archivieren oder löschen. *Als Spam markierte Nachrichten nicht weiterleiten* ist von Anfang an aktiv.
- **Nur bestätigte Adressen:** Jede Adresse, in der Weiterleitung oder in einem Filter, wird mit einem dorthin gesendeten Code bestätigt. Wer den Code anfordert, gibt das Passwort ein, wenn die letzte Bestätigung mehr als 15 Minuten her ist. Ältere Filter, die schon weiterleiteten, arbeiten weiter. Den Code sendet der Absender der E-Mails zur Wiederherstellung, in der Verwaltung unter *Passwörter* eingestellt.
- **Hinweis:** Beginnt eine Weiterleitung, bekommt die Person eine E-Mail, und 7 Tage lang steht oben ein Hinweis. Eine in SOGo eingerichtete Weiterleitung durchläuft diese Bestätigung nicht; der Bildschirm zeigt, wohin sie geht.
- Ein schon aktives Skript (Abwesenheitsnotiz und Regeln aus SOGo) wird eingebunden, nicht ersetzt. Speichert die Person Einstellungen in SOGo, tritt dessen Skript an die Stelle von Hmail, und **die Filter ruhen, bis sie Hmail wieder öffnet**.
- **Regeln aus SOGo übernehmen:** Unter Einstellungen > Filter übernimmt eine Schaltfläche Abwesenheitsnotiz, Weiterleitung und Filter aus SOGo. Die Person sieht vorher, was übernommen wird und was bleibt. Das Skript `sogo` wird nicht geändert: Hmail bindet eine Kopie ohne die übernommenen Teile ein (`hmail-resto`), und alles lässt sich rückgängig machen.
- Spam kommt weiter in den Spam, außer der Filter sagt, dass er nie dorthin soll.

## Anmeldung nach Domain

Jede Webmail-Adresse ist mit einer Domain verbunden, in der Verwaltung oder in `HMAIL_DOMINIOS` (`webmail.example.com=example.com|Name des Unternehmens`). Unter `webmail.example.com` meldet sich `user1` als `user1@example.com` an. Eine nicht eingerichtete Adresse wird abgelehnt.

## Entwicklung

1. Kopieren Sie `docker-compose.exemplo.yml` nach `docker-compose.yml` und ersetzen Sie die `TROQUE_*`-Werte.
2. Starten Sie mit `docker compose up -d --build`.

Die mailcow zum Testen liegt in `teste/mailcow` (Version 2026-12a, nur interne Ports):

```
cd teste/mailcow
docker compose up -d --no-deps netfilter-mailcow unbound-mailcow mysql-mailcow redis-mailcow memcached-mailcow postfix-tlspol-mailcow dockerapi-mailcow php-fpm-mailcow sogo-mailcow rspamd-mailcow dovecot-mailcow postfix-mailcow nginx-mailcow
```

Verwenden Sie immer diese Liste: Ein `up` ohne sie würde auch den Virenscanner und den Watchdog starten.

Die Tests liegen in `teste/`. Die [portugiesische README](README.md#testes) hat eine Tabelle, was jeder prüft; mehrere davon **löschen alles** in den Testpostfächern.

## Website

Sie liegt in `site/`: statische Seiten in einem nginx, auf Portugiesisch, Englisch (`site/publico/en/`) und Deutsch (`site/publico/de/`), mit Kopf- und Fußzeile in `site/partes/`. Zum Ansehen: `docker build -t hmail-site:dev -f site/Dockerfile . && docker run --rm -p 20002:8080 hmail-site:dev`.

Der erste Besuch öffnet sich in der Sprache des Browsers. Ist es keine der drei, entscheidet das von Cloudflare gemeldete Land. Die Flaggen in der Kopfzeile wechseln die Sprache, und die Auswahl bleibt gespeichert.

## Vor dem produktiven Einsatz

- **Sperre von mailcow (netfilter):** Alle Anmeldungen kommen mit der IP von Hmail. Auf demselben Server ist diese IP privat, und mailcow ignoriert sie. Auf getrennten Servern erlauben Sie die IP von Hmail in Fail2ban, sonst sperren ein paar falsche Passwörter alle aus. Hmail hat eine eigene Grenze: 8 Fehler pro Konto und 20 pro IP in 15 Minuten, in der Verwaltung unter *Sicherheit* änderbar oder abschaltbar.
- **Reverse Proxy und Cloudflare:** Öffnen Sie *Sicherheit* in der Verwaltung über die öffentliche Adresse, klicken Sie auf *Erkennen* und speichern Sie, damit die Grenze für jede Person gilt und nicht für den Proxy.
- Entfernen Sie die Optionen `*_CERTIFICADO_INSEGURO` und `HMAIL_COOKIE_SEGURO: "nao"`.
- Hmail muss Postfix auf Port 465 (Versand) und Dovecot auf Port 4190 (Filter) erreichen. Die Verwaltung hat für beides einen Test.
- **Kontakte und Kalender:** Jedes Postfach braucht in mailcow aktivierten DAV-Zugriff. Ohne ihn funktionieren die E-Mails, aber weder Kontakte noch Kalender.
- **mailcow-API:** Sie akzeptiert nur erlaubte IPs.
- DNS und ein HTTPS-Zertifikat für jede Webmail-Adresse.
- Speicherplatz: Jedes weitere Label zählt die Größe der Nachricht noch einmal.

## Mitwirken

- **Probleme, Ideen und Verbesserungen:** im [Feedback-Bereich](https://hmail.henrique.tec.br/de/feedback/). Entfernen Sie vorher echte Adressen und Namen.
- **Code:** Ansehen, klonen, forken und ändern Sie ihn nach Belieben. Das Projekt nimmt keine Pull Requests an: Wünsche zu Hmail gehören in den Feedback-Bereich.
- **Sicherheitslücke:** Schreiben Sie sie nicht dort hinein. Melden Sie sie vertraulich unter <https://henrique.tec.br>.
- **Spenden:** PayPal, Pix oder Mercado Pago, unter <https://hmail.henrique.tec.br/de/#doar>.

## Lizenz

[MIT](LICENSE). Die Schriften Outfit und Roboto stehen unter der SIL Open Font License 1.1 (Texte in `site/publico/fontes/`), die Material-Symbols-Icons unter Apache 2.0. Hmail ist ein unabhängiges Projekt ohne Verbindung zum Team von mailcow.

## Bekannte Grenzen

- `go-imap` v2 ist noch Beta; die Version ist in `go.mod` festgelegt.
- Die Suche liest nicht den Inhalt der Anhänge, nur ihre Namen.
- Es gibt keine Funktionen mit künstlicher Intelligenz.
- Benachrichtigungen brauchen einen geöffneten Tab und erscheinen nicht unter Android.
- Wird ein Löschen rückgängig gemacht, kommt die Konversation mit den Labels an allen ihren Nachrichten zurück in den Posteingang.
