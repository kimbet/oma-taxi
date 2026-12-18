import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addToHistory, parseHistory, formatWhen, placeFromHit, searchPlaces, HISTORY_MAX,
} from '../js/places.js';

const arzt = { label: 'Zum Arzt', address: 'Hauptstr. 1', lat: 52.52, lng: 13.4 };
const rathaus = { label: 'Rathaus', address: 'Markt 2', lat: 52.51, lng: 13.41 };

test('Verlauf: neueste zuerst, gleicher Ort nur einmal', () => {
  let list = [];
  list = addToHistory(list, arzt, 1000);
  list = addToHistory(list, rathaus, 2000);
  list = addToHistory(list, { ...arzt, lat: 52.52001 }, 3000);
  assert.deepEqual(list.map((p) => [p.label, p.at]), [['Zum Arzt', 3000], ['Rathaus', 2000]]);
});

test('Verlauf: höchstens HISTORY_MAX Einträge', () => {
  let list = [];
  for (let i = 0; i < HISTORY_MAX + 3; i++) list = addToHistory(list, { label: `Ort ${i}`, lat: 50 + i, lng: 10 }, i);
  assert.equal(list.length, HISTORY_MAX);
  assert.equal(list[0].label, `Ort ${HISTORY_MAX + 2}`);
});

test('Verlauf: ungültige Ziele werden nicht gespeichert', () => {
  assert.deepEqual(addToHistory([], { label: '', lat: 1, lng: 2 }, 1), []);
  assert.deepEqual(addToHistory([], { label: 'X', lat: NaN, lng: 2 }, 1), []);
});

test('Verlauf lesen: kaputte Daten ergeben leere Liste', () => {
  assert.deepEqual(parseHistory('kaputt'), []);
  assert.deepEqual(parseHistory('{"a":1}'), []);
  assert.deepEqual(parseHistory(null), []);
  const ok = JSON.stringify([{ label: 'A', address: '', lat: 1, lng: 2, at: 3 }, { label: 'B' }]);
  assert.equal(parseHistory(ok).length, 1);
});

test('Zeitangabe: heute, gestern, Wochentag', () => {
  const now = new Date(2026, 11, 18, 15, 0).getTime();
  assert.equal(formatWhen(new Date(2026, 11, 18, 9, 5).getTime(), now), 'Heute, 9:05 Uhr');
  assert.equal(formatWhen(new Date(2026, 11, 17, 17, 30).getTime(), now), 'Gestern, 17:30 Uhr');
  assert.equal(formatWhen(new Date(2026, 11, 14, 8, 0).getTime(), now), 'Mo 14.12., 8:00 Uhr');
});

test('Nominatim-Treffer: kurzer Name und Adresse', () => {
  const place = placeFromHit({
    name: 'Rathaus Spandau', lat: '52.5355', lon: '13.2003',
    display_name: 'Rathaus Spandau, Carl-Schurz-Straße 2, Spandau, Berlin, 13597, Deutschland',
    address: { road: 'Carl-Schurz-Straße', house_number: '2', postcode: '13597', city: 'Berlin' },
  });
  assert.deepEqual(place, {
    label: 'Rathaus Spandau', address: 'Carl-Schurz-Straße 2, 13597 Berlin', lat: 52.5355, lng: 13.2003,
  });
  const street = placeFromHit({
    name: '', lat: '52.1', lon: '13.1', display_name: 'Lindenweg 5, Teltow, Deutschland',
    address: { road: 'Lindenweg', house_number: '5', town: 'Teltow' },
  });
  assert.equal(street.label, 'Lindenweg 5');
  assert.equal(street.address, 'Teltow');
});

test('Adresssuche: Anfrage mit Umgebung, doppelte Orte entfernt', async () => {
  let calledUrl;
  const hit = { name: 'Rathaus', lat: '52.5', lon: '13.4', display_name: 'Rathaus, Berlin', address: { city: 'Berlin' } };
  const fetchFn = async (url) => {
    calledUrl = new URL(url);
    return { ok: true, json: async () => [hit, { ...hit }, { ...hit, name: 'Anderes', lat: '52.6' }] };
  };
  const places = await searchPlaces(' Rathaus ', { lat: 52.5, lng: 13.4 }, fetchFn);
  assert.equal(calledUrl.hostname, 'nominatim.openstreetmap.org');
  assert.equal(calledUrl.searchParams.get('q'), 'Rathaus');
  assert.ok(calledUrl.searchParams.get('viewbox'));
  assert.deepEqual(places.map((p) => p.label), ['Rathaus', 'Anderes']);
  assert.deepEqual(await searchPlaces('   ', null, fetchFn), []);
});

test('Adresssuche: Fehler des Dienstes wird gemeldet', async () => {
  await assert.rejects(searchPlaces('x', null, async () => ({ ok: false, status: 429 })), /429/);
});
