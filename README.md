# Oma-Taxi

Große Knöpfe statt einer komplizierten App. Ein Tipp auf „Nach Hause“ öffnet Uber
mit dem fertigen Ziel, und Oma muss nur noch bestätigen. Falls das nicht klappt,
schickt die App der Familie einen **Hilferuf** als Push-Nachricht. Die Familie
bestellt dann und antwortet, und die Antwort erscheint groß auf Omas Bildschirm.

**Live:** https://kimbet.github.io/oma-taxi/ (Vorschau: `index.html?demo=1`)

## Seiten

| Seite | Für wen | Zweck |
|---|---|---|
| `index.html` | Oma | Ziel-Knöpfe und Anruf-Knopf |
| `einrichten.html` | Familie | Ziele, Telefonnummer und Hilferuf einrichten (auf Omas Handy!) |
| `antworten.html` | Familie | Hilferufe sehen und antworten (öffnet sich per Tipp auf die Push-Nachricht) |

## Einrichtung auf Omas iPhone

1. **Modell und iOS prüfen:** Einstellungen → Allgemein → Info. Uber braucht
   **iOS 16.2 oder neuer**: iPhone 8 und SE (2./3. Gen.) können das, 6s und 7 nicht.
   Bei einem 6s oder 7 in der Einrichtung „Die Familie bekommt Bescheid“ wählen.
2. **Zuerst aufs Home-Bildschirm legen, dann einrichten.** Grund: Auf dem iPhone hat
   das Home-Bildschirm-Symbol einen eigenen Speicher, getrennt von Safari.
   - Mit der Kamera `qr-code.png` scannen oder in **Safari** `https://kimbet.github.io/oma-taxi/` öffnen.
   - Teilen-Symbol → **„Zum Home-Bildschirm“** → „Hinzufügen“ (Name: „Taxi“).
   - Safari schließen und das neue **Taxi-Symbol** öffnen → „Jetzt einrichten“.
3. Ziele eintragen (Adresse → „Koordinaten suchen“ → auf der Karte prüfen), Name
   und Telefonnummer für den Anruf-Knopf eintragen.
4. Hilferuf: „Neuen Kanal-Code erzeugen“ → Speichern. Auf **deinem** Handy die App
   **ntfy** installieren und das angezeigte Thema abonnieren. „Test-Nachricht“ senden.
5. „Zur Startseite“, fertig. Später wieder in die Einrichtung: Zahnrad oben rechts
   2 Sekunden gedrückt halten. Vor größeren Änderungen „Sicherung“ exportieren.
6. Probefahrt-Test (siehe Checkliste).

## Test-Checkliste (mit Oma, vor dem Ernstfall)

- [ ] Ziel-Knopf → geht die **Uber-App** auf (nicht nur eine Webseite)?
- [ ] Ist das **Ziel** eingetragen und die Abholung am aktuellen Standort?
- [ ] Klappt das im **Einfachen Modus** (Senior-Konto)?
- [ ] Wie heißt der Bestell-Knopf in Uber genau? (Hinweistext in `index.html` anpassen)
- [ ] Falls nicht: anderes **Link-Format** in der Einrichtung testen (`uber://` ↔ `https`)
- [ ] Hilferuf: Kommt die Push-Nachricht an? Erscheint deine Antwort bei Oma?
- [ ] Fragt das iPhone beim Standort jedes Mal nach? Falls das stört, „Standort
      mitschicken“ ausschalten.

## Entwicklung

```
npm test        # Unit-Tests (node:test, kein npm install nötig)
npm start       # lokaler Server auf http://localhost:8080
```

Deployment: Push auf `main` → GitHub Pages veröffentlicht automatisch. Bei neuen
Dateien `SHELL` in `sw.js` ergänzen und `CACHE` hochzählen.

## Datenschutz

Adressen, Telefonnummer und Kanal-Code liegen nur im Speicher von Omas Handy, nicht
im Code. Hilferufe (Ziel, ggf. Standort) laufen über den öffentlichen Dienst
ntfy.sh. Wer den Kanal-Code kennt, kann mitlesen, deshalb ist er lang und zufällig.
Die Adresssuche fragt OpenStreetMap (Nominatim).
