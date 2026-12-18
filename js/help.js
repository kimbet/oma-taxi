// Hilferuf über ntfy.sh (kostenloser Push-Dienst, kein eigener Server nötig).
//
// Ablauf: Omas App veröffentlicht eine Nachricht im Thema „<kanal>-hilfe“.
// Die Familie hat dieses Thema in der ntfy-App abonniert und bekommt eine
// Push-Nachricht. Antworten gehen an „<kanal>-antwort“, das Omas App abfragt.
//
// Wichtig: Wer den Kanal-Code kennt, kann mitlesen. Deshalb ist er ein langer
// Zufallswert und steht nur im localStorage, nie im Code.

export const NTFY_SERVER = 'https://ntfy.sh';

export function topics(channel) {
  return { help: `${channel}-hilfe`, reply: `${channel}-antwort` };
}

// ntfy erlaubt [-_A-Za-z0-9]{1,64}; „-antwort“ braucht 8 Zeichen davon.
export function isValidChannel(channel) {
  return typeof channel === 'string' && /^[a-z0-9-]{12,56}$/.test(channel);
}

const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'; // 32 Zeichen, ohne l/o/0/1

export function randomChannel(rng = globalThis.crypto) {
  const bytes = new Uint8Array(20);
  rng.getRandomValues(bytes);
  // 256 ist durch 32 teilbar, daher ist jedes Zeichen gleich wahrscheinlich.
  return 'oma-' + Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

// keyCheck (k): Prüfwert zum Familien-Passwort, damit die Antwort-Seite ein
// falsch eingegebenes Passwort sofort erkennt. Das Passwort selbst steht nie im Link.
export function replyPageUrl(baseUrl, channel, keyCheck = '') {
  return new URL('antworten.html', baseUrl).href + '#t=' + channel + (keyCheck ? '&k=' + keyCheck : '');
}

// Ziel und Standort stecken zusätzlich maschinenlesbar im Klick-Link
// (Parameter r), damit die Antwort-Seite daraus einen Uber-Link bauen kann.
function requestClick({ dest, position, channel, baseUrl, keyCheck }) {
  const data = {
    d: { label: dest.label, address: dest.address || '', lat: dest.lat, lng: dest.lng },
    p: position ? { lat: position.lat, lng: position.lng } : null,
  };
  return replyPageUrl(baseUrl, channel, keyCheck) + '&r=' + encodeURIComponent(JSON.stringify(data));
}

function destLine(dest) {
  return `Ziel: ${dest.label}${dest.address ? ` (${dest.address})` : ''}`;
}

function positionLine(position, unknownText) {
  if (!position) return `Standort: ${unknownText}`;
  return `Standort: ${mapsUrl(position)}` +
    (position.accuracy ? ` (±${Math.round(position.accuracy)} m)` : '');
}

export function mapsUrl(p) {
  return `https://www.google.com/maps?q=${p.lat},${p.lng}`;
}

// Uhrzeit als „14:05“ in der Zeitzone des Geräts.
export function clock(ms) {
  return new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}

function durationLine(durationS, nowMs) {
  if (!(durationS > 0)) return null;
  const minutes = Math.max(1, Math.round(durationS / 60));
  return `Fahrtzeit: ca. ${minutes} Min., Ankunft etwa ${clock(nowMs + durationS * 1000)} Uhr ` +
    '(geschätzt, ohne Wartezeit aufs Auto)';
}

// Baut die Push-Nachricht an die Familie, wenn Oma um Hilfe bittet.
export function buildHelpRequest({
  person, dest, position, channel, baseUrl, keyCheck = '', durationS = null, nowMs = Date.now(),
}) {
  const lines = [destLine(dest), durationLine(durationS, nowMs), positionLine(position, 'unbekannt – bitte nachfragen')];
  const click = requestClick({ dest, position, channel, baseUrl, keyCheck });
  return {
    topic: topics(channel).help,
    title: `${person || 'Oma'} möchte fahren`,
    message: lines.filter(Boolean).join('\n'),
    priority: 5,
    click,
    actions: [{ action: 'view', label: 'Antworten', url: click }],
  };
}

// signature: Tag aus signReply (js/secure.js). Omas App zeigt nur signierte Antworten.
export function buildReply(channel, text, signature) {
  return { topic: topics(channel).reply, message: text, tags: [signature] };
}

// ---------- Fahrten melden ----------
// Omas App weiß nur, dass sie einen Ziel-Knopf gedrückt hat und Uber aufging.
// Ob die Fahrt in Uber wirklich bestätigt wurde, kann sie nicht sehen.

export function buildRideStart({
  person, dest, position, durationS, channel, baseUrl, keyCheck = '', nowMs = Date.now(),
}) {
  const lines = [
    destLine(dest),
    durationLine(durationS, nowMs),
    positionLine(position, 'unbekannt'),
    'Uber ist geöffnet. Ob die Fahrt dort bestätigt wurde, zeigt nur Uber.',
  ];
  const click = requestClick({ dest, position, channel, baseUrl, keyCheck });
  const actions = [{ action: 'view', label: 'Antworten', url: click }];
  if (position) actions.unshift({ action: 'view', label: 'Standort', url: mapsUrl(position) });
  return {
    topic: topics(channel).help,
    title: `${person || 'Oma'} bestellt eine Fahrt`,
    message: lines.filter(Boolean).join('\n'),
    priority: 3,
    click,
    actions,
  };
}

export function buildRideNotOpened({ person, dest, channel, baseUrl, keyCheck = '' }) {
  const click = requestClick({ dest, position: null, channel, baseUrl, keyCheck });
  return {
    topic: topics(channel).help,
    title: `Uber ist bei ${person || 'Oma'} nicht aufgegangen`,
    message: `${destLine(dest)}\nVielleicht anrufen oder die Fahrt für sie bestellen.`,
    priority: 4,
    click,
    actions: [{ action: 'view', label: 'Antworten', url: click }],
  };
}

// how: 'auto' = am Zielort erkannt, 'button' = Oma hat bei „Bist du angekommen?“ auf „Ja“ getippt.
export function buildRideArrived({ person, ride, position, how, channel, nowMs = Date.now() }) {
  const lines = [
    destLine(ride.dest),
    `Losgefahren gegen ${clock(ride.startedAt)} Uhr, Ankunft gemeldet um ${clock(nowMs)} Uhr`,
    how === 'button' ? 'Sie hat bei „Bist du angekommen?“ auf „Ja“ getippt.' : 'Automatisch erkannt: Ihr Handy ist am Zielort.',
  ];
  if (position) lines.push(positionLine(position, ''));
  return {
    topic: topics(channel).help,
    title: `${person || 'Oma'} ist angekommen`,
    message: lines.join('\n'),
    priority: 3,
    ...(position ? { click: mapsUrl(position) } : {}),
  };
}

// Luftlinie in Metern (Haversine).
export function distanceMeters(a, b) {
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

export const ARRIVAL_RADIUS_M = 300;

// Am Ziel, wenn innerhalb des Radius. Bei ungenauem Standort (z. B. ±150 m im
// Gebäude) wird der Radius entsprechend größer, höchstens aber 600 m.
export function isAtDestination(position, dest, radiusM = ARRIVAL_RADIUS_M) {
  if (!position) return false;
  const slack = Math.min(position.accuracy || 0, radiusM);
  return distanceMeters(position, dest) <= radiusM + slack;
}

// Notlösung, wenn der Routendienst nicht antwortet: Umweg-Faktor 1,4 auf die
// Luftlinie, Stadtverkehr mit 25 km/h.
export function roughDurationS(from, to) {
  return Math.round((distanceMeters(from, to) * 1.4) / (25 / 3.6));
}

// Fahrzeit mit dem Auto laut OSRM (freier Routendienst auf OpenStreetMap-Basis,
// ohne Verkehrslage). Gibt Sekunden zurück.
export async function routeDurationS(from, to, fetchFn = fetch) {
  const url = `https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=false`;
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`Routendienst antwortet mit HTTP ${res.status}`);
  const data = await res.json();
  const seconds = data?.routes?.[0]?.duration;
  if (data?.code !== 'Ok' || !(seconds >= 0)) throw new Error('Keine Route gefunden');
  return seconds;
}

// Liest die Anfrage-Daten aus dem Klick-Link einer Hilfe-Nachricht.
export function parseRequestFromClick(click) {
  try {
    const raw = new URLSearchParams(new URL(click).hash.slice(1)).get('r');
    if (!raw) return null;
    const { d, p } = JSON.parse(raw);
    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
    return {
      dest: { label: String(d?.label ?? ''), address: String(d?.address ?? ''), lat: num(d?.lat), lng: num(d?.lng) },
      pickup: p ? { lat: num(p.lat), lng: num(p.lng), label: 'Abholort' } : null,
    };
  } catch {
    return null;
  }
}

export function parseNdjson(text) {
  return text.split('\n').filter((l) => l.trim()).flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });
}

