import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  topics, isValidChannel, randomChannel, replyPageUrl, buildHelpRequest, buildReply,
  parseRequestFromClick, parseNdjson, publish, poll, newestReplyWindowStart, isNewerThanSeen, NTFY_SERVER,
  buildRideStart, buildRideNotOpened, buildRideArrived, distanceMeters, isAtDestination, roughDurationS,
  routeDurationS,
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
  assert.equal(replyPageUrl(baseUrl, channel, 'KC123'), `https://example.github.io/oma-taxi/antworten.html#t=${channel}&k=KC123`);
  const req = buildHelpRequest({ person: '', dest, position: null, channel, baseUrl, keyCheck: 'KC123' });
  assert.equal(new URLSearchParams(new URL(req.click).hash.slice(1)).get('k'), 'KC123');
  assert.equal(parseRequestFromClick(req.click).dest.label, 'Nach Hause');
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
  assert.deepEqual(buildReply(channel, 'Auto kommt', 'sig1-1-x'), {
    topic: `${channel}-antwort`, message: 'Auto kommt', tags: ['sig1-1-x'],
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
  // text/plain: kein CORS-Preflight nötig
  assert.match(call.opts.headers['Content-Type'], /^text\/plain/);
  assert.equal(call.opts.keepalive, false);
  await publish({}, ok, { keepalive: true });
  assert.equal(call.opts.keepalive, true);
  await assert.rejects(publish({}, async () => ({ ok: false, status: 429 })), /429/);
});

test('poll liest nur echte Nachrichten', async () => {
  let url;
  const body = '{"event":"open"}\n{"event":"message","message":"hi","time":1}\n{"event":"keepalive"}\n';
  const msgs = await poll('thema', '90s', async (u) => { url = u; return { ok: true, text: async () => body }; });
  assert.equal(url, `${NTFY_SERVER}/thema/json?poll=1&since=90s`);
  assert.deepEqual(msgs, [{ event: 'message', message: 'hi', time: 1 }]);
});

test('Antwort-Zeitfenster: ab zuletzt gesehen, höchstens 30 Minuten zurück', () => {
  const now = 1_800_000_000_000; // ms
  const nowS = now / 1000;
  assert.equal(newestReplyWindowStart(null, now), nowS - 1800);
  assert.equal(newestReplyWindowStart({ id: 'a', time: nowS - 60 }, now), nowS - 60);
  assert.equal(newestReplyWindowStart({ id: 'a', time: nowS - 99999 }, now), nowS - 1800);
});

test('bereits gesehene Antworten werden nicht erneut angezeigt', () => {
  const seen = { id: 'abc', time: 100 };
  assert.equal(isNewerThanSeen({ id: 'abc', time: 100 }, seen), false);
  assert.equal(isNewerThanSeen({ id: 'old', time: 99 }, seen), false);
  assert.equal(isNewerThanSeen({ id: 'xyz', time: 100 }, seen), true);
  assert.equal(isNewerThanSeen({ id: 'new', time: 101 }, seen), true);
  assert.equal(isNewerThanSeen({ id: 'any', time: 1 }, null), true);
});

// ---------- Fahrten melden ----------

const start = { lat: 52.5254, lng: 13.3796 }; // Charité
const noEmoji = (text) => !/\p{Extended_Pictographic}/u.test(text);

