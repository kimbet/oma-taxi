// Startseite für Oma: große Ziel-Knöpfe.
// Modus „uber“: Knopf öffnet Uber mit fertigem Ziel.
// Modus „familie“: Knopf schickt einen Hilferuf, die Familie bestellt.

import { loadConfig, isUsable } from './config.js';
import { buildUberLink, resolveFormat } from './uber-link.js';
import {
  buildHelpRequest, isValidChannel, publish, poll, topics, newestReplyWindowStart, isNewerThanSeen,
} from './help.js';
import { icon } from './icons.js';

const LONG_PRESS_MS = 2000;
const UBER_OPEN_TIMEOUT_MS = 4000;
const POLL_MS = 5000;
const LOCATION_TIMEOUT_MS = 15000;
const PENDING_KEY = 'oma-taxi-pending';
const SEEN_KEY = 'oma-taxi-reply-seen';
const PENDING_MAX_AGE_MS = 3 * 60 * 60 * 1000;

const config = loadConfig();
const $ = (id) => document.getElementById(id);
const contactName = config.contact.name || 'Die Familie';
const helpReady = !config.demo && isValidChannel(config.help.channel);
const mode = helpReady && config.mode === 'familie' ? 'familie' : 'uber';

// ---------- Startseite ----------

function render() {
  const destinations = config.destinations.filter(isUsable);
  if (destinations.length === 0) {
    $('hint').hidden = true;
    $('destinations').hidden = true;
    $('not-configured').hidden = false;
    return;
  }
  if (mode === 'familie') {
    $('hint').textContent = `Knopf drücken. ${contactName} bekommt Bescheid und bestellt das Auto.`;
  }

  const format = resolveFormat(config.linkFormat, navigator);
  for (const dest of destinations) {
    const a = document.createElement('a');
    a.className = 'btn btn-dest';
    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = dest.label;
    if (dest.icon) a.append(icon(dest.icon));
    a.append(label, icon('chevron', 'chevron'));

    if (mode === 'uber') {
      a.href = buildUberLink(dest, format);
      // Kein preventDefault: Ein echter Link-Klick ist der zuverlässigste Weg,
      // damit das Handy die Uber-App öffnet.
      a.addEventListener('click', () => showOpening(dest));
    } else {
      a.href = '#';
      a.addEventListener('click', (e) => {
        e.preventDefault();
        requestHelp(dest);
      });
    }
    $('destinations').append(a);
  }

  if (config.contact.name || config.contact.phone) {
    setupCallLink($('call'));
    $('call').hidden = false;
  }
}

function setupCallLink(el) {
  const text = document.createElement('span');
  text.textContent = `${config.contact.name || 'Hilfe'} anrufen`;
  el.replaceChildren(icon('phone'), text);
  if (config.contact.phone) {
    el.href = 'tel:' + config.contact.phone.replace(/[^\d+]/g, '');
  } else {
    el.href = '#';
    el.addEventListener('click', (e) => e.preventDefault());
  }
}

// ---------- Overlay (Statusanzeige) ----------

let overlayState = null; // null | opening | notopened | sending | pending | reply | error
let currentDest = null;

// Symbol über dem Text: Ladekreis beim Warten, sonst ein Linien-Symbol.
const OVERLAY_ICONS = {
  opening: 'spinner', sending: 'spinner', notopened: 'alert', error: 'alert', pending: 'check', reply: 'message',
};

function setOverlay(state, { title, sub = '', help = false, call = false }) {
  overlayState = state;
  const kind = OVERLAY_ICONS[state];
  const box = $('overlay-icon');
  box.className = 'overlay-icon' + (kind === 'spinner' ? ' spinner' : '');
  box.replaceChildren();
  if (kind && kind !== 'spinner') box.append(icon(kind));
  $('overlay-title').textContent = title;
  $('overlay-sub').textContent = sub;
  $('overlay-help').hidden = !help;
  $('overlay-call').hidden = !(call && config.contact.phone);
  $('overlay-close').hidden = state === 'sending';
  $('overlay-close').textContent = state === 'reply' ? 'OK' : 'Zurück';
  $('overlay').hidden = false;
}

function closeOverlay() {
  if (overlayState === 'reply' && shownReply) markSeen(shownReply);
  overlayState = null;
  shownReply = null;
  $('overlay').hidden = true;
  clearTimeout(openTimer);
  localStorage.removeItem(PENDING_KEY);
}

// ---------- Modus „uber“ ----------

let openTimer;
let leftPage = false;

function showOpening(dest) {
  currentDest = dest;
  leftPage = false;
  setOverlay('opening', { title: 'Uber wird geöffnet …', sub: 'Dort auf „Bestätigen“ tippen.' });
  clearTimeout(openTimer);
  // Ist die Seite nach ein paar Sekunden noch sichtbar, ging Uber nicht auf.
  openTimer = setTimeout(() => {
    if (overlayState === 'opening' && !leftPage) showNotOpened();
  }, UBER_OPEN_TIMEOUT_MS);
}

