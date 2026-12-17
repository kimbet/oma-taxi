// Einrichtungsseite für die Familie.

import {
  MAX_DESTINATIONS, loadStoredConfig, saveConfig, normalizeConfig, parseCoords, isUsable, exportableConfig, resetAll,
} from './config.js';
import { LINK_FORMATS, buildUberLink, resolveFormat } from './uber-link.js';
import {
  isValidChannel, randomChannel, replyPageUrl, topics, publish, buildHelpRequest,
} from './help.js';
import { DEST_ICONS, icon as iconSvg } from './icons.js';
import {
  makeVerifier, checkPassword, deriveReplyKey, keyCheck as makeKeyCheck, MIN_PASSWORD_LENGTH,
} from './secure.js';

// Gespeicherter Stand und das Passwort dieser Sitzung (nur im Arbeitsspeicher,
// damit beim Speichern der Antwort-Schlüssel neu abgeleitet werden kann).
let stored = loadStoredConfig();
let sessionPassword = null;

const form = document.getElementById('form');
const status = document.getElementById('status');
const slots = [];

function setStatus(text, isError = false) {
  status.textContent = text;
  status.classList.toggle('error', isError);
}

function buildSlots() {
  const template = document.getElementById('slot-template');
  for (let i = 0; i < MAX_DESTINATIONS; i++) {
    const node = template.content.firstElementChild.cloneNode(true);
    node.querySelector('legend').textContent = `Ziel ${i + 1}`;
    const select = node.querySelector('[data-field="icon"]');
    select.add(new Option('Kein Symbol', ''));
    for (const [key, name] of Object.entries(DEST_ICONS)) select.add(new Option(name, key));
    select.selectedIndex = 1 + (i % Object.keys(DEST_ICONS).length);
    const slot = {
      field: (name) => node.querySelector(`[data-field="${name}"]`),
      out: (name) => node.querySelector(`[data-out="${name}"]`),
    };
    slot.field('coords').addEventListener('input', () => updatePreview(slot));
    slot.field('label').addEventListener('input', () => updatePreview(slot));
    select.addEventListener('change', () => updateIconPreview(slot));
    node.querySelector('[data-action="search"]').addEventListener('click', () => search(slot));
    document.getElementById('slots').append(node);
    slots.push(slot);
    updateIconPreview(slot);
  }
}

function updateIconPreview(slot) {
  const box = slot.out('icon');
  box.replaceChildren();
  if (slot.field('icon').value) box.append(iconSvg(slot.field('icon').value));
}

function readSlot(slot) {
  const coords = parseCoords(slot.field('coords').value);
  return {
    label: slot.field('label').value.trim(),
    icon: slot.field('icon').value,
    address: slot.field('address').value.trim(),
    lat: coords ? coords.lat : NaN,
    lng: coords ? coords.lng : NaN,
    coordsText: slot.field('coords').value.trim(),
  };
}

function updatePreview(slot) {
  const dest = readSlot(slot);
  const usable = isUsable(dest);
  slot.out('links').hidden = !usable;
  slot.out('url').textContent = '';
  if (!usable) return;
  const url = buildUberLink(dest, resolveFormat(form.linkFormat.value, navigator));
  slot.out('map').href =
    `https://www.openstreetmap.org/?mlat=${dest.lat}&mlon=${dest.lng}#map=18/${dest.lat}/${dest.lng}`;
  slot.out('test').href = url;
  slot.out('url').textContent = url;
}

async function search(slot) {
  const query = slot.field('address').value.trim();
  const found = slot.out('found');
  if (!query) {
    found.textContent = 'Bitte zuerst eine Adresse eingeben.';
    return;
  }
  found.textContent = 'Suche …';
  try {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.search = new URLSearchParams({ q: query, format: 'jsonv2', limit: '1', 'accept-language': 'de' });
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const [hit] = await res.json();
    if (!hit) {
      found.textContent = 'Nichts gefunden. Adresse genauer schreiben oder Koordinaten aus Google Maps einfügen.';
      return;
    }
    const lat = Number(Number(hit.lat).toFixed(6));
    const lng = Number(Number(hit.lon).toFixed(6));
    slot.field('coords').value = `${lat}, ${lng}`;
    found.textContent = `Gefunden: ${hit.display_name} – bitte auf der Karte prüfen.`;
    updatePreview(slot);
  } catch (err) {
    found.textContent = `Suche fehlgeschlagen (${err.message}). Koordinaten können auch aus Google Maps kopiert werden.`;
  }
}

// ---------- Hilferuf ----------

