// Startseite für Oma: große Ziel-Knöpfe.
// Modus „uber“: Knopf öffnet Uber mit fertigem Ziel.
// Modus „familie“: Knopf schickt einen Hilferuf, die Familie bestellt.

import { loadConfig, isUsable } from './config.js';
import { buildUberLink, resolveFormat } from './uber-link.js';
import {
  buildHelpRequest, isValidChannel, publish, poll, topics, newestReplyWindowStart, isNewerThanSeen,
  buildRideStart, buildRideNotOpened, buildRideArrived, isAtDestination, routeDurationS, roughDurationS,
  distanceMeters,
} from './help.js';
import { verifyReply } from './secure.js';
import { icon } from './icons.js';
import { HISTORY_KEY, addToHistory, parseHistory, formatWhen, searchPlaces } from './places.js';

const LONG_PRESS_MS = 2000;
const UBER_OPEN_TIMEOUT_MS = 4000;
// ntfy.sh erlaubt im Schnitt etwa 1 Anfrage pro 5 s je Gerät. Mit 15 s bleibt
// genug Luft, damit ein Hilferuf nie am Limit scheitert.
const POLL_MS = 15000;
const LOCATION_TIMEOUT_MS = 15000;
const PENDING_KEY = 'oma-taxi-pending';
const SEEN_KEY = 'oma-taxi-reply-seen';
const PENDING_MAX_AGE_MS = 3 * 60 * 60 * 1000;
const RIDE_KEY = 'oma-taxi-ride';
const RIDE_MAX_AGE_MS = 4 * 60 * 60 * 1000;
const RIDE_MIN_AGE_UNKNOWN_START_MS = 3 * 60 * 1000;
const POSITION_MAX_AGE_MS = 10 * 60 * 1000;
const ARRIVED_SHOW_MS = 6000;

const config = loadConfig();
const $ = (id) => document.getElementById(id);
const contactName = config.contact.name || 'Die Familie';
// Hilferuf und Antworten nur mit Kanal UND Familien-Passwort (Schlüssel für die
// Signatur). Ohne Schlüssel könnte Oma gefälschte Nachrichten nicht erkennen.
const helpReady = !config.demo && isValidChannel(config.help.channel) && Boolean(config.help.replyKey);
const keyCheck = config.help.keyCheck;
const mode = helpReady && config.mode === 'familie' ? 'familie' : 'uber';
// Fahrten an die Familie melden (Start, Ankunft). Braucht einen Kanal.
const tracking = helpReady && config.help.reportRides;
const usableDestinations = config.destinations.filter(isUsable);
const linkFormat = resolveFormat(config.linkFormat, navigator);
// Auf kleinen iPhones (SE) passen 3 letzte Fahrten ohne Scrollen, sonst 4.
const HISTORY_SHOWN = window.innerHeight < 740 ? 3 : 4;

// ---------- Startseite ----------

function render() {
  const destinations = usableDestinations;
  if (destinations.length === 0) {
    $('hint').hidden = true;
    $('destinations').hidden = true;
    $('not-configured').hidden = false;
    return;
  }
  if (mode === 'familie') {
    $('hint').textContent = `Knopf drücken. ${contactName} bekommt Bescheid und bestellt das Auto.`;
  }

  for (const dest of destinations) {
    const a = document.createElement('a');
    a.className = 'btn btn-dest';
    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = dest.label;
    if (dest.icon) a.append(icon(dest.icon));
    a.append(label, icon('chevron', 'chevron'));
    bindRide(a, dest);
    $('destinations').append(a);
  }

  const other = document.createElement('span');
  other.textContent = 'Andere Adresse';
  $('other').replaceChildren(icon('search'), other);
  $('other').hidden = false;

  if (config.contact.name || config.contact.phone) {
    setupCallLink($('call'));
    $('call').hidden = false;
  }
}

