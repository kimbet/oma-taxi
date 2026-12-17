import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  makeVerifier, checkPassword, deriveReplyKey, keyCheck, signReply, verifyReply,
  toBase64Url, fromBase64Url, KDF_ITERATIONS,
} from '../js/secure.js';

const channel = 'oma-abcdefghijkmnpqrstu';
const FAST = 1000; // wenige Runden, damit die Tests schnell laufen

test('Base64url hin und zurück', () => {
  const bytes = Uint8Array.from([0, 1, 250, 251, 252, 253, 254, 255]);
  const text = toBase64Url(bytes);
  assert.match(text, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(fromBase64Url(text), bytes);
});

test('Passwort-Prüfung: richtig, falsch, kaputt', async () => {
  const v = await makeVerifier('Rosen im Garten 1950', FAST);
  assert.equal(v.iterations, FAST);
  assert.equal(await checkPassword('Rosen im Garten 1950', v), true);
  assert.equal(await checkPassword('rosen im garten 1950', v), false);
  assert.equal(await checkPassword('', v), false);
  assert.equal(await checkPassword('x', null), false);
  assert.equal(await checkPassword('x', { salt: '!!', hash: '!!' }), false);
  // Gleiches Passwort, anderes Salz → anderer Hash
  const v2 = await makeVerifier('Rosen im Garten 1950', FAST);
  assert.notEqual(v.hash, v2.hash);
  assert.equal(KDF_ITERATIONS >= 100000, true);
});

test('Antwort-Schlüssel hängt von Passwort und Kanal ab', async () => {
  const a = await deriveReplyKey('geheimes Passwort', channel, FAST);
  assert.equal(a, await deriveReplyKey('geheimes Passwort', channel, FAST));
  assert.notEqual(a, await deriveReplyKey('anderes Passwort', channel, FAST));
  assert.notEqual(a, await deriveReplyKey('geheimes Passwort', 'oma-anderer-kanal-xyz', FAST));
  assert.equal(fromBase64Url(a).length, 32);
  const k = await keyCheck(a);
  assert.equal(k.length, 12);
  assert.equal(k, await keyCheck(a));
  assert.notEqual(k, await keyCheck(await deriveReplyKey('anderes Passwort', channel, FAST)));
});

test('signierte Antwort wird erkannt, Fälschungen nicht', async () => {
  const key = await deriveReplyKey('geheimes Passwort', channel, FAST);
  const now = 1797500000;
  const tag = await signReply(key, channel, 'Das Auto ist bestellt.', now);
  assert.match(tag, /^sig1-1797500000-[A-Za-z0-9_-]{43}$/);
  const msg = { message: 'Das Auto ist bestellt.', time: now + 1, tags: [tag] };
  assert.equal(await verifyReply(key, channel, msg), true);

  // Text verändert
  assert.equal(await verifyReply(key, channel, { ...msg, message: 'Ruf mich unter 0151 an.' }), false);
  // ohne Signatur (z. B. von jemandem, der nur den Kanal-Code kennt)
  assert.equal(await verifyReply(key, channel, { ...msg, tags: [] }), false);
  assert.equal(await verifyReply(key, channel, { message: 'x', time: now }), false);
  // falsches Passwort
  const wrong = await deriveReplyKey('falsch', channel, FAST);
  assert.equal(await verifyReply(wrong, channel, msg), false);
  // anderer Kanal
  assert.equal(await verifyReply(key, 'oma-anderer-kanal-xyz', msg), false);
  // alte Nachricht erneut eingespielt (Server-Zeit passt nicht zur signierten Zeit)
  assert.equal(await verifyReply(key, channel, { ...msg, time: now + 3600 }), false);
  // kein Schlüssel auf Omas Handy → nichts anzeigen
  assert.equal(await verifyReply('', channel, msg), false);
});
