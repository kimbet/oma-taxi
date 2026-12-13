// Startseite für Oma: große Ziel-Knöpfe.
// Modus „uber“: Knopf öffnet Uber mit fertigem Ziel.
// Modus „familie“: Knopf schickt einen Hilferuf, die Familie bestellt.

import { loadConfig, isUsable } from './config.js';
import { buildUberLink, resolveFormat } from './uber-link.js';
import { buildHelpRequest, isValidChannel, publish, poll, topics, sinceDuration } from './help.js';

const LONG_PRESS_MS = 2000;
const UBER_OPEN_TIMEOUT_MS = 4000;
const POLL_MS = 5000;
const LOCATION_TIMEOUT_MS = 15000;
const PENDING_KEY = 'oma-taxi-pending';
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
    const icon = document.createElement('span');
    icon.className = 'icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = dest.icon;
    const label = document.createElement('span');
    label.textContent = dest.label;
    a.append(icon, label);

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
  el.textContent = `📞 ${config.contact.name || 'Hilfe'} anrufen`;
  if (config.contact.phone) {
    el.href = 'tel:' + config.contact.phone.replace(/[^\d+]/g, '');
  } else {
    el.href = '#';
    el.addEventListener('click', (e) => e.preventDefault());
  }
}

// ---------- Overlay (Statusanzeige) ----------

let overlayState = null; // null | opening | notopened | sending | pending | error
let currentDest = null;

function setOverlay(state, { title, sub = '', help = false, call = false }) {
  overlayState = state;
  $('overlay-title').textContent = title;
  $('overlay-sub').textContent = sub;
  $('overlay-help').hidden = !help;
  $('overlay-call').hidden = !(call && config.contact.phone);
  $('overlay-close').hidden = state === 'sending';
  $('overlay').hidden = false;
}

function closeOverlay() {
  overlayState = null;
  $('overlay').hidden = true;
  clearTimeout(openTimer);
  stopPolling();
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
  } else if (overlayState === 'opening') {
    // Zurück aus Uber: wieder die Startseite zeigen.
    closeOverlay();
  }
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
    title: `✓ ${contactName} weiß Bescheid.`,
    sub: `Ziel: ${pending.label}. Die Antwort erscheint hier.`,
    call: true,
  });
  startPolling(pending);
}

function formatTime(ms) {
  return new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr';
}

let pollTimer;
function startPolling(pending) {
  stopPolling();
  const tick = async () => {
    if (overlayState !== 'pending') return;
    if (document.visibilityState === 'visible') {
      try {
        const replies = await poll(topics(config.help.channel).reply, sinceDuration(pending.sentAt));
        const last = replies[replies.length - 1];
        if (last && overlayState === 'pending') {
          $('overlay-title').textContent = last.message;
          $('overlay-sub').textContent = `Nachricht von ${contactName}, ${formatTime(last.time * 1000)}`;
        }
      } catch {
        // Kein Netz: beim nächsten Durchlauf erneut versuchen.
      }
    }
    pollTimer = setTimeout(tick, POLL_MS);
  };
  tick();
}
function stopPolling() {
  clearTimeout(pollTimer);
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

$('overlay-help').textContent = `🙋 ${contactName} soll bestellen`;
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