// Ein Ziel-Knopf (Startseite, Suchtreffer oder letzte Fahrt) startet die Fahrt.
function bindRide(a, dest) {
  if (mode === 'uber') {
    a.href = buildUberLink(dest, linkFormat);
    // Kein preventDefault: Ein echter Link-Klick ist der zuverlässigste Weg,
    // damit das Handy die Uber-App öffnet.
    a.addEventListener('click', () => {
      rememberRide(dest);
      closeMore();
      showOpening(dest);
      if (tracking) reportRideStart(dest);
    });
  } else {
    a.href = '#';
    a.addEventListener('click', (e) => {
      e.preventDefault();
      rememberRide(dest);
      closeMore();
      requestHelp(dest);
    });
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
  if (tracking && loadRide()) {
    sendQuietly(buildRideNotOpened({
      person: config.help.person, dest: currentDest, channel: config.help.channel, baseUrl: location.href, keyCheck,
    }));
    clearRide();
  }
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
  updateLocation();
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
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 10000 },
    );
  });
}

async function requestHelp(dest) {
  if (overlayState === 'sending') return;
  clearTimeout(openTimer);
  setOverlay('sending', { title: `${contactName} bekommt Bescheid …` });
  const position = await refreshPosition();
  const durationS = durationFor(dest);
  try {
    await publish(buildHelpRequest({
      person: config.help.person,
      dest,
      position,
      durationS,
      channel: config.help.channel,
      baseUrl: location.href,
      keyCheck,
    }));
    const pending = { sentAt: Date.now(), label: dest.label };
    localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
    if (tracking) saveRide(dest, position, durationS);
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
    // Nur Nachrichten mit gültiger Signatur (Familien-Passwort) zeigen.
    const genuine = [];
    for (const m of fresh) {
      if (await verifyReply(config.help.replyKey, config.help.channel, m)) genuine.push(m);
    }
    const last = genuine[genuine.length - 1];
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

// ---------- Fahrten melden ----------
// Omas App kennt nur ihren eigenen Standort und das gedrückte Ziel. Ob die
// Fahrt in Uber bestätigt wurde, sieht sie nicht. Die Ankunft erkennt sie,
// wenn die App am Zielort geöffnet wird, oder Oma drückt „Ich bin angekommen“.

let lastPosition = null; // { lat, lng, accuracy, at }
const durations = new Map(); // Ziel → { s, from }

async function refreshPosition() {
  const p = await getPosition();
  if (p) lastPosition = { ...p, at: Date.now() };
  return p;
}

function freshPosition() {
  return lastPosition && Date.now() - lastPosition.at < POSITION_MAX_AGE_MS ? lastPosition : null;
}

const destKey = (d) => `${d.lat},${d.lng}`;

// Fahrzeiten vorab holen, damit beim Drücken nichts gewartet werden muss:
// Danach wechselt das iPhone sofort zu Uber.
async function prefetchDurations() {
  for (const dest of usableDestinations) {
    const from = freshPosition();
    if (!from) return;
    const cached = durations.get(destKey(dest));
    if (cached && distanceMeters(cached.from, from) < 500) continue;
    try {
      durations.set(destKey(dest), { s: await routeDurationS(from, dest), from });
    } catch {
      // Ersatz: grobe Schätzung beim Senden
    }
    await new Promise((r) => setTimeout(r, 1100)); // Routendienst: höchstens 1 Anfrage/s
  }
}

function durationFor(dest) {
  const from = freshPosition();
  if (!from) return null;
  const cached = durations.get(destKey(dest));
  if (cached && distanceMeters(cached.from, from) < 500) return cached.s;
  return roughDurationS(from, dest);
}

function loadRide() {
  try {
    const ride = JSON.parse(localStorage.getItem(RIDE_KEY));
    if (ride && Date.now() - ride.startedAt < RIDE_MAX_AGE_MS) return ride;
  } catch {
    // kaputter Eintrag: verwerfen
  }
  localStorage.removeItem(RIDE_KEY);
  return null;
}

function saveRide(dest, position, durationS) {
  const ride = {
    dest: { label: dest.label, address: dest.address || '', lat: dest.lat, lng: dest.lng },
    startedAt: Date.now(),
    durationS,
    // Startet Oma schon am Ziel (z. B. „Nach Hause“ von zu Hause), darf das
    // nicht sofort als Ankunft gelten.
    startKnown: Boolean(position),
    startedAtDest: isAtDestination(position, dest),
  };
  localStorage.setItem(RIDE_KEY, JSON.stringify(ride));
  clearTimeout(askTimer);
  askState = 'ask';
  renderRide();
}

function clearRide() {
  localStorage.removeItem(RIDE_KEY);
  renderRide();
}

// Ankunfts-Frage auf der Startseite statt eines Fensters mit „OK“:
// ask → („Ja“) → sending → done (verschwindet nach ein paar Sekunden) oder error.
let askState = 'ask';
let askTimer;

function setAsk(state, ride) {
  askState = state;
  // Kurze Texte: alles muss auf den kleinsten Bildschirm passen, der Anruf-Knopf bleibt sichtbar.
  const texts = {
    ask: ['Bist du angekommen?', ride ? `Fahrt: ${ride.dest.label}` : ''],
    sending: ['Bist du angekommen?', 'Wird gesendet …'],
    done: [`Danke. ${contactName} weiß Bescheid.`, ''],
    error: ['Bist du angekommen?', 'Nicht geklappt. Nochmal tippen.'],
  };
  $('arrived').className = `ask ask-${state}`;
  $('ask-question').textContent = texts[state][0];
  $('ride-dest').textContent = texts[state][1];
  $('ask-icon').hidden = state !== 'done';
  const yes = $('arrived-yes');
  yes.hidden = state === 'done';
  yes.disabled = state === 'sending';
}

function renderRide() {
  const ride = tracking ? loadRide() : null;
  const visible = Boolean(ride) || askState === 'done';
  $('arrived').hidden = !visible;
  document.body.classList.toggle('riding', visible);
  $('hint').hidden = visible || usableDestinations.length === 0;
  if (ride && askState === 'ask') setAsk('ask', ride);
}

// Kurz „Danke“ zeigen, dann verschwindet die Frage von selbst.
function showArrived() {
  setAsk('done');
  clearRide();
  clearTimeout(askTimer);
  askTimer = setTimeout(() => {
    askState = 'ask';
    renderRide();
  }, ARRIVED_SHOW_MS);
}

function sendQuietly(message) {
  return publish(message, fetch, { keepalive: true }).catch(() => { /* kein Netz: nicht zu ändern */ });
}

function arrivedMessage(ride, position, how) {
  return buildRideArrived({ person: config.help.person, ride, position, how, channel: config.help.channel });
}

function reportRideStart(dest) {
  const position = freshPosition();
  const previous = loadRide();
  if (previous && mayCountAsArrival(previous, position)) sendQuietly(arrivedMessage(previous, position, 'auto'));
  const durationS = durationFor(dest);
  sendQuietly(buildRideStart({
    person: config.help.person, dest, position, durationS, channel: config.help.channel, baseUrl: location.href,
    keyCheck,
  }));
  saveRide(dest, position, durationS);
}

function mayCountAsArrival(ride, position) {
  if (ride.startedAtDest || !isAtDestination(position, ride.dest)) return false;
  return ride.startKnown || Date.now() - ride.startedAt > RIDE_MIN_AGE_UNKNOWN_START_MS;
}

let updatingLocation = false;
async function updateLocation() {
  if (!tracking || !config.help.sendLocation || updatingLocation || document.visibilityState !== 'visible') return;
  updatingLocation = true;
  try {
    const position = await refreshPosition();
    const ride = loadRide();
    if (ride && mayCountAsArrival(ride, position)) {
      await publish(arrivedMessage(ride, position, 'auto'));
      showArrived();
    }
    await prefetchDurations();
  } catch {
    // Beim nächsten Öffnen erneut versuchen
  } finally {
    updatingLocation = false;
  }
}

async function confirmArrival() {
  const ride = loadRide();
  if (!ride || askState === 'sending') return;
  setAsk('sending', ride);
  const position = freshPosition() || await refreshPosition();
  try {
    await publish(arrivedMessage(ride, position, 'button'));
    showArrived();
  } catch {
    setAsk('error', ride);
  }
}

// ---------- Andere Adresse und letzte Fahrten ----------
// Eigener Bildschirm statt Pop-up: Suchfeld, Treffer, darunter die letzten Fahrten.
// Der Verlauf bleibt auf dem Handy (localStorage) und geht nirgendwohin.

function loadHistory() {
  return parseHistory(localStorage.getItem(HISTORY_KEY));
}

function rememberRide(dest) {
  if (config.demo) return;
  localStorage.setItem(HISTORY_KEY, JSON.stringify(addToHistory(loadHistory(), dest, Date.now())));
}

function placeButton(place, sub) {
  const a = document.createElement('a');
  a.className = 'btn btn-place';
  const text = document.createElement('span');
  text.className = 'label';
  const name = document.createElement('strong');
  name.textContent = place.label;
  text.append(name);
  if (sub) {
    const small = document.createElement('small');
    small.textContent = sub;
    text.append(small);
  }
  a.append(text, icon('chevron', 'chevron'));
  bindRide(a, place);
  return a;
}

function renderHistory() {
  const list = loadHistory().slice(0, HISTORY_SHOWN);
  const now = Date.now();
  $('history-list').replaceChildren(...list.map((p) => placeButton(p, formatWhen(p.at, now))));
  // Während Treffer angezeigt werden, ist kein Platz für den Verlauf.
  $('history').hidden = list.length === 0 || $('search-results').childElementCount > 0;
}

function clearResults() {
  $('search-results').replaceChildren();
  $('search-status').textContent = '';
  renderHistory();
}

function openMore() {
  $('search-input').value = '';
  clearResults();
  $('more').hidden = false;
  $('more').scrollTop = 0;
}

function closeMore() {
  $('more').hidden = true;
  $('search-input').blur();
}

// Ohne Standort: Mitte der eingerichteten Ziele, damit „Rathaus“ das Rathaus
// in Omas Gegend findet und nicht irgendeines.
function searchArea() {
  const p = freshPosition();
  if (p) return p;
  const n = usableDestinations.length;
  if (!n) return null;
  return {
    lat: usableDestinations.reduce((sum, d) => sum + d.lat, 0) / n,
    lng: usableDestinations.reduce((sum, d) => sum + d.lng, 0) / n,
  };
}

let searching = false;
async function runSearch(e) {
  e.preventDefault();
  const query = $('search-input').value.trim();
  if (searching) return;
  if (!query) {
    $('search-status').textContent = 'Bitte zuerst oben eine Adresse eintippen.';
    return;
  }
  searching = true;
  $('search-button').disabled = true;
  $('search-input').blur(); // Tastatur weg, damit die Treffer sichtbar sind
  $('search-results').replaceChildren();
  $('search-status').textContent = 'Suche …';
  try {
    const places = await searchPlaces(query, searchArea());
    $('search-status').textContent = places.length
      ? 'Auf das richtige Ziel tippen:'
      : 'Nichts gefunden. Bitte anders schreiben, zum Beispiel mit Ort.';
    $('search-results').replaceChildren(...places.map((p) => placeButton(p, p.address)));
  } catch {
    $('search-status').textContent = 'Suche hat nicht geklappt. Bitte später nochmal.';
  } finally {
    renderHistory();
    // Der Kartendienst erlaubt höchstens eine Suche pro Sekunde.
    setTimeout(() => {
      searching = false;
      $('search-button').disabled = false;
    }, 1100);
  }
}

// ---------- Bedienelemente ----------

$('other').addEventListener('click', openMore);
$('more-back').append(icon('back'), document.createTextNode('Zurück'));
$('more-back').addEventListener('click', closeMore);
$('search-form').addEventListener('submit', runSearch);
$('search-input').addEventListener('input', () => {
  if (!$('search-input').value.trim()) clearResults();
});

$('ask-icon').append(icon('check'));
$('arrived-yes').addEventListener('click', confirmArrival);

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
renderRide();
restorePending();
startWatchingReplies();
updateLocation();