test('Fahrt-Start: Ziel, Fahrtzeit, Standort, ohne Emojis', () => {
  const now = Date.UTC(2026, 11, 16, 13, 0);
  const msg = buildRideStart({
    person: 'Oma Erna', dest, position: { ...start, accuracy: 18 }, durationS: 482, channel, baseUrl, nowMs: now,
  });
  assert.equal(msg.topic, `${channel}-hilfe`);
  assert.equal(msg.title, 'Oma Erna bestellt eine Fahrt');
  assert.equal(msg.priority, 3);
  assert.match(msg.message, /Ziel: Nach Hause \(Alexanderplatz/);
  assert.match(msg.message, /Fahrtzeit: ca\. 8 Min\., Ankunft etwa \d\d:\d\d Uhr/);
  assert.match(msg.message, /Standort: https:\/\/www\.google\.com\/maps\?q=52\.5254,13\.3796 \(±18 m\)/);
  assert.equal(msg.actions[0].label, 'Standort');
  assert.deepEqual(parseRequestFromClick(msg.click).pickup, { ...start, label: 'Abholort' });
  assert.ok(noEmoji(msg.title + msg.message) && !msg.tags);
});

test('Fahrt-Start ohne Standort: keine Fahrtzeit, kein Standort-Knopf', () => {
  const msg = buildRideStart({ person: '', dest, position: null, durationS: null, channel, baseUrl });
  assert.equal(msg.title, 'Oma bestellt eine Fahrt');
  assert.doesNotMatch(msg.message, /Fahrtzeit/);
  assert.match(msg.message, /Standort: unbekannt/);
  assert.deepEqual(msg.actions.map((a) => a.label), ['Antworten']);
});

test('Uber nicht aufgegangen: höhere Priorität, Link zur Antwort-Seite', () => {
  const msg = buildRideNotOpened({ person: 'Erna', dest, channel, baseUrl });
  assert.equal(msg.title, 'Uber ist bei Erna nicht aufgegangen');
  assert.equal(msg.priority, 4);
  assert.equal(parseRequestFromClick(msg.click).dest.label, 'Nach Hause');
});

test('Ankunft: automatisch erkannt oder per Knopf', () => {
  const ride = { dest, startedAt: Date.UTC(2026, 11, 16, 13, 0) };
  const auto = buildRideArrived({ person: 'Erna', ride, position: { ...dest, accuracy: 10 }, how: 'auto', channel });
  assert.equal(auto.title, 'Erna ist angekommen');
  assert.match(auto.message, /Automatisch erkannt/);
  assert.match(auto.message, /Losgefahren gegen \d\d:\d\d Uhr, Ankunft gemeldet um \d\d:\d\d Uhr/);
  assert.match(auto.click, /maps\?q=52\.5219,13\.4132/);
  const button = buildRideArrived({ person: '', ride, position: null, how: 'button', channel });
  assert.equal(button.title, 'Oma ist angekommen');
  assert.match(button.message, /„Bist du angekommen\?“ auf „Ja“ getippt/);
  assert.equal(button.click, undefined);
  assert.ok(noEmoji(auto.message + button.message));
});

test('Entfernung und Ankunfts-Erkennung', () => {
  const d = distanceMeters(start, dest); // Charité → Alexanderplatz, Luftlinie ca. 2,3 km
  assert.ok(d > 2200 && d < 2450, String(d));
  assert.equal(isAtDestination(null, dest), false);
  assert.equal(isAtDestination({ lat: 52.5225, lng: 13.4132, accuracy: 15 }, dest), true); // ~70 m
  assert.equal(isAtDestination({ lat: 52.5260, lng: 13.4132, accuracy: 15 }, dest), false); // ~450 m
  // ungenauer Standort im Gebäude: Radius wächst mit, höchstens auf das Doppelte
  assert.equal(isAtDestination({ lat: 52.5260, lng: 13.4132, accuracy: 200 }, dest), true);
  assert.equal(isAtDestination({ lat: 52.5280, lng: 13.4132, accuracy: 5000 }, dest), false); // ~680 m
});

test('Fahrzeit: Routendienst, sonst grobe Schätzung', async () => {
  let url;
  const ok = async (u) => { url = u; return { ok: true, json: async () => ({ code: 'Ok', routes: [{ duration: 482.1 }] }) }; };
  assert.equal(await routeDurationS(start, dest, ok), 482.1);
  assert.match(url, /driving\/13\.3796,52\.5254;13\.4132,52\.5219\?overview=false$/);
  await assert.rejects(routeDurationS(start, dest, async () => ({ ok: true, json: async () => ({ code: 'NoRoute' }) })));
  await assert.rejects(routeDurationS(start, dest, async () => ({ ok: false, status: 429 })), /429/);
  const rough = roughDurationS(start, dest); // ~2,3 km × 1,4 bei 25 km/h ≈ 7–8 Min.
  assert.ok(rough > 400 && rough < 500, String(rough));
});
