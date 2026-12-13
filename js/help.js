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

export function replyPageUrl(baseUrl, channel) {
  return new URL('antworten.html', baseUrl).href + '#t=' + channel;
}

// Baut die Push-Nachricht an die Familie. Die Ziel- und Standortdaten stecken
// zusätzlich maschinenlesbar im Klick-Link (Parameter r), damit die
// Antwort-Seite daraus einen fertigen Uber-Link bauen kann.
export function buildHelpRequest({ person, dest, position, channel, baseUrl }) {
  const lines = [`Ziel: ${dest.label}${dest.address ? ` (${dest.address})` : ''}`];
  if (position) {
    lines.push(`Standort: https://www.google.com/maps?q=${position.lat},${position.lng}` +
      (position.accuracy ? ` (±${Math.round(position.accuracy)} m)` : ''));
  } else {
    lines.push('Standort: unbekannt – bitte nachfragen');
  }
  const data = {
    d: { label: dest.label, address: dest.address || '', lat: dest.lat, lng: dest.lng },
    p: position ? { lat: position.lat, lng: position.lng } : null,
  };
  const click = replyPageUrl(baseUrl, channel) + '&r=' + encodeURIComponent(JSON.stringify(data));
  return {
    topic: topics(channel).help,
    title: `${person || 'Oma'} möchte fahren`,
    message: lines.join('\n'),
    tags: ['taxi'],
    priority: 5,
    click,
    actions: [{ action: 'view', label: 'Antworten', url: click }],
  };
}

export function buildReply(channel, text) {
  return { topic: topics(channel).reply, message: text, tags: ['speech_balloon'] };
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

export async function publish(payload, fetchFn = fetch) {
  const res = await fetchFn(NTFY_SERVER + '/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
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
