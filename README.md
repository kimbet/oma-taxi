# Oma-Taxi

Große Knöpfe statt einer komplizierten App. Ein Tipp auf „Nach Hause“ öffnet Uber
mit dem fertigen Ziel, und Oma muss nur noch bestätigen. Falls das nicht klappt,
schickt die App der Familie einen **Hilferuf** als Push-Nachricht. Die Familie
bestellt dann und antwortet, und die Antwort erscheint groß auf Omas Bildschirm.

**Live:** https://kimbet.github.io/oma-taxi/ (Vorschau: `index.html?demo=1`)

## Seiten

| Seite | Für wen | Zweck |
|---|---|---|
| `index.html` | Oma | Ziel-Knöpfe, „Andere Adresse“ mit letzten Fahrten, Anruf-Knopf |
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
5. Standort ohne Nachfragen: auf Omas iPhone Einstellungen → Apps → Safari →
   Standort → **„Erlauben“**. Sonst fragt das iPhone bei jedem Öffnen nach.
6. „Zur Startseite“, fertig. Später wieder in die Einrichtung: Zahnrad oben rechts
   2 Sekunden gedrückt halten. Vor größeren Änderungen „Sicherung“ exportieren.
7. Probefahrt-Test (siehe Checkliste).

## Test-Checkliste (mit Oma, vor dem Ernstfall)

- [ ] Ziel-Knopf → geht die **Uber-App** auf (nicht nur eine Webseite)?
- [ ] Ist das **Ziel** eingetragen und die Abholung am aktuellen Standort?
- [ ] Klappt das im **Einfachen Modus** (Senior-Konto)?
- [ ] Wie heißt der Bestell-Knopf in Uber genau? (Hinweistext in `index.html` anpassen)
- [ ] Falls nicht: anderes **Link-Format** in der Einrichtung testen (`uber://` ↔ `https`)
- [ ] Hilferuf: Kommt die Push-Nachricht an? Erscheint deine Antwort bei Oma?
- [ ] Fragt das iPhone beim Standort jedes Mal nach? Falls das stört, „Standort
      mitschicken“ ausschalten.
- [ ] Fahrt melden: Kommt beim Drücken eines Ziels „Oma bestellt eine Fahrt“ mit
      Standort und Fahrtzeit? Kommt am Ziel „Oma ist angekommen“ (App dort öffnen
      oder bei „Bist du angekommen?“ auf „Ja“ tippen)?
- [ ] „Andere Adresse“: Findet die Suche Orte in Omas Gegend? Kommt Oma mit dem
      Eintippen zurecht? Erscheint die Fahrt danach unter „Letzte Fahrten“?

## Andere Adresse und letzte Fahrten

Unter den festen Zielen gibt es den Knopf **„Andere Adresse“**. Er öffnet einen
eigenen Bildschirm mit einem großen Suchfeld. Oma tippt die Adresse oder den Namen
(„Rathaus“) ein und dann auf „Suchen“. Sie bekommt bis zu drei Treffer, und ein Tipp
auf den richtigen öffnet Uber, genau wie bei den festen Zielen. Gesucht wird
bevorzugt in Omas Gegend (Standort, sonst die Mitte der eingerichteten Ziele).

Darunter stehen die **letzten Fahrten** (3 auf kleinen iPhones, sonst 4) mit Tag und
Uhrzeit. Ein Tipp bestellt dieselbe Fahrt noch einmal. Der Verlauf liegt nur auf
Omas Handy (höchstens 8 Orte), kommt nicht in die Sicherung und wird bei
„Alles zurücksetzen“ gelöscht.

## Fahrten melden: was geht und was nicht

Wenn „Fahrten melden“ eingeschaltet ist, schickt Omas App an das ntfy-Thema:

- **Beim Drücken eines Ziels:** Ziel, Omas Standort und geschätzte Fahrtzeit mit
  Ankunftszeit (OpenStreetMap-Routing, ohne Verkehr und ohne Wartezeit aufs Auto).
