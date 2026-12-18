# Oma-Taxi (simple-Uber)

Vereinfachte Oberfläche für eine Seniorin: 1–4 große Ziel-Knöpfe, die die echte
Uber-App mit fertig eingetragenem Ziel öffnen (Deeplink), plus ein Anruf-Knopf.
Der Nutzer baut das auch, um das Arbeiten mit KI zu lernen: Entscheidungen kurz
begründen und Lernpunkte nennen.

## Harte Regeln
- **Nur offizielle Uber-Wege** (dokumentierte Deeplinks, später evtl. Guest Rides API).
  Kein Scraping, keine Browser-Automatisierung, kein Reverse Engineering: das verstößt
  gegen die AGB und Omas Konto könnte gesperrt werden.
- **Keine persönlichen Daten im Code.** Adressen und Telefonnummer liegen nur im
  localStorage des Geräts (`js/config.js`). Der Code soll öffentlich hostbar sein.
- **Senioren-UX:** Schrift ≥ 1.3rem auf der Startseite, Knöpfe groß, max. 4 Ziele (plus heller Knopf „Andere Adresse“),
  keine Pop-ups, keine Rückfragen, keine Scroll-Pflicht. Einrichtung ist versteckt
  (Zahnrad 2 s gedrückt halten oder `einrichten.html` direkt).
- Kein Build-Schritt, kein Framework: reines HTML/CSS/JS (ES-Module).
- **Design minimalistisch, keine Emojis** (auch nicht in Nachrichten-Texten). Symbole nur als
  Linien-SVG aus `js/icons.js`. Farben: helle Fläche `#f6f5f1`, Ziel-Knöpfe fast schwarz,
  einzige Akzentfarbe ist Grün für „Anrufen“. Keine Schatten, keine Verläufe.

## Zielgerät
Omas iPhone hat einen Home-Button mit Touch ID (6s/7/8/SE2/SE3, Modell unbekannt).
Uber braucht iOS ≥ 16.2, 6s/7 enden bei iOS 15. Deshalb muss der Code **iOS 15
Safari** unterstützen: kein `Object.hasOwn`, kein `Array.prototype.at`, kein
`structuredClone`, kein `:has()`; `dvh` nur mit `vh`-Fallback. Kleinster Bildschirm
375×667: die Startseite muss dort ohne Scrollen passen.

## Aufbau
- `index.html` + `js/app.js`: Startseite für Oma (`?demo=1` zeigt Beispielziele).
  Modus `uber` (Deeplink) oder `familie` (Hilferuf), wählbar in der Einrichtung.
- `einrichten.html` + `js/setup.js`: Einrichtung für die Familie (Geocoding über Nominatim/OSM)
- `antworten.html` + `js/reply.js`: Antwort-Seite für die Familie. Kanal steht im Hash `#t=`
- `js/help.js`: Hilferuf über ntfy.sh (Themen `<kanal>-hilfe` / `<kanal>-antwort`).
  ntfy.sh macht Nachrichten erst nach ca. 0,5 s abrufbar, also nicht direkt nach dem Senden pollen.
  Omas App zeigt **jede** neue Antwort der letzten 30 min (auch ohne eigenen Hilferuf), sobald
  sie sichtbar ist. Nach „OK“ gilt sie als gesehen (`oma-taxi-reply-seen`). Antworten erzeugen
  keine Push-Nachricht bei der Familie, nur das Thema `-hilfe` ist abonniert.
  **ntfy.sh blockiert seit Dez. 2026 das Senden aus Browsern fremder Websites** (403
  `blocked`, auch für kimbet.github.io; Abrufen per GET geht weiter, Senden ohne Origin
  aus Node auch). Hilferuf, Fahrt-Meldungen und Antworten aus dem Browser brauchen deshalb
  einen eigenen Weg (Relay oder eigener ntfy-Server), siehe Roadmap.
  **Rate-Limit ntfy.sh:** ca. 1 Anfrage/5 s je IP (Burst 60). Omas App pollt alle 15 s,
  Antwort-Seite alle 30 s; nicht schneller machen. Mehrere E2E-Läufe hintereinander
  können 429 auslösen, dann einige Minuten warten.
