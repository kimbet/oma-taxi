import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildUberLink, resolveFormat, isValidCoordinate } from '../js/uber-link.js';

const home = { label: 'Nach Hause', address: 'Alexanderplatz, 10178 Berlin', lat: 52.5219, lng: 13.4132 };

test('klassischer Universal Link enthält Ziel und aktuellen Standort', () => {
  const url = new URL(buildUberLink(home, 'ul'));
  assert.equal(url.origin + url.pathname, 'https://m.uber.com/ul/');
  assert.equal(url.searchParams.get('action'), 'setPickup');
  assert.equal(url.searchParams.get('pickup'), 'my_location');
  assert.equal(url.searchParams.get('dropoff[latitude]'), '52.5219');
  assert.equal(url.searchParams.get('dropoff[longitude]'), '13.4132');
  assert.equal(url.searchParams.get('dropoff[nickname]'), 'Nach Hause');
  assert.equal(url.searchParams.get('dropoff[formatted_address]'), 'Alexanderplatz, 10178 Berlin');
});

test('Leerzeichen werden als %20 kodiert, nicht als +', () => {
  const url = buildUberLink(home, 'ul');
  assert.ok(!url.includes('+'), url);
  assert.ok(url.includes('Nach%20Hause'), url);
});

test('echtes Plus-Zeichen bleibt erhalten', () => {
  const url = new URL(buildUberLink({ ...home, label: 'A+B' }, 'ul'));
  assert.equal(url.searchParams.get('dropoff[nickname]'), 'A+B');
});

test('App-Schema nutzt uber:// mit denselben Parametern', () => {
  const url = buildUberLink(home, 'scheme');
  assert.ok(url.startsWith('uber://?action=setPickup&pickup=my_location&'), url);
});

test('neues Format übergibt Ziel als JSON in drop[0]', () => {
  const url = new URL(buildUberLink(home, 'looking'));
  assert.equal(url.origin + url.pathname, 'https://m.uber.com/looking');
  assert.deepEqual(JSON.parse(url.searchParams.get('drop[0]')), {
    latitude: 52.5219,
    longitude: 13.4132,
    addressLine1: 'Nach Hause',
    addressLine2: 'Alexanderplatz, 10178 Berlin',
  });
});

test('ohne Adresse wird die Beschriftung als Adresse genutzt', () => {
  const url = new URL(buildUberLink({ ...home, address: '' }, 'ul'));
  assert.equal(url.searchParams.get('dropoff[formatted_address]'), 'Nach Hause');
});

test('ungültige Koordinaten und Formate werden abgelehnt', () => {
  assert.throws(() => buildUberLink({ ...home, lat: NaN }, 'ul'));
  assert.throws(() => buildUberLink({ ...home, lat: 91 }, 'ul'));
  assert.throws(() => buildUberLink(home, 'gibtsnicht'));
  assert.equal(isValidCoordinate(0, 0), true);
  assert.equal(isValidCoordinate(-90, 180), true);
});

test('fester Abholort ersetzt my_location (für Bestellung durch die Familie)', () => {
  const pickup = { lat: 52.5, lng: 13.4, label: 'Abholort' };
  const url = new URL(buildUberLink(home, 'ul', pickup));
  assert.equal(url.searchParams.get('pickup'), null);
  assert.equal(url.searchParams.get('pickup[latitude]'), '52.5');
  assert.equal(url.searchParams.get('pickup[longitude]'), '13.4');
  assert.equal(url.searchParams.get('dropoff[latitude]'), '52.5219');
  const looking = new URL(buildUberLink(home, 'looking', pickup));
  assert.equal(JSON.parse(looking.searchParams.get('pickup')).latitude, 52.5);
  assert.throws(() => buildUberLink(home, 'ul', { lat: 999, lng: 0 }));
});

test('auto wählt uber:// auf iPhone/iPad, sonst https', () => {
  assert.equal(resolveFormat('auto', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }), 'scheme');
  assert.equal(resolveFormat('auto', { userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 5 }), 'scheme');
  assert.equal(resolveFormat('auto', { userAgent: 'Mozilla/5.0 (Linux; Android 15)' }), 'ul');
  assert.equal(resolveFormat('auto', {}), 'ul');
  assert.equal(resolveFormat('looking', { userAgent: 'iPhone' }), 'looking');
});
