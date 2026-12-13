import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  topics, isValidChannel, randomChannel, replyPageUrl, buildHelpRequest, buildReply,
  parseRequestFromClick, parseNdjson, publish, poll, sinceDuration, NTFY_SERVER,
} from '../js/help.js';

const channel = 'oma-abcdefghijkmnpqrstu';
const dest = { label: 'Nach Hause', address: 'Alexanderplatz, 10178 Berlin', lat: 52.5219, lng: 13.4132 };
const baseUrl = 'https://example.github.io/oma-taxi/index.html';

test('Themen werden aus dem Kanal abgeleitet', () => {
  assert.deepEqual(topics(channel), { help: `${channel}-hilfe`, reply: `${channel}-antwort` });
});

test('Kanal-Codes: zufällig, gültig, nicht vorhersagbar', () => {
  const a = randomChannel();
  const b = randomChannel();
  assert.ok(isValidChannel(a), a);
  assert.notEqual(a, b);
  assert.match(a, /^oma-[a-z2-9]{20}$/);
  // Ergebnis mit festem Zufall ist deterministisch
  const fixed = { getRandomValues: (arr) => arr.fill(0) };
  assert.equal(randomChannel(fixed), 'oma-' + 'a'.repeat(20));
});

test('ungültige Kanal-Codes werden abgelehnt', () => {
  for (const bad of ['', 'kurz', 'GROSS-buchstaben-xyz', 'mit leerzeichen xyz', 'x'.repeat(57), null, 42]) {
    assert.equal(isValidChannel(bad), false, String(bad));
  }
});

test('Antwort-Seite liegt neben index.html und trägt den Kanal im Hash', () => {
  assert.equal(replyPageUrl(baseUrl, channel), `https://example.github.io/oma-taxi/antworten.html#t=${channel}`);
});

test('Hilferuf mit Standort', () => {
  const req = buildHelpRequest({ person: 'Oma Erna', dest, position: { lat: 52.5, lng: 13.4, accuracy: 12.4 }, channel, baseUrl });
  assert.equal(req.topic, `${channel}-hilfe`);
  assert.equal(req.title, 'Oma Erna möchte fahren');
  assert.equal(req.priority, 5);
  assert.match(req.message, /Ziel: Nach Hause \(Alexanderplatz, 10178 Berlin\)/);
  assert.match(req.message, /maps\?q=52\.5,13\.4 \(±12 m\)/);
  assert.equal(req.actions[0].url, req.click);
  const parsed = parseRequestFromClick(req.click);
  assert.deepEqual(parsed.dest, { label: 'Nach Hause', address: dest.address, lat: 52.5219, lng: 13.4132 });
  assert.deepEqual(parsed.pickup, { lat: 52.5, lng: 13.4, label: 'Abholort' });
  // Kanal bleibt im Klick-Link erhalten
  assert.equal(new URLSearchParams(new URL(req.click).hash.slice(1)).get('t'), channel);
});

test('Hilferuf ohne Standort und ohne Namen', () => {
  const req = buildHelpRequest({ person: '', dest, position: null, channel, baseUrl });
  assert.equal(req.title, 'Oma möchte fahren');
  assert.match(req.message, /Standort: unbekannt/);
  assert.equal(parseRequestFromClick(req.click).pickup, null);
});

test('kaputte oder fremde Klick-Links ergeben null bzw. ungültige Zahlen', () => {
  assert.equal(parseRequestFromClick('keine url'), null);
  assert.equal(parseRequestFromClick('https://x.de/antworten.html#t=abc'), null);
  assert.equal(parseRequestFromClick('https://x.de/#r=%7Bkaputt'), null);
  const evil = parseRequestFromClick('https://x.de/#r=' + encodeURIComponent(JSON.stringify({ d: { label: '<b>', lat: '1', lng: 2 } })));
  assert.ok(Number.isNaN(evil.dest.lat));
});

test('Antwort geht an das Antwort-Thema', () => {
  assert.deepEqual(buildReply(channel, 'Auto kommt'), {
    topic: `${channel}-antwort`, message: 'Auto kommt', tags: ['speech_balloon'],
  });
});

test('NDJSON: leere und kaputte Zeilen werden übersprungen', () => {
  assert.deepEqual(parseNdjson('{"a":1}\n\nkaputt\n{"b":2}\n'), [{ a: 1 }, { b: 2 }]);
});

test('publish schickt JSON an ntfy und meldet Fehler', async () => {
  let call;
  const ok = async (url, opts) => { call = { url, opts }; return { ok: true, json: async () => ({ id: 'x' }) }; };
  assert.deepEqual(await publish({ topic: 't', message: 'm' }, ok), { id: 'x' });
  assert.equal(call.url, NTFY_SERVER + '/');
  assert.equal(call.opts.method, 'POST');
  assert.deepEqual(JSON.parse(call.opts.body), { topic: 't', message: 'm' });
  await assert.rejects(publish({}, async () => ({ ok: false, status: 429 })), /429/);
});

test('poll liest nur echte Nachrichten', async () => {
  let url;
  const body = '{"event":"open"}\n{"event":"message","message":"hi","time":1}\n{"event":"keepalive"}\n';
  const msgs = await poll('thema', '90s', async (u) => { url = u; return { ok: true, text: async () => body }; });
  assert.equal(url, `${NTFY_SERVER}/thema/json?poll=1&since=90s`);
  assert.deepEqual(msgs, [{ event: 'message', message: 'hi', time: 1 }]);
});

test('sinceDuration rechnet Sekunden plus Puffer', () => {
  assert.equal(sinceDuration(1000, 31000), '90s');
  assert.equal(sinceDuration(5000, 1000, 0), '1s');
});
