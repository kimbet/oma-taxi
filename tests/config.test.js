import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCoords, normalizeConfig, isUsable, MAX_DESTINATIONS, DEMO_CONFIG, exportableConfig,
} from '../js/config.js';

test('Koordinaten aus Google Maps (Punkt, Komma-getrennt)', () => {
  assert.deepEqual(parseCoords('52.5219, 13.4132'), { lat: 52.5219, lng: 13.4132 });
  assert.deepEqual(parseCoords('  52.5219,13.4132 '), { lat: 52.5219, lng: 13.4132 });
});

test('Koordinaten mit deutschem Dezimalkomma', () => {
  assert.deepEqual(parseCoords('52,5219 13,4132'), { lat: 52.5219, lng: 13.4132 });
  assert.deepEqual(parseCoords('52,5219; 13,4132'), { lat: 52.5219, lng: 13.4132 });
});

test('ganze Zahlen und negative Werte', () => {
  assert.deepEqual(parseCoords('52, 13'), { lat: 52, lng: 13 });
  assert.deepEqual(parseCoords('-33.86, 151.2'), { lat: -33.86, lng: 151.2 });
});

test('Unsinn und Werte außerhalb des Bereichs ergeben null', () => {
  for (const bad of ['', 'Berlin', '52.5', '95, 13', '52, 200', null, undefined]) {
    assert.equal(parseCoords(bad), null, String(bad));
  }
});

test('normalizeConfig verkraftet kaputte Daten', () => {
  const cfg = normalizeConfig({ contact: 'x', linkFormat: 'evil', destinations: [{ label: 5 }] });
  assert.equal(cfg.contact.name, '');
  assert.equal(cfg.linkFormat, 'auto');
  assert.equal(cfg.destinations.length, 1);
  assert.equal(isUsable(cfg.destinations[0]), false);
  assert.deepEqual(normalizeConfig(null).destinations, []);
});

test('normalizeConfig begrenzt Anzahl der Ziele und Länge der Beschriftung', () => {
  const many = Array.from({ length: 9 }, () => ({ label: 'x'.repeat(50), lat: 1, lng: 1 }));
  const cfg = normalizeConfig({ destinations: many });
  assert.equal(cfg.destinations.length, MAX_DESTINATIONS);
  assert.equal(cfg.destinations[0].label.length, 24);
});

test('Hilferuf-Einstellungen: sichere Standardwerte', () => {
  const cfg = normalizeConfig({});
  assert.equal(cfg.mode, 'uber');
  assert.deepEqual(cfg.help, {
    person: '', channel: '', sendLocation: true, reportRides: true, replyKey: '', keyCheck: '',
  });
  assert.equal(cfg.security, null);
  const set = normalizeConfig({
    mode: 'familie', help: { person: ' Erna ', channel: 'oma-x', sendLocation: false, reportRides: false },
  });
  assert.equal(set.mode, 'familie');
  assert.deepEqual(set.help, {
    person: 'Erna', channel: 'oma-x', sendLocation: false, reportRides: false, replyKey: '', keyCheck: '',
  });
  assert.equal(normalizeConfig({ mode: 'quatsch' }).mode, 'uber');
});

test('Demo-Ziele sind alle gültig', () => {
  assert.ok(DEMO_CONFIG.destinations.every(isUsable));
});

test('alte Emoji-Symbole werden auf Linien-Symbole umgestellt', () => {
  const cfg = normalizeConfig({
    destinations: [
      { label: 'A', icon: '🏠', lat: 1, lng: 1 },
      { label: 'B', icon: 'doctor', lat: 1, lng: 1 },
      { label: 'C', icon: '🦄', lat: 1, lng: 1 },
    ],
  });
  assert.deepEqual(cfg.destinations.map((d) => d.icon), ['home', 'doctor', '']);
});

test('Passwort-Prüfwert und Schlüssel bleiben erhalten, fehlen aber in der Sicherung', () => {
  const cfg = normalizeConfig({
    security: { salt: 'abc', hash: 'def', iterations: 150000 },
    help: { channel: 'oma-x', replyKey: 'KEY', keyCheck: 'KC' },
  });
  assert.deepEqual(cfg.security, { salt: 'abc', hash: 'def', iterations: 150000 });
  assert.equal(cfg.help.replyKey, 'KEY');
  const out = exportableConfig(cfg);
  assert.equal('security' in out, false);
  assert.equal('replyKey' in out.help, false);
  assert.equal('keyCheck' in out.help, false);
  assert.equal(out.help.channel, 'oma-x');
  // Kaputter Prüfwert wird verworfen
  assert.equal(normalizeConfig({ security: { salt: '', hash: 'x' } }).security, null);
});