function showNotOpened() {
  setOverlay('notopened', {
    title: 'Uber ist nicht aufgegangen.',
    sub: helpReady ? `${contactName} kann das Auto für dich bestellen.` : '',
    help: helpReady,
    call: true,
  });
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    leftPage = true;
    return;
  }
  // Zurück aus Uber: wieder die Startseite zeigen.
  if (overlayState === 'opening') closeOverlay();
  // App wieder im Vordergrund: sofort nach neuen Nachrichten schauen.
  checkReplies();
});

// ---------- Hilferuf ----------

function getPosition() {
  return new Promise((resolve) => {
    if (!config.help.sendLocation || !navigator.geolocation) return resolve(null);
    // Eigenes Zeitlimit, weil iOS das Warten auf die Erlaubnis nicht mitzählt.
    const timer = setTimeout(() => resolve(null), LOCATION_TIMEOUT_MS);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        clearTimeout(timer);
        resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy });
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  });
}

async function requestHelp(dest) {
  if (overlayState === 'sending') return;
  clearTimeout(openTimer);
  setOverlay('sending', { title: `${contactName} bekommt Bescheid …` });
  const position = await getPosition();
  try {
    await publish(buildHelpRequest({
      person: config.help.person,
      dest,
      position,
      channel: config.help.channel,
      baseUrl: location.href,
    }));
    const pending = { sentAt: Date.now(), label: dest.label };
    localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
    showPending(pending);
  } catch {
    setOverlay('error', {
      title: 'Das hat leider nicht geklappt.',
      sub: config.contact.phone ? `Bitte ${contactName} anrufen.` : 'Bitte später noch einmal versuchen.',
      call: true,
    });
  }
}

function showPending(pending) {
  setOverlay('pending', {
    title: `${contactName} weiß Bescheid.`,
    sub: `Ziel: ${pending.label}. Die Antwort erscheint hier.`,
    call: true,
  });
  checkReplies();
}

function formatTime(ms) {
  return new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr';
}

// ---------- Nachrichten der Familie ----------
// Jede neue Nachricht im Antwort-Thema wird groß angezeigt, auch ohne vorherigen
// Hilferuf (z. B. „Ich hole dich um 15 Uhr ab“). Nach „OK“ gilt sie als gesehen.

let shownReply = null;

function loadSeen() {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY));
  } catch {
    return null;
  }
}

function markSeen(msg) {
  localStorage.setItem(SEEN_KEY, JSON.stringify({ id: msg.id, time: msg.time }));
}

function showReply(msg) {
  shownReply = msg;
  localStorage.removeItem(PENDING_KEY);
  setOverlay('reply', {
    title: msg.message,
    sub: `Nachricht von ${contactName}, ${formatTime(msg.time * 1000)}`,
    call: true,
  });
}

let checking = false;
async function checkReplies() {
  if (!helpReady || checking || document.visibilityState !== 'visible') return;
  // Nicht dazwischenfunken, während Uber öffnet oder ein Hilferuf gesendet wird.
  if (overlayState !== null && overlayState !== 'pending' && overlayState !== 'reply') return;
  checking = true;
  try {
    const seen = loadSeen();
    const sinceS = newestReplyWindowStart(seen, Date.now());
    const fresh = (await poll(topics(config.help.channel).reply, String(sinceS)))
      .filter((m) => isNewerThanSeen(m, seen));
    const last = fresh[fresh.length - 1];
    const canShow = overlayState === null || overlayState === 'pending' || overlayState === 'reply';
    if (last && canShow && last.id !== shownReply?.id) showReply(last);
  } catch {
    // Kein Netz: beim nächsten Durchlauf erneut versuchen.
  } finally {
    checking = false;
  }
}

function startWatchingReplies() {
  if (!helpReady) return;
  const loop = async () => {
    await checkReplies();
    setTimeout(loop, POLL_MS);
  };
  loop();
}

function restorePending() {
  if (!helpReady) return;
  try {
    const pending = JSON.parse(localStorage.getItem(PENDING_KEY));
    if (pending && Date.now() - pending.sentAt < PENDING_MAX_AGE_MS) showPending(pending);
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    localStorage.removeItem(PENDING_KEY);
  }
}

// ---------- Bedienelemente ----------

$('overlay-help').textContent = `${contactName} soll bestellen`;
$('overlay-help').addEventListener('click', () => currentDest && requestHelp(currentDest));
$('overlay-close').addEventListener('click', closeOverlay);
setupCallLink($('overlay-call'));

// Zahnrad: nur durch langes Drücken, damit Oma nicht versehentlich hineingerät.
const settings = $('settings');
let pressTimer;
settings.addEventListener('pointerdown', () => {
  settings.classList.add('pressing');
  pressTimer = setTimeout(() => { location.href = 'einrichten.html'; }, LONG_PRESS_MS);
});
for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) {
  settings.addEventListener(ev, () => {
    settings.classList.remove('pressing');
    clearTimeout(pressTimer);
  });
}
settings.addEventListener('contextmenu', (e) => e.preventDefault());

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* Offline-Cache ist optional */ });
}

render();
restorePending();
startWatchingReplies();
