// „Andere Adresse“ und „Letzte Fahrten“: reine Funktionen, mit `npm test` prüfbar.
// Der Verlauf liegt nur auf Omas Handy (localStorage), nie im Code oder bei ntfy.

export const HISTORY_KEY = 'oma-taxi-history';
export const HISTORY_MAX = 8;
// Gleicher Ort, wenn die Koordinaten weniger als ca. 50 m auseinander liegen.
const SAME_PLACE_DEG = 0.0005;

function isPlace(p) {
  return p && typeof p.label === 'string' && p.label.trim() !== '' &&
    Number.isFinite(p.lat) && Number.isFinite(p.lng) && Number.isFinite(p.at);
}

export function samePlace(a, b) {
  return Math.abs(a.lat - b.lat) < SAME_PLACE_DEG && Math.abs(a.lng - b.lng) < SAME_PLACE_DEG;
}

// Neueste Fahrt nach vorn. Derselbe Ort steht nur einmal in der Liste.
export function addToHistory(list, dest, nowMs) {
  const entry = {
    label: String(dest.label).trim(),
    address: typeof dest.address === 'string' ? dest.address : '',
    lat: dest.lat,
    lng: dest.lng,
    at: nowMs,
  };
  if (!isPlace(entry)) return list;
  return [entry, ...list.filter((p) => !samePlace(p, entry))].slice(0, HISTORY_MAX);
}

export function parseHistory(text) {
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) ? list.filter(isPlace).slice(0, HISTORY_MAX) : [];
  } catch {
    return [];
  }
}

const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

function dayStart(ms) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

// „Heute, 9:14 Uhr“, „Gestern, 17:02 Uhr“, sonst „Mo 16.12., 9:14 Uhr“.
export function formatWhen(ms, nowMs) {
  const d = new Date(ms);
  const time = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')} Uhr`;
  const days = Math.round((dayStart(nowMs) - dayStart(ms)) / 86400000);
  if (days === 0) return `Heute, ${time}`;
  if (days === 1) return `Gestern, ${time}`;
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}., ${time}`;
}

// Kurzer Name und lesbare Adresse aus einem Nominatim-Treffer.
export function placeFromHit(hit) {
  const a = hit.address || {};
  const street = [a.road || a.pedestrian || a.footway, a.house_number].filter(Boolean).join(' ');
  const city = [a.postcode, a.city || a.town || a.village || a.municipality].filter(Boolean).join(' ');
  const parts = String(hit.display_name || '').split(',').map((s) => s.trim()).filter(Boolean);
  const label = hit.name || street || parts[0] || 'Ziel';
  // Ist der Name schon die Straße, steht darunter nur noch der Ort.
  const address = [label === street ? '' : street, city].filter(Boolean).join(', ');
  return {
    label,
    address: address && address !== label ? address : parts.slice(1, 3).join(', '),
    lat: Number(Number(hit.lat).toFixed(6)),
    lng: Number(Number(hit.lon).toFixed(6)),
  };
}

// Adresssuche über OpenStreetMap (Nominatim). Regeln des Dienstes: höchstens
// 1 Anfrage pro Sekunde und keine Suche bei jedem Tastendruck. Deshalb wird nur
// beim Tippen auf „Suchen“ gesucht. `near` bevorzugt Treffer in Omas Umgebung.
export async function searchPlaces(query, near = null, fetchFn = fetch) {
  const q = query.trim();
  if (!q) return [];
  const params = new URLSearchParams({
    q, format: 'jsonv2', addressdetails: '1', limit: '4', 'accept-language': 'de',
  });
  if (near) {
    const d = 0.3; // ca. 30 km in jede Richtung, nur bevorzugt, nicht begrenzt
    const box = [near.lng - d, near.lat + d, near.lng + d, near.lat - d];
    params.set('viewbox', box.map((v) => v.toFixed(4)).join(','));
  }
  const res = await fetchFn(`https://nominatim.openstreetmap.org/search?${params}`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const hits = await res.json();
  const places = [];
  for (const hit of Array.isArray(hits) ? hits : []) {
    const place = placeFromHit(hit);
    if (Number.isFinite(place.lat) && Number.isFinite(place.lng) && !places.some((p) => samePlace(p, place))) {
      places.push(place);
    }
  }
  return places.slice(0, 3);
}