function updateHelpInfo() {
  const channel = form.channel.value.trim();
  const ok = isValidChannel(channel);
  document.getElementById('help-steps').hidden = !ok;
  if (!ok) return;
  document.getElementById('help-topic').textContent = topics(channel).help;
  const link = document.getElementById('reply-link');
  link.href = replyPageUrl(location.href, channel, stored.help.channel === channel ? stored.help.keyCheck : '');
  link.textContent = 'Antwort-Seite öffnen';
}

form.channel.addEventListener('input', updateHelpInfo);
document.getElementById('channel-new').addEventListener('click', () => {
  if (form.channel.value && !confirm('Neuen Code erzeugen? Das alte Abo in ntfy funktioniert dann nicht mehr.')) return;
  form.channel.value = randomChannel();
  updateHelpInfo();
  setStatus('Neuer Kanal-Code erzeugt. Noch „Speichern“ drücken.');
});

// Thema per WhatsApp/SMS/Mail ans eigene Handy schicken, statt es abzutippen.
document.getElementById('topic-share').addEventListener('click', async () => {
  const topic = document.getElementById('help-topic').textContent;
  const text = `ntfy-Thema für Omas Taxi-App (in ntfy bei „+“ einfügen):\n${topic}`;
  if (navigator.share) {
    try {
      await navigator.share({ text });
    } catch {
      // abgebrochen: nichts tun
    }
    return;
  }
  location.href = `mailto:?subject=${encodeURIComponent('ntfy-Thema')}&body=${encodeURIComponent(text)}`;
});

document.querySelectorAll('[data-copy]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const text = document.getElementById(btn.dataset.copy).textContent;
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = 'Kopiert';
    } catch {
      btn.textContent = 'Bitte von Hand abschreiben';
    }
  });
});

// Schickt einen Probe-Hilferuf wie ein echter (mit erstem Ziel, ohne Standort),
// damit der ganze Ablauf inkl. Antwort getestet werden kann.
document.getElementById('help-test').addEventListener('click', async () => {
  const channel = form.channel.value.trim();
  if (stored.help.channel !== channel || !stored.help.replyKey) {
    setStatus('Bitte zuerst „Speichern“ drücken.', true);
    return;
  }
  const first = slots.map(readSlot).find(isUsable) ||
    { label: 'Testziel', address: '', lat: 52.5219, lng: 13.4132 };
  const request = buildHelpRequest({
    person: form.person.value.trim(), dest: first, position: null, channel, baseUrl: location.href,
    keyCheck: stored.help.keyCheck,
  });
  request.title = `TEST: ${request.title}`;
  request.priority = 3;
  try {
    await publish(request);
    setStatus('Probe-Hilferuf gesendet. Tippe auf deinem Handy auf die Push-Nachricht und antworte. ' +
      'Die Antwort erscheint dann auf DIESEM Handy, auf der Startseite (nicht als Push).');
  } catch (err) {
    setStatus(`Senden fehlgeschlagen: ${err.message}`, true);
  }
});

function fillForm(cfg) {
  form.contactName.value = cfg.contact.name;
  form.contactPhone.value = cfg.contact.phone;
  form.linkFormat.value = cfg.linkFormat in LINK_FORMATS ? cfg.linkFormat : 'auto';
  form.person.value = cfg.help.person;
  form.mode.value = cfg.mode;
  form.sendLocation.checked = cfg.help.sendLocation;
  form.reportRides.checked = cfg.help.reportRides;
  form.channel.value = cfg.help.channel;
  updateHelpInfo();
  slots.forEach((slot, i) => {
    const d = cfg.destinations[i];
    slot.field('label').value = d?.label ?? '';
    if (d) slot.field('icon').value = d.icon;
    updateIconPreview(slot);
    slot.field('address').value = d?.address ?? '';
    slot.field('coords').value = d && Number.isFinite(d.lat) ? `${d.lat}, ${d.lng}` : '';
    slot.out('found').textContent = '';
    updatePreview(slot);
  });
}

