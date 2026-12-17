// Familien-Passwort: schützt die Einrichtung und signiert Antworten an Oma.
//
// Warum: Wer den Kanal-Code kennt, kann bei ntfy.sh Nachrichten in Omas
// Antwort-Thema schreiben. Ohne Signatur könnte sich so jemand als Familie
// ausgeben („Nachricht von Anna: Ruf mich unter dieser Nummer an“). Darum
// zeigt Omas App nur Antworten, die mit dem Familien-Passwort signiert sind.
//
// Gespeichert wird nie das Passwort selbst, nur daraus abgeleitete Werte
// (PBKDF2). Alles läuft mit der eingebauten Web Crypto API, ohne Bibliothek.

const enc = new TextEncoder();
export const KDF_ITERATIONS = 150000;
export const MIN_PASSWORD_LENGTH = 8;
// Signierte Antworten gelten nur kurz, damit niemand alte Nachrichten später
// erneut einspielen kann.
export const MAX_SIGNATURE_AGE_S = 10 * 60;

const subtle = () => globalThis.crypto.subtle;

export function toBase64Url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text) {
  const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function pbkdf2(password, salt, iterations) {
  const base = await subtle().importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, 256);
  return new Uint8Array(bits);
}

// Vergleich ohne frühes Abbrechen (verrät nicht, ab welcher Stelle es abweicht).
function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// ---------- Passwort für die Einrichtung ----------

export async function makeVerifier(password, iterations = KDF_ITERATIONS) {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, iterations);
  return { salt: toBase64Url(salt), hash: toBase64Url(hash), iterations };
}

export async function checkPassword(password, verifier) {
  if (!verifier?.salt || !verifier?.hash || typeof password !== 'string') return false;
  try {
    const hash = await pbkdf2(password, fromBase64Url(verifier.salt), verifier.iterations || KDF_ITERATIONS);
    return sameBytes(hash, fromBase64Url(verifier.hash));
  } catch {
    return false;
  }
}

// ---------- Signierte Antworten ----------

// Omas Handy und die Antwort-Seite leiten aus Passwort + Kanal denselben
// Schlüssel ab. Der Kanal dient als Salz, darum passt er nur zu diesem Kanal.
export async function deriveReplyKey(password, channel, iterations = KDF_ITERATIONS) {
  return toBase64Url(await pbkdf2(password, enc.encode(`oma-taxi-reply|${channel}`), iterations));
}

async function hmac(keyB64, text) {
  const key = await subtle().importKey('raw', fromBase64Url(keyB64), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await subtle().sign('HMAC', key, enc.encode(text)));
}

// Kurzer Prüfwert, mit dem die Antwort-Seite merkt, ob das eingegebene
// Passwort zu Omas Handy passt. Verrät das Passwort nicht.
export async function keyCheck(keyB64) {
  return toBase64Url(await hmac(keyB64, 'oma-taxi-key-check')).slice(0, 12);
}

const SIG_PREFIX = 'sig1-';

export async function signReply(keyB64, channel, text, nowS = Math.floor(Date.now() / 1000)) {
  const sig = toBase64Url(await hmac(keyB64, `v1|${channel}|${nowS}|${text}`));
  return `${SIG_PREFIX}${nowS}-${sig}`;
}

// msg: Nachricht von ntfy ({ message, time, tags }).
export async function verifyReply(keyB64, channel, msg, maxAgeS = MAX_SIGNATURE_AGE_S) {
  if (!keyB64 || !msg || typeof msg.message !== 'string') return false;
  const tag = (msg.tags || []).find((t) => typeof t === 'string' && t.startsWith(SIG_PREFIX));
  const m = tag && /^sig1-(\d{9,11})-([A-Za-z0-9_-]{43})$/.exec(tag);
  if (!m) return false;
  const signedAt = Number(m[1]);
  // Zeit laut ntfy-Server muss zur signierten Zeit passen.
  if (typeof msg.time === 'number' && Math.abs(msg.time - signedAt) > maxAgeS) return false;
  try {
    const expected = await hmac(keyB64, `v1|${channel}|${signedAt}|${msg.message}`);
    return sameBytes(expected, fromBase64Url(m[2]));
  } catch {
    return false;
  }
}