- **Fahrten melden** (`help.reportRides`, Standard an): Ziel-Knopf → „bestellt eine Fahrt“
  (Standort, Fahrtzeit über OSRM, vorab beim Öffnen geholt, weil das iPhone danach sofort zu
  Uber wechselt; Senden mit `keepalive`). Uber nicht aufgegangen → Warnung. Ankunft: App am
  Ziel geöffnet (300 m) oder Frage „Bist du angekommen?“ → „Ja“ (Karte auf der Startseite,
  kein Overlay; danach kurz „Danke“). Aktive Fahrt in `oma-taxi-ride`.
- `js/uber-link.js`: Deeplink-Bau, reine Funktionen. Formate `ul`, `scheme`, `looking`, `auto`
- `js/config.js`: Laden, Speichern und Validieren der Einstellungen
- `js/secure.js`: Familien-Passwort (PBKDF2-Prüfwert für die Einrichtung) und HMAC-Signatur
  der Antworten (Tag `sig1-<zeit>-<sig>`). Omas App zeigt nur signierte Antworten; ohne
  `help.replyKey` ist der Hilferuf aus. Nie das Passwort speichern, nie in die Sicherung.
- **Andere Adresse / Letzte Fahrten** (`js/places.js`, Bildschirm `#more` in `index.html`):
  Suche über Nominatim nur beim Tippen auf „Suchen“ (Nutzungsregeln: max. 1/s, kein
  Autocomplete), höchstens 3 Treffer. Verlauf in `oma-taxi-history` (max. 8, angezeigt 3/4).
  Alle Ziel-Knöpfe laufen über `bindRide()` in `app.js` (Uber-Link bzw. Hilferuf + Verlauf).
- `js/icons.js`: Linien-Symbole als SVG. Alte Emoji-Einstellungen werden beim Laden umgestellt
- `sw.js`: Offline-Cache (network-first). Bei neuen Dateien `SHELL` und `CACHE` anpassen
- `tests/`: `npm test` (node:test, kein npm install nötig)

## Befehle
- Tests: `npm test`
- Lokal starten: `npm start` → http://localhost:8080 (Handy im selben WLAN: http://<PC-IP>:8080)
- Browser-End-to-End (echter Edge headless + ntfy.sh): `npm run e2e` (live) bzw.
  `npm run e2e -- http://127.0.0.1:8080/` (lokal). **Vor jedem Push lokal laufen lassen**;
  Unit-Tests allein haben den Antwort-Fehler nicht gefunden. `E2E_DEBUG=1` gibt Diagnose aus.

## Deployment
GitHub Pages aus `main` (Repo `kimbet/oma-taxi`, öffentlich): https://kimbet.github.io/oma-taxi/

## Stand / Roadmap
- [x] Stufe 2a: Ziel-Knöpfe per Deeplink, Anruf-Knopf, Einrichtung, PWA
- [x] Stufe 2b: Hilferuf über ntfy.sh und Antwort-Seite (End-to-End gegen ntfy.sh getestet)
- [x] Hosting per GitHub Pages
- [x] Fahrten melden (Start, Ankunft, Uber nicht aufgegangen), E2E mit simuliertem Standort
- [x] Familien-Passwort: Einrichtung gesperrt, Antworten signiert
- [x] Ankunft als Frage auf der Startseite; „Andere Adresse“ mit Suche und letzten Fahrten
- [ ] **Senden aus dem Browser wieder ermöglichen** (ntfy.sh blockiert fremde Websites)
- [ ] Auf Omas echtem iPhone testen (Checkliste in README.md), Link-Format und Modus festlegen