function collect() {
  const errors = [];
  const destinations = [];
  slots.forEach((slot, i) => {
    const d = readSlot(slot);
    const empty = !d.label && !d.address && !d.coordsText;
    if (empty) return;
    if (!d.label) errors.push(`Ziel ${i + 1}: Beschriftung fehlt.`);
    else if (!isUsable(d)) errors.push(`Ziel ${i + 1}: Koordinaten fehlen oder sind ungültig.`);
    else destinations.push({ label: d.label, icon: d.icon, address: d.address, lat: d.lat, lng: d.lng });
  });
  const channel = form.channel.value.trim();
  if (channel && !isValidChannel(channel)) {
    errors.push('Kanal-Code ungültig (nur a–z, 0–9 und „-“, 12–56 Zeichen). Am besten neu erzeugen.');
  }
  if (form.mode.value === 'familie' && !isValidChannel(channel)) {
    errors.push('Für „Familie bestellt“ wird ein Kanal-Code gebraucht.');
  }
  return {
    errors,
    config: {
      contact: { name: form.contactName.value, phone: form.contactPhone.value },
      linkFormat: form.linkFormat.value,
      mode: form.mode.value,
      help: {
        person: form.person.value, channel, sendLocation: form.sendLocation.checked, reportRides: form.reportRides.checked,
      },
      destinations,
    },
  };
}

// ---------- Familien-Passwort ----------

function updatePasswordHelp() {
  document.getElementById('password-help').textContent = stored.security
    ? 'Schützt diese Einrichtung und die Nachrichten an Oma. Leer lassen, um es nicht zu ändern.'
    : `Bitte festlegen (mindestens ${MIN_PASSWORD_LENGTH} Zeichen, am besten ein kurzer Satz). Es schützt ` +
      'diese Einrichtung, und Oma sieht nur Nachrichten, die mit diesem Passwort unterschrieben sind. ' +
      'Du brauchst es einmal auf der Antwort-Seite.';
}

function showSetup() {
  document.getElementById('lock').hidden = true;
  document.getElementById('unlocked').hidden = false;
  fillForm(stored);
  updatePasswordHelp();
}

document.getElementById('unlock-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('unlock-password');
  const status = document.getElementById('unlock-status');
  status.classList.remove('error');
  status.textContent = 'Prüfe …';
  if (await checkPassword(input.value, stored.security)) {
    sessionPassword = input.value;
    input.value = '';
    status.textContent = '';
    showSetup();
  } else {
    status.classList.add('error');
    status.textContent = 'Falsches Passwort.';
  }
});

document.getElementById('reset-all').addEventListener('click', () => {
  if (!confirm('Wirklich alles löschen? Ziele, Telefonnummer, Kanal-Code und Passwort sind danach weg.')) return;
  resetAll();
  location.reload();
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const { errors, config } = collect();
  const newPassword = form.password.value;
  if (newPassword || form.password2.value) {
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      errors.push(`Das Passwort braucht mindestens ${MIN_PASSWORD_LENGTH} Zeichen.`);
    } else if (newPassword !== form.password2.value) {
      errors.push('Die beiden Passwörter sind verschieden.');
    }
  }
  const password = newPassword || sessionPassword;
  if (!password) errors.push(`Bitte ein Familien-Passwort festlegen (mindestens ${MIN_PASSWORD_LENGTH} Zeichen).`);
  if (errors.length) {
    setStatus(errors.join(' '), true);
    return;
  }
  setStatus('Speichere …');
  config.security = newPassword ? await makeVerifier(newPassword) : stored.security;
  if (isValidChannel(config.help.channel)) {
    config.help.replyKey = await deriveReplyKey(password, config.help.channel);
    config.help.keyCheck = await makeKeyCheck(config.help.replyKey);
  }
  saveConfig(config);
  stored = loadStoredConfig();
  sessionPassword = password;
  form.password.value = '';
  form.password2.value = '';
  updatePasswordHelp();
  updateHelpInfo();
  setStatus(`Gespeichert (${config.destinations.length} Ziel${config.destinations.length === 1 ? '' : 'e'}).` +
    (newPassword ? ' Das neue Passwort gilt ab jetzt, auch auf der Antwort-Seite.' : ''));
});

for (const [value, text] of Object.entries(LINK_FORMATS)) {
  form.linkFormat.add(new Option(text, value));
}
form.linkFormat.addEventListener('change', () => slots.forEach(updatePreview));

const backup = document.getElementById('backup');
document.getElementById('backup-export').addEventListener('click', () => {
  backup.value = JSON.stringify(exportableConfig(loadStoredConfig()), null, 2);
  backup.select();
});
document.getElementById('backup-import').addEventListener('click', () => {
  try {
    const cfg = normalizeConfig(JSON.parse(backup.value));
    fillForm(cfg);
    setStatus('Sicherung geladen – zum Übernehmen noch „Speichern“ drücken.');
  } catch {
    setStatus('Der Text ist keine gültige Sicherung.', true);
  }
});

buildSlots();
if (stored.security) {
  document.getElementById('lock').hidden = false;
  document.getElementById('unlock-password').focus();
} else {
  showSetup();
}