- **Wenn Uber nicht aufgeht:** eine Warnung, damit du anrufen oder bestellen kannst.
- **Bei Ankunft:** wenn Oma die App am Ziel öffnet (automatisch, Umkreis 300 m)
  oder bei der Frage „Bist du angekommen?“ auf „Ja“ tippt. Die Frage steht während
  der Fahrt oben auf der Startseite (kein Fenster, das weggeklickt werden muss),
  zeigt nach dem Tippen kurz „Danke“ und verschwindet dann, sonst nach 4 Stunden.

Grenzen: Die App sieht nicht, ob die Fahrt in Uber wirklich bestätigt wurde, und
eine Web-App darf auf dem iPhone im Hintergrund nicht den Standort verfolgen.
Für eine echte Live-Verfolgung bietet Uber selbst **„Fahrtstatus teilen“**: während
der Fahrt nach oben wischen, „Fahrtstatus teilen“, Kontakt wählen. Du bekommst dann
einen Link mit Fahrer, Auto und Live-Position. In den Sicherheits-Einstellungen
lassen sich Vertrauenskontakte und eine Erinnerung zum Teilen hinterlegen (auf
Omas iPhone ausprobieren, wie viel davon automatisch geht).
Quelle: https://www.uber.com/de/de/ride/how-it-works/share-status/

## Entwicklung

```
npm test        # Unit-Tests (node:test, kein npm install nötig)
npm start       # lokaler Server auf http://localhost:8080
```

Deployment: Push auf `main` → GitHub Pages veröffentlicht automatisch. Bei neuen
Dateien `SHELL` in `sw.js` ergänzen und `CACHE` hochzählen.

## Familien-Passwort

Wird beim ersten Speichern in der Einrichtung festgelegt (mindestens 8 Zeichen).

- **Die Einrichtung ist gesperrt:** Niemand kann ohne das Passwort Telefonnummer, Ziele
  oder Kanal-Code ändern (z. B. die Anruf-Nummer gegen eine fremde tauschen).
- **Nachrichten an Oma werden unterschrieben:** Die Antwort-Seite fragt einmal nach dem
  Passwort. Omas App zeigt nur Nachrichten mit gültiger Unterschrift. Wer nur den
  Kanal-Code kennt, kann sich Oma gegenüber also nicht als Familie ausgeben
  (Enkeltrick). Fremde Nachrichten meldet die Antwort-Seite als Warnung.
- Gespeichert wird nie das Passwort, nur abgeleitete Werte (PBKDF2, Web Crypto).
- **Passwort vergessen:** Es lässt sich nicht wiederherstellen; nur „Alles zurücksetzen“.
- Omas Startseite hat bewusst **kein** Passwort: Oma soll ohne Hürde fahren können, das
  iPhone selbst ist mit Code/Touch ID gesperrt.
- Grenzen: Wer den Kanal-Code kennt, kann Omas Meldungen (Ziel, Standort) mitlesen,
  denn ntfy zeigt sie im Klartext an. Den Code also geheim halten. Die Sperre der
  Einrichtung läuft im Browser: Gegen jemanden mit Omas entsperrtem iPhone und einem
  Mac mit Entwicklerwerkzeugen schützt sie nicht.

## Datenschutz

Adressen, Telefonnummer und Kanal-Code liegen nur im Speicher von Omas Handy, nicht
im Code. Hilferufe (Ziel, ggf. Standort) laufen über den öffentlichen Dienst
ntfy.sh. Wer den Kanal-Code kennt, kann mitlesen, deshalb ist er lang und zufällig.
Die Adresssuche (Einrichtung und „Andere Adresse“) schickt den Suchtext und die
ungefähre Gegend an OpenStreetMap (Nominatim), nur beim Tippen auf „Suchen“. Für die Fahrtzeit gehen Omas
Standort und das Ziel an den freien Routendienst OSRM (router.project-osrm.org).

ntfy.sh erlaubt pro Gerät im Schnitt etwa eine Anfrage alle 5 Sekunden. Omas App
fragt deshalb nur alle 15 s nach Antworten, die Antwort-Seite alle 30 s.
