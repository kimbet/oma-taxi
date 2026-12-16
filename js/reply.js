// Antwort-Seite für die Familie: zeigt Omas Hilferufe und schickt Antworten.

import {
  isValidChannel, topics, poll, publish, buildReply, parseRequestFromClick,
} from './help.js';
import { buildUberLink, resolveFormat, isValidCoordinate } from './uber-link.js';

const CHANNEL_KEY = 'oma-taxi-reply-channel';
// Pro Durchlauf 2 Anfragen; ntfy.sh erlaubt im Schnitt etwa 1 pro 5 s.
const POLL_MS = 30000;
const $ = (id) => document.getElementById(id);

function getChannel() {
  const fromHash = new URLSearchParams(location.hash.slice(1)).get('t');
  if (isValidChannel(fromHash)) {
    localStorage.setItem(CHANNEL_KEY, fromHash);
    return fromHash;
  }
  const stored = localStorage.getItem(CHANNEL_KEY);
  return isValidChannel(stored) ? stored : null;
}

let channel = getChannel();

function formatTime(seconds) {
  return new Date(seconds * 1000).toLocaleString('de-DE', {
    weekday: 'short', hour: '2-digit', minute: '2-digit',
  }) + ' Uhr';
}

function link(text, href) {
  const a = document.createElement('a');
  a.textContent = text;
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}

function renderRequests(messages) {
  const box = $('requests');
  box.replaceChildren();
  if (messages.length === 0) {
    box.innerHTML = '<p class="help">Keine Meldungen in den letzten 24 Stunden.</p>';
    return;
  }
  const template = $('request-template');
  for (const msg of [...messages].reverse()) {
    const node = template.content.firstElementChild.cloneNode(true);
    const out = (name) => node.querySelector(`[data-out="${name}"]`);
    out('title').textContent = msg.title || 'Nachricht';
    out('time').textContent = formatTime(msg.time);
    out('message').textContent = msg.message;

    const req = msg.click ? parseRequestFromClick(msg.click) : null;
    const links = out('links');
    if (req?.pickup && isValidCoordinate(req.pickup.lat, req.pickup.lng)) {
      links.append(link('Omas Standort', `https://www.google.com/maps?q=${req.pickup.lat},${req.pickup.lng}`), ' · ');
    }
    if (req && isValidCoordinate(req.dest.lat, req.dest.lng)) {
      const pickup = req.pickup && isValidCoordinate(req.pickup.lat, req.pickup.lng) ? req.pickup : null;
      const url = buildUberLink(req.dest, resolveFormat('auto', navigator), pickup);
      links.append(link('In Uber vorbereiten', url));
      const note = document.createElement('p');
      note.className = 'help';
      note.textContent = pickup
        ? 'Öffnet Uber mit Omas Standort und Ziel. In Uber als Fahrgast Oma wählen (Familienprofil bzw. „Für jemand anderen bestellen“).'
        : 'Omas Standort ist unbekannt: Abholort in Uber selbst eintragen.';
      node.append(note);
    }
    box.append(node);
  }
}

async function refresh() {
  if (document.visibilityState !== 'visible') return;
  try {
    const [requests, replies] = await Promise.all([
      poll(topics(channel).help, '24h'),
      poll(topics(channel).reply, '24h'),
    ]);
    renderRequests(requests);
    const last = replies[replies.length - 1];
    $('last-reply').textContent = last ? `Zuletzt gesendet (${formatTime(last.time)}): ${last.message}` : '';
  } catch (err) {
    $('requests').innerHTML = '';
    const p = document.createElement('p');
    p.className = 'status error';
    p.textContent = `Laden fehlgeschlagen: ${err.message}`;
    $('requests').append(p);
  }
}

async function sendReply(text) {
  text = text.trim();
  if (!text) return;
  $('status').classList.remove('error');
  $('status').textContent = 'Sende …';
  try {
    await publish(buildReply(channel, text));
    $('status').textContent = 'Gesendet';
    $('reply-text').value = '';
    // ntfy.sh speichert Nachrichten mit kurzer Verzögerung, erst dann neu laden.
    setTimeout(refresh, 1500);
  } catch (err) {
    $('status').classList.add('error');
    $('status').textContent = `Senden fehlgeschlagen: ${err.message}`;
  }
}

function start() {
  $('no-channel').hidden = true;
  $('reply').hidden = false;
  document.querySelectorAll('[data-reply]').forEach((btn) => {
    btn.addEventListener('click', () => sendReply(btn.dataset.reply));
  });
  $('reply-send').addEventListener('click', () => sendReply($('reply-text').value));
  $('reply-text').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendReply($('reply-text').value);
  });
  document.addEventListener('visibilitychange', refresh);
  refresh();
  setInterval(refresh, POLL_MS);
}

if (channel) {
  start();
} else {
  $('no-channel').hidden = false;
  $('channel-save').addEventListener('click', () => {
    const value = $('channel-input').value.trim();
    if (!isValidChannel(value)) {
      alert('Das ist kein gültiger Kanal-Code.');
      return;
    }
    localStorage.setItem(CHANNEL_KEY, value);
    channel = value;
    start();
  });
}
