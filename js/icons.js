// Schlichte Linien-Symbole (24×24, Strich statt Füllung) statt Emojis.
// Emojis sehen auf jedem Gerät anders aus; diese Symbole sind überall gleich.

const PATHS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9v12h14V9"/><path d="M10 21v-6h4v6"/>',
  doctor: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8M8 12h8"/>',
  shop: '<path d="M5 8h14l-1 13H6L5 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  family: '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14.1A5 5 0 0 1 21 20"/>',
  pharmacy: '<rect x="2.5" y="8.5" width="19" height="7" rx="3.5" transform="rotate(-45 12 12)"/><path d="m8.5 8.5 7 7"/>',
  hospital: '<path d="M4 21V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v16"/><path d="M2 21h20"/><path d="M12 7v6M9 10h6"/><path d="M10 21v-4h4v4"/>',
  church: '<path d="M12 2v4M10 4h4"/><path d="M6 21V11l6-5 6 5v10"/><path d="M3 21h18"/><path d="M10 21v-4a2 2 0 0 1 4 0v4"/>',
  hair: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.1 8.1 20 20M8.1 15.9 20 4"/>',
  cafe: '<path d="M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8z"/><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17"/><path d="M8 2v3M12 2v3"/>',
  park: '<circle cx="12" cy="9" r="6"/><path d="M12 15v7M9 22h6"/>',
  train: '<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 10h14"/><path d="M9 13.5h.01M15 13.5h.01"/><path d="m8 21 2-4M16 21l-2-4"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9L12 3z"/>',
  // Bedienelemente
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  back: '<path d="m15 6-6 6 6 6"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.9-4.9"/>',
  clock: '<circle cx="12" cy="12" r="9.5"/><path d="M12 7v5l3.5 2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
  check: '<circle cx="12" cy="12" r="9.5"/><path d="m7.5 12.5 3 3 6-6.5"/>',
  message: '<path d="M4 5h16v11H9l-5 4V5z"/>',
  alert: '<circle cx="12" cy="12" r="9.5"/><path d="M12 7.5v5.5M12 16.5h.01"/>',
};

// Auswahl für die Ziel-Knöpfe (Schlüssel → Name in der Einrichtung).
export const DEST_ICONS = {
  home: 'Haus',
  doctor: 'Arzt',
  shop: 'Einkaufen',
  family: 'Familie',
  pharmacy: 'Apotheke',
  hospital: 'Krankenhaus',
  church: 'Kirche',
  hair: 'Friseur',
  cafe: 'Café',
  park: 'Park',
  train: 'Bahnhof',
  star: 'Stern',
};

// Ältere Einstellungen speicherten Emojis. Die werden hierauf umgestellt.
const LEGACY = {
  '🏠': 'home', '🩺': 'doctor', '🛒': 'shop', '👪': 'family', '💊': 'pharmacy', '🏥': 'hospital',
  '⛪': 'church', '💇': 'hair', '☕': 'cafe', '🌳': 'park', '🚉': 'train', '⭐': 'star',
};

export function normalizeIcon(value) {
  if (Object.prototype.hasOwnProperty.call(DEST_ICONS, value)) return value;
  return LEGACY[value] || '';
}

// Liefert ein <svg>-Element. Die Pfade sind feste Texte aus diesem Modul,
// daher ist innerHTML hier unbedenklich.
export function icon(name, extraClass = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', extraClass ? `icon ${extraClass}` : 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.innerHTML = PATHS[name] || '';
  return svg;
}
