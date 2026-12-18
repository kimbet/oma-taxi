// Einstellungen laden/speichern. Persönliche Daten (Adressen, Telefonnummer)
// liegen NUR im localStorage des Geräts, nie im Code – so kann der Code
// öffentlich gehostet werden (z. B. GitHub Pages).

import { LINK_FORMATS, isValidCoordinate } from './uber-link.js';
import { normalizeIcon } from './icons.js';

const STORAGE_KEY = 'oma-taxi-config-v1';
export const MAX_DESTINATIONS = 4;
export const MAX_LABEL_LENGTH = 24;

// mode: 'uber' = Ziel-Knopf öffnet Uber; 'familie' = Ziel-Knopf schickt einen
// Hilferuf, und die Familie bestellt (z. B. wenn Uber auf dem Handy nicht läuft).
export function emptyConfig() {
  return {
    contact: { name: '', phone: '' },
    linkFormat: 'auto',
    mode: 'uber',
    // replyKey/keyCheck: aus dem Familien-Passwort abgeleitet (js/secure.js)
    help: { person: '', channel: '', sendLocation: true, reportRides: true, replyKey: '', keyCheck: '' },
    // Prüfwert für das Familien-Passwort der Einrichtung (nie das Passwort selbst)
    security: null,
    destinations: [],
  };
}

// Beispieldaten für die Vorschau (index.html?demo=1). Öffentliche Orte in Berlin.
export const DEMO_CONFIG = {
  demo: true,
  contact: { name: 'Anna', phone: '' },
  linkFormat: 'auto',
  destinations: [
    { label: 'Nach Hause', icon: 'home', address: 'Alexanderplatz, 10178 Berlin', lat: 52.5219, lng: 13.4132 },
    { label: 'Zum Arzt', icon: 'doctor', address: 'Charitéplatz 1, 10117 Berlin', lat: 52.5254, lng: 13.3796 },
    { label: 'Einkaufen', icon: 'shop', address: 'Tauentzienstraße 21, 10789 Berlin', lat: 52.5016, lng: 13.3411 },
    { label: 'Zu Anna', icon: 'family', address: 'Pariser Platz, 10117 Berlin', lat: 52.5163, lng: 13.3777 },
  ],
};

export function normalizeConfig(raw) {
  const cfg = emptyConfig();
  if (!raw || typeof raw !== 'object') return cfg;
  cfg.contact.name = str(raw.contact?.name);
  cfg.contact.phone = str(raw.contact?.phone);
  // Bewusst nicht Object.hasOwn: das fehlt auf iPhones mit iOS < 15.4.
  if (Object.prototype.hasOwnProperty.call(LINK_FORMATS, raw.linkFormat)) cfg.linkFormat = raw.linkFormat;
  cfg.mode = raw.mode === 'familie' ? 'familie' : 'uber';
  cfg.help.person = str(raw.help?.person).slice(0, 20);
  cfg.help.channel = str(raw.help?.channel);
  cfg.help.sendLocation = raw.help?.sendLocation !== false;
  cfg.help.reportRides = raw.help?.reportRides !== false;
  cfg.help.replyKey = str(raw.help?.replyKey);
  cfg.help.keyCheck = str(raw.help?.keyCheck);
  const sec = raw.security;
  if (sec && typeof sec.salt === 'string' && typeof sec.hash === 'string' && sec.salt && sec.hash) {
    cfg.security = { salt: sec.salt, hash: sec.hash, iterations: Number(sec.iterations) || undefined };
  }
  if (Array.isArray(raw.destinations)) {
    cfg.destinations = raw.destinations.slice(0, MAX_DESTINATIONS).map((d) => ({
      label: str(d?.label).slice(0, MAX_LABEL_LENGTH),
      icon: normalizeIcon(str(d?.icon)),
      address: str(d?.address),
      lat: Number(d?.lat),
      lng: Number(d?.lng),
    }));
  }
  return cfg;
}

export function isUsable(dest) {
  return dest.label.trim() !== '' && isValidCoordinate(dest.lat, dest.lng);
}

// Akzeptiert „52.5219, 13.4132“ (Google Maps) und „52,5219 13,4132“.
export function parseCoords(text) {
  const m = /^\s*(-?\d+(?:[.,]\d+)?)\s*[,; ]\s*(-?\d+(?:[.,]\d+)?)\s*$/.exec(text ?? '');
  if (!m) return null;
  const lat = Number(m[1].replace(',', '.'));
  const lng = Number(m[2].replace(',', '.'));
  return isValidCoordinate(lat, lng) ? { lat, lng } : null;
}

export function loadStoredConfig() {
  try {
    return normalizeConfig(JSON.parse(localStorage.getItem(STORAGE_KEY)));
  } catch {
    return emptyConfig();
  }
}

export function loadConfig() {
  if (new URLSearchParams(location.search).has('demo')) {
    return { ...normalizeConfig(DEMO_CONFIG), demo: true };
  }
  return loadStoredConfig();
}

// Für die Sicherung: ohne Passwort-Prüfwert und Schlüssel. Wer die Sicherung
// sieht, soll damit keine Antworten an Oma fälschen können.
export function exportableConfig(cfg) {
  const out = normalizeConfig(cfg);
  delete out.security;
  delete out.help.replyKey;
  delete out.help.keyCheck;
  return out;
}

// „Passwort vergessen“: alle Daten dieser App auf dem Gerät löschen.
export function resetAll() {
  for (const key of [STORAGE_KEY, 'oma-taxi-pending', 'oma-taxi-ride', 'oma-taxi-reply-seen', 'oma-taxi-history']) {
    localStorage.removeItem(key);
  }
}

export function saveConfig(cfg) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeConfig(cfg)));
}

function str(v) {
  return typeof v === 'string' ? v.trim() : '';
}