// Als text/plain gesendet: ntfy liest den JSON-Text trotzdem, und der Browser
// muss vorher nicht nachfragen (kein CORS-Preflight). keepalive: Die Nachricht
// geht auch dann noch raus, wenn das iPhone gerade zu Uber wechselt.
export async function publish(payload, fetchFn = fetch, { keepalive = false } = {}) {
  const res = await fetchFn(NTFY_SERVER + '/', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    body: JSON.stringify(payload),
    keepalive,
  });
  if (!res.ok) throw new Error(`ntfy antwortet mit HTTP ${res.status}`);
  return res.json();
}

// since: Dauer wie „10m“/„90s“ oder Unix-Zeitstempel (siehe ntfy-Doku).
export async function poll(topic, since, fetchFn = fetch) {
  const url = `${NTFY_SERVER}/${topic}/json?poll=1&since=${encodeURIComponent(since)}`;
  const res = await fetchFn(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`ntfy antwortet mit HTTP ${res.status}`);
  return parseNdjson(await res.text()).filter((m) => m.event === 'message');
}

// Ab wann (Unix-Sekunden) Omas App nach Antworten fragt: ab der zuletzt
// gesehenen Nachricht, aber höchstens die letzten 30 Minuten. Ältere
// Nachrichten sind nicht mehr aktuell und sollen nicht plötzlich aufpoppen.
export const REPLY_WINDOW_S = 30 * 60;

export function newestReplyWindowStart(seen, nowMs, windowS = REPLY_WINDOW_S) {
  const windowStart = Math.floor(nowMs / 1000) - windowS;
  return Math.max(seen?.time ?? 0, windowStart);
}

// ntfy liefert bei since=<Zeitstempel> auch Nachrichten derselben Sekunde,
// darum zusätzlich über die ID filtern.
export function isNewerThanSeen(msg, seen) {
  if (!seen) return true;
  return msg.time > seen.time || (msg.time === seen.time && msg.id !== seen.id);
}
