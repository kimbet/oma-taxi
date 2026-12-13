// Baut die Uber-Deeplinks. Reine Funktionen ohne Browser-Abhängigkeiten,
// damit sie mit `npm test` (node:test) geprüft werden können.
//
// Quelle: https://developer.uber.com/docs/riders/ride-requests/tutorials/deep-links/introduction
// Die Doku nennt zwei Formate (klassisch `action=setPickup&dropoff[...]` und
// neu `drop` als JSON). Welches Uber 2026 auf Omas Handy sauber übernimmt,
// muss am Gerät getestet werden – deshalb ist das Format umschaltbar.

export const LINK_FORMATS = {
  auto: 'Automatisch (iPhone: uber://, sonst https-Link)',
  ul: 'https://m.uber.com/ul/ – klassischer Universal Link',
  scheme: 'uber:// – öffnet die App direkt',
  looking: 'https://m.uber.com/looking – neues Format (experimentell)',
};

export function isValidCoordinate(lat, lng) {
  return (
    Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
  );
}

// iPhones öffnen aus einer Homescreen-Web-App heraus Universal Links oft im
// Browser statt in der App; das App-Schema uber:// ist dort zuverlässiger.
export function resolveFormat(format, device = {}) {
  if (format !== 'auto') return format;
  const ua = device.userAgent ?? '';
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (device.platform === 'MacIntel' && (device.maxTouchPoints ?? 0) > 1);
  return isIOS ? 'scheme' : 'ul';
}

// pickup (optional): { lat, lng, label }. Ohne pickup holt Uber am aktuellen
// Standort des Handys ab, auf dem der Link geöffnet wird.
export function buildUberLink(dest, format, pickup = null) {
  if (!isValidCoordinate(dest.lat, dest.lng)) {
    throw new Error(`Ungültige Koordinaten für „${dest.label}“`);
  }
  if (pickup && !isValidCoordinate(pickup.lat, pickup.lng)) {
    throw new Error('Ungültige Koordinaten für den Abholort');
  }
  switch (format) {
    case 'ul':
      return 'https://m.uber.com/ul/?' + encode(classicParams(dest, pickup));
    case 'scheme':
      return 'uber://?' + encode(classicParams(dest, pickup));
    case 'looking': {
      const p = new URLSearchParams();
      if (pickup) {
        p.set('pickup', JSON.stringify({
          latitude: pickup.lat,
          longitude: pickup.lng,
          addressLine1: pickup.label || 'Abholort',
        }));
      }
      p.set('drop[0]', JSON.stringify({
        latitude: dest.lat,
        longitude: dest.lng,
        addressLine1: dest.label,
        addressLine2: dest.address || dest.label,
      }));
      return 'https://m.uber.com/looking?' + encode(p);
    }
    default:
      throw new Error(`Unbekanntes Link-Format: ${format}`);
  }
}

function classicParams(dest, pickup) {
  const p = new URLSearchParams();
  p.set('action', 'setPickup');
  if (pickup) {
    p.set('pickup[latitude]', String(pickup.lat));
    p.set('pickup[longitude]', String(pickup.lng));
    p.set('pickup[nickname]', pickup.label || 'Abholort');
  } else {
    p.set('pickup', 'my_location'); // Abholung am aktuellen Standort
  }
  p.set('dropoff[latitude]', String(dest.lat));
  p.set('dropoff[longitude]', String(dest.lng));
  p.set('dropoff[nickname]', dest.label);
  p.set('dropoff[formatted_address]', dest.address || dest.label);
  return p;
}

// URLSearchParams kodiert Leerzeichen als „+“. Ubers Beispiele nutzen %20,
// also stellen wir um. Ein echtes „+“ steht bereits als %2B im String.
function encode(params) {
  return params.toString().replace(/\+/g, '%20');
}
