import { Place, VehicleType } from '../types/navigation';
import { getDistanceMeters } from './routing';

// ============================================================================
// KONFIGURASI API & ENDPOINT GRABMAPS (AWS LOCATION SERVICE PLACES API)
// ============================================================================
export const GRAB_API_KEY: string =
  (typeof import.meta !== 'undefined' &&
    (import.meta as any).env?.VITE_GRAB_API_KEY) ||
  '';
export const GRAB_PLACE_INDEX_NAME: string =
  (typeof import.meta !== 'undefined' &&
    (import.meta as any).env?.VITE_GRAB_PLACE_INDEX_NAME) ||
  'GrabPlaceIndex';
export const AWS_REGION: string =
  (typeof import.meta !== 'undefined' &&
    (import.meta as any).env?.VITE_AWS_REGION) ||
  'ap-southeast-1';
export const GRAB_MAP_NAME: string =
  (typeof import.meta !== 'undefined' &&
    (import.meta as any).env?.VITE_GRAB_MAP_NAME) ||
  'EsriGrabMap';

// ============================================================================
// KONFIGURASI "LIVE DATA SYNC" & CACHE-BUSTING PETA (TARIKH TERKINI AUTOMATIK)
// ============================================================================
const MAP_MONTH_LABELS_MS = [
  'Jan',
  'Feb',
  'Mac',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Ogo',
  'Sep',
  'Okt',
  'Nov',
  'Dis',
];

export function getLatestMapDateIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatMapDateLabelMs(now: Date = new Date()): string {
  const d = now.getDate();
  const mon = MAP_MONTH_LABELS_MS[now.getMonth()] || 'Nov';
  const y = now.getFullYear();
  return `${d} ${mon} ${y}`;
}

export const MAP_DATA_VERSION = getLatestMapDateIso();
const MAP_SYNC_STORAGE_KEY = 'derap_map_data_sync_token_v1';

/**
 * Mengira versi cache-busting pintar mengikut tarikh terkini semasa (YYYY-MM-DD)
 * atau token penyelarasan terkini hari ini (BUKAN setiap saat, supaya tidak membebankan CPU/memanaskan telefon).
 */
export function getActiveMapDataVersion(): string {
  const todayIso = getLatestMapDateIso();
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const savedSyncToken = window.localStorage.getItem(MAP_SYNC_STORAGE_KEY);
      if (
        savedSyncToken &&
        savedSyncToken.trim().startsWith(todayIso)
      ) {
        return savedSyncToken.trim();
      }
    }
  } catch {
    // Abaikan jika localStorage disekat
  }
  return todayIso;
}

/**
 * Fungsi "Muat Semula Data Peta Terkini" (automatik pada pelancaran aplikasi & manual):
 * a) Memadam cache peta lama dalam `caches` (Cache Storage API), `localStorage` berkaitan jubin/carian lama,
 *    cache memori carian (`searchCache`), serta cache proksi pelayan (`/api/tiles/purge-cache`).
 * b) Menjana token versi bertarikh terkini hari ini dan menghantar acara `derap:map-sync-refresh` untuk memuat semula
 *    (`redraw()` / `setStyle()`) kesemua layer peta.
 */
export async function syncLatestMapDataNov2026(): Promise<{
  version: string;
  statusMessage: string;
}> {
  // 1. Bersihkan cache carian dalam memori
  try {
    searchCache.clear();
  } catch {
    // Abaikan
  }

  // 2. Padam cache peta lama dalam Cache Storage API (`caches`) — kekalkan pek peta offline muat turun pengguna
  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const cacheNames = await window.caches.keys();
      await Promise.all(
        cacheNames
          .filter((name) => name !== 'derap-offline-tiles-v1')
          .map((name) => window.caches.delete(name))
      );
    } catch {
      // Abaikan jika pelayar menyekat Cache Storage API
    }
  }

  // 3. Padam entri localStorage berkaitan jubin/carian lama (tanpa memadam tempat simpanan pengguna)
  const now = new Date();
  const todayIso = getLatestMapDateIso(now);
  const syncStamp = `${todayIso}-r${Math.floor(Date.now() / 1000)
    .toString(36)
    .slice(-4)}`;

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (
          k &&
          (k.includes('tile') ||
            k.includes('geocode') ||
            k.includes('overpass') ||
            k.includes('photon') ||
            k.includes('nominatim') ||
            k.includes('search_cache'))
        ) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        window.localStorage.removeItem(k);
      }
      window.localStorage.setItem(MAP_SYNC_STORAGE_KEY, syncStamp);
    } catch {
      // Abaikan
    }
  }

  // 4. Bersihkan cache jubin & carian pada proksi pelayan
  if (typeof window !== 'undefined') {
    try {
      await fetch('/api/tiles/purge-cache', { method: 'POST' });
    } catch {
      // Abaikan jika luar talian
    }

    // 5. Pancarkan acara penyelarasan supaya MapView melakukan redraw() & setStyle() serta-merta
    window.dispatchEvent(
      new CustomEvent('derap:map-sync-refresh', {
        detail: { version: syncStamp },
      })
    );
  }

  return {
    version: syncStamp,
    statusMessage: `Data peta diselaraskan: Versi Terkini (${formatMapDateLabelMs(now)})`,
  };
}

const NOMINATIM_BASE_URL = 'https://nominatim.openstreetmap.org';

/**
 * Panggilan REST rasmi AWS Location Service (`SearchPlaceIndexForText`) bagi GrabMaps Place Index.
 * Jika `GRAB_API_KEY` kosong atau berlaku ralat rangkaian/kuota/pengesahan, fungsi ini
 * memulangkan `[]` secara senyap supaya sistem automatik kembali (fallback) sepenuhnya
 * kepada carian OSM sedia ada tanpa memaparkan sebarang ralat kepada pengguna.
 */
export async function fetchGrabPlaceIndexForText(
  query: string,
  refLat: number,
  refLon: number,
  signal?: AbortSignal,
  maxResults = 25,
  filterCountries: string[] = ['MYS']
): Promise<Place[]> {
  const apiKey = (GRAB_API_KEY || '').trim();
  const trimmedQuery = (query || '').trim();
  if (!apiKey || !trimmedQuery) {
    return [];
  }

  const endpoint = `https://places.geo.${AWS_REGION}.amazonaws.com/places/v0/indexes/${GRAB_PLACE_INDEX_NAME}/search/text?key=${apiKey}`;

  try {
    const bodyPayload: Record<string, unknown> = {
      Text: trimmedQuery,
      BiasPosition: [refLon, refLat], // Format AWS Location Service: [lng, lat]
      MaxResults: Math.min(Math.max(1, maxResults), 50),
    };
    if (filterCountries && filterCountries.length > 0) {
      bodyPayload.FilterCountries = filterCountries;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(bodyPayload),
      signal,
    });

    if (!res.ok) {
      return [];
    }

    const data = await res.json();
    const results = Array.isArray(data?.Results) ? data.Results : [];
    const places: Place[] = [];

    for (let i = 0; i < results.length; i++) {
      const item = results[i];
      const placeObj = item?.Place;
      const point = placeObj?.Geometry?.Point;
      if (!Array.isArray(point) || point.length < 2) continue;

      const lon = Number(point[0]);
      const lat = Number(point[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

      const fullLabel = String(placeObj?.Label || trimmedQuery).trim();
      const labelParts = fullLabel
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const shortName =
        labelParts[0] ||
        placeObj?.Street ||
        placeObj?.Neighborhood ||
        placeObj?.Municipality ||
        trimmedQuery;

      const subtitleParts =
        labelParts.length > 1
          ? labelParts.slice(1)
          : [
              placeObj?.Street,
              placeObj?.Neighborhood,
              placeObj?.Municipality,
              placeObj?.SubRegion,
              placeObj?.Region,
              placeObj?.PostalCode,
            ].filter(Boolean);

      const subtitle =
        subtitleParts.join(', ') ||
        placeObj?.Municipality ||
        placeObj?.Region ||
        'Malaysia';

      const distMeters = getDistanceMeters(refLat, refLon, lat, lon);
      const rawCountry = String(placeObj?.Country || 'MYS').toLowerCase();
      const countryCode = rawCountry === 'mys' ? 'my' : rawCountry.slice(0, 2);

      places.push({
        id: String(item?.PlaceId || `grab-${i}-${lat.toFixed(5)}-${lon.toFixed(5)}`),
        name: fullLabel,
        shortName,
        subtitle,
        lat,
        lon,
        category: Array.isArray(placeObj?.Categories) && placeObj.Categories[0]
          ? String(placeObj.Categories[0])
          : 'place',
        countryCode,
        distanceMeters: distMeters,
        source: 'grab',
      });
    }

    return places;
  } catch (err) {
    if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      throw err;
    }
    // Ralat rangkaian/kuota/API key: fallback senyap kepada OSM
    return [];
  }
}


export type RadiusTierLabel =
  | 'Radius 4 km²'
  | 'Radius 8 km²'
  | 'Radius 10 km²'
  | 'Radius 15 km²'
  | 'Radius 30 km²'
  | 'Radius 40 km²'
  | 'Radius 25 km²'
  | 'Radius 25-50 km²'
  | 'Radius 50 km²'
  | 'Radius 300 km²'
  | 'Seluruh Malaysia (Sehingga Jumpa POI)'
  | 'Radius Tanpa Had (Global)'
  | 'Had Kereta (≤ 2,000 km)'
  | 'Had Motosikal (≤ 5,000 km)'
  | 'Had Basikal / Jalan Kaki (≤ 11,000 km)'
  | 'Carian Antarabangsa (Dalam Had Kenderaan)'
  | 'Mod Offline (Peta Tersimpan)';

export interface ProgressiveSearchResult {
  places: Place[];
  radiusTier: RadiusTierLabel;
}

export interface SearchPlacesOptions {
  /**
   * Sama ada "Your location" ditetapkan sebagai titik mula.
   * - false: Mod Semakan Laluan Tanpa "Your location" -> Radius carian dibuka TANPA HAD (Global)
   *   untuk kedua-dua lokasi mula dan Choose destination.
   * - true: "Your location" ditetapkan -> Choose destination dihadkan mengikut kenderaan
   *   (Kereta: 2,000 km, Motosikal: 5,000 km, Basikal/Jalan Kaki: 11,000 km),
   *   keutamaan hasil carian kekal di negara lokasi GPS, dan hanya cari lokasi luar negara
   *   sekiranya keyword yang dimasukkan tepat & disertakan nama negara.
   */
  isYourLocationSet?: boolean;
  vehicleType?: VehicleType;
  activeField?: 'start' | 'waypoint' | 'destination';
  gpsLat?: number;
  gpsLon?: number;
}

/**
 * Had maksimum radius Choose Destination apabila "Your location" ditetapkan:
 * - Kereta (sedan / suv / ev / bus / truck): 2,000 km (2,000,000 meter)
 * - Motosikal (motorcycle): 5,000 km (5,000,000 meter)
 * - Basikal & Jalan Kaki (bicycle / walk): 11,000 km (11,000,000 meter)
 */
export function getMaxDestinationRadiusMetersByVehicle(
  vehicleType: VehicleType = 'sedan'
): number {
  if (vehicleType === 'motorcycle') {
    return 5_000_000; // 5,000 km
  }
  if (vehicleType === 'bicycle' || vehicleType === 'walk') {
    return 11_000_000; // 11,000 km
  }
  return 2_000_000; // 2,000 km bagi kereta (default)
}

export function getVehicleRadiusTierLabel(
  vehicleType: VehicleType = 'sedan'
): RadiusTierLabel {
  if (vehicleType === 'motorcycle') {
    return 'Had Motosikal (≤ 5,000 km)';
  }
  if (vehicleType === 'bicycle' || vehicleType === 'walk') {
    return 'Had Basikal / Jalan Kaki (≤ 11,000 km)';
  }
  return 'Had Kereta (≤ 2,000 km)';
}

/**
 * Mengesan kod negara ISO-2 berdasarkan koordinat GPS semasa pengguna.
 */
export function detectCountryCodeFromCoords(
  lat: number,
  lon: number
): { code: string; nameMs: string; nameEn: string } {
  // Singapura
  if (lat >= 1.15 && lat <= 1.475 && lon >= 103.6 && lon <= 104.09) {
    return { code: 'sg', nameMs: 'Singapura', nameEn: 'Singapore' };
  }
  // Brunei
  if (lat >= 4.0 && lat <= 5.05 && lon >= 114.0 && lon <= 115.4) {
    return { code: 'bn', nameMs: 'Brunei', nameEn: 'Brunei' };
  }
  // Malaysia (Semenanjung, Sabah, Sarawak & Labuan)
  if (lat >= 0.8 && lat <= 7.6 && lon >= 99.5 && lon <= 119.6) {
    return { code: 'my', nameMs: 'Malaysia', nameEn: 'Malaysia' };
  }
  // Thailand
  if (lat >= 5.6 && lat <= 20.5 && lon >= 97.3 && lon <= 105.7) {
    return { code: 'th', nameMs: 'Thailand', nameEn: 'Thailand' };
  }
  // Indonesia
  if (lat >= -11.0 && lat <= 6.0 && lon >= 95.0 && lon <= 141.0) {
    return { code: 'id', nameMs: 'Indonesia', nameEn: 'Indonesia' };
  }
  return { code: 'my', nameMs: 'Malaysia', nameEn: 'Malaysia' };
}

interface CountryKeywordEntry {
  code: string;
  labelMs: string;
  aliases: string[];
}

const WORLD_COUNTRY_KEYWORDS: CountryKeywordEntry[] = [
  { code: 'my', labelMs: 'Malaysia', aliases: ['malaysia'] },
  { code: 'sg', labelMs: 'Singapura', aliases: ['singapore', 'singapura'] },
  { code: 'th', labelMs: 'Thailand', aliases: ['thailand', 'siam', 'muang thai'] },
  { code: 'id', labelMs: 'Indonesia', aliases: ['indonesia'] },
  { code: 'bn', labelMs: 'Brunei', aliases: ['brunei', 'brunei darussalam'] },
  { code: 'vn', labelMs: 'Vietnam', aliases: ['vietnam', 'viet nam'] },
  { code: 'ph', labelMs: 'Filipina', aliases: ['philippines', 'filipina'] },
  { code: 'kh', labelMs: 'Kemboja', aliases: ['cambodia', 'kemboja', 'kampuchea'] },
  { code: 'la', labelMs: 'Laos', aliases: ['laos'] },
  { code: 'mm', labelMs: 'Myanmar', aliases: ['myanmar', 'burma'] },
  { code: 'jp', labelMs: 'Jepun', aliases: ['japan', 'jepun', 'nippon'] },
  { code: 'kr', labelMs: 'Korea Selatan', aliases: ['south korea', 'korea selatan', 'korea', 'republic of korea'] },
  { code: 'cn', labelMs: 'China', aliases: ['china', 'prc'] },
  { code: 'tw', labelMs: 'Taiwan', aliases: ['taiwan'] },
  { code: 'hk', labelMs: 'Hong Kong', aliases: ['hong kong', 'hongkong'] },
  { code: 'mo', labelMs: 'Macau', aliases: ['macau', 'macao'] },
  { code: 'in', labelMs: 'India', aliases: ['india'] },
  { code: 'pk', labelMs: 'Pakistan', aliases: ['pakistan'] },
  { code: 'bd', labelMs: 'Bangladesh', aliases: ['bangladesh'] },
  { code: 'lk', labelMs: 'Sri Lanka', aliases: ['sri lanka'] },
  { code: 'np', labelMs: 'Nepal', aliases: ['nepal'] },
  { code: 'sa', labelMs: 'Arab Saudi', aliases: ['saudi arabia', 'arab saudi', 'saudi', 'ksa'] },
  { code: 'ae', labelMs: 'Emiriah Arab Bersatu (UAE)', aliases: ['united arab emirates', 'emiriah arab bersatu', 'uae', 'dubai', 'abu dhabi'] },
  { code: 'qa', labelMs: 'Qatar', aliases: ['qatar'] },
  { code: 'kw', labelMs: 'Kuwait', aliases: ['kuwait'] },
  { code: 'om', labelMs: 'Oman', aliases: ['oman'] },
  { code: 'bh', labelMs: 'Bahrain', aliases: ['bahrain'] },
  { code: 'tr', labelMs: 'Turki', aliases: ['turkey', 'turkiye', 'turki', 'türkiye'] },
  { code: 'eg', labelMs: 'Mesir', aliases: ['egypt', 'mesir'] },
  { code: 'jo', labelMs: 'Jordan', aliases: ['jordan'] },
  { code: 'ps', labelMs: 'Palestin', aliases: ['palestine', 'palestin'] },
  { code: 'gb', labelMs: 'United Kingdom', aliases: ['united kingdom', 'uk', 'england', 'great britain', 'scotland', 'wales'] },
  { code: 'fr', labelMs: 'Perancis', aliases: ['france', 'perancis'] },
  { code: 'de', labelMs: 'Jerman', aliases: ['germany', 'jerman', 'deutschland'] },
  { code: 'it', labelMs: 'Itali', aliases: ['italy', 'itali', 'italia'] },
  { code: 'es', labelMs: 'Sepanyol', aliases: ['spain', 'sepanyol', 'espana', 'españa'] },
  { code: 'nl', labelMs: 'Belanda', aliases: ['netherlands', 'belanda', 'holland'] },
  { code: 'ch', labelMs: 'Switzerland', aliases: ['switzerland', 'swiss'] },
  { code: 'at', labelMs: 'Austria', aliases: ['austria'] },
  { code: 'be', labelMs: 'Belgium', aliases: ['belgium'] },
  { code: 'pt', labelMs: 'Portugal', aliases: ['portugal'] },
  { code: 'gr', labelMs: 'Greece', aliases: ['greece', 'yunani'] },
  { code: 'ru', labelMs: 'Rusia', aliases: ['russia', 'rusia'] },
  { code: 'au', labelMs: 'Australia', aliases: ['australia'] },
  { code: 'nz', labelMs: 'New Zealand', aliases: ['new zealand'] },
  { code: 'us', labelMs: 'Amerika Syarikat', aliases: ['united states', 'amerika syarikat', 'usa', 'america'] },
  { code: 'ca', labelMs: 'Kanada', aliases: ['canada', 'kanada'] },
  { code: 'mx', labelMs: 'Mexico', aliases: ['mexico'] },
  { code: 'br', labelMs: 'Brazil', aliases: ['brazil', 'brasil'] },
  { code: 'ar', labelMs: 'Argentina', aliases: ['argentina'] },
  { code: 'za', labelMs: 'Afrika Selatan', aliases: ['south africa', 'afrika selatan'] },
  { code: 'ma', labelMs: 'Maghribi', aliases: ['morocco', 'maghribi'] },
];

/**
 * Menormalkan teks carian (membuang tanda baca/sempang berlebihan) supaya padanan kata kunci tepat.
 */
export function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[,.;/\\|()'"’-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesPlaceKeyword(place: Place, rawQuery: string): boolean {
  const normQ = normalizeSearchText(rawQuery);
  if (!normQ) return true;
  const hay = normalizeSearchText(
    `${place.name} ${place.shortName || ''} ${place.subtitle || ''}`
  );
  if (hay.includes(normQ)) return true;
  const tokens = normQ.split(' ').filter((t) => t.length >= 2);
  return tokens.length > 0 && tokens.every((tok) => hay.includes(tok));
}

/**
 * Menyemak sama ada kata kunci carian mengandungi:
 * 1) Nama negara luar yang eksplisit (berbeza daripada negara GPS semasa), DAN
 * 2) Kata kunci lokasi/tempat yang tepat (bukan sekadar menaip nama negara sahaja).
 */
export function detectExplicitForeignCountryInQuery(
  query: string,
  gpsCountryCode = 'my'
): {
  countryCode: string;
  countryLabel: string;
  placeKeyword: string;
} | null {
  const cleanedKeepHyphen = query
    .trim()
    .replace(/[,.;/\\|()]+/g, ' ')
    .replace(/\s+/g, ' ');
  if (cleanedKeepHyphen.length < 4) return null;

  const lowerSpaced = normalizeSearchText(query);

  for (const entry of WORLD_COUNTRY_KEYWORDS) {
    if (entry.code === gpsCountryCode.toLowerCase()) continue;

    // Susun alias terpanjang dahulu supaya padanan lebih tepat
    const sortedAliases = [...entry.aliases].sort((a, b) => b.length - a.length);
    for (const alias of sortedAliases) {
      const escapedAlias = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`(?:^|\\s)${escapedAlias}(?:$|\\s)`, 'i');
      if (regex.test(lowerSpaced)) {
        const remaining = cleanedKeepHyphen
          .replace(new RegExp(escapedAlias, 'ig'), ' ')
          .replace(/\s+/g, ' ')
          .trim();

        // Pastikan pengguna memasukkan kata kunci lokasi yang tepat bersama nama negara
        if (remaining.length >= 2) {
          return {
            countryCode: entry.code,
            countryLabel: entry.labelMs,
            placeKeyword: remaining,
          };
        }
      }
    }
  }

  return null;
}

// In-memory cache to avoid duplicate requests
const searchCache = new Map<string, ProgressiveSearchResult>();

/**
 * Cadangan lokasi lalai seperti dalam rujukan skrin Route Info (Melaka & seluruh Malaysia)
 * lengkap dengan koordinat sebenar supaya pengiraan laluan OSRM & carian teks berfungsi serta-merta.
 */
export const MALAYSIA_PRESET_PLACES: Place[] = [
  {
    id: 'preset-peringgit-point',
    name: 'Peringgit Point, Kampung Batu Hampar, Melaka',
    shortName: 'Peringgit Point',
    subtitle: 'Kampung Batu Hampar, Malacca',
    lat: 2.2208,
    lon: 102.2535,
    category: 'shopping',
  },
  {
    id: 'preset-peringgit-clinic',
    name: 'Peringgit Health Clinic, Jalan Pantai Peringgit, Melaka',
    shortName: 'Peringgit Health Clinic',
    subtitle: 'Jalan Pantai Peringgit, Malacca',
    lat: 2.2169,
    lon: 102.2562,
    category: 'services',
  },
  {
    id: 'preset-ayer-keroh',
    name: 'Ayer Keroh, Hang Tuah Jaya, Melaka',
    shortName: 'Ayer Keroh',
    subtitle: 'Hang Tuah Jaya, Malacca',
    lat: 2.2694,
    lon: 102.2869,
    category: 'attraction',
  },
  {
    id: 'preset-peringgit-jaya',
    name: 'Jalan Peringgit Jaya 1, Taman Peringgit Jaya, Melaka',
    shortName: 'Jalan Peringgit Jaya 1',
    subtitle: 'Taman Peringgit Jaya, Malacca',
    lat: 2.2225,
    lon: 102.2581,
    category: 'road',
  },
  {
    id: 'preset-banda-hilir',
    name: 'Banda Hilir & Kota A Famosa, Melaka',
    shortName: 'Banda Hilir (Kota A Famosa)',
    subtitle: 'Banda Hilir, Melaka',
    lat: 2.1918,
    lon: 102.2504,
    category: 'attraction',
  },
  {
    id: 'preset-dataran-pahlawan',
    name: 'Dataran Pahlawan Melaka Megamall, Banda Hilir, Melaka',
    shortName: 'Dataran Pahlawan Megamall',
    subtitle: 'Jalan Merdeka, Banda Hilir, Melaka',
    lat: 2.1902,
    lon: 102.2518,
    category: 'shopping',
  },
  {
    id: 'preset-mahkota-parade',
    name: 'Mahkota Parade, Jalan Merdeka, Banda Hilir, Melaka',
    shortName: 'Mahkota Parade',
    subtitle: 'Banda Hilir, Melaka',
    lat: 2.1889,
    lon: 102.2502,
    category: 'shopping',
  },
  {
    id: 'preset-aeon-bandaraya-melaka',
    name: 'AEON Mall Bandaraya Melaka, Jalan Lagenda, Taman 1-Lagenda, Melaka',
    shortName: 'AEON Mall Bandaraya Melaka',
    subtitle: 'Taman 1-Lagenda, Melaka',
    lat: 2.2141,
    lon: 102.2458,
    category: 'shopping',
  },
  {
    id: 'preset-klebang',
    name: 'Pantai Klebang, Klebang Besar, Melaka',
    shortName: 'Pantai Klebang',
    subtitle: 'Klebang Besar, Melaka',
    lat: 2.2165,
    lon: 102.1924,
    category: 'attraction',
  },
  {
    id: 'preset-jonker-walk',
    name: 'Jonker Walk (Jalan Hang Jebat), Melaka',
    shortName: 'Jonker Walk Melaka',
    subtitle: 'Jalan Hang Jebat, Melaka',
    lat: 2.1952,
    lon: 102.2481,
    category: 'attraction',
  },
  {
    id: 'preset-melaka-sentral',
    name: 'Melaka Sentral Bus Terminal, Jalan Tun Abdul Razak, Peringgit, Melaka',
    shortName: 'Melaka Sentral',
    subtitle: 'Peringgit, Melaka',
    lat: 2.2214,
    lon: 102.2506,
    category: 'services',
  },
  {
    id: 'preset-hospital-melaka',
    name: 'Hospital Melaka, Jalan Mufti Haji Khalil, Bukit Palah, Melaka',
    shortName: 'Hospital Melaka',
    subtitle: 'Jalan Mufti Haji Khalil, Melaka',
    lat: 2.2175,
    lon: 102.2611,
    category: 'hospital_clinic',
  },
  {
    id: 'preset-masjid-al-azim',
    name: 'Masjid Al-Azim (Masjid Negeri Melaka), Bukit Palah, Melaka',
    shortName: 'Masjid Al-Azim Melaka',
    subtitle: 'Bukit Palah, Melaka',
    lat: 2.2156,
    lon: 102.2619,
    category: 'mosque',
  },
  {
    id: 'preset-masjid-selat',
    name: 'Masjid Selat Melaka, Pulau Melaka, Melaka',
    shortName: 'Masjid Selat Melaka',
    subtitle: 'Pulau Melaka, Melaka',
    lat: 2.179,
    lon: 102.249,
    category: 'mosque',
  },
  {
    id: 'preset-alor-gajah',
    name: 'Bandar Alor Gajah, Melaka',
    shortName: 'Alor Gajah, Melaka',
    subtitle: 'Daerah Alor Gajah, Melaka',
    lat: 2.3824,
    lon: 102.2089,
    category: 'city',
  },
  {
    id: 'preset-jasin',
    name: 'Bandar Jasin, Melaka',
    shortName: 'Bandar Jasin, Melaka',
    subtitle: 'Daerah Jasin, Melaka',
    lat: 2.3095,
    lon: 102.4301,
    category: 'city',
  },
  {
    id: 'preset-masjid-tanah',
    name: 'Masjid Tanah, Alor Gajah, Melaka',
    shortName: 'Masjid Tanah, Melaka',
    subtitle: 'Alor Gajah, Melaka',
    lat: 2.3522,
    lon: 102.1092,
    category: 'city',
  },
  {
    id: 'preset-merlimau',
    name: 'Merlimau, Jasin, Melaka',
    shortName: 'Merlimau, Melaka',
    subtitle: 'Daerah Jasin, Melaka',
    lat: 2.1458,
    lon: 102.4265,
    category: 'city',
  },
  {
    id: 'preset-cheng',
    name: 'Taman Cheng Baru & Lotus Cheng, Melaka',
    shortName: 'Cheng, Melaka',
    subtitle: 'Lebuh AMJ, Melaka',
    lat: 2.2615,
    lon: 102.2221,
    category: 'city',
  },
  {
    id: 'preset-bukit-beruang',
    name: 'Bukit Beruang & MMU Melaka, Hang Tuah Jaya, Melaka',
    shortName: 'Bukit Beruang, Melaka',
    subtitle: 'Hang Tuah Jaya, Melaka',
    lat: 2.2485,
    lon: 102.2756,
    category: 'city',
  },
  {
    id: 'preset-batu-berendam',
    name: 'Batu Berendam & Lapangan Terbang Melaka, Melaka',
    shortName: 'Batu Berendam, Melaka',
    subtitle: 'Hang Tuah Jaya, Melaka',
    lat: 2.2539,
    lon: 102.2517,
    category: 'city',
  },
  {
    id: 'preset-klcc',
    name: 'Menara Berkembar Petronas (KLCC), Kuala Lumpur',
    shortName: 'Menara Berkembar Petronas (KLCC)',
    subtitle: 'Jalan Ampang, Kuala Lumpur',
    lat: 3.1579,
    lon: 101.7116,
    category: 'attraction',
  },
  {
    id: 'preset-pavilion-kl',
    name: 'Pavilion Kuala Lumpur, Bukit Bintang, Kuala Lumpur',
    shortName: 'Pavilion Kuala Lumpur',
    subtitle: 'Jalan Bukit Bintang, Kuala Lumpur',
    lat: 3.1489,
    lon: 101.7133,
    category: 'shopping',
  },
  {
    id: 'preset-mid-valley',
    name: 'Mid Valley Megamall & The Gardens, Kuala Lumpur',
    shortName: 'Mid Valley Megamall, KL',
    subtitle: 'Lingkaran Syed Putra, Kuala Lumpur',
    lat: 3.1177,
    lon: 101.6774,
    category: 'shopping',
  },
  {
    id: 'preset-kl-sentral',
    name: 'KL Sentral, Brickfields, Kuala Lumpur',
    shortName: 'KL Sentral, Kuala Lumpur',
    subtitle: 'Hab Pengangkutan Kuala Lumpur',
    lat: 3.1342,
    lon: 101.6861,
    category: 'services',
  },
  {
    id: 'preset-putrajaya',
    name: 'Bangunan Perdana Putra & Masjid Putra, Presint 1, Putrajaya',
    shortName: 'Presint 1, Putrajaya',
    subtitle: 'Wilayah Persekutuan Putrajaya',
    lat: 2.938,
    lon: 101.692,
    category: 'services',
  },
  {
    id: 'preset-ioi-city-mall',
    name: 'IOI City Mall, IOI Resort City, Putrajaya',
    shortName: 'IOI City Mall, Putrajaya',
    subtitle: 'Putrajaya / Sepang',
    lat: 2.9698,
    lon: 101.7136,
    category: 'shopping',
  },
  {
    id: 'preset-klia',
    name: 'Lapangan Terbang Antarabangsa Kuala Lumpur (KLIA), Sepang',
    shortName: 'KLIA, Sepang',
    subtitle: 'Sepang, Selangor',
    lat: 2.7456,
    lon: 101.7072,
    category: 'services',
  },
  {
    id: 'preset-shah-alam',
    name: 'Bandaraya Shah Alam & Masjid Sultan Salahuddin Abdul Aziz Shah, Selangor',
    shortName: 'Shah Alam, Selangor',
    subtitle: 'Seksyen 14, Shah Alam, Selangor',
    lat: 3.0733,
    lon: 101.5185,
    category: 'city',
  },
  {
    id: 'preset-petaling-jaya',
    name: 'Petaling Jaya & 1 Utama Shopping Centre, Selangor',
    shortName: 'Petaling Jaya (1 Utama), Selangor',
    subtitle: 'Bandar Utama, Petaling Jaya, Selangor',
    lat: 3.148,
    lon: 101.6157,
    category: 'shopping',
  },
  {
    id: 'preset-sunway-pyramid',
    name: 'Sunway Pyramid & Sunway Lagoon, Bandar Sunway, Subang Jaya, Selangor',
    shortName: 'Sunway Pyramid, Subang Jaya',
    subtitle: 'Bandar Sunway, Selangor',
    lat: 3.0731,
    lon: 101.6078,
    category: 'shopping',
  },
  {
    id: 'preset-seremban',
    name: 'Seremban 2 & Bandar Seremban, Negeri Sembilan',
    shortName: 'Seremban, Negeri Sembilan',
    subtitle: 'Daerah Seremban, Negeri Sembilan',
    lat: 2.7258,
    lon: 101.9424,
    category: 'city',
  },
  {
    id: 'preset-port-dickson',
    name: 'Pantai Teluk Kemang, Port Dickson, Negeri Sembilan',
    shortName: 'Port Dickson (Teluk Kemang)',
    subtitle: 'Port Dickson, Negeri Sembilan',
    lat: 2.4596,
    lon: 101.8559,
    category: 'attraction',
  },
  {
    id: 'preset-muar',
    name: 'Bandar Maharani Muar (Tanjung Emas), Johor',
    shortName: 'Muar, Johor',
    subtitle: 'Daerah Muar, Johor',
    lat: 2.0442,
    lon: 102.5689,
    category: 'city',
  },
  {
    id: 'preset-batu-pahat',
    name: 'Bandar Penggaram Batu Pahat, Johor',
    shortName: 'Batu Pahat, Johor',
    subtitle: 'Daerah Batu Pahat, Johor',
    lat: 1.8548,
    lon: 102.9325,
    category: 'city',
  },
  {
    id: 'preset-johor-bahru',
    name: 'Johor Bahru City Square & Komtar JBCC, Johor Bahru, Johor',
    shortName: 'Johor Bahru, Johor',
    subtitle: 'Bandaraya Johor Bahru, Johor',
    lat: 1.4622,
    lon: 103.7636,
    category: 'city',
  },
  {
    id: 'preset-ipoh',
    name: 'Bandaraya Ipoh & Concubine Lane, Perak',
    shortName: 'Ipoh, Perak',
    subtitle: 'Daerah Kinta, Perak',
    lat: 4.5975,
    lon: 101.0901,
    category: 'city',
  },
  {
    id: 'preset-georgetown-penang',
    name: 'George Town & KOMTAR, Pulau Pinang (Penang)',
    shortName: 'George Town, Pulau Pinang',
    subtitle: 'Pulau Pinang (Penang)',
    lat: 5.4141,
    lon: 100.3288,
    category: 'city',
  },
  {
    id: 'preset-kuantan',
    name: 'Bandaraya Kuantan & Teluk Cempedak, Pahang',
    shortName: 'Kuantan, Pahang',
    subtitle: 'Daerah Kuantan, Pahang',
    lat: 3.8077,
    lon: 103.326,
    category: 'city',
  },
  {
    id: 'preset-genting',
    name: 'Genting Highlands & SkyWorlds Theme Park, Pahang',
    shortName: 'Genting Highlands, Pahang',
    subtitle: 'Bentong, Pahang',
    lat: 3.4237,
    lon: 101.7932,
    category: 'attraction',
  },
  {
    id: 'preset-cameron',
    name: 'Tanah Rata & Brinchang, Cameron Highlands, Pahang',
    shortName: 'Cameron Highlands, Pahang',
    subtitle: 'Pahang Darul Makmur',
    lat: 4.4721,
    lon: 101.3765,
    category: 'attraction',
  },
  {
    id: 'preset-kuala-terengganu',
    name: 'Kuala Terengganu Drawbridge & Pasar Payang, Terengganu',
    shortName: 'Kuala Terengganu, Terengganu',
    subtitle: 'Terengganu Darul Iman',
    lat: 5.3302,
    lon: 103.1408,
    category: 'city',
  },
  {
    id: 'preset-kota-bharu',
    name: 'Kota Bharu & Pasar Siti Khadijah, Kelantan',
    shortName: 'Kota Bharu, Kelantan',
    subtitle: 'Kelantan Darul Naim',
    lat: 6.1254,
    lon: 102.2386,
    category: 'city',
  },
  {
    id: 'preset-alor-setar',
    name: 'Alor Setar & Menara Alor Setar, Kedah',
    shortName: 'Alor Setar, Kedah',
    subtitle: 'Kedah Darul Aman',
    lat: 6.1248,
    lon: 100.3678,
    category: 'city',
  },
  {
    id: 'preset-kuching',
    name: 'Kuching Waterfront, Kuching, Sarawak',
    shortName: 'Kuching, Sarawak',
    subtitle: 'Bahagian Kuching, Sarawak',
    lat: 1.5584,
    lon: 110.3465,
    category: 'city',
  },
  {
    id: 'preset-kota-kinabalu',
    name: 'Kota Kinabalu & Suria Sabah, Sabah',
    shortName: 'Kota Kinabalu, Sabah',
    subtitle: 'Pantai Barat, Sabah',
    lat: 5.9804,
    lon: 116.0735,
    category: 'city',
  },
];

/**
 * Gazetteer Komprehensif Daerah, Mukim, Sub-Bandar, Pekan & Jalan Utama Seluruh Malaysia
 * Khusus untuk Enjin 1 (Bar Carian Teks "Choose destination") supaya carian rentas daerah/negeri
 * (contoh: dari Melaka mencari "Tampoi, Johor Bahru" atau "Jalan Pok Kob, Bachok" di Kelantan)
 * sentiasa memulangkan koordinat sebenar di daerah/negeri tersebut dengan pantas dan tepat.
 */
export const MALAYSIA_TOWNS_DISTRICTS_GAZETTEER: Place[] = [
  // ================= JOHOR =================
  {
    id: 'my-jhr-tampoi',
    name: 'Tampoi, Johor Bahru, Johor',
    shortName: 'Tampoi, Johor Bahru',
    subtitle: 'Johor Bahru, Johor',
    lat: 1.4969,
    lon: 103.7058,
    category: 'suburb',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-pekan-tampoi',
    name: 'Pekan Tampoi, Jalan Skudai, Tampoi, Johor Bahru, Johor',
    shortName: 'Pekan Tampoi, Johor Bahru',
    subtitle: 'Jalan Skudai, Tampoi, Johor Bahru, Johor',
    lat: 1.4948,
    lon: 103.7042,
    category: 'town',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-taman-tampoi-indah',
    name: 'Taman Tampoi Indah, Tampoi, Johor Bahru, Johor',
    shortName: 'Taman Tampoi Indah, Tampoi',
    subtitle: 'Tampoi, Johor Bahru, Johor',
    lat: 1.5055,
    lon: 103.6967,
    category: 'residential',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-taman-tampoi-utama',
    name: 'Taman Tampoi Utama, Tampoi, Johor Bahru, Johor',
    shortName: 'Taman Tampoi Utama, Tampoi',
    subtitle: 'Tampoi, Johor Bahru, Johor',
    lat: 1.5092,
    lon: 103.6938,
    category: 'residential',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-bandar-baru-uda-tampoi',
    name: 'Bandar Baru Uda, Tampoi, Johor Bahru, Johor',
    shortName: 'Bandar Baru Uda, Tampoi',
    subtitle: 'Tampoi, Johor Bahru, Johor',
    lat: 1.4956,
    lon: 103.7145,
    category: 'suburb',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-angsana-tampoi',
    name: 'Plaza Angsana Johor Bahru Mall, Tampoi, Johor Bahru, Johor',
    shortName: 'Angsana Johor Bahru Mall, Tampoi',
    subtitle: 'Bandar Baru Uda, Tampoi, Johor Bahru, Johor',
    lat: 1.4962,
    lon: 103.7104,
    category: 'mall',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-paradigm-tampoi',
    name: 'Paradigm Mall Johor Bahru, Jalan Skudai, Tampoi, Johor Bahru, Johor',
    shortName: 'Paradigm Mall, Tampoi, Johor Bahru',
    subtitle: 'Lebuhraya Skudai, Tampoi, Johor Bahru, Johor',
    lat: 1.5149,
    lon: 103.6852,
    category: 'mall',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-kipmart-tampoi',
    name: 'KIPMall Tampoi, Taman Tampoi Indah, Tampoi, Johor Bahru, Johor',
    shortName: 'KIPMall Tampoi, Johor Bahru',
    subtitle: 'Taman Tampoi Indah, Johor Bahru, Johor',
    lat: 1.5084,
    lon: 103.6948,
    category: 'mall',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-skudai',
    name: 'Skudai, Johor Bahru, Johor',
    shortName: 'Skudai, Johor Bahru',
    subtitle: 'Iskandar Puteri / Johor Bahru, Johor',
    lat: 1.5374,
    lon: 103.6578,
    category: 'town',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-larkin',
    name: 'Larkin & Terminal Larkin Sentral, Johor Bahru, Johor',
    shortName: 'Larkin, Johor Bahru',
    subtitle: 'Johor Bahru, Johor',
    lat: 1.4958,
    lon: 103.7429,
    category: 'suburb',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-iskandar-puteri',
    name: 'Iskandar Puteri (Nusajaya), Johor Bahru, Johor',
    shortName: 'Iskandar Puteri, Johor',
    subtitle: 'Daerah Johor Bahru, Johor',
    lat: 1.4239,
    lon: 103.6522,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-pasir-gudang',
    name: 'Pasir Gudang, Johor Bahru, Johor',
    shortName: 'Pasir Gudang, Johor',
    subtitle: 'Daerah Johor Bahru, Johor',
    lat: 1.4726,
    lon: 103.8998,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-masai',
    name: 'Masai & Bandar Seri Alam, Pasir Gudang, Johor Bahru, Johor',
    shortName: 'Masai, Johor Bahru',
    subtitle: 'Pasir Gudang, Johor Bahru, Johor',
    lat: 1.4884,
    lon: 103.8825,
    category: 'town',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-tebrau',
    name: 'Tebrau & Taman Mount Austin, Johor Bahru, Johor',
    shortName: 'Tebrau, Johor Bahru',
    subtitle: 'Johor Bahru, Johor',
    lat: 1.5498,
    lon: 103.7955,
    category: 'suburb',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-permas-jaya',
    name: 'Bandar Baru Permas Jaya, Masai, Johor Bahru, Johor',
    shortName: 'Permas Jaya, Johor Bahru',
    subtitle: 'Johor Bahru, Johor',
    lat: 1.4959,
    lon: 103.8165,
    category: 'suburb',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-perling',
    name: 'Taman Perling, Johor Bahru, Johor',
    shortName: 'Taman Perling, Johor Bahru',
    subtitle: 'Johor Bahru, Johor',
    lat: 1.4801,
    lon: 103.6795,
    category: 'suburb',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-bukit-indah',
    name: 'Taman Bukit Indah, Iskandar Puteri, Johor Bahru, Johor',
    shortName: 'Bukit Indah, Johor Bahru',
    subtitle: 'Iskandar Puteri, Johor Bahru, Johor',
    lat: 1.4795,
    lon: 103.6558,
    category: 'suburb',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-gelang-patah',
    name: 'Gelang Patah, Iskandar Puteri, Johor Bahru, Johor',
    shortName: 'Gelang Patah, Johor Bahru',
    subtitle: 'Iskandar Puteri, Johor',
    lat: 1.4484,
    lon: 103.5906,
    category: 'town',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-senai',
    name: 'Senai, Kulai, Johor',
    shortName: 'Senai, Johor',
    subtitle: 'Daerah Kulai, Johor',
    lat: 1.6019,
    lon: 103.6458,
    category: 'town',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-kulai',
    name: 'Bandar Kulai, Daerah Kulai, Johor',
    shortName: 'Kulai, Johor',
    subtitle: 'Daerah Kulai, Johor',
    lat: 1.6625,
    lon: 103.6001,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-ulutiram',
    name: 'Ulu Tiram, Johor Bahru, Johor',
    shortName: 'Ulu Tiram, Johor Bahru',
    subtitle: 'Daerah Johor Bahru, Johor',
    lat: 1.5988,
    lon: 103.8169,
    category: 'town',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-pontian',
    name: 'Pontian Kechil, Daerah Pontian, Johor',
    shortName: 'Pontian, Johor',
    subtitle: 'Daerah Pontian, Johor',
    lat: 1.4869,
    lon: 103.3896,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-kota-tinggi',
    name: 'Bandar Kota Tinggi, Daerah Kota Tinggi, Johor',
    shortName: 'Kota Tinggi, Johor',
    subtitle: 'Daerah Kota Tinggi, Johor',
    lat: 1.7381,
    lon: 103.8999,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-desaru',
    name: 'Desaru & Bandar Penawar, Kota Tinggi, Johor',
    shortName: 'Desaru, Kota Tinggi, Johor',
    subtitle: 'Daerah Kota Tinggi, Johor',
    lat: 1.5453,
    lon: 104.2606,
    category: 'town',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-kluang',
    name: 'Bandar Kluang, Daerah Kluang, Johor',
    shortName: 'Kluang, Johor',
    subtitle: 'Daerah Kluang, Johor',
    lat: 2.0301,
    lon: 103.3185,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-batu-pahat',
    name: 'Bandar Penggaram, Batu Pahat, Johor',
    shortName: 'Batu Pahat, Johor',
    subtitle: 'Daerah Batu Pahat, Johor',
    lat: 1.8548,
    lon: 102.9325,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-muar',
    name: 'Bandar Maharani, Muar, Johor',
    shortName: 'Muar, Johor',
    subtitle: 'Daerah Muar, Johor',
    lat: 2.0442,
    lon: 102.5689,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-tangkak',
    name: 'Bandar Tangkak, Daerah Tangkak, Johor',
    shortName: 'Tangkak, Johor',
    subtitle: 'Daerah Tangkak, Johor',
    lat: 2.2673,
    lon: 102.5453,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-segamat',
    name: 'Bandar Segamat, Daerah Segamat, Johor',
    shortName: 'Segamat, Johor',
    subtitle: 'Daerah Segamat, Johor',
    lat: 2.5148,
    lon: 102.8158,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-mersing',
    name: 'Bandar Mersing, Daerah Mersing, Johor',
    shortName: 'Mersing, Johor',
    subtitle: 'Daerah Mersing, Johor',
    lat: 2.4312,
    lon: 103.8405,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-yong-peng',
    name: 'Yong Peng, Batu Pahat, Johor',
    shortName: 'Yong Peng, Johor',
    subtitle: 'Daerah Batu Pahat, Johor',
    lat: 2.0125,
    lon: 103.0658,
    category: 'town',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-ayer-hitam',
    name: 'Ayer Hitam, Batu Pahat, Johor',
    shortName: 'Ayer Hitam, Batu Pahat, Johor',
    subtitle: 'Daerah Batu Pahat, Johor',
    lat: 1.9165,
    lon: 103.1806,
    category: 'town',
    countryCode: 'my',
  },
  {
    id: 'my-jhr-pagoh',
    name: 'Pagoh & Hab Pendidikan Tinggi Pagoh, Muar, Johor',
    shortName: 'Pagoh, Muar, Johor',
    subtitle: 'Daerah Muar, Johor',
    lat: 2.1492,
    lon: 102.7708,
    category: 'town',
    countryCode: 'my',
  },

  // ================= KELANTAN =================
  {
    id: 'my-ktn-bachok',
    name: 'Bandar Bachok, Daerah Bachok, Kelantan',
    shortName: 'Bachok, Kelantan',
    subtitle: 'Bandar Pelancongan Islam Bachok, Kelantan',
    lat: 6.0664,
    lon: 102.4008,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-ktn-pantai-irama-bachok',
    name: 'Pantai Irama, Bachok, Kelantan',
    shortName: 'Pantai Irama, Bachok',
    subtitle: 'Bandar Bachok, Kelantan',
    lat: 6.0688,
    lon: 102.4022,
    category: 'attraction',
    countryCode: 'my',
  },
  {
    id: 'my-ktn-jelawat-bachok',
    name: 'Pekan Jelawat & UMK Bachok, Daerah Bachok, Kelantan',
    shortName: 'Jelawat, Bachok, Kelantan',
    subtitle: 'Daerah Bachok, Kelantan',
    lat: 6.0085,
    lon: 102.3822,
    category: 'town',
    countryCode: 'my',
  },
  {
    id: 'my-ktn-beris-kubor-besar-bachok',
    name: 'Beris Kubor Besar, Bachok, Kelantan',
    shortName: 'Beris Kubor Besar, Bachok',
    subtitle: 'Daerah Bachok, Kelantan',
    lat: 6.0825,
    lon: 102.3568,
    category: 'town',
    countryCode: 'my',
  },
  {
    id: 'my-ktn-tawang-bachok',
    name: 'Pekan Tawang, Bachok, Kelantan',
    shortName: 'Tawang, Bachok, Kelantan',
    subtitle: 'Daerah Bachok, Kelantan',
    lat: 6.1088,
    lon: 102.3532,
    category: 'town',
    countryCode: 'my',
  },
  {
    id: 'my-ktn-kota-bharu',
    name: 'Bandar Kota Bharu, Kelantan',
    shortName: 'Kota Bharu, Kelantan',
    subtitle: 'Ibu Negeri Kelantan',
    lat: 6.1254,
    lon: 102.2381,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-ktn-kubang-kerian',
    name: 'Bandar Baru Kubang Kerian, Kota Bharu, Kelantan',
    shortName: 'Kubang Kerian, Kota Bharu',
    subtitle: 'Kota Bharu, Kelantan',
    lat: 6.0992,
    lon: 102.2785,
    category: 'suburb',
    countryCode: 'my',
  },
  {
    id: 'my-ktn-pengkalan-chepa',
    name: 'Pengkalan Chepa, Kota Bharu, Kelantan',
    shortName: 'Pengkalan Chepa, Kota Bharu',
    subtitle: 'Kota Bharu, Kelantan',
    lat: 6.1628,
    lon: 102.2882,
    category: 'suburb',
    countryCode: 'my',
  },
  {
    id: 'my-ktn-wakaf-che-yeh',
    name: 'Wakaf Che Yeh, Kota Bharu, Kelantan',
    shortName: 'Wakaf Che Yeh, Kota Bharu',
    subtitle: 'Kota Bharu, Kelantan',
    lat: 6.0912,
    lon: 102.2389,
    category: 'suburb',
    countryCode: 'my',
  },
  {
    id: 'my-ktn-pasir-mas',
    name: 'Bandar Pasir Mas, Daerah Pasir Mas, Kelantan',
    shortName: 'Pasir Mas, Kelantan',
    subtitle: 'Daerah Pasir Mas, Kelantan',
    lat: 6.0424,
    lon: 102.1422,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-ktn-rantau-panjang',
    name: 'Rantau Panjang, Pasir Mas, Kelantan',
    shortName: 'Rantau Panjang, Kelantan',
    subtitle: 'Daerah Pasir Mas, Kelantan',
    lat: 6.0172,
    lon: 101.9762,
    category: 'town',
    countryCode: 'my',
  },
  {
    id: 'my-ktn-tumpat',
    name: 'Bandar Tumpat & Wakaf Bharu, Daerah Tumpat, Kelantan',
    shortName: 'Tumpat, Kelantan',
    subtitle: 'Daerah Tumpat, Kelantan',
    lat: 6.1978,
    lon: 102.1708,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-ktn-pasir-puteh',
    name: 'Bandar Pasir Puteh, Daerah Pasir Puteh, Kelantan',
    shortName: 'Pasir Puteh, Kelantan',
    subtitle: 'Daerah Pasir Puteh, Kelantan',
    lat: 5.8362,
    lon: 102.4045,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-ktn-tanah-merah',
    name: 'Bandar Tanah Merah, Daerah Tanah Merah, Kelantan',
    shortName: 'Tanah Merah, Kelantan',
    subtitle: 'Daerah Tanah Merah, Kelantan',
    lat: 5.8085,
    lon: 102.1472,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-ktn-machang',
    name: 'Bandar Machang, Daerah Machang, Kelantan',
    shortName: 'Machang, Kelantan',
    subtitle: 'Daerah Machang, Kelantan',
    lat: 5.7649,
    lon: 102.2158,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-ktn-kuala-krai',
    name: 'Bandar Kuala Krai, Daerah Kuala Krai, Kelantan',
    shortName: 'Kuala Krai, Kelantan',
    subtitle: 'Daerah Kuala Krai, Kelantan',
    lat: 5.5308,
    lon: 102.2019,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-ktn-gua-musang',
    name: 'Bandar Gua Musang, Daerah Gua Musang, Kelantan',
    shortName: 'Gua Musang, Kelantan',
    subtitle: 'Daerah Gua Musang, Kelantan',
    lat: 4.8842,
    lon: 101.9682,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-ktn-jeli',
    name: 'Bandar Jeli, Daerah Jeli, Kelantan',
    shortName: 'Jeli, Kelantan',
    subtitle: 'Daerah Jeli, Kelantan',
    lat: 5.7005,
    lon: 101.8432,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-ktn-ketereh',
    name: 'Pekan Ketereh & Kok Lanas, Kota Bharu, Kelantan',
    shortName: 'Ketereh, Kota Bharu, Kelantan',
    subtitle: 'Kota Bharu, Kelantan',
    lat: 5.9592,
    lon: 102.2482,
    category: 'town',
    countryCode: 'my',
  },

  // ================= TERENGGANU =================
  {
    id: 'my-trg-besut',
    name: 'Jertih & Kampung Raja, Daerah Besut, Terengganu',
    shortName: 'Besut / Jertih, Terengganu',
    subtitle: 'Daerah Besut, Terengganu',
    lat: 5.7368,
    lon: 102.4895,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-trg-setiu',
    name: 'Bandar Permaisuri, Daerah Setiu, Terengganu',
    shortName: 'Setiu, Terengganu',
    subtitle: 'Daerah Setiu, Terengganu',
    lat: 5.5152,
    lon: 102.7605,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-trg-kuala-nerus',
    name: 'Kuala Nerus & Gong Badak, Terengganu',
    shortName: 'Kuala Nerus / Gong Badak, Terengganu',
    subtitle: 'Daerah Kuala Nerus, Terengganu',
    lat: 5.3825,
    lon: 103.0952,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-trg-marang',
    name: 'Bandar Marang, Daerah Marang, Terengganu',
    shortName: 'Marang, Terengganu',
    subtitle: 'Daerah Marang, Terengganu',
    lat: 5.2062,
    lon: 103.2058,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-trg-hulu-terengganu',
    name: 'Kuala Berang, Daerah Hulu Terengganu, Terengganu',
    shortName: 'Kuala Berang, Hulu Terengganu',
    subtitle: 'Daerah Hulu Terengganu, Terengganu',
    lat: 5.0715,
    lon: 103.0128,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-trg-dungun',
    name: 'Bandar Kuala Dungun & Paka, Daerah Dungun, Terengganu',
    shortName: 'Dungun, Terengganu',
    subtitle: 'Daerah Dungun, Terengganu',
    lat: 4.7562,
    lon: 103.4185,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-trg-kemaman',
    name: 'Chukai, Daerah Kemaman, Terengganu',
    shortName: 'Kemaman / Chukai, Terengganu',
    subtitle: 'Daerah Kemaman, Terengganu',
    lat: 4.2332,
    lon: 103.4242,
    category: 'city',
    countryCode: 'my',
  },

  // ================= PAHANG =================
  {
    id: 'my-phg-pekan',
    name: 'Bandar Diraja Pekan, Daerah Pekan, Pahang',
    shortName: 'Pekan, Pahang',
    subtitle: 'Daerah Pekan, Pahang',
    lat: 3.4935,
    lon: 103.3895,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-phg-temerloh',
    name: 'Bandar Temerloh & Mentakab, Daerah Temerloh, Pahang',
    shortName: 'Temerloh, Pahang',
    subtitle: 'Daerah Temerloh, Pahang',
    lat: 3.4505,
    lon: 102.4178,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-phg-bentong',
    name: 'Bandar Bentong, Daerah Bentong, Pahang',
    shortName: 'Bentong, Pahang',
    subtitle: 'Daerah Bentong, Pahang',
    lat: 3.5225,
    lon: 101.9088,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-phg-raub',
    name: 'Bandar Raub, Daerah Raub, Pahang',
    shortName: 'Raub, Pahang',
    subtitle: 'Daerah Raub, Pahang',
    lat: 3.7905,
    lon: 101.8572,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-phg-jerantut',
    name: 'Bandar Jerantut, Daerah Jerantut, Pahang',
    shortName: 'Jerantut, Pahang',
    subtitle: 'Daerah Jerantut, Pahang',
    lat: 3.9362,
    lon: 102.3625,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-phg-kuala-lipis',
    name: 'Bandar Kuala Lipis, Daerah Lipis, Pahang',
    shortName: 'Kuala Lipis, Pahang',
    subtitle: 'Daerah Lipis, Pahang',
    lat: 4.1842,
    lon: 102.0528,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-phg-maran',
    name: 'Bandar Maran & Jengka, Daerah Maran, Pahang',
    shortName: 'Maran / Jengka, Pahang',
    subtitle: 'Daerah Maran, Pahang',
    lat: 3.5862,
    lon: 102.7752,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-phg-rompin',
    name: 'Kuala Rompin, Daerah Rompin, Pahang',
    shortName: 'Kuala Rompin, Pahang',
    subtitle: 'Daerah Rompin, Pahang',
    lat: 2.8058,
    lon: 103.4852,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-phg-bera',
    name: 'Bandar Bera & Triang, Daerah Bera, Pahang',
    shortName: 'Bera, Pahang',
    subtitle: 'Daerah Bera, Pahang',
    lat: 3.2558,
    lon: 102.4548,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-phg-cameron',
    name: 'Tanah Rata & Brinchang, Cameron Highlands, Pahang',
    shortName: 'Cameron Highlands, Pahang',
    subtitle: 'Daerah Cameron Highlands, Pahang',
    lat: 4.4712,
    lon: 101.3765,
    category: 'city',
    countryCode: 'my',
  },

  // ================= MELAKA & NEGERI SEMBILAN =================
  {
    id: 'my-mlk-alor-gajah',
    name: 'Bandar Alor Gajah, Daerah Alor Gajah, Melaka',
    shortName: 'Alor Gajah, Melaka',
    subtitle: 'Daerah Alor Gajah, Melaka',
    lat: 2.3804,
    lon: 102.2089,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-mlk-jasin',
    name: 'Bandar Jasin & Merlimau, Daerah Jasin, Melaka',
    shortName: 'Jasin, Melaka',
    subtitle: 'Daerah Jasin, Melaka',
    lat: 2.3095,
    lon: 102.4302,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-mlk-masjid-tanah',
    name: 'Masjid Tanah, Alor Gajah, Melaka',
    shortName: 'Masjid Tanah, Melaka',
    subtitle: 'Daerah Alor Gajah, Melaka',
    lat: 2.3522,
    lon: 102.1095,
    category: 'town',
    countryCode: 'my',
  },
  {
    id: 'my-nsn-nilai',
    name: 'Bandar Baru Nilai, Seremban, Negeri Sembilan',
    shortName: 'Nilai, Negeri Sembilan',
    subtitle: 'Daerah Seremban, Negeri Sembilan',
    lat: 2.8169,
    lon: 101.7972,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-nsn-tampin',
    name: 'Bandar Tampin & Gemas, Daerah Tampin, Negeri Sembilan',
    shortName: 'Tampin, Negeri Sembilan',
    subtitle: 'Daerah Tampin, Negeri Sembilan',
    lat: 2.4698,
    lon: 102.2292,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-nsn-kuala-pilah',
    name: 'Bandar Kuala Pilah, Daerah Kuala Pilah, Negeri Sembilan',
    shortName: 'Kuala Pilah, Negeri Sembilan',
    subtitle: 'Daerah Kuala Pilah, Negeri Sembilan',
    lat: 2.7389,
    lon: 102.2486,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-nsn-rembau',
    name: 'Pekan Rembau, Daerah Rembau, Negeri Sembilan',
    shortName: 'Rembau, Negeri Sembilan',
    subtitle: 'Daerah Rembau, Negeri Sembilan',
    lat: 2.5892,
    lon: 102.0928,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-nsn-jempol',
    name: 'Bandar Seri Jempol & Bahau, Daerah Jempol, Negeri Sembilan',
    shortName: 'Bahau / Jempol, Negeri Sembilan',
    subtitle: 'Daerah Jempol, Negeri Sembilan',
    lat: 2.8085,
    lon: 102.4048,
    category: 'city',
    countryCode: 'my',
  },

  // ================= SELANGOR, KUALA LUMPUR & PUTRAJAYA =================
  {
    id: 'my-sgr-kajang',
    name: 'Bandar Kajang, Daerah Hulu Langat, Selangor',
    shortName: 'Kajang, Selangor',
    subtitle: 'Daerah Hulu Langat, Selangor',
    lat: 2.9927,
    lon: 101.7909,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-sgr-bangi',
    name: 'Bandar Baru Bangi, Hulu Langat, Selangor',
    shortName: 'Bandar Baru Bangi, Selangor',
    subtitle: 'Daerah Hulu Langat, Selangor',
    lat: 2.9598,
    lon: 101.7565,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-sgr-klang',
    name: 'Bandar Diraja Klang, Daerah Klang, Selangor',
    shortName: 'Klang, Selangor',
    subtitle: 'Daerah Klang, Selangor',
    lat: 3.0449,
    lon: 101.4456,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-sgr-puchong',
    name: 'Bandar Puchong, Daerah Petaling, Selangor',
    shortName: 'Puchong, Selangor',
    subtitle: 'Daerah Petaling, Selangor',
    lat: 3.0245,
    lon: 101.6172,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-sgr-cyberjaya',
    name: 'Cyberjaya, Daerah Sepang, Selangor',
    shortName: 'Cyberjaya, Selangor',
    subtitle: 'Daerah Sepang, Selangor',
    lat: 2.9213,
    lon: 101.6559,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-sgr-sepang',
    name: 'Bandar Baru Salak Tinggi, Sepang, Selangor',
    shortName: 'Sepang, Selangor',
    subtitle: 'Daerah Sepang, Selangor',
    lat: 2.8135,
    lon: 101.7405,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-sgr-rawang',
    name: 'Bandar Rawang, Daerah Gombak, Selangor',
    shortName: 'Rawang, Selangor',
    subtitle: 'Daerah Gombak, Selangor',
    lat: 3.3213,
    lon: 101.5767,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-sgr-gombak',
    name: 'Batu Caves & Selayang, Daerah Gombak, Selangor',
    shortName: 'Gombak / Selayang, Selangor',
    subtitle: 'Daerah Gombak, Selangor',
    lat: 3.2435,
    lon: 101.6602,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-sgr-ampang',
    name: 'Ampang Jaya, Selangor / Kuala Lumpur',
    shortName: 'Ampang, Selangor',
    subtitle: 'Daerah Hulu Langat, Selangor',
    lat: 3.1492,
    lon: 101.7625,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-sgr-kuala-selangor',
    name: 'Bandar Kuala Selangor, Daerah Kuala Selangor, Selangor',
    shortName: 'Kuala Selangor, Selangor',
    subtitle: 'Daerah Kuala Selangor, Selangor',
    lat: 3.3402,
    lon: 101.2508,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-sgr-banting',
    name: 'Bandar Banting, Daerah Kuala Langat, Selangor',
    shortName: 'Banting, Kuala Langat, Selangor',
    subtitle: 'Daerah Kuala Langat, Selangor',
    lat: 2.8132,
    lon: 101.5022,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-sgr-sabak-bernam',
    name: 'Sungai Besar & Sabak Bernam, Selangor',
    shortName: 'Sabak Bernam / Sungai Besar, Selangor',
    subtitle: 'Daerah Sabak Bernam, Selangor',
    lat: 3.6745,
    lon: 100.9862,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-sgr-kuala-kubu-bharu',
    name: 'Kuala Kubu Bharu & Batang Kali, Hulu Selangor, Selangor',
    shortName: 'Hulu Selangor / Kuala Kubu Bharu',
    subtitle: 'Daerah Hulu Selangor, Selangor',
    lat: 3.5638,
    lon: 101.6582,
    category: 'city',
    countryCode: 'my',
  },

  // ================= PERAK, PULAU PINANG, KEDAH, PERLIS =================
  {
    id: 'my-prk-taiping',
    name: 'Bandar Warisan Taiping, Larut Matang dan Selama, Perak',
    shortName: 'Taiping, Perak',
    subtitle: 'Daerah Larut, Matang dan Selama, Perak',
    lat: 4.8519,
    lon: 100.7412,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-prk-teluk-intan',
    name: 'Bandar Teluk Intan, Daerah Hilir Perak, Perak',
    shortName: 'Teluk Intan, Perak',
    subtitle: 'Daerah Hilir Perak, Perak',
    lat: 4.0225,
    lon: 101.0208,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-prk-manjung',
    name: 'Seri Manjung, Sitiawan & Lumut, Daerah Manjung, Perak',
    shortName: 'Manjung / Sitiawan / Lumut, Perak',
    subtitle: 'Daerah Manjung, Perak',
    lat: 4.2098,
    lon: 100.6632,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-prk-kuala-kangsar',
    name: 'Bandar Diraja Kuala Kangsar, Perak',
    shortName: 'Kuala Kangsar, Perak',
    subtitle: 'Daerah Kuala Kangsar, Perak',
    lat: 4.7672,
    lon: 100.9418,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-prk-kampar',
    name: 'Bandar Kampar, Daerah Kampar, Perak',
    shortName: 'Kampar, Perak',
    subtitle: 'Daerah Kampar, Perak',
    lat: 4.3085,
    lon: 101.1532,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-prk-tanjung-malim',
    name: 'Tanjung Malim, Daerah Muallim, Perak',
    shortName: 'Tanjung Malim, Perak',
    subtitle: 'Daerah Muallim, Perak',
    lat: 3.6825,
    lon: 101.5228,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-prk-seri-iskandar',
    name: 'Bandar Seri Iskandar, Perak Tengah, Perak',
    shortName: 'Seri Iskandar, Perak',
    subtitle: 'Daerah Perak Tengah, Perak',
    lat: 4.3592,
    lon: 100.9852,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-prk-gerik',
    name: 'Bandar Gerik, Daerah Hulu Perak, Perak',
    shortName: 'Gerik, Hulu Perak',
    subtitle: 'Daerah Hulu Perak, Perak',
    lat: 5.4265,
    lon: 101.1325,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-prk-parit-buntar',
    name: 'Parit Buntar & Bagan Serai, Daerah Kerian, Perak',
    shortName: 'Parit Buntar, Kerian, Perak',
    subtitle: 'Daerah Kerian, Perak',
    lat: 5.1285,
    lon: 100.4912,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-png-butterworth',
    name: 'Butterworth, Seberang Perai Utara, Pulau Pinang',
    shortName: 'Butterworth, Pulau Pinang',
    subtitle: 'Seberang Perai Utara, Pulau Pinang',
    lat: 5.3992,
    lon: 100.3638,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-png-bukit-mertajam',
    name: 'Bukit Mertajam, Seberang Perai Tengah, Pulau Pinang',
    shortName: 'Bukit Mertajam, Pulau Pinang',
    subtitle: 'Seberang Perai Tengah, Pulau Pinang',
    lat: 5.3632,
    lon: 100.4602,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-png-bayan-lepas',
    name: 'Bayan Lepas & Bayan Baru, Pulau Pinang',
    shortName: 'Bayan Lepas, Pulau Pinang',
    subtitle: 'Daerah Barat Daya, Pulau Pinang',
    lat: 5.2945,
    lon: 100.2592,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-png-kepala-batas',
    name: 'Kepala Batas & Bertam, Seberang Perai Utara, Pulau Pinang',
    shortName: 'Kepala Batas, Pulau Pinang',
    subtitle: 'Seberang Perai Utara, Pulau Pinang',
    lat: 5.5172,
    lon: 100.4265,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-png-nibong-tebal',
    name: 'Nibong Tebal, Seberang Perai Selatan, Pulau Pinang',
    shortName: 'Nibong Tebal, Pulau Pinang',
    subtitle: 'Seberang Perai Selatan, Pulau Pinang',
    lat: 5.1658,
    lon: 100.4778,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-kdh-sungai-petani',
    name: 'Bandar Sungai Petani, Daerah Kuala Muda, Kedah',
    shortName: 'Sungai Petani, Kedah',
    subtitle: 'Daerah Kuala Muda, Kedah',
    lat: 5.647,
    lon: 100.4877,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-kdh-kulim',
    name: 'Bandar Kulim & Kulim Hi-Tech, Daerah Kulim, Kedah',
    shortName: 'Kulim, Kedah',
    subtitle: 'Daerah Kulim, Kedah',
    lat: 5.3649,
    lon: 100.5618,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-kdh-jitra',
    name: 'Bandar Jitra & Changlun, Daerah Kubang Pasu, Kedah',
    shortName: 'Jitra, Kubang Pasu, Kedah',
    subtitle: 'Daerah Kubang Pasu, Kedah',
    lat: 6.2682,
    lon: 100.4215,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-kdh-baling',
    name: 'Bandar Baling, Daerah Baling, Kedah',
    shortName: 'Baling, Kedah',
    subtitle: 'Daerah Baling, Kedah',
    lat: 5.6752,
    lon: 100.9178,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-kdh-langkawi',
    name: 'Kuah & Pantai Cenang, Pulau Langkawi, Kedah',
    shortName: 'Langkawi, Kedah',
    subtitle: 'Daerah Langkawi, Kedah',
    lat: 6.3265,
    lon: 99.8432,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-pls-kangar',
    name: 'Bandar Kangar & Arau, Perlis',
    shortName: 'Kangar / Arau, Perlis',
    subtitle: 'Negeri Perlis',
    lat: 6.4414,
    lon: 100.1986,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-pls-kuala-perlis',
    name: 'Kuala Perlis & Padang Besar, Perlis',
    shortName: 'Kuala Perlis, Perlis',
    subtitle: 'Negeri Perlis',
    lat: 6.4005,
    lon: 100.1302,
    category: 'town',
    countryCode: 'my',
  },

  // ================= SABAH & SARAWAK =================
  {
    id: 'my-swk-miri',
    name: 'Bandaraya Miri, Sarawak',
    shortName: 'Miri, Sarawak',
    subtitle: 'Bahagian Miri, Sarawak',
    lat: 4.3995,
    lon: 113.9914,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-swk-sibu',
    name: 'Bandar Sibu, Sarawak',
    shortName: 'Sibu, Sarawak',
    subtitle: 'Bahagian Sibu, Sarawak',
    lat: 2.2873,
    lon: 111.8305,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-swk-bintulu',
    name: 'Bandar Bintulu, Sarawak',
    shortName: 'Bintulu, Sarawak',
    subtitle: 'Bahagian Bintulu, Sarawak',
    lat: 3.1713,
    lon: 113.0419,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-sbh-sandakan',
    name: 'Bandar Sandakan, Sabah',
    shortName: 'Sandakan, Sabah',
    subtitle: 'Bahagian Sandakan, Sabah',
    lat: 5.8394,
    lon: 118.1172,
    category: 'city',
    countryCode: 'my',
  },
  {
    id: 'my-sbh-tawau',
    name: 'Bandar Tawau & Semporna, Sabah',
    shortName: 'Tawau, Sabah',
    subtitle: 'Bahagian Tawau, Sabah',
    lat: 4.2448,
    lon: 117.8912,
    category: 'city',
    countryCode: 'my',
  },
];

export interface RegionalAnchorMatch {
  anchorPlace: Place;
  specificTarget: string;
  regionLabel: string;
}

/**
 * Mengesan jika kueri carian pengguna pada "Choose destination" menyebut nama daerah/bandar/mukim/negeri
 * di Malaysia (contoh: "tampoi, johor Bahru" atau "Jalan Pok Kob, Bachok" atau "Taman Molek, Johor Bahru").
 * Memulangkan koordinat sebenar daerah/bandar tersebut supaya carian jalan/kampung/tempat
 * dipusatkan terus ke daerah itu dan BUKAN di lokasi GPS semasa (contoh: Melaka).
 */
export function resolveMalaysiaRegionalAnchor(rawQuery: string): RegionalAnchorMatch | null {
  const trimmed = rawQuery.trim();
  if (trimmed.length < 3) return null;

  const qNorm = trimmed
    .toLowerCase()
    .replace(/[,.\-_/()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const allRegionalBases: Place[] = [
    ...MALAYSIA_TOWNS_DISTRICTS_GAZETTEER,
    ...MALAYSIA_PRESET_PLACES,
  ];

  // Semak jika kueri mempunyai pemisah koma (contoh: "Jalan Pok Kob, Bachok" atau "tampoi, johor Bahru")
  const commaParts = trimmed
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  if (commaParts.length >= 2) {
    const firstPart = commaParts[0];
    const tailText = commaParts.slice(1).join(' ').toLowerCase().trim();
    const tailTokens = tailText.split(/\s+/).filter((t) => t.length >= 2);

    // Cari padanan penuh terbaik terlebih dahulu (contoh: "tampoi, johor bahru" atau "jalan pok kob, bachok")
    let bestFullMatch: { place: Place; score: number } | null = null;
    for (const candidate of allRegionalBases) {
      const hay = `${candidate.shortName || ''} ${candidate.name} ${candidate.subtitle || ''}`
        .toLowerCase()
        .replace(/[,.\-_/()]+/g, ' ');
      const qTokens = qNorm.split(' ').filter((t) => t.length >= 2);
      if (qTokens.length > 0 && qTokens.every((t) => hay.includes(t))) {
        const s = (candidate.shortName || '').toLowerCase().includes(firstPart.toLowerCase())
          ? 200
          : 100;
        if (!bestFullMatch || s > bestFullMatch.score) {
          bestFullMatch = { place: candidate, score: s };
        }
      }
    }

    if (bestFullMatch) {
      return {
        anchorPlace: bestFullMatch.place,
        specificTarget: firstPart,
        regionLabel: bestFullMatch.place.subtitle || bestFullMatch.place.shortName || bestFullMatch.place.name,
      };
    }

    // Jika bahagian pertama ialah jalan/kampung/taman baru (contoh: "Jalan Pok Kob") dan bahagian kedua ialah daerah/bandar ("Bachok")
    let bestTailMatch: { place: Place; score: number } | null = null;
    for (const candidate of allRegionalBases) {
      const sName = (candidate.shortName || candidate.name).toLowerCase();
      const hay = `${sName} ${candidate.name.toLowerCase()} ${(candidate.subtitle || '').toLowerCase()}`;
      if (tailTokens.length > 0 && tailTokens.every((t) => hay.includes(t))) {
        let score = 50;
        if (sName.startsWith(tailText)) score += 100;
        else if (sName.includes(tailText)) score += 60;
        if (candidate.category === 'city' || candidate.category === 'town' || candidate.category === 'suburb') {
          score += 30;
        }
        if (!bestTailMatch || score > bestTailMatch.score) {
          bestTailMatch = { place: candidate, score };
        }
      }
    }

    if (bestTailMatch) {
      return {
        anchorPlace: bestTailMatch.place,
        specificTarget: firstPart,
        regionLabel: bestTailMatch.place.shortName || bestTailMatch.place.name,
      };
    }
  }

  // Semak juga kueri tanpa koma yang menyebut nama daerah/bandar di hujung (contoh: "Jalan Pok Kob Bachok" atau "Tampoi Johor Bahru")
  let bestTokenMatch: { place: Place; matchedAlias: string; score: number } | null = null;
  for (const candidate of allRegionalBases) {
    const rawShort = (candidate.shortName || candidate.name).split(',')[0].trim().toLowerCase();
    if (rawShort.length < 4) continue;
    const boundary = new RegExp(`\\b${rawShort.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (boundary.test(qNorm)) {
      const score = rawShort.length * 10 + (candidate.category === 'suburb' || candidate.category === 'road' ? 25 : 15);
      if (!bestTokenMatch || score > bestTokenMatch.score) {
        bestTokenMatch = { place: candidate, matchedAlias: rawShort, score };
      }
    }
  }

  if (bestTokenMatch) {
    const remainder = qNorm
      .replace(new RegExp(`\\b${bestTokenMatch.matchedAlias}\\b`, 'gi'), '')
      .replace(/\b(johor|bahru|kelantan|melaka|selangor|perak|pahang|kedah|perlis|terengganu|sabah|sarawak|negeri|sembilan|pulau|pinang)\b/gi, '')
      .trim();

    return {
      anchorPlace: bestTokenMatch.place,
      specificTarget: remainder.length >= 2 ? remainder : trimmed,
      regionLabel: bestTokenMatch.place.shortName || bestTokenMatch.place.name,
    };
  }

  return null;
}


/**
 * Senarai lokasi antarabangsa & serantau terkurasi untuk Mod Semakan Laluan Tanpa "Your location"
 * (Radius Tanpa Had) serta carian luar negara apabila disertakan nama negara yang tepat.
 */
export const GLOBAL_TRAVEL_PRESET_PLACES: (Place & { countryCode: string })[] = [
  {
    id: 'global-sg-mbs',
    name: 'Marina Bay Sands, Bayfront Avenue, Singapore',
    shortName: 'Marina Bay Sands, Singapore',
    subtitle: 'Bayfront, Singapura (Singapore)',
    lat: 1.2834,
    lon: 103.8607,
    category: 'attraction',
    countryCode: 'sg',
  },
  {
    id: 'global-sg-changi',
    name: 'Singapore Changi Airport, Airport Boulevard, Singapore',
    shortName: 'Changi Airport, Singapore',
    subtitle: 'Changi, Singapura (Singapore)',
    lat: 1.3644,
    lon: 103.9915,
    category: 'services',
    countryCode: 'sg',
  },
  {
    id: 'global-th-hatyai',
    name: 'Lee Gardens Plaza, Hat Yai, Songkhla, Thailand',
    shortName: 'Hat Yai (Lee Gardens), Thailand',
    subtitle: 'Songkhla, Thailand',
    lat: 7.0057,
    lon: 100.4714,
    category: 'shopping',
    countryCode: 'th',
  },
  {
    id: 'global-th-bangkok',
    name: 'ICONSIAM & Siam Paragon, Bangkok, Thailand',
    shortName: 'ICONSIAM Bangkok, Thailand',
    subtitle: 'Bangkok, Thailand',
    lat: 13.7267,
    lon: 100.5105,
    category: 'shopping',
    countryCode: 'th',
  },
  {
    id: 'global-id-jakarta',
    name: 'Monumen Nasional (Monas) & Masjid Istiqlal, Jakarta, Indonesia',
    shortName: 'Monas & Masjid Istiqlal, Jakarta',
    subtitle: 'Jakarta Pusat, Indonesia',
    lat: -6.1754,
    lon: 106.8272,
    category: 'attraction',
    countryCode: 'id',
  },
  {
    id: 'global-id-medan',
    name: 'Istana Maimun & Masjid Raya Al-Mashun, Medan, Indonesia',
    shortName: 'Masjid Raya Al-Mashun Medan, Indonesia',
    subtitle: 'Medan, Sumatera Utara, Indonesia',
    lat: 3.5752,
    lon: 98.6837,
    category: 'mosque',
    countryCode: 'id',
  },
  {
    id: 'global-id-bali',
    name: 'Kuta Beach & Denpasar, Bali, Indonesia',
    shortName: 'Kuta & Denpasar Bali, Indonesia',
    subtitle: 'Bali, Indonesia',
    lat: -8.7185,
    lon: 115.1686,
    category: 'attraction',
    countryCode: 'id',
  },
  {
    id: 'global-bn-bsb',
    name: 'Masjid Omar Ali Saifuddien, Bandar Seri Begawan, Brunei',
    shortName: 'Masjid Omar Ali Saifuddien, Brunei',
    subtitle: 'Bandar Seri Begawan, Brunei',
    lat: 4.8895,
    lon: 114.9393,
    category: 'mosque',
    countryCode: 'bn',
  },
  {
    id: 'global-vn-hcmc',
    name: 'Ben Thanh Market, District 1, Ho Chi Minh City, Vietnam',
    shortName: 'Ben Thanh Market, Vietnam',
    subtitle: 'Ho Chi Minh City, Vietnam',
    lat: 10.7725,
    lon: 106.698,
    category: 'market',
    countryCode: 'vn',
  },
  {
    id: 'global-ph-manila',
    name: 'Rizal Park & Intramuros, Manila, Philippines',
    shortName: 'Rizal Park Manila, Philippines',
    subtitle: 'Metro Manila, Filipina (Philippines)',
    lat: 14.5832,
    lon: 120.9794,
    category: 'attraction',
    countryCode: 'ph',
  },
  {
    id: 'global-tw-taipei',
    name: 'Taipei 101 Tower, Xinyi District, Taipei, Taiwan',
    shortName: 'Taipei 101, Taiwan',
    subtitle: 'Taipei, Taiwan',
    lat: 25.0339,
    lon: 121.5645,
    category: 'attraction',
    countryCode: 'tw',
  },
  {
    id: 'global-kr-seoul',
    name: 'N Seoul Tower & Myeongdong, Seoul, South Korea',
    shortName: 'Myeongdong & Seoul Tower, South Korea',
    subtitle: 'Seoul, Korea Selatan (South Korea)',
    lat: 37.5512,
    lon: 126.9882,
    category: 'attraction',
    countryCode: 'kr',
  },
  {
    id: 'global-jp-tokyo',
    name: 'Tokyo Tower & Shibuya Crossing, Minato, Tokyo, Japan',
    shortName: 'Tokyo Tower, Japan',
    subtitle: 'Minato-ku, Tokyo, Jepun (Japan)',
    lat: 35.6586,
    lon: 139.7454,
    category: 'attraction',
    countryCode: 'jp',
  },
  {
    id: 'global-jp-osaka',
    name: 'Dotonbori & Osaka Castle, Chuo Ward, Osaka, Japan',
    shortName: 'Dotonbori Osaka, Japan',
    subtitle: 'Osaka, Jepun (Japan)',
    lat: 34.6687,
    lon: 135.5013,
    category: 'attraction',
    countryCode: 'jp',
  },
  {
    id: 'global-sa-makkah',
    name: 'Masjidil Haram (Kaabah), Makkah, Saudi Arabia',
    shortName: 'Masjidil Haram Makkah, Arab Saudi',
    subtitle: 'Makkah al-Mukarramah, Saudi Arabia',
    lat: 21.4225,
    lon: 39.8262,
    category: 'mosque',
    countryCode: 'sa',
  },
  {
    id: 'global-sa-madinah',
    name: 'Masjid Nabawi, Madinah, Saudi Arabia',
    shortName: 'Masjid Nabawi Madinah, Arab Saudi',
    subtitle: 'Al Madinah Al Munawwarah, Saudi Arabia',
    lat: 24.4672,
    lon: 39.6111,
    category: 'mosque',
    countryCode: 'sa',
  },
  {
    id: 'global-ae-dubai',
    name: 'Burj Khalifa & Dubai Mall, Downtown Dubai, United Arab Emirates',
    shortName: 'Burj Khalifa Dubai, UAE',
    subtitle: 'Dubai, Emiriah Arab Bersatu (UAE)',
    lat: 25.1972,
    lon: 55.2744,
    category: 'attraction',
    countryCode: 'ae',
  },
  {
    id: 'global-tr-istanbul',
    name: 'Hagia Sophia & Masjid Biru (Sultanahmet), Istanbul, Turkey',
    shortName: 'Hagia Sophia Istanbul, Turki',
    subtitle: 'Fatih, Istanbul, Turkey',
    lat: 41.0086,
    lon: 28.9802,
    category: 'mosque',
    countryCode: 'tr',
  },
  {
    id: 'global-gb-london',
    name: 'Big Ben & Westminster Bridge, London, United Kingdom',
    shortName: 'Big Ben London, United Kingdom',
    subtitle: 'Westminster, London, UK',
    lat: 51.5007,
    lon: -0.1246,
    category: 'attraction',
    countryCode: 'gb',
  },
  {
    id: 'global-fr-paris',
    name: 'Menara Eiffel (Tour Eiffel), Champ de Mars, Paris, France',
    shortName: 'Menara Eiffel Paris, Perancis',
    subtitle: 'Paris, Perancis (France)',
    lat: 48.8584,
    lon: 2.2945,
    category: 'attraction',
    countryCode: 'fr',
  },
  {
    id: 'global-au-sydney',
    name: 'Sydney Opera House, Bennelong Point, Sydney, Australia',
    shortName: 'Sydney Opera House, Australia',
    subtitle: 'Sydney NSW, Australia',
    lat: -33.8568,
    lon: 151.2153,
    category: 'attraction',
    countryCode: 'au',
  },
  {
    id: 'global-us-nyc',
    name: 'Times Square, Manhattan, New York, United States',
    shortName: 'Times Square New York, USA',
    subtitle: 'New York, Amerika Syarikat (USA)',
    lat: 40.758,
    lon: -73.9855,
    category: 'attraction',
    countryCode: 'us',
  },
];

/**
 * Tiada senarai dummy/mock fallback dibenarkan (100% Data Sebenar Sahaja).
 */
export const OFFLINE_MAPS_LOCAL_KEY = 'derap_offline_maps_v1';
export const OFFLINE_PLACES_LOCAL_KEY = 'derap_offline_places_v1';

export function hasDownloadedOfflineMaps(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    const raw = window.localStorage.getItem(OFFLINE_MAPS_LOCAL_KEY);
    if (!raw) return false;
    const list = JSON.parse(raw);
    return Array.isArray(list) && list.length > 0;
  } catch {
    return false;
  }
}

export function cachePlacesForOfflineUse(places: Place[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage || places.length === 0) {
      return;
    }
    const raw = window.localStorage.getItem(OFFLINE_PLACES_LOCAL_KEY);
    const existing: Place[] = raw ? JSON.parse(raw) : [];
    const merged: Place[] = Array.isArray(existing) ? [...existing] : [];
    const seen = new Set(
      merged.map(
        (p) =>
          `${(p.shortName || p.name).toLowerCase()}|${p.lat.toFixed(3)}|${p.lon.toFixed(3)}`
      )
    );

    for (const p of places) {
      if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
      const key = `${(p.shortName || p.name).toLowerCase()}|${p.lat.toFixed(3)}|${p.lon.toFixed(3)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.unshift({
        id: p.id,
        name: p.name,
        shortName: p.shortName,
        subtitle: p.subtitle,
        lat: p.lat,
        lon: p.lon,
        category: p.category,
        countryCode: p.countryCode,
      });
    }

    window.localStorage.setItem(
      OFFLINE_PLACES_LOCAL_KEY,
      JSON.stringify(merged.slice(0, 320))
    );
  } catch {
    // Abaikan jika kuota storan penuh
  }
}

export async function prefetchDistrictOfflinePlaces(
  daerah: string,
  negeri: string,
  lat: number,
  lon: number
): Promise<void> {
  const districtPlace: Place = {
    id: `offline-district-${daerah.toLowerCase().replace(/\s+/g, '-')}`,
    name: `${daerah}, ${negeri}`,
    shortName: daerah,
    subtitle: `Daerah Offline · ${negeri}, Malaysia`,
    lat,
    lon,
    countryCode: 'my',
  };
  cachePlacesForOfflineUse([districtPlace]);

  try {
    const [nomPlaces, photPlaces] = await Promise.all([
      fetchNominatimWithBounds(`${daerah}, ${negeri}`, lat, lon, 0.25, undefined, 'my', 18, false).catch(
        () => [] as Place[]
      ),
      fetchPhotonWithCoords(daerah, lat, lon, undefined, 15, 'my').catch(
        () => [] as Place[]
      ),
    ]);
    const combined = [...nomPlaces, ...photPlaces];
    if (combined.length > 0) {
      cachePlacesForOfflineUse(combined.slice(0, 25));
    }
  } catch {
    // Abaikan jika gagal mengambil POI tambahan
  }
}

export function searchOfflineDownloadedPlaces(
  query: string,
  refLat: number,
  refLon: number,
  categoryKey?: string
): Place[] {
  if (!hasDownloadedOfflineMaps()) return [];

  const pool: Place[] = [];
  try {
    const rawDistricts = window.localStorage.getItem(OFFLINE_MAPS_LOCAL_KEY);
    if (rawDistricts) {
      const districts = JSON.parse(rawDistricts) as Array<{
        id: string;
        daerah: string;
        negeri: string;
        lat: number;
        lon: number;
      }>;
      if (Array.isArray(districts)) {
        for (const d of districts) {
          pool.push({
            id: `offline-dist-${d.id}`,
            name: `${d.daerah}, ${d.negeri}`,
            shortName: d.daerah,
            subtitle: `Peta Offline · ${d.negeri}`,
            lat: d.lat,
            lon: d.lon,
            countryCode: 'my',
          });
        }
      }
    }

    const rawCachedPlaces = window.localStorage.getItem(OFFLINE_PLACES_LOCAL_KEY);
    if (rawCachedPlaces) {
      const parsed = JSON.parse(rawCachedPlaces) as Place[];
      if (Array.isArray(parsed)) {
        pool.push(...parsed);
      }
    }
  } catch {
    // Abaikan ralat bacaan storan
  }

  pool.push(...MALAYSIA_PRESET_PLACES);

  const normQuery = query.trim().toLowerCase();
  const tokens = normQuery.split(/[\s,]+/).filter((t) => t.length >= 2);
  const normCat = (categoryKey || '').toLowerCase();

  const categoryKeywords: Record<string, string[]> = {
    gas: ['petronas', 'shell', 'petron', 'caltex', 'bhp', 'stesen minyak'],
    ev_charging: ['ev', 'charg', 'gentari', 'jomcharge', 'tesla', 'pengecas'],
    toilet: ['tandas', 'r&r', 'rehat', 'hentian', 'masjid', 'petronas', 'shell'],
    atm: ['atm', 'maybank', 'cimb', 'public bank', 'rhb', 'bank islam', 'bank rakyat'],
    restaurant: ['restoran', 'kedai makan', 'kafe', 'kopitiam', 'mamak', 'nasi', 'cafe'],
    mosque: ['masjid', 'surau'],
    hospital_clinic: ['hospital', 'klinik'],
    hotel: ['hotel', 'resort'],
  };

  const matched = pool.filter((p) => {
    const hay = `${p.shortName || ''} ${p.name || ''} ${p.subtitle || ''} ${p.category || ''}`.toLowerCase();
    if (normCat) {
      if ((p.category || '').toLowerCase() === normCat) return true;
      const kws = categoryKeywords[normCat] || [normCat];
      return kws.some((kw) => hay.includes(kw));
    }
    if (!normQuery) return true;
    if (hay.includes(normQuery)) return true;
    return tokens.length > 0 && tokens.every((tok) => hay.includes(tok));
  });

  return sortAndDedupeByDistance(matched, refLat, refLon).slice(0, 40);
}

export const CATEGORY_FALLBACK_POIS: Record<string, Place[]> = {};

export function getNearbyCategoryFallbacks(
  categoryId: string,
  refLat: number,
  refLon: number
): Place[] {
  if (typeof navigator !== 'undefined' && !navigator.onLine && hasDownloadedOfflineMaps()) {
    return searchOfflineDownloadedPlaces('', refLat, refLon, categoryId);
  }
  return [];
}

export function getNearbyQuickStopFallbacks(
  categoryId: string,
  refLat: number,
  refLon: number
): Place[] {
  if (typeof navigator !== 'undefined' && !navigator.onLine && hasDownloadedOfflineMaps()) {
    return searchOfflineDownloadedPlaces('', refLat, refLon, categoryId);
  }
  return [];
}

export function getInstantSearchMatches(
  query: string,
  refLat: number,
  refLon: number,
  _options?: SearchPlacesOptions
): Place[] {
  if (typeof navigator !== 'undefined' && !navigator.onLine && hasDownloadedOfflineMaps()) {
    return searchOfflineDownloadedPlaces(query, refLat, refLon);
  }
  return [];
}

function extractShortNameAndSubtitle(displayName: string): {
  shortName: string;
  subtitle: string;
} {
  const parts = displayName
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    return { shortName: '', subtitle: '' };
  }
  if (parts.length === 1) {
    return { shortName: parts[0], subtitle: parts[0] };
  }
  const shortName = parts[0];
  // Paparkan alamat penuh sebenar seperti yang dipulangkan oleh API (jalan, mukim/bandar seperti Durian Tunggal, Ayer Keroh, daerah, poskod & negeri)
  const subtitle = parts.slice(1).join(', ');
  return { shortName, subtitle };
}

/**
 * Susun senarai tempat mengikut jarak terdekat dari (refLat, refLon) menggunakan formula Haversine
 * (ascending order) dan buang keputusan bertindih/duplikat yang berada dalam jarak < 30 meter.
 */
function sortAndDedupeByDistance(
  places: Place[],
  refLat: number,
  refLon: number,
  maxDistanceMeters?: number
): Place[] {
  const seen = new Set<string>();
  const filtered: { place: Place; dist: number }[] = [];

  for (const p of places) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
    const key = `${(p.shortName || p.name).toLowerCase()}-${p.lat.toFixed(
      4
    )}-${p.lon.toFixed(4)}`;
    if (seen.has(key)) continue;

    const dist = getDistanceMeters(refLat, refLon, p.lat, p.lon);
    if (maxDistanceMeters !== undefined && dist > maxDistanceMeters) {
      continue;
    }

    // Buang keputusan bertindih/duplikat yang berada dalam jarak < 30 meter
    const isDuplicateWithin30m = filtered.some(
      (existing) =>
        getDistanceMeters(existing.place.lat, existing.place.lon, p.lat, p.lon) < 30
    );
    if (isDuplicateWithin30m) continue;

    seen.add(key);
    filtered.push({
      place: {
        ...p,
        distanceMeters: dist,
      },
      dist,
    });
  }

  filtered.sort((a, b) => a.dist - b.dist);
  return filtered.map((item) => item.place);
}

/**
 * Pilih item secara rawak daripada kumpulan terdekat (supaya baki yang tidak dijumpai
 * dipaparkan daripada pilihan terdekat secara random).
 */
function pickRandomFromNearest(
  candidates: Place[],
  count: number,
  excludeKeys: Set<string>,
  refLat: number,
  refLon: number,
  maxDistanceMeters?: number
): Place[] {
  const sorted = sortAndDedupeByDistance(
    candidates,
    refLat,
    refLon,
    maxDistanceMeters
  ).filter((p) => {
    const k = `${(p.shortName || p.name).toLowerCase()}-${p.lat.toFixed(3)}-${p.lon.toFixed(3)}`;
    return !excludeKeys.has(k);
  });

  if (sorted.length <= count) {
    for (const p of sorted) {
      const k = `${(p.shortName || p.name).toLowerCase()}-${p.lat.toFixed(3)}-${p.lon.toFixed(3)}`;
      excludeKeys.add(k);
    }
    return sorted;
  }

  // Ambil pool terdekat (cth: 2.5x ganda saiz diperlukan) dan kocok secara rawak
  const poolSize = Math.min(sorted.length, Math.max(count * 2, 15));
  const pool = [...sorted.slice(0, poolSize)];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  const picked = pool.slice(0, count);
  for (const p of picked) {
    const k = `${(p.shortName || p.name).toLowerCase()}-${p.lat.toFixed(3)}-${p.lon.toFixed(3)}`;
    excludeKeys.add(k);
  }
  return picked;
}

/**
 * Panggilan asas ke Nominatim dengan pilihan bounding box (bounded=1) dan kawalan kod negara.
 * - Jika countryCodes === null: carian dibuka ke seluruh dunia (Tanpa Had Negara).
 * - Jika countryCodes ialah rentetan (cth 'my' atau 'sg'): hadkan kepada kod negara tersebut.
 */
async function fetchNominatimWithBounds(
  query: string,
  refLat: number,
  refLon: number,
  deltaDeg: number | null,
  signal?: AbortSignal,
  countryCodes: string | null = null,
  limit = 35,
  strictBounded = true
): Promise<Place[]> {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const params: Record<string, string> = {
    q: query,
    format: 'jsonv2',
    limit: String(limit),
    addressdetails: '1',
    'accept-language': 'ms,en',
  };

  if (countryCodes && countryCodes.trim().length > 0) {
    params.countrycodes = countryCodes.trim().toLowerCase();
  }

  if (deltaDeg !== null) {
    params.viewbox = `${refLon - deltaDeg},${refLat + deltaDeg},${
      refLon + deltaDeg
    },${refLat - deltaDeg}`;
    if (strictBounded) {
      params.bounded = '1';
    }
  }

  const qs = new URLSearchParams(params).toString();
  const directUrl = `${NOMINATIM_BASE_URL}/search?${qs}`;
  const isBrowser = typeof window !== 'undefined';

  const timeoutController = new AbortController();
  const timeoutId = globalThis.setTimeout(() => timeoutController.abort(), 7500);
  const onExternalAbort = () => timeoutController.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    let data: any = null;

    if (isBrowser) {
      try {
        const proxyRes = await fetch(`/api/geocode/nominatim?${qs}`, {
          signal: timeoutController.signal,
          headers: { Accept: 'application/json' },
        });
        if (proxyRes.ok) {
          const parsed = await proxyRes.json();
          if (Array.isArray(parsed) && parsed.length > 0) {
            data = parsed;
          }
        }
      } catch {
        // Fallback ke panggilan langsung jika proksi gagal
      }
    }

    if (!Array.isArray(data)) {
      const response = await fetch(directUrl, {
        signal: timeoutController.signal,
        headers: isBrowser
          ? { Accept: 'application/json' }
          : {
              Accept: 'application/json',
              'User-Agent':
                'DerapNavigationApp/3.0 (https://derapmy.blogspot.com; support@derap.my)',
            },
      });

      if (!response.ok) return [];
      data = await response.json();
    }

    if (!Array.isArray(data)) return [];

    return data
      .map((item: any, idx: number): Place | null => {
        const lat = Number(item.lat);
        const lon = Number(item.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

        const rawDisplay = String(item.display_name || '').trim();
        if (!rawDisplay) return null;

        const { shortName, subtitle } = extractShortNameAndSubtitle(rawDisplay);
        const addrCountry = item.address?.country_code
          ? String(item.address.country_code).toLowerCase()
          : undefined;

        return {
          id: item.place_id
            ? String(item.place_id)
            : `${lat}-${lon}-${idx}`,
          name: rawDisplay,
          shortName: shortName || rawDisplay,
          subtitle: subtitle || rawDisplay,
          lat,
          lon,
          category: item.type ? String(item.type).replace(/_/g, ' ') : undefined,
          countryCode: addrCountry,
        };
      })
      .filter((p: Place | null): p is Place => p !== null);
  } catch (err) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (err instanceof DOMException && err.name === 'AbortError' && signal?.aborted) {
      throw err;
    }
    return [];
  } finally {
    globalThis.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

const COUNTRY_BBOX_MAP: Record<string, string> = {
  my: '99.5,0.8,119.6,7.6',
  sg: '103.55,1.15,104.1,1.48',
  bn: '114.0,4.0,115.4,5.1',
  th: '97.3,5.6,105.7,20.5',
  id: '95.0,-11.0,141.0,6.0',
};

async function fetchPhotonWithCoords(
  query: string,
  refLat: number,
  refLon: number,
  signal?: AbortSignal,
  limit = 25,
  countryCode: string | null = null
): Promise<Place[]> {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const url = new URL('https://photon.komoot.io/api/');
  url.searchParams.set('q', trimmed);
  url.searchParams.set('lat', String(refLat));
  url.searchParams.set('lon', String(refLon));
  url.searchParams.set('limit', String(limit));

  if (countryCode) {
    const bbox = COUNTRY_BBOX_MAP[countryCode.toLowerCase()];
    if (bbox) {
      url.searchParams.set('bbox', bbox);
    }
  }

  const qs = url.searchParams.toString();
  const directUrl = url.toString();
  const isBrowser = typeof window !== 'undefined';

  const timeoutController = new AbortController();
  const timeoutId = globalThis.setTimeout(() => timeoutController.abort(), 7500);
  const onExternalAbort = () => timeoutController.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    let data: any = null;

    if (isBrowser) {
      try {
        const proxyRes = await fetch(`/api/geocode/photon?${qs}`, {
          signal: timeoutController.signal,
          headers: { Accept: 'application/json' },
        });
        if (proxyRes.ok) {
          const parsed = await proxyRes.json();
          if (parsed && Array.isArray(parsed.features) && parsed.features.length > 0) {
            data = parsed;
          }
        }
      } catch {
        // Fallback ke panggilan langsung jika proksi gagal
      }
    }

    if (!data || !Array.isArray(data.features)) {
      const response = await fetch(directUrl, {
        signal: timeoutController.signal,
        headers: isBrowser
          ? { Accept: 'application/json' }
          : {
              Accept: 'application/json',
              'User-Agent':
                'DerapNavigationApp/3.0 (https://derapmy.blogspot.com; support@derap.my)',
            },
      });

      if (!response.ok) return [];
      data = await response.json();
    }

    if (!data || !Array.isArray(data.features)) return [];

    return data.features
      .map((feat: any, idx: number): Place | null => {
        const coords = feat.geometry?.coordinates;
        if (!coords || coords.length < 2) return null;
        const lon = Number(coords[0]);
        const lat = Number(coords[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

        const props = feat.properties || {};
        const name = String(
          props.name || props.street || props.locality || props.city || ''
        ).trim();
        if (!name) return null;

        const street = props.street ? String(props.street).trim() : '';
        const locality = props.locality ? String(props.locality).trim() : '';
        const district = props.district ? String(props.district).trim() : '';
        const city = props.city ? String(props.city).trim() : '';
        const postcode = props.postcode ? String(props.postcode).trim() : '';
        const state = props.state ? String(props.state).trim() : '';
        const country = props.country ? String(props.country).trim() : '';

        const rawParts = [
          props.housenumber ? String(props.housenumber).trim() : '',
          street,
          locality,
          district,
          city,
          postcode,
          state,
          country,
        ].filter(Boolean);

        // Buang bahagian alamat berulang dan pastikan tidak mengulangi nama tempat utama
        const addressParts: string[] = [];
        for (const part of rawParts) {
          if (
            part.toLowerCase() !== name.toLowerCase() &&
            !addressParts.some((existing) => existing.toLowerCase() === part.toLowerCase())
          ) {
            addressParts.push(part);
          }
        }

        const subtitle =
          addressParts.length > 0 ? addressParts.join(', ') : name;

        const fullDisplay =
          addressParts.length > 0 ? `${name}, ${addressParts.join(', ')}` : name;

        const rawCountryCode = props.countrycode
          ? String(props.countrycode).toLowerCase()
          : undefined;

        return {
          id: `photon-${props.osm_id || idx}-${lat.toFixed(5)}-${lon.toFixed(5)}`,
          name: fullDisplay,
          shortName: name,
          subtitle,
          lat,
          lon,
          category: props.osm_value || props.osm_key || props.type || 'poi',
          countryCode: rawCountryCode,
        };
      })
      .filter((p: Place | null): p is Place => p !== null);
  } catch (err) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (err instanceof DOMException && err.name === 'AbortError' && signal?.aborted) {
      throw err;
    }
    return [];
  } finally {
    globalThis.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * Senarai kata generik atau pengubah nama biasa di Malaysia untuk ditapis
 * dalam carian fallback berlapis (multi-stage keyword fallback).
 */
const MALAYSIA_GENERIC_QUALIFIERS = new Set([
  'keluarga',
  'kesihatan',
  'kedai',
  'restoran',
  'pusat',
  'cawangan',
  'enterprise',
  'sdn',
  'bhd',
  'utama',
  'medik',
  'farmasi',
  'mart',
  'pasar',
  'mini',
  'services',
  'service',
  'perkhidmatan',
  'kafe',
  'cafe',
  'stesen',
  'station',
  'komersial',
  'commercial',
  'plaza',
  'boutique',
  'butik',
  'holding',
  'holdings',
  'group',
]);

const COMMON_POI_CATEGORIES = new Set([
  'klinik',
  'clinic',
  'hospital',
  'masjid',
  'surau',
  'sekolah',
  'school',
  'kedai',
  'restoran',
  'bank',
  'atm',
  'farmasi',
  'pharmacy',
  'hotel',
]);

export interface FallbackQueryPlan {
  stage1Query: string;
  stage2Query: string | null;
  coreKeyword: string;
  category: string | null;
}

/**
 * Menjana pelan kata kunci carian berlapis (Multi-Stage Keyword Fallback):
 * 1. Stage 1: Kata carian asal penuh (contoh: "Klinik Keluarga Raudhah").
 * 2. Stage 2: Carian kedua dengan membuang kata sifat generik biasa di Malaysia
 *    ("keluarga", "kesihatan", "kedai", "restoran", "cawangan", "enterprise" dsb) -> "Klinik Raudhah".
 * 3. Core Keyword: Kata unik teras sahaja (contoh: "Raudhah") untuk carian POI Overpass lokal.
 */
function extractFallbackSearchQueries(rawQuery: string): FallbackQueryPlan {
  const trimmed = rawQuery.trim();
  const lower = trimmed.toLowerCase();
  const words = lower.split(/[\s,.\-_/]+/).filter((w) => w.length >= 2);

  let detectedCategory: string | null = null;
  for (const w of words) {
    if (COMMON_POI_CATEGORIES.has(w)) {
      detectedCategory = w;
      break;
    }
  }

  // Tapis perkataan generik
  const filteredWords = words.filter((w) => !MALAYSIA_GENERIC_QUALIFIERS.has(w));
  const stage2Query =
    filteredWords.length > 0 && filteredWords.join(' ') !== lower
      ? filteredWords.join(' ')
      : null;

  // Asingkan kata kunci unik teras (tanpa kata generik dan tanpa perkataan kategori)
  const coreWords = words.filter(
    (w) => !MALAYSIA_GENERIC_QUALIFIERS.has(w) && !COMMON_POI_CATEGORIES.has(w)
  );
  let coreKeyword = coreWords.join(' ');
  if (!coreKeyword && filteredWords.length > 0) {
    coreKeyword = filteredWords[filteredWords.length - 1];
  }
  if (!coreKeyword && words.length > 0) {
    coreKeyword = words[0];
  }

  return {
    stage1Query: trimmed,
    stage2Query,
    coreKeyword: coreKeyword.trim(),
    category: detectedCategory,
  };
}

/**
 * Carian Overpass API untuk POI lokal dalam radius 25km atau 50km
 * berasaskan kata kunci teras unik (contoh: "Raudhah") apabila carian awal Nominatim/Photon
 * tidak menemui sebarang padanan tepat di sekitar pengguna.
 */
async function fetchOverpassLocalPoiKeyword(
  coreKeyword: string,
  category: string | null,
  refLat: number,
  refLon: number,
  radiusMeters: number,
  signal?: AbortSignal
): Promise<Place[]> {
  if (!coreKeyword || coreKeyword.length < 2) return [];
  const safeCore = coreKeyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  let catFilter = '';
  if (category === 'klinik' || category === 'clinic') {
    catFilter = '["amenity"~"clinic|doctors|hospital|pharmacy",i]';
  } else if (category === 'hospital') {
    catFilter = '["amenity"~"hospital|clinic",i]';
  } else if (category === 'masjid' || category === 'surau') {
    catFilter = '["amenity"="place_of_worship"]';
  } else if (category === 'sekolah' || category === 'school') {
    catFilter = '["amenity"="school"]';
  } else if (category === 'kedai' || category === 'mart') {
    catFilter = '["shop"]';
  }

  const query = `[out:json][timeout:3];(node["name"~"${safeCore}",i]${catFilter}(around:${radiusMeters},${refLat},${refLon});way["name"~"${safeCore}",i]${catFilter}(around:${radiusMeters},${refLat},${refLon});node["name"~"${safeCore}",i](around:${radiusMeters},${refLat},${refLon}););out center 25;`;

  const elements = await fetchOverpassElements(query, signal);
  return elements
    .map((el: any, idx: number): Place | null => {
      const lat = Number(el.lat ?? el.center?.lat);
      const lon = Number(el.lon ?? el.center?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

      const tags = el.tags || {};
      const rawName = tags.name || tags['name:ms'] || tags['name:en'];
      if (!rawName) return null;

      const area = [
        tags['addr:street'],
        tags['addr:suburb'] || tags['addr:city'],
        tags['addr:state'],
      ]
        .filter(Boolean)
        .join(', ');

      const catLabel =
        tags.amenity || tags.shop || tags.healthcare || category || 'POI';

      return {
        id: `overpass-kw-${el.id || idx}-${lat.toFixed(4)}-${lon.toFixed(4)}`,
        name: area ? `${rawName}, ${area}` : rawName,
        shortName: rawName,
        subtitle: `${catLabel.replace(/_/g, ' ')}${area ? ` · ${area}` : ' (Sekitar Lokasi Semasa)'}`,
        lat,
        lon,
        category: catLabel,
      };
    })
    .filter((p: Place | null): p is Place => p !== null);
}

/**
 * 1. Carian POI Masa Nyata (Live Overpass API untuk Data Hari Ini — Kemas Kini Nov 2026):
 * Menarik data terus daripada pangkalan data utama OSM (`https://overpass-api.de/api/interpreter`)
 * yang dikemas kini setiap minit dalam radius 25km dari kedudukan semasa supaya kedai, bangunan,
 * atau jalan yang baru ditambah pada bulan November 2026 terus dijumpai walaupun Nominatim/Photon
 * belum selesai mengindeks.
 */
export async function fetchLiveOverpassToday25km(
  rawQuery: string,
  refLat: number,
  refLon: number,
  signal?: AbortSignal
): Promise<Place[]> {
  if (signal?.aborted) return [];
  const cleaned = (rawQuery || '')
    .split(',')[0]
    .replace(/["\\]/g, ' ')
    .trim();
  if (cleaned.length < 2) return [];

  const safePattern = cleaned.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const overpassQuery = `[out:json][timeout:3];(node["name"~"${safePattern}",i](around:25000,${refLat},${refLon});way["name"~"${safePattern}",i](around:25000,${refLat},${refLon}););out center 30;`;

  try {
    const elements = await fetchOverpassElements(overpassQuery, signal);
    if (!Array.isArray(elements) || elements.length === 0) return [];

    return elements
      .map((el: any, idx: number): Place | null => {
        const lat = Number(el.lat ?? el.center?.lat);
        const lon = Number(el.lon ?? el.center?.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

        const tags = el.tags || {};
        const rawName = String(
          tags.name || tags['name:ms'] || tags['name:en'] || ''
        ).trim();
        if (!rawName) return null;

        const street = tags['addr:street'] ? String(tags['addr:street']).trim() : '';
        const suburb = tags['addr:suburb'] || tags['addr:district'] || '';
        const city = tags['addr:city'] || tags['addr:town'] || '';
        const state = tags['addr:state'] || '';
        const postcode = tags['addr:postcode'] || '';

        const areaParts = [street, suburb, city, postcode, state]
          .map((s) => String(s || '').trim())
          .filter(Boolean);

        const rawCategory =
          tags.amenity ||
          tags.shop ||
          tags.highway ||
          tags.tourism ||
          tags.office ||
          tags.building ||
          'poi';

        const subtitle =
          areaParts.length > 0
            ? areaParts.join(', ')
            : `${String(rawCategory).replace(/_/g, ' ')} · OSM Live (Nov 2026)`;

        const distMeters = getDistanceMeters(refLat, refLon, lat, lon);

        return {
          id: `overpass-live25k-${el.type || 'n'}-${el.id || idx}`,
          name: areaParts.length > 0 ? `${rawName}, ${areaParts.join(', ')}` : rawName,
          shortName: rawName,
          subtitle,
          lat,
          lon,
          distanceMeters: distMeters,
          category: String(rawCategory).replace(/_/g, ' '),
          countryCode: 'my',
          source: 'osm',
        };
      })
      .filter((p: Place | null): p is Place => p !== null);
  } catch {
    return [];
  }
}

/**
 * Pemarkahan & Susunan Pintar (Smart Ranking & Proximity Prioritization):
 * Menggabungkan darjah kaitan kata kunci (keyword relevance), padanan nama tepat/separa,
 * dan jarak GPS semasa pengguna supaya lokasi berdekatan pemandu sentiasa diberi keutamaan tertinggi.
 */
function scoreAndRankPlaces(
  candidates: Place[],
  rawQuery: string,
  cleanedQuery: string | null,
  coreKeyword: string,
  refLat: number,
  refLon: number,
  maxRadiusMeters: number
): Place[] {
  const rawQ = rawQuery.trim().toLowerCase();
  const rawNorm = normalizeSearchText(rawQuery);
  const cleanQ = (cleanedQuery || '').trim().toLowerCase();
  const coreQ = coreKeyword.trim().toLowerCase();
  const rawTokens = rawNorm.split(/\s+/).filter((t) => t.length >= 2);

  const commaParts = rawQ
    .split(',')
    .map((part) => normalizeSearchText(part))
    .filter(Boolean);
  const firstSegmentNorm = commaParts.length >= 2 ? commaParts[0] : '';
  const regionSegmentTokens =
    commaParts.length >= 2
      ? commaParts
          .slice(1)
          .join(' ')
          .split(/\s+/)
          .filter((t) => t.length >= 2)
      : [];

  const scored = candidates.map((p) => {
    const pName = (p.shortName || p.name).toLowerCase();
    const pNameNorm = normalizeSearchText(pName);
    const pSub = (p.subtitle || '').toLowerCase();
    const hay = `${pName} ${pSub} ${p.name.toLowerCase()}`;
    const hayNorm = normalizeSearchText(hay);
    const distMeters = getDistanceMeters(refLat, refLon, p.lat, p.lon);
    const distKm = distMeters / 1000;

    let score = 0;

    // Padanan Tepat Penuh (Exact full phrase termasuk tanpa tanda koma)
    if (pName === rawQ || pNameNorm === rawNorm) {
      score += 2400;
    } else if (pName.startsWith(rawQ) || pNameNorm.startsWith(rawNorm)) {
      score += 1800;
    } else if (pName.includes(rawQ) || pNameNorm.includes(rawNorm)) {
      score += 1400;
    } else if (hay.includes(rawQ) || hayNorm.includes(rawNorm)) {
      score += 1100;
    }

    // Padanan Berstruktur Koma: contoh "tampoi, johor bahru" atau "jalan pok kob, bachok"
    if (firstSegmentNorm && regionSegmentTokens.length > 0) {
      const firstMatchesName =
        pNameNorm.includes(firstSegmentNorm) || hayNorm.includes(firstSegmentNorm);
      const regionMatchesAll = regionSegmentTokens.every((rt) => hayNorm.includes(rt));
      if (firstMatchesName && regionMatchesAll) {
        score += 2200;
      } else if (regionMatchesAll) {
        score += 650;
      }
    }

    // Padanan Frasa Bersih / Nama Rasmi Institusi (contoh: "Universiti Teknikal Malaysia Melaka", "Universiti Putra Malaysia")
    if (cleanQ && cleanQ !== rawQ) {
      const cleanNorm = normalizeSearchText(cleanQ);
      if (pName === cleanQ || pNameNorm === cleanNorm) {
        score += 3600;
      } else if (pName.startsWith(cleanQ) || pNameNorm.startsWith(cleanNorm)) {
        score += 2600;
      } else if (pName.includes(cleanQ) || pNameNorm.includes(cleanNorm)) {
        score += 1800;
      } else if (hay.includes(cleanQ) || hayNorm.includes(cleanNorm)) {
        score += 1100;
      }
    }

    // Padanan Kata Kunci Teras (Core Brand / Nama contoh: "Raudhah" atau "Pok Kob" atau "Tampoi")
    if (coreQ && coreQ.length >= 2) {
      const coreNorm = normalizeSearchText(coreQ);
      if (pNameNorm.includes(coreNorm)) {
        score += 850;
      } else if (hayNorm.includes(coreNorm)) {
        score += 450;
      }
    }

    // Bilangan perkataan/token sepadan & bonus besar jika SEMUA kata kunci sepadan
    let tokenMatches = 0;
    for (const tok of rawTokens) {
      if (hayNorm.includes(tok)) tokenMatches++;
    }
    score += tokenMatches * 180;

    if (rawTokens.length > 0 && tokenMatches === rawTokens.length) {
      score += 2500;
    }

    // Jika keputusan daripada GrabMaps Place Index, utamakan keputusannya
    if (p.source === 'grab') {
      score += 350;
    }

    // Jika cadangan sintetik (isQuerySuggestion), beri keutamaan lebih rendah berbanding data OSM/Gazetteer sebenar
    if (p.isQuerySuggestion) {
      score -= 1200;
    }

    // Tie-breaker jarak GPS yang lembut (supaya lokasi tepat di negeri lain dalam had kenderaan
    // seperti Johor atau Kelantan tidak ditolak jatuh di bawah lokasi tidak berkaitan di Melaka)
    score -= Math.min(240, distKm * 0.2);

    return {
      place: {
        ...p,
        distanceMeters: distMeters,
      },
      score,
      distMeters,
    };
  });

  // Tapis had jarak kenderaan jika ditetapkan, tetapi jangan sesekali buang hasil domestik Malaysia
  let withinCap = scored.filter(
    (item) =>
      (item.distMeters <= maxRadiusMeters || item.place.countryCode === 'my') &&
      item.score > -2000
  );
  if (withinCap.length === 0 && scored.length > 0) {
    withinCap = scored.filter((item) => item.score > -2000);
  }

  withinCap.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 15) {
      return b.score - a.score;
    }
    return a.distMeters - b.distMeters;
  });

  // Buang lokasi bertindih/duplikat yang berada dalam jarak < 30 meter (atau nama hampir sama dalam < 200 meter)
  const deduped: Place[] = [];
  for (const item of withinCap) {
    const p = item.place;
    const isDup = deduped.some((existing) => {
      const d = getDistanceMeters(existing.lat, existing.lon, p.lat, p.lon);
      if (d < 30) return true;
      const s1 = (existing.shortName || existing.name).toLowerCase();
      const s2 = (p.shortName || p.name).toLowerCase();
      return (s1 === s2 || s1.includes(s2) || s2.includes(s1)) && d < 200;
    });
    if (!isDup) {
      deduped.push(p);
    }
  }

  return deduped;
}

/**
 * Memastikan hasil carian mempunyai senarai lokasi yang sah dan mencukupi,
 * serta disusun mengikut kaitan & jarak paling dekat dengan kedudukan GPS pengguna.
 */
function ensureMinMaxPlaces(
  places: Place[],
  _query: string,
  _refLat: number,
  _refLon: number,
  _minCount = 0,
  maxCount = 100
): Place[] {
  const seen = new Set<string>();
  const validPlaces: Place[] = [];

  for (const p of places) {
    if (!p || typeof p.lat !== 'number' || typeof p.lon !== 'number') continue;

    const key = `${p.lat.toFixed(4)},${p.lon.toFixed(4)}|${(p.shortName || p.name).trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    validPlaces.push(p);
  }

  return validPlaces.slice(0, maxCount);
}

/**
 * Panggilan serba guna ke Overpass API (Dihadkan < 1.8 saat supaya carian POI sentiasa pantas < 3 saat)
 */
const OVERPASS_SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

async function fetchOverpassElements(
  overpassBody: string,
  signal?: AbortSignal
): Promise<any[]> {
  if (signal?.aborted) return [];
  const fastBody = overpassBody.replace(/\[timeout:\d+\]/g, '[timeout:2]');

  const tryServer = async (endpoint: string): Promise<any[]> => {
    const timeoutController = new AbortController();
    const timeoutId = globalThis.setTimeout(() => timeoutController.abort(), 1500);
    const onExternalAbort = () => timeoutController.abort();
    signal?.addEventListener('abort', onExternalAbort, { once: true });

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        body: `data=${encodeURIComponent(fastBody)}`,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        },
        signal: timeoutController.signal,
      });
      if (!response.ok) throw new Error('Overpass non-OK');
      const data = await response.json();
      if (Array.isArray(data?.elements) && data.elements.length > 0) {
        return data.elements;
      }
      throw new Error('Empty elements');
    } finally {
      globalThis.clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onExternalAbort);
    }
  };

  try {
    return await Promise.any(OVERPASS_SERVERS.map((ep) => tryServer(ep)));
  } catch {
    return [];
  }
}

const GAS_BRAND_TARGETS: {
  id: string;
  label: string;
  regex: RegExp;
}[] = [
  { id: 'petronas', label: 'Petronas', regex: /petronas|mesra/i },
  { id: 'petron', label: 'Petron', regex: /\bpetron\b/i },
  { id: 'shell', label: 'Shell', regex: /\bshell\b/i },
  { id: 'bhpetrol', label: 'BHPetrol', regex: /bhpetrol|\bbhp\b|boustead/i },
  { id: 'caltex', label: 'Caltex', regex: /caltex/i },
  { id: 'esso', label: 'Esso', regex: /\besso\b/i },
  { id: 'sinopec', label: 'Sinopec', regex: /sinopec/i },
  { id: 'spc', label: 'SPC', regex: /\bspc\b|singapore petroleum/i },
  { id: 'petros', label: 'Petros', regex: /petros/i },
  { id: 'buraqoil', label: 'Buraqoil', regex: /buraq/i },
  { id: 'pertamina', label: 'PT Pertamina', regex: /pertamina|spbu/i },
  { id: 'bp_akr', label: 'BP-AKR', regex: /bp-akr|\bbp\b/i },
  { id: 'vivo', label: 'Vivo', regex: /\bvivo\b/i },
  { id: 'ptt', label: 'PTT Station', regex: /\bptt\b/i },
  { id: 'bangchak', label: 'Bangchak', regex: /bangchak/i },
];

async function searchGasStations25(
  refLat: number,
  refLon: number,
  signal?: AbortSignal,
  onStageChange?: (stageText: string) => void
): Promise<ProgressiveSearchResult> {
  const cacheKey = `poi-gas-25-v9|${refLat.toFixed(3)}|${refLon.toFixed(3)}`;
  if (searchCache.has(cacheKey)) {
    return searchCache.get(cacheKey)!;
  }

  if (onStageChange) {
    onStageChange(
      'Mencari 25 stesen minyak dalam radius 10 km² (Petronas, Petron, Shell, BHPetrol, Caltex, dll)...'
    );
  }

  const delta40 = 40_000 / 111_320;

  // Multi-Provider: Nominatim + Photon + Overpass
  const nomGasPromise = fetchNominatimWithBounds('fuel', refLat, refLon, delta40, signal, null, 40).catch(() => [] as Place[]);

  const brandKeywords = [
    'petronas', 'petron', 'shell', 'bhpetrol', 'caltex', 'stesen minyak'
  ];
  const photonPromises = brandKeywords.map((kw) =>
    fetchPhotonWithCoords(kw, refLat, refLon, signal, 15).catch(() => [] as Place[])
  );

  const queryOverpass = `[out:json][timeout:4];(node["amenity"="fuel"](around:40000,${refLat},${refLon});way["amenity"="fuel"](around:40000,${refLat},${refLon}););out center 150;`;

  const [nomGas, overpassElements, ...photonBatches] = await Promise.all([
    nomGasPromise,
    fetchOverpassElements(queryOverpass, signal).catch(() => []),
    ...photonPromises,
  ]);

  const osmFuelPlaces: Place[] = (overpassElements || [])
    .map((el: any, idx: number): Place | null => {
      const lat = Number(el.lat ?? el.center?.lat);
      const lon = Number(el.lon ?? el.center?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

      const tags = el.tags || {};
      const brand = tags.brand || tags.operator || '';
      const rawName =
        tags.name ||
        tags['name:ms'] ||
        tags['name:en'] ||
        (brand ? `Stesen Minyak ${brand}` : 'Stesen Minyak');
      const area = [
        tags['addr:street'],
        tags['addr:suburb'] || tags['addr:city'] || tags['addr:state'],
      ]
        .filter(Boolean)
        .join(', ');

      return {
        id: `osm-fuel-${el.id || idx}`,
        name: area ? `${rawName}, ${area}` : rawName,
        shortName: rawName,
        subtitle: `${brand ? `${brand} · ` : ''}${area || 'Stesen Minyak Berhampiran'}`,
        lat,
        lon,
        category: 'gas',
      };
    })
    .filter((p): p is Place => p !== null);

  const fallbackGas = getNearbyCategoryFallbacks('gas', refLat, refLon);

  const allFuelSorted40km = sortAndDedupeByDistance(
    [...nomGas, ...osmFuelPlaces, ...photonBatches.flat(), ...fallbackGas],
    refLat,
    refLon,
    40_000
  );

  const within10km = allFuelSorted40km.filter(
    (p) => getDistanceMeters(refLat, refLon, p.lat, p.lon) <= 10_000
  );

  const usedKeys = new Set<string>();
  const pickedBrands: Place[] = [];
  let expandedTo40km = false;

  for (const brandTarget of GAS_BRAND_TARGETS) {
    // 1. Cari dalam 10 km dahulu
    const match10 = within10km.find((p) => {
      const k = `${(p.shortName || p.name).toLowerCase()}-${p.lat.toFixed(3)}-${p.lon.toFixed(3)}`;
      if (usedKeys.has(k)) return false;
      const text = `${p.shortName || ''} ${p.name} ${p.subtitle || ''}`;
      return brandTarget.regex.test(text);
    });

    if (match10) {
      const k = `${(match10.shortName || match10.name).toLowerCase()}-${match10.lat.toFixed(3)}-${match10.lon.toFixed(3)}`;
      usedKeys.add(k);
      pickedBrands.push({
        ...match10,
        subtitle: match10.subtitle?.includes(brandTarget.label)
          ? match10.subtitle
          : `${brandTarget.label} · ${match10.subtitle || 'Radius 10 km'}`,
      });
      continue;
    }

    // 2. Jika tiada dalam 10 km, besarkan radius sehingga 40 km sahaja
    expandedTo40km = true;
    const match40 = allFuelSorted40km.find((p) => {
      const k = `${(p.shortName || p.name).toLowerCase()}-${p.lat.toFixed(3)}-${p.lon.toFixed(3)}`;
      if (usedKeys.has(k)) return false;
      const text = `${p.shortName || ''} ${p.name} ${p.subtitle || ''}`;
      return brandTarget.regex.test(text);
    });

    if (match40) {
      const k = `${(match40.shortName || match40.name).toLowerCase()}-${match40.lat.toFixed(3)}-${match40.lon.toFixed(3)}`;
      usedKeys.add(k);
      pickedBrands.push({
        ...match40,
        subtitle: match40.subtitle?.includes(brandTarget.label)
          ? match40.subtitle
          : `${brandTarget.label} · ${match40.subtitle || 'Radius 40 km'}`,
      });
    }
  }

  const remainingNeeded = Math.max(0, 25 - pickedBrands.length);
  const randomNearestFill =
    remainingNeeded > 0
      ? pickRandomFromNearest(
          allFuelSorted40km,
          remainingNeeded,
          usedKeys,
          refLat,
          refLon,
          40_000
        )
      : [];

  const final25 = sortAndDedupeByDistance(
    [...pickedBrands, ...randomNearestFill, ...fallbackGas],
    refLat,
    refLon,
    40_000
  ).slice(0, 25);

  const result: ProgressiveSearchResult = {
    places: final25,
    radiusTier: expandedTo40km ? 'Radius 40 km²' : 'Radius 10 km²',
  };
  if (final25.length > 0) {
    searchCache.set(cacheKey, result);
  }
  return result;
}

async function searchRestaurants15(
  refLat: number,
  refLon: number,
  signal?: AbortSignal,
  onStageChange?: (stageText: string) => void
): Promise<ProgressiveSearchResult> {
  const cacheKey = `poi-restaurant-30-v10|${refLat.toFixed(3)}|${refLon.toFixed(3)}`;
  if (searchCache.has(cacheKey)) {
    return searchCache.get(cacheKey)!;
  }

  if (onStageChange) {
    onStageChange(
      'Mencari 30 restoran & kedai makan (3 Halal, 3 Chinese Food, 3 Western, 3 Arabian, 3 Indian Food) dalam radius 10 km²...'
    );
  }

  const amenityLabelMap: Record<string, string> = {
    restaurant: 'Restoran',
    fast_food: 'Makanan Segera',
    cafe: 'Kafe',
    food_court: 'Medan Selera',
    foodcourt: 'Medan Selera',
    warung: 'Warung',
    kopitiam: 'Kopitiam',
    'seafood restaurant': 'Restoran Makanan Laut',
    seafood_restaurant: 'Restoran Makanan Laut',
    seafood: 'Makanan Laut',
    'kedai makan': 'Kedai Makan',
    kedai_makan: 'Kedai Makan',
    selera: 'Medan Selera / Selera',
    cafeteria: 'Kafeteria',
    cake: 'Kedai Kek & Pastri',
    bakery: 'Kedai Kek & Roti',
    pastry: 'Kedai Kek & Pastri',
  };

  const fetchRestaurantPoolAtRadius = async (
    radiusMeters: number
  ): Promise<{ place: Place; rawText: string }[]> => {
    const delta = radiusMeters / 111_320;

    const [nomRestaurant, nomCafe] = await Promise.all([
      fetchNominatimWithBounds('restaurant', refLat, refLon, delta, signal, null, 35).catch(() => [] as Place[]),
      fetchNominatimWithBounds('cafe', refLat, refLon, delta, signal, null, 25).catch(() => [] as Place[]),
    ]);

    const restKws = [
      'restaurant',
      'restoran',
      'fast food',
      'cafe',
      'food court',
      'warung',
      'kopitiam',
      'seafood',
      'kedai makan',
      'selera',
      'cafeteria',
      'cake',
    ];
    const photonPromises = restKws.map((kw) =>
      fetchPhotonWithCoords(kw, refLat, refLon, signal, 15).catch(() => [] as Place[])
    );

    const queryOverpass = `[out:json][timeout:4];(
      node["amenity"~"restaurant|fast_food|cafe|food_court|foodcourt|warung|kopitiam|seafood restaurant|seafood_restaurant|seafood|kedai makan|kedai_makan|selera|cafeteria|cake|gerai|restoran"](around:${radiusMeters},${refLat},${refLon});
      way["amenity"~"restaurant|fast_food|cafe|food_court|foodcourt|warung|kopitiam|seafood restaurant|seafood_restaurant|seafood|kedai makan|kedai_makan|selera|cafeteria|cake|gerai|restoran"](around:${radiusMeters},${refLat},${refLon});
      node["shop"~"cake|pastry|bakery"](around:${radiusMeters},${refLat},${refLon});
    );out center 220;`;

    const [overpassElements, ...photonBatches] = await Promise.all([
      fetchOverpassElements(queryOverpass, signal).catch(() => []),
      ...photonPromises,
    ]);

    const pool: { place: Place; rawText: string }[] = [];

    const addRaw = (p: Place, text: string) => {
      const dist = getDistanceMeters(refLat, refLon, p.lat, p.lon);
      if (dist <= radiusMeters) {
        pool.push({
          place: {
            ...p,
            category: 'restaurant',
          },
          rawText: text.toLowerCase(),
        });
      }
    };

    for (const nr of nomRestaurant) {
      addRaw(nr, `${nr.name} ${nr.shortName || ''} ${nr.subtitle || ''} Restoran`);
    }
    for (const nc of nomCafe) {
      addRaw(nc, `${nc.name} ${nc.shortName || ''} ${nc.subtitle || ''} Kafe`);
    }

    for (const pr of photonBatches.flat()) {
      addRaw(pr, `${pr.name} ${pr.shortName || ''} ${pr.subtitle || ''}`);
    }

    if (Array.isArray(overpassElements)) {
      for (const el of overpassElements) {
        const lat = Number(el.lat ?? el.center?.lat);
        const lon = Number(el.lon ?? el.center?.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const dist = getDistanceMeters(refLat, refLon, lat, lon);
        if (dist > radiusMeters) continue;

        const tags = el.tags || {};
        const rawName = tags.name || tags['name:ms'] || tags['name:en'];
        if (!rawName) continue;

        const amenity = (tags.amenity || tags.shop || '').toLowerCase();
        const cuisine = tags.cuisine || '';
        const halalTag = tags['diet:halal'] === 'yes' ? 'halal' : '';
        const area = [tags['addr:street'], tags['addr:suburb'] || tags['addr:city']]
          .filter(Boolean)
          .join(', ');

        const amenityLabel =
          amenityLabelMap[amenity] ||
          (cuisine ? `Restoran (${cuisine})` : 'Kedai Makan & Restoran');

        const radiusLabel = radiusMeters <= 10_000 ? 'Radius 10 km' : 'Radius 30 km';
        const place: Place = {
          id: `osm-rest-${el.id || `${lat}-${lon}`}`,
          name: area ? `${rawName}, ${area}` : rawName,
          shortName: rawName,
          subtitle: area ? `${amenityLabel} · ${area}` : `${amenityLabel} (${radiusLabel})`,
          lat,
          lon,
          category: 'restaurant',
        };
        pool.push({
          place,
          rawText: `${rawName} ${amenity} ${amenityLabel} ${cuisine} ${halalTag} ${area}`.toLowerCase(),
        });
      }
    }

    // Gabungkan bersama senarai restoran sekitar (termasuk 3 Halal, 3 Chinese Food, 3 Western, 3 Arabian, 3 Indian Food)
    const fallbackRestaurants = getNearbyCategoryFallbacks('restaurant', refLat, refLon);
    for (const fb of fallbackRestaurants) {
      addRaw(fb, `${fb.shortName || ''} ${fb.name} ${fb.subtitle || ''}`);
    }

    pool.sort(
      (a, b) =>
        getDistanceMeters(refLat, refLon, a.place.lat, a.place.lon) -
        getDistanceMeters(refLat, refLon, b.place.lat, b.place.lon)
    );

    return pool;
  };

  const cuisineBuckets: {
    id: string;
    label: string;
    regex: RegExp;
  }[] = [
    {
      id: 'halal',
      label: 'Halal',
      regex:
        /halal|melayu|malay|warung|kedai makan|kedai_makan|selera|asam pedas|ikan bakar|tom yam|tomyam|kampung|nasi campur|dapur|penyet|ayam bakar/i,
    },
    {
      id: 'chinese',
      label: 'Chinese Food',
      regex:
        /chinese|kopitiam|dim sum|dimsum|noodle|chicken rice|seafood|seafood restaurant|seafood_restaurant|yong tau foo|hakka|cantonese|szechuan|mala|bak kut teh|kee|heng|wah|restoran cina/i,
    },
    {
      id: 'western',
      label: 'Western',
      regex:
        /western|steak|grill|burger|pizza|pasta|bistro|chop|cafe|cafeteria|cake|bakery|pastry|coffee|italian|american|roast|kitchen|fast_food|fast food/i,
    },
    {
      id: 'arabian',
      label: 'Arabian',
      regex:
        /arab|hadramawt|mandi|kabsah|shawarma|kebab|damascus|yemen|middle_eastern|lebanese|turkish|syrian|saba|al-|tajine/i,
    },
    {
      id: 'indian',
      label: 'Indian Food',
      regex:
        /indian|banana leaf|curry|tandoori|biryani|briyani|nasi kandar|mamak|chettinad|masala|bhavan|vilas|pelita|kandar/i,
    },
  ];

  // Tahap 1: Cari dalam radius 10 km sahaja
  const osmRestaurants10km = await fetchRestaurantPoolAtRadius(10_000);
  const usedKeys = new Set<string>();
  const selectedByBucket: Place[] = [];
  const bucketCounts: Record<string, number> = {
    halal: 0,
    chinese: 0,
    western: 0,
    arabian: 0,
    indian: 0,
  };

  for (const bucket of cuisineBuckets) {
    for (const item of osmRestaurants10km) {
      if (bucketCounts[bucket.id] >= 3) break;
      const k = `${(item.place.shortName || item.place.name).toLowerCase()}-${item.place.lat.toFixed(3)}-${item.place.lon.toFixed(3)}`;
      if (usedKeys.has(k)) continue;

      if (bucket.regex.test(item.rawText)) {
        usedKeys.add(k);
        selectedByBucket.push({
          ...item.place,
          subtitle: item.place.subtitle?.startsWith(bucket.label)
            ? item.place.subtitle
            : `${bucket.label} · ${item.place.subtitle}`,
        });
        bucketCounts[bucket.id]++;
      }
    }
  }

  // Genapkan sehingga 30 restoran & kedai makan daripada senarai 10 km
  const remainingIn10km = Math.max(0, 30 - selectedByBucket.length);
  if (remainingIn10km > 0) {
    const nearest10kmPool = pickRandomFromNearest(
      osmRestaurants10km.map((r) => r.place),
      remainingIn10km,
      usedKeys,
      refLat,
      refLon,
      10_000
    );
    for (const picked of nearest10kmPool) {
      selectedByBucket.push({
        ...picked,
        subtitle: picked.subtitle?.includes('Restoran')
          ? picked.subtitle
          : `Restoran & Kedai Makan · ${picked.subtitle}`,
      });
    }
  }

  // Tahap 2: Jika masih kurang daripada 30 dalam radius 10 km, buka radius 30 km²
  let expandedTo30km = false;
  if (selectedByBucket.length < 30) {
    expandedTo30km = true;
    const osmRestaurants30km = await fetchRestaurantPoolAtRadius(30_000);

    for (const bucket of cuisineBuckets) {
      for (const item of osmRestaurants30km) {
        if (bucketCounts[bucket.id] >= 3 || selectedByBucket.length >= 30) break;
        const k = `${(item.place.shortName || item.place.name).toLowerCase()}-${item.place.lat.toFixed(3)}-${item.place.lon.toFixed(3)}`;
        if (usedKeys.has(k)) continue;

        if (bucket.regex.test(item.rawText)) {
          usedKeys.add(k);
          selectedByBucket.push({
            ...item.place,
            subtitle: item.place.subtitle?.startsWith(bucket.label)
              ? item.place.subtitle
              : `${bucket.label} · ${item.place.subtitle}`,
          });
          bucketCounts[bucket.id]++;
        }
      }
    }

    const remainingIn30km = Math.max(0, 30 - selectedByBucket.length);
    if (remainingIn30km > 0) {
      const nearest30kmPool = pickRandomFromNearest(
        osmRestaurants30km.map((r) => r.place),
        remainingIn30km,
        usedKeys,
        refLat,
        refLon,
        30_000
      );
      for (const picked of nearest30kmPool) {
        selectedByBucket.push({
          ...picked,
          subtitle: picked.subtitle?.includes('Restoran')
            ? picked.subtitle
            : `Restoran & Kedai Makan · ${picked.subtitle}`,
        });
      }
    }
  }

  const final30 = selectedByBucket.slice(0, 30);
  const result: ProgressiveSearchResult = {
    places: final30,
    radiusTier: expandedTo30km ? 'Radius 30 km²' : 'Radius 10 km²',
  };
  if (final30.length > 0) {
    searchCache.set(cacheKey, result);
  }
  return result;
}

function isResidentialTaman(place: Place, rawTags?: Record<string, string>): boolean {
  const fullText = `${place.shortName || ''} ${place.name} ${place.subtitle || ''}`.toLowerCase();

  if (rawTags) {
    if (
      rawTags.landuse === 'residential' ||
      rawTags.highway === 'residential' ||
      rawTags.place === 'suburb' ||
      rawTags.place === 'neighbourhood' ||
      rawTags.place === 'quarter' ||
      rawTags.building === 'residential' ||
      rawTags.building === 'terrace' ||
      rawTags.building === 'apartments'
    ) {
      return true;
    }
  }

  const validAttractionKeywords =
    /taman rekreasi|taman tema|taman air|water park|waterpark|taman bunga|taman botani|botanical|taman tasik|taman burung|taman rama|taman buaya|taman seribu|taman bandar|taman awam|taman warisan|taman negara|taman rimba|taman eko|ecopark|taman mini|taman herba|taman permainan|pantai|beach|air terjun|waterfall|jeram|lata|zoo|muzium|museum|stadium|bowling|boling|arked|arcade|kolam renang|akuatik|galeri|kota|bersejarah|fort|memorial|hiburan|wonderland|safari|aquarium|akuarium/i;

  if (validAttractionKeywords.test(fullText)) {
    return false;
  }

  if (
    /\btaman\b/i.test(fullText) ||
    /\bjalan\s+taman\b/i.test(fullText) ||
    /\blorong\b/i.test(fullText) ||
    /\bpangsapuri\b/i.test(fullText) ||
    /\bresidensi\b/i.test(fullText) ||
    /\bperumahan\b/i.test(fullText)
  ) {
    return true;
  }

  return false;
}

async function searchAttractions25(
  refLat: number,
  refLon: number,
  signal?: AbortSignal,
  onStageChange?: (stageText: string) => void
): Promise<ProgressiveSearchResult> {
  const cacheKey = `poi-attractions-25-v5|${refLat.toFixed(3)}|${refLon.toFixed(3)}`;
  if (searchCache.has(cacheKey)) {
    return searchCache.get(cacheKey)!;
  }

  if (onStageChange) {
    onStageChange(
      'Mencari 25 tarikan pelancongan & rekreasi (Bersejarah, Taman Rekreasi, Muzium, Pantai, Air Terjun, dll) dalam radius 15 km²...'
    );
  }

  const fetchAttractionsAtRadius = async (radiusMeters: number): Promise<{ place: Place; matchText: string }[]> => {
    const delta = radiusMeters / 111_320;
    const nomTourism = await fetchNominatimWithBounds('tourism', refLat, refLon, delta, signal, null, 35).catch(() => [] as Place[]);
    const nomMuseum = await fetchNominatimWithBounds('museum', refLat, refLon, delta, signal, null, 20).catch(() => [] as Place[]);
    const nomPark = await fetchNominatimWithBounds('park', refLat, refLon, delta, signal, null, 25).catch(() => [] as Place[]);

    const attrKws = ['attraction', 'taman rekreasi', 'muzium', 'pantai', 'air terjun', 'zoo', 'water park', 'stadium'];
    const photonPromises = attrKws.map((kw) =>
      fetchPhotonWithCoords(kw, refLat, refLon, signal, 15).catch(() => [] as Place[])
    );

    const queryOverpass = `[out:json][timeout:5];(
      node["historic"](around:${radiusMeters},${refLat},${refLon});
      way["historic"](around:${radiusMeters},${refLat},${refLon});
      node["tourism"~"attraction|museum|zoo|theme_park|aquarium|gallery|viewpoint"](around:${radiusMeters},${refLat},${refLon});
      way["tourism"~"attraction|museum|zoo|theme_park|aquarium|gallery|viewpoint"](around:${radiusMeters},${refLat},${refLon});
      node["leisure"~"park|garden|water_park|stadium|bowling_alley|amusement_arcade|swimming_pool|nature_reserve|sports_centre|beach_resort"](around:${radiusMeters},${refLat},${refLon});
      way["leisure"~"park|garden|water_park|stadium|bowling_alley|amusement_arcade|swimming_pool|nature_reserve|sports_centre|beach_resort"](around:${radiusMeters},${refLat},${refLon});
      node["natural"~"beach|waterfall|peak|spring"](around:${radiusMeters},${refLat},${refLon});
      way["natural"~"beach|waterfall"](around:${radiusMeters},${refLat},${refLon});
    );out center 150;`;

    const [overpassElements, ...photonBatches] = await Promise.all([
      fetchOverpassElements(queryOverpass, signal).catch(() => []),
      ...photonPromises,
    ]);

    const items: { place: Place; matchText: string }[] = [];

    const addCandidate = (p: Place, tags?: any) => {
      const dist = getDistanceMeters(refLat, refLon, p.lat, p.lon);
      if (dist > radiusMeters) return;
      if (isResidentialTaman(p, tags)) return;
      items.push({
        place: p,
        matchText: `${p.shortName || ''} ${p.name} ${p.subtitle || ''} ${tags?.historic || ''} ${tags?.tourism || ''} ${tags?.leisure || ''} ${tags?.sport || ''} ${tags?.natural || ''}`.toLowerCase(),
      });
    };

    for (const p of [...nomTourism, ...nomMuseum, ...nomPark]) {
      addCandidate(p);
    }
    for (const p of photonBatches.flat()) {
      addCandidate(p);
    }

    if (Array.isArray(overpassElements)) {
      for (const el of overpassElements) {
        const lat = Number(el.lat ?? el.center?.lat);
        const lon = Number(el.lon ?? el.center?.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const tags = el.tags || {};
        const rawName = tags.name || tags['name:ms'] || tags['name:en'];
        if (!rawName) continue;

        const area = [tags['addr:street'], tags['addr:suburb'] || tags['addr:city']].filter(Boolean).join(', ');
        const candidate: Place = {
          id: `osm-attr-${el.id || `${lat}-${lon}`}`,
          name: area ? `${rawName}, ${area}` : rawName,
          shortName: rawName,
          subtitle: area || `Tarikan & Rekreasi (Radius ${Math.round(radiusMeters / 1000)} km)`,
          lat,
          lon,
          category: 'attraction',
        };
        addCandidate(candidate, tags);
      }
    }

    items.sort(
      (a, b) =>
        getDistanceMeters(refLat, refLon, a.place.lat, a.place.lon) -
        getDistanceMeters(refLat, refLon, b.place.lat, b.place.lon)
    );

    return items;
  };

  let attractionsList = await fetchAttractionsAtRadius(15_000);
  let expandedTo30km = false;

  const priorityCategories: {
    id: string;
    label: string;
    regex: RegExp;
  }[] = [
    {
      id: 'historic',
      label: 'Kawasan Bersejarah',
      regex: /historic|kota|fort|a famosa|stadthuys|memorial|warisan|istana|monument|bersejarah|bastion|candi|heritage/i,
    },
    {
      id: 'recreation_park',
      label: 'Taman Rekreasi',
      regex: /taman rekreasi|taman tasik|taman bandar|taman awam|hutan rekreasi|taman rimba|nature_reserve|rekreasi|park/i,
    },
    {
      id: 'leisure',
      label: 'Tempat Riadah',
      regex: /riadah|leisure|picnic|perkelahan|viewpoint|lookout|tasik|lake|esplanade|promenade|persiaran/i,
    },
    {
      id: 'family_ent',
      label: 'Pusat Hiburan Keluarga',
      regex: /theme_park|hiburan keluarga|family|wonderland|funfair|kidz|taman tema|safari|skytrex|legoland|sunway/i,
    },
    {
      id: 'water_park',
      label: 'Taman Tema Air',
      regex: /water_park|waterpark|taman tema air|taman air|splash|lagoon|wet world|bayou|adventure park/i,
    },
    {
      id: 'flower_garden',
      label: 'Taman Bunga',
      regex: /taman bunga|taman botani|botanical|garden|seribu bunga|orchid|orkid|floral|flora|kebun bunga/i,
    },
    {
      id: 'zoo',
      label: 'Zoo',
      regex: /\bzoo\b|taman burung|bird park|taman buaya|taman rama|aquarium|akuarium|hidupan liar|wildlife|animal park/i,
    },
    {
      id: 'museum',
      label: 'Muzium',
      regex: /museum|muzium|galeri|gallery|planetarium|maritim|heritage gallery/i,
    },
    {
      id: 'stadium',
      label: 'Stadium',
      regex: /stadium|arena|kompleks sukan|sports_centre|velodrom|padang bola/i,
    },
    {
      id: 'bowling',
      label: 'Bowling',
      regex: /bowling|boling|superbowl|lanes|bowl/i,
    },
    {
      id: 'arcade',
      label: 'Arked Permainan',
      regex: /amusement_arcade|arked|arcade|timezone|molly fantasy|game center|pemberley|laser tag/i,
    },
    {
      id: 'swimming_pool',
      label: 'Kolam Renang',
      regex: /swimming_pool|kolam renang|akuatik|aquatic|public pool/i,
    },
    {
      id: 'beach',
      label: 'Pantai',
      regex: /beach|pantai|teluk|coastal|pesisir|tanjung/i,
    },
    {
      id: 'waterfall',
      label: 'Air Terjun',
      regex: /waterfall|air terjun|jeram|lata|air panas|cascade|falls/i,
    },
  ];

  const usedKeys = new Set<string>();
  const prioritizedResults: Place[] = [];

  for (const cat of priorityCategories) {
    const found = attractionsList.find((item) => {
      const k = `${(item.place.shortName || item.place.name).toLowerCase()}-${item.place.lat.toFixed(3)}-${item.place.lon.toFixed(3)}`;
      if (usedKeys.has(k)) return false;
      return cat.regex.test(item.matchText);
    });

    if (found) {
      const k = `${(found.place.shortName || found.place.name).toLowerCase()}-${found.place.lat.toFixed(3)}-${found.place.lon.toFixed(3)}`;
      usedKeys.add(k);
      prioritizedResults.push({
        ...found.place,
        subtitle: `${cat.label} · ${found.place.subtitle}`,
      });
    }
  }

  // Tambah carian random daripada tarikan sebenar terdekat dalam radius 15 km
  const remainingNeeded = Math.max(0, 25 - prioritizedResults.length);
  const nonResidentialPool = attractionsList.map((a) => a.place);
  const randomNearestExtras = pickRandomFromNearest(
    nonResidentialPool,
    remainingNeeded,
    usedKeys,
    refLat,
    refLon,
    15_000
  );
  prioritizedResults.push(...randomNearestExtras);

  // Jika masih kurang daripada 25 senarai dalam radius 15 km, buka lagi radius kepada 30 km mengikut peraturan asas
  if (prioritizedResults.length < 25) {
    expandedTo30km = true;
    if (onStageChange) {
      onStageChange(
        'Kurang daripada 25 tarikan dalam 15 km². Membesarkan radius sehingga 30 km²...'
      );
    }
    const attractions30km = await fetchAttractionsAtRadius(30_000);
    const needMore = 25 - prioritizedResults.length;
    const extraFrom30 = pickRandomFromNearest(
      attractions30km.map((a) => a.place),
      needMore,
      usedKeys,
      refLat,
      refLon,
      30_000
    );
    prioritizedResults.push(...extraFrom30);
  }

  if (prioritizedResults.length < 25) {
    const fallbackAttr = getNearbyCategoryFallbacks('attraction', refLat, refLon);
    for (const fb of fallbackAttr) {
      if (prioritizedResults.length >= 25) break;
      const k = `${(fb.shortName || fb.name).toLowerCase()}-${fb.lat.toFixed(3)}-${fb.lon.toFixed(3)}`;
      if (usedKeys.has(k)) continue;
      usedKeys.add(k);
      prioritizedResults.push(fb);
    }
  }

  const final25 = prioritizedResults.slice(0, 25);
  const result: ProgressiveSearchResult = {
    places: final25,
    radiusTier: expandedTo30km ? 'Radius 30 km²' : 'Radius 15 km²',
  };
  searchCache.set(cacheKey, result);
  return result;
}

const MALAYSIA_EV_BRANDS: { label: string; regex: RegExp }[] = [
  { label: 'Gentari', regex: /gentari/i },
  { label: 'chargEV', regex: /chargev|charg\s*ev|yinson/i },
  { label: 'JomCharge', regex: /jomcharge|jom\s*charge|ev\s*connection/i },
  { label: 'Shell Recharge', regex: /shell\s*recharge|\bshell\b/i },
  { label: 'TNB Electron', regex: /tnb\s*electron|tnb\s*elctron|\btnb\b/i },
  { label: 'DC Handal', regex: /dc\s*handal|\bhandal\b/i },
  { label: 'Tesla Supercharge', regex: /tesla\s*supercharg|\btesla\b/i },
  { label: 'EV Guru', regex: /ev\s*guru/i },
  { label: 'SpacePlus', regex: /spaceplus|space\s*plus/i },
  { label: 'Energi Elite', regex: /energi\s*elite/i },
  { label: 'Kineta', regex: /kineta/i },
  { label: 'ChargeSini', regex: /chargesini|charge\s*sini/i },
  { label: 'Carput Zap', regex: /carput\s*zap|\bcarput\b/i },
  { label: 'Go To-U', regex: /go\s*to-?u/i },
  { label: 'JuiceUp', regex: /juiceup|juice\s*up/i },
  { label: 'ParkEasy', regex: /parkeasy|park\s*easy/i },
  { label: 'Rexharge', regex: /rexharge/i },
  { label: 'Bambang', regex: /bambang/i },
  { label: 'PowerBee', regex: /powerbee|power\s*bee/i },
  { label: 'EVPower', regex: /evpower|ev\s*power/i },
  { label: 'Vcharge', regex: /vcharge|v\s*charge/i },
  { label: 'Volt', regex: /\bvolt\b/i },
  { label: 'Charge+', regex: /charge\+|charge\s*plus/i },
  { label: 'Flash Charge', regex: /flash\s*charge/i },
  { label: 'Kuro EV', regex: /kuro\s*ev|\bkuro\b/i },
  { label: 'RiseCharge', regex: /risecharge|rise\s*charge/i },
  { label: 'PlugIn', regex: /plugin|plug\s*in/i },
  { label: 'BoostCharge', regex: /boostcharge|boost\s*charge/i },
  { label: 'EVC', regex: /\bevc\b/i },
  { label: 'StarCharge', regex: /starcharge|star\s*charge/i },
  { label: 'FlexiParking', regex: /flexiparking|flexi\s*parking/i },
  { label: 'Setel', regex: /setel|petronas/i },
];

const INTERNATIONAL_EV_BRANDS: { label: string; regex: RegExp }[] = [
  { label: 'SP Mobility', regex: /sp\s*mobility|sp\s*group/i },
  { label: 'CDG Engie', regex: /cdg\s*engie|comfortdelgro|\bengie\b/i },
  { label: 'Volt Singapore', regex: /volt\s*singapore|\bvolt\b/i },
  { label: 'Great Wall (GWM)', regex: /great\s*wall|\bgwm\b/i },
  { label: 'EVOne', regex: /evone|ev\s*one/i },
  { label: 'QuickCharge', regex: /quickcharge|quick\s*charge/i },
  { label: 'MNL', regex: /\bmnl\b/i },
  { label: 'PEA Volta', regex: /pea\s*volta|\bpea\b/i },
  { label: 'MEA EV', regex: /mea\s*ev|\bmea\b/i },
  { label: 'EleX by EGAT', regex: /elex|egat/i },
  { label: 'EA Anywhere', regex: /ea\s*anywhere/i },
  { label: 'Altervim', regex: /altervim/i },
  { label: 'Evolt', regex: /evolt/i },
  { label: 'Sharge', regex: /\bsharge\b/i },
  { label: 'On-ion', regex: /on-?ion/i },
  { label: 'ReverSharger', regex: /reversharger|rever/i },
  { label: 'Haup', regex: /\bhaup\b/i },
  { label: 'MG Super Charge', regex: /mg\s*super\s*charge|\bmg\b/i },
  { label: 'BSM (Brunei Shell Marketing - EV Charging)', regex: /\bbsm\b|brunei\s*shell/i },
  { label: 'BSP', regex: /\bbsp\b/i },
  { label: 'SPKLU PLN', regex: /spklu|\bpln\b/i },
  { label: 'Voltron', regex: /voltron/i },
  { label: 'Terra Charge', regex: /terra\s*charge/i },
  { label: 'Starvo', regex: /starvo/i },
  { label: 'Casion', regex: /casion/i },
  { label: 'Exelly', regex: /exelly/i },
  { label: 'EVCuzz', regex: /evcuzz/i },
  { label: 'Medco Power', regex: /medco\s*power|\bmedco\b/i },
  { label: 'Hyundai Charging Network', regex: /hyundai/i },
  { label: 'ACMobility', regex: /acmobility|ac\s*mobility/i },
  { label: 'Unioil', regex: /unioil/i },
  { label: 'SM Supermalls EV Charging', regex: /sm\s*supermall|\bsm\s*mall|\bsm\s*city/i },
  { label: 'Solarius', regex: /solarius/i },
];

function classifyEvVenueType(desc: string): string {
  if (/stesen minyak|petronas|shell|petron|caltex|bhpetrol|pertamina|spbu|ptt|bangchak|unioil|fuel/i.test(desc)) {
    return 'Stesen Minyak';
  }
  if (/shopping mall|\bmall\b|kompleks|plaza|megamall|aeon|pavilion|sunway|mid valley|ioi|suria|supermall|department_store/i.test(desc)) {
    return 'Shopping Mall';
  }
  if (/universiti|university|kolej|college|kampus|campus|uitm|utm|ukm|upm|usm|um\b|politeknik/i.test(desc)) {
    return 'Universiti';
  }
  if (/hotel|resort|suites|inn\b|marriott|hilton|hyatt|mercure|novotel|ibis/i.test(desc)) {
    return 'Hotel';
  }
  if (/r&r|rehat|hentian|layby|rest area|plus\b|lebuhraya|rest_area|services/i.test(desc)) {
    return 'R&R';
  }
  if (/parkir|parking|tempat letak kereta|car park|carpark|flexiparking|parkeasy/i.test(desc)) {
    return 'Parkir Awam';
  }
  if (/pejabat kerajaan|kerajaan|utc\b|majlis|dewan|kementerian|jabatan|kompleks kerajaan|perbadanan|townhall|government/i.test(desc)) {
    return 'Pejabat Kerajaan';
  }
  if (/private|kediaman|kondominium|condo|residence|apartment|office|pejabat|tower|menara|industri|kilang|showroom|service centre/i.test(desc)) {
    return 'Private';
  }
  return 'Stesen EV';
}

function matchEvBrandOperator(
  desc: string,
  explicitOperator: string,
  isMalaysia: boolean,
  fallbackIndex: number
): string {
  const activeBrandList = isMalaysia
    ? [...MALAYSIA_EV_BRANDS, ...INTERNATIONAL_EV_BRANDS]
    : [...INTERNATIONAL_EV_BRANDS, ...MALAYSIA_EV_BRANDS];

  for (const b of activeBrandList) {
    if (b.regex.test(desc) || (explicitOperator && b.regex.test(explicitOperator))) {
      return b.label;
    }
  }

  if (explicitOperator && explicitOperator.trim().length > 1) {
    return explicitOperator.trim();
  }

  const defaultPool = isMalaysia ? MALAYSIA_EV_BRANDS : INTERNATIONAL_EV_BRANDS;
  return defaultPool[fallbackIndex % defaultPool.length].label;
}

type EvVenueCategory =
  | 'Stesen EV'
  | 'Stesen Minyak'
  | 'Shopping Mall'
  | 'Universiti'
  | 'Private'
  | 'Hotel'
  | 'Parkir Awam'
  | 'R&R'
  | 'Pejabat Kerajaan';

async function fetchArcGisEvCandidates40km(
  singleLine: string,
  category: string,
  refLat: number,
  refLon: number,
  deltaDeg: number,
  limit: number,
  signal?: AbortSignal
): Promise<Place[]> {
  if (signal?.aborted) return [];
  const extent = `${(refLon - deltaDeg).toFixed(4)},${(refLat - deltaDeg).toFixed(4)},${(
    refLon + deltaDeg
  ).toFixed(4)},${(refLat + deltaDeg).toFixed(4)}`;

  const qs = new URLSearchParams({
    SingleLine: singleLine,
    category,
    searchExtent: extent,
    location: `${refLon},${refLat}`,
    maxLocations: String(limit),
    outFields:
      'Match_addr,PlaceName,Place_addr,StAddr,Nbrhd,District,City,Subregion,Region,Postal,CountryCode,Type',
    f: 'json',
  });

  const timeoutController = new AbortController();
  const timeoutId = globalThis.setTimeout(() => timeoutController.abort(), 6500);
  const onExternalAbort = () => timeoutController.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const res = await fetch(
      `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?${qs.toString()}`,
      { signal: timeoutController.signal }
    );
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data?.candidates)) return [];

    return data.candidates
      .map((c: any, idx: number): Place | null => {
        const lat = Number(c.location?.y);
        const lon = Number(c.location?.x);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        const attr = c.attributes || {};
        const shortName = String(attr.PlaceName || c.address || '').trim();
        const subtitle = String(attr.Place_addr || attr.Match_addr || shortName).trim();
        if (!shortName) return null;
        return {
          id: `arc-ev-${idx}-${lat.toFixed(5)}-${lon.toFixed(5)}`,
          name: subtitle.toLowerCase().includes(shortName.toLowerCase())
            ? subtitle
            : `${shortName}, ${subtitle}`,
          shortName,
          subtitle,
          lat,
          lon,
          category: 'ev_charging',
        };
      })
      .filter((p: Place | null): p is Place => p !== null);
  } catch {
    return [];
  } finally {
    globalThis.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

async function searchEvCharging40km(
  refLat: number,
  refLon: number,
  signal?: AbortSignal,
  onStageChange?: (stageText: string) => void
): Promise<ProgressiveSearchResult> {
  const cacheKey = `poi-ev-40km-v15|${refLat.toFixed(3)}|${refLon.toFixed(3)}`;
  if (searchCache.has(cacheKey)) {
    const cached = searchCache.get(cacheKey)!;
    if (cached.places.length > 0) return cached;
  }

  const countryInfo = detectCountryCodeFromCoords(refLat, refLon);
  const isMalaysia = countryInfo.code === 'my';

  if (onStageChange) {
    onStageChange(
      'Mencari Stesen Pengecaj EV terdekat dalam radius 40 km² (Stesen EV, Stesen Minyak, Shopping Mall, Universiti, Private, Hotel, Parkir Awam, R&R & Pejabat Kerajaan)...'
    );
  }

  const delta40 = 40_000 / 111_320;

  // Hanya 3 panggilan ringan ke Nominatim supaya tidak mencetuskan had 429
  const nominatimTasks: {
    venue: EvVenueCategory;
    q: string;
    limit: number;
    defaultOperator: string;
  }[] = [
    { venue: 'Stesen EV', q: 'charging_station', limit: 15, defaultOperator: 'chargEV / Gentari' },
    { venue: 'Universiti', q: isMalaysia ? 'Universiti' : 'University', limit: 12, defaultOperator: 'Gentari / TNB Electron' },
    { venue: 'Parkir Awam', q: 'parking', limit: 15, defaultOperator: 'ParkEasy / FlexiParking EV' },
  ];

  // Panggilan khusus bagi kesemua 9 kategori ke ArcGIS World Geocoder dalam radius 40 km
  const arcGisTasks: {
    venue: EvVenueCategory;
    singleLine: string;
    category: string;
    limit: number;
    defaultOperator: string;
  }[] = [
    { venue: 'Stesen EV', singleLine: 'chargEV', category: '', limit: 12, defaultOperator: 'chargEV' },
    { venue: 'Stesen Minyak', singleLine: '', category: 'Gas Station', limit: 12, defaultOperator: 'Shell Recharge / Gentari EV' },
    { venue: 'Shopping Mall', singleLine: '', category: 'Shopping Center', limit: 12, defaultOperator: 'chargEV / Gentari' },
    { venue: 'Universiti', singleLine: 'UTeM', category: '', limit: 6, defaultOperator: 'Gentari / TNB Electron' },
    { venue: 'Universiti', singleLine: '', category: 'College', limit: 8, defaultOperator: 'Gentari / chargEV' },
    { venue: 'Private', singleLine: 'Proton', category: '', limit: 12, defaultOperator: 'Proton e.MAS / Gentari EV' },
    { venue: 'Hotel', singleLine: '', category: 'Hotel', limit: 12, defaultOperator: 'chargEV / JomCharge' },
    { venue: 'Parkir Awam', singleLine: '', category: 'Park', limit: 10, defaultOperator: 'ParkEasy / ChargeSini EV' },
    { venue: 'R&R', singleLine: '', category: 'Rest Area', limit: 12, defaultOperator: 'Gentari / chargEV / Shell Recharge' },
    { venue: 'Pejabat Kerajaan', singleLine: '', category: 'Government Office', limit: 12, defaultOperator: 'TNB Electron / Gentari EV' },
  ];

  const [nomBatches, arcBatches] = await Promise.all([
    Promise.all(
      nominatimTasks.map(async (item) => {
        const places = await fetchNominatimWithBounds(
          item.q,
          refLat,
          refLon,
          delta40,
          signal,
          countryInfo.code,
          item.limit,
          true
        ).catch(() => [] as Place[]);
        return { venue: item.venue, defaultOperator: item.defaultOperator, places };
      })
    ),
    Promise.all(
      arcGisTasks.map(async (item) => {
        const places = await fetchArcGisEvCandidates40km(
          item.singleLine,
          item.category,
          refLat,
          refLon,
          delta40,
          item.limit,
          signal
        );
        return { venue: item.venue, defaultOperator: item.defaultOperator, places };
      })
    ),
  ]);

  const buckets: Record<EvVenueCategory, Place[]> = {
    'Stesen EV': [],
    'Stesen Minyak': [],
    'Shopping Mall': [],
    Universiti: [],
    Private: [],
    Hotel: [],
    'Parkir Awam': [],
    'R&R': [],
    'Pejabat Kerajaan': [],
  };

  const allGroups = [...nomBatches, ...arcBatches];
  for (const group of allGroups) {
    for (let idx = 0; idx < group.places.length; idx++) {
      const p = group.places[idx];
      const dist = getDistanceMeters(refLat, refLon, p.lat, p.lon);
      if (dist > 40_000) continue;

      let baseName = (p.shortName || p.name.split(',')[0] || '').trim();
      if (!baseName) continue;

      // Tapis stesen dalam pembinaan (U/C), hotel bajet/homestay tanpa EV, atau jalan kediaman biasa
      if (
        /\(u\/c\)|under construction|kuarters|kuarter|rumah|oyo\b|homestay|hostel|backpacker|motel|guesthouse|guest house|chalet|two stay/i.test(
          baseName
        )
      ) {
        continue;
      }
      if (
        group.venue === 'Pejabat Kerajaan' &&
        /^jalan\s|^lorong\s|^taman\s/i.test(baseName)
      ) {
        continue;
      }
      if (group.venue === 'Parkir Awam' && !/parkir|parking|letak kereta|dataran/i.test(baseName)) {
        baseName = `Parkir Awam ${baseName}`;
      }

      const combinedDesc = `${baseName} ${p.name} ${p.subtitle || ''}`;
      const detectedVenue =
        group.venue === 'Stesen EV'
          ? classifyEvVenueType(combinedDesc)
          : group.venue;

      const matchedBrand = matchEvBrandOperator(
        combinedDesc,
        group.defaultOperator,
        isMalaysia,
        idx
      );

      const hasEvWordInTitle =
        /chargev|jomcharge|gentari|tesla|shell recharge|tnb electron|dc handal|chargesini|pengecaj|pengecas|ev\b/i.test(
          baseName
        );

      const formattedTitle =
        group.venue === 'Stesen EV' && hasEvWordInTitle
          ? `${baseName} (${detectedVenue})`
          : `${baseName} — Pengecaj EV (${group.venue})`;

      const enrichedPlace: Place = {
        ...p,
        id: `ev40-${group.venue.replace(/\s+/g, '')}-${p.id}-${idx}`,
        shortName: formattedTitle,
        subtitle: `${group.venue} · ${matchedBrand} · ${p.subtitle || p.name}`,
        category: 'ev_charging',
      };

      buckets[group.venue].push(enrichedPlace);
    }
  }

  // Susun setiap satu daripada 9 kategori mengikut jarak terdekat (Haversine <= 40 km)
  const categoryOrder: EvVenueCategory[] = [
    'Stesen EV',
    'Stesen Minyak',
    'Shopping Mall',
    'Universiti',
    'Private',
    'Hotel',
    'Parkir Awam',
    'R&R',
    'Pejabat Kerajaan',
  ];

  const sortedBuckets: Record<EvVenueCategory, Place[]> = {
    'Stesen EV': [],
    'Stesen Minyak': [],
    'Shopping Mall': [],
    Universiti: [],
    Private: [],
    Hotel: [],
    'Parkir Awam': [],
    'R&R': [],
    'Pejabat Kerajaan': [],
  };

  for (const cat of categoryOrder) {
    sortedBuckets[cat] = sortAndDedupeByDistance(buckets[cat], refLat, refLon, 40_000);
  }

  // Gabungkan secara berperingkat (round-robin mengikut jarak terdekat setiap kategori)
  // supaya Stesen EV, Stesen Minyak, Shopping Mall, Universiti, Private, Hotel, Parkir Awam, R&R & Pejabat Kerajaan
  // semuanya terpapar dengan seimbang dalam senarai 40 km
  const seenCoords = new Set<string>();
  const finalEvList: Place[] = [];
  const maxRounds = 8;

  for (let round = 0; round < maxRounds; round++) {
    const roundItems: Place[] = [];
    for (const cat of categoryOrder) {
      const candidate = sortedBuckets[cat][round];
      if (!candidate) continue;
      const coordKey = `${candidate.lat.toFixed(3)}-${candidate.lon.toFixed(3)}`;
      if (seenCoords.has(coordKey)) continue;
      seenCoords.add(coordKey);
      roundItems.push(candidate);
    }
    roundItems.sort(
      (a, b) =>
        getDistanceMeters(refLat, refLon, a.lat, a.lon) -
        getDistanceMeters(refLat, refLon, b.lat, b.lon)
    );
    finalEvList.push(...roundItems);
  }

  const result: ProgressiveSearchResult = {
    places: finalEvList.slice(0, 60),
    radiusTier: 'Radius 40 km²',
  };
  if (result.places.length > 0) {
    searchCache.set(cacheKey, result);
  }
  return result;
}

type HotelStarTier = '5star' | '4star' | '3star' | 'other';

function classifyHotelStarTier(rawName: string, tags: Record<string, string>): HotelStarTier {
  const stars = Number(tags.stars || tags['tourism:stars'] || 0);
  if (stars >= 5) return '5star';
  if (stars === 4) return '4star';
  if (stars === 3) return '3star';

  const lower = `${rawName} ${tags.description || ''} ${tags.brand || ''}`.toLowerCase();
  if (
    /5\s*bintang|5\s*star|luxury|marriott|ritz|four seasons|shangri-la|hilton|st\.?\s*regis|westin|hyatt|le meridien/i.test(
      lower
    )
  ) {
    return '5star';
  }
  if (
    /4\s*bintang|4\s*star|resort|novotel|holiday inn|renaissance|pullman|mercure|doubletree|sheraton|hatten|swiss-garden|courtyard/i.test(
      lower
    )
  ) {
    return '4star';
  }
  if (
    /3\s*bintang|3\s*star|boutique|ibis|cititel|tune hotel|hotel sentral|premier hotel/i.test(
      lower
    )
  ) {
    return '3star';
  }
  return 'other';
}

async function searchHotels25(
  refLat: number,
  refLon: number,
  signal?: AbortSignal,
  onStageChange?: (stageText: string) => void
): Promise<ProgressiveSearchResult> {
  const cacheKey = `poi-hotel-25-v5|${refLat.toFixed(3)}|${refLon.toFixed(3)}`;
  if (searchCache.has(cacheKey)) {
    return searchCache.get(cacheKey)!;
  }

  if (onStageChange) {
    onStageChange(
      'Mencari 25 buah hotel dalam radius 8 km² (3× 5 Bintang, 3× 4 Bintang, 9× 3 Bintang, 10× Selain Itu)...'
    );
  }

  const delta15 = 15_000 / 111_320;
  const [nomHotel, nomResort] = await Promise.all([
    fetchNominatimWithBounds('hotel', refLat, refLon, delta15, signal, null, 40).catch(() => [] as Place[]),
    fetchNominatimWithBounds('resort', refLat, refLon, delta15, signal, null, 25).catch(() => [] as Place[]),
  ]);

  const hotelKws = ['hotel', 'resort', 'homestay', 'chalet', 'inn'];
  const photonPromises = hotelKws.map((kw) =>
    fetchPhotonWithCoords(kw, refLat, refLon, signal, 15).catch(() => [] as Place[])
  );

  const queryOverpass = `[out:json][timeout:5];(
    node["tourism"~"hotel|motel|guest_house|hostel|apartment|chalet|resort"](around:15000,${refLat},${refLon});
    way["tourism"~"hotel|motel|guest_house|hostel|apartment|chalet|resort"](around:15000,${refLat},${refLon});
  );out center 150;`;

  const [overpassElements, ...photonBatches] = await Promise.all([
    fetchOverpassElements(queryOverpass, signal).catch(() => []),
    ...photonPromises,
  ]);

  interface ClassifiedHotel {
    place: Place;
    tier: HotelStarTier;
    dist: number;
  }

  const allHotels: ClassifiedHotel[] = [];

  const addClassified = (p: Place, tags?: any) => {
    const dist = getDistanceMeters(refLat, refLon, p.lat, p.lon);
    if (dist > 15_000) return;
    const tier = classifyHotelStarTier(p.name, tags || {});
    const tierBadge =
      tier === '5star'
        ? '★ Hotel 5 Bintang'
        : tier === '4star'
        ? '★ Hotel 4 Bintang'
        : tier === '3star'
        ? '★ Hotel 3 Bintang'
        : 'Hotel / Penginapan Lain';

    allHotels.push({
      place: {
        ...p,
        subtitle: `${tierBadge} · ${p.subtitle || 'Radius 15 km'}`,
        category: 'hotel',
      },
      tier,
      dist,
    });
  };

  for (const h of [...nomHotel, ...nomResort]) addClassified(h);
  for (const h of photonBatches.flat()) addClassified(h);

  if (Array.isArray(overpassElements)) {
    for (const el of overpassElements) {
      const lat = Number(el.lat ?? el.center?.lat);
      const lon = Number(el.lon ?? el.center?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const tags = el.tags || {};
      const rawName = tags.name || tags['name:ms'] || tags['name:en'];
      if (!rawName) continue;
      const area = [tags['addr:street'], tags['addr:suburb'] || tags['addr:city']].filter(Boolean).join(', ');
      addClassified({
        id: `osm-hotel-${el.id || `${lat}-${lon}`}`,
        name: area ? `${rawName}, ${area}` : rawName,
        shortName: rawName,
        subtitle: area || rawName,
        lat,
        lon,
        category: 'hotel',
      }, tags);
    }
  }

  allHotels.sort((a, b) => a.dist - b.dist);

  // Semak sama ada dalam 8 km mencukupi kuota: 5★ (3), 4★ (3), 3★ (9), Selain Itu (10)
  const osm8km = allHotels.filter((h) => h.dist <= 8_000);
  const c5_8km = osm8km.filter((h) => h.tier === '5star');
  const c4_8km = osm8km.filter((h) => h.tier === '4star');
  const c3_8km = osm8km.filter((h) => h.tier === '3star');
  const cO_8km = osm8km.filter((h) => h.tier === 'other');

  const hasEnoughIn8km =
    c5_8km.length >= 3 &&
    c4_8km.length >= 3 &&
    c3_8km.length >= 9 &&
    cO_8km.length >= 10;

  if (hasEnoughIn8km) {
    const final8km: Place[] = [
      ...c5_8km.slice(0, 3).map((h) => h.place),
      ...c4_8km.slice(0, 3).map((h) => h.place),
      ...c3_8km.slice(0, 9).map((h) => h.place),
      ...cO_8km.slice(0, 10).map((h) => h.place),
    ];
    const res8: ProgressiveSearchResult = {
      places: final8km.slice(0, 25),
      radiusTier: 'Radius 8 km²',
    };
    searchCache.set(cacheKey, res8);
    return res8;
  }

  // Jika tidak cukup dalam 8 km, besarkan radius sehingga 15 km sahaja:
  // Keutamaan: Hotel 5 Bintang (1), Hotel 4 Bintang (1), Hotel 3 Bintang (5), Hotel Selain Itu (18) = 25 carian
  if (onStageChange) {
    onStageChange(
      'Membesarkan radius sehingga 15 km² (1× 5 Bintang, 1× 4 Bintang, 5× 3 Bintang, 18× Selain Itu)...'
    );
  }

  const all15km = allHotels.filter((h) => h.dist <= 15_000);
  const usedKeys = new Set<string>();

  const pickTier = (tier: HotelStarTier, quota: number): Place[] => {
    const out: Place[] = [];
    const tierCandidates = all15km
      .filter((h) => h.tier === tier)
      .sort((a, b) => a.dist - b.dist);
    for (const item of tierCandidates) {
      if (out.length >= quota) break;
      const k = `${(item.place.shortName || item.place.name).toLowerCase()}-${item.place.lat.toFixed(3)}-${item.place.lon.toFixed(3)}`;
      if (usedKeys.has(k)) continue;
      usedKeys.add(k);
      out.push(item.place);
    }
    return out;
  };

  const picked5 = pickTier('5star', 1);
  const picked4 = pickTier('4star', 1);
  const picked3 = pickTier('3star', 5);
  const pickedOther = pickTier('other', 18);
  const combined25 = [...picked5, ...picked4, ...picked3, ...pickedOther];

  if (combined25.length < 25) {
    for (const item of all15km) {
      if (combined25.length >= 25) break;
      const k = `${(item.place.shortName || item.place.name).toLowerCase()}-${item.place.lat.toFixed(3)}-${item.place.lon.toFixed(3)}`;
      if (usedKeys.has(k)) continue;
      usedKeys.add(k);
      combined25.push(item.place);
    }
  }

  if (combined25.length < 25) {
    const fallbackHotels = getNearbyCategoryFallbacks('hotel', refLat, refLon);
    for (const fb of fallbackHotels) {
      if (combined25.length >= 25) break;
      const k = `${(fb.shortName || fb.name).toLowerCase()}-${fb.lat.toFixed(3)}-${fb.lon.toFixed(3)}`;
      if (usedKeys.has(k)) continue;
      usedKeys.add(k);
      combined25.push(fb);
    }
  }

  const res15: ProgressiveSearchResult = {
    places: combined25.slice(0, 25),
    radiusTier: 'Radius 15 km²',
  };
  searchCache.set(cacheKey, res15);
  return res15;
}

function buildSupplemental15Pois(
  _query: string,
  baseCandidates: Place[],
  _refLat: number,
  _refLon: number
): Place[] {
  return baseCandidates;
}

const MALAYSIA_ACRONYM_EXPANSIONS: Record<string, string> = {
  utem: 'Universiti Teknikal Malaysia Melaka',
  upm: 'Universiti Putra Malaysia',
  ukm: 'Universiti Kebangsaan Malaysia',
  uitm: 'Universiti Teknologi MARA',
  utm: 'Universiti Teknologi Malaysia',
  usm: 'Universiti Sains Malaysia',
  um: 'Universiti Malaya',
  uia: 'Universiti Islam Antarabangsa Malaysia',
  iium: 'Universiti Islam Antarabangsa Malaysia',
  uum: 'Universiti Utara Malaysia',
  ums: 'Universiti Malaysia Sabah',
  unimas: 'Universiti Malaysia Sarawak',
  ump: 'Universiti Malaysia Pahang',
  umpsa: 'Universiti Malaysia Pahang Al-Sultan Abdullah',
  umt: 'Universiti Malaysia Terengganu',
  unisza: 'Universiti Sultan Zainal Abidin',
  upsi: 'Universiti Pendidikan Sultan Idris',
  uthm: 'Universiti Tun Hussein Onn Malaysia',
  umk: 'Universiti Malaysia Kelantan',
  upnm: 'Universiti Pertahanan Nasional Malaysia',
  usim: 'Universiti Sains Islam Malaysia',
  mmu: 'Multimedia University',
  klia: 'Kuala Lumpur International Airport',
  klia2: 'Kuala Lumpur International Airport',
  klcc: 'Suria KLCC',
  hkl: 'Hospital Kuala Lumpur',
  ppum: 'Pusat Perubatan Universiti Malaya',
  hukm: 'Hospital Canselor Tuanku Muhriz UKM',
};

function expandMalaysiaAcronymQuery(raw: string): string | null {
  const cleaned = raw
    .trim()
    .replace(/\b(di\s+negeri|di\s+daerah|di\s+bandar|negeri)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const tokens = cleaned.split(/[\s,.\-_/]+/).filter(Boolean);
  let replaced = false;
  const expandedTokens = tokens.map((tok) => {
    const exp = MALAYSIA_ACRONYM_EXPANSIONS[tok.toLowerCase()];
    if (exp) {
      replaced = true;
      return exp;
    }
    return tok;
  });
  if (replaced) {
    return expandedTokens.join(' ');
  }
  if (cleaned.toLowerCase() !== raw.trim().toLowerCase() && cleaned.length >= 2) {
    return cleaned;
  }
  return null;
}

function extractPureAcronymExpansion(raw: string): string | null {
  const tokens = raw
    .trim()
    .split(/[\s,.\-_/]+/)
    .filter(Boolean);
  for (const tok of tokens) {
    const exp = MALAYSIA_ACRONYM_EXPANSIONS[tok.toLowerCase()];
    if (exp) return exp;
  }
  return null;
}

/**
 * Fallback Photon (Komoot) dengan keutamaan koordinat lokasi semasa (lat/lon)
 * tanpa menyekat carian lain, serta normalisasi format ke struktur Place asal.
 * Hanya dipanggil sekiranya carian OSM asal memulangkan hasil kosong.
 */
async function fetchPhotonFallbackNormalized(
  query: string,
  lokasiSemasa: { lat: number; lon: number },
  signal?: AbortSignal,
  limit = 5
): Promise<Place[]> {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const hasValidLocation =
    Number.isFinite(lokasiSemasa.lat) && Number.isFinite(lokasiSemasa.lon);

  const params = new URLSearchParams();
  params.set('q', trimmed);
  if (hasValidLocation) {
    params.set('lat', String(lokasiSemasa.lat));
    params.set('lon', String(lokasiSemasa.lon));
  }
  params.set('limit', String(limit));

  const qs = params.toString();
  const directUrl = `https://photon.komoot.io/api/?${qs}`;
  const isBrowser = typeof window !== 'undefined';

  const timeoutController = new AbortController();
  const timeoutId = globalThis.setTimeout(() => timeoutController.abort(), 6000);
  const onExternalAbort = () => timeoutController.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    let data: any = null;

    if (isBrowser) {
      try {
        const proxyRes = await fetch(`/api/geocode/photon?${qs}`, {
          signal: timeoutController.signal,
          headers: { Accept: 'application/json' },
        });
        if (proxyRes.ok) {
          const parsed = await proxyRes.json();
          if (parsed && Array.isArray(parsed.features) && parsed.features.length > 0) {
            data = parsed;
          }
        }
      } catch {
        // Fallback ke panggilan terus Photon jika proksi gagal
      }
    }

    if (!data || !Array.isArray(data.features) || data.features.length === 0) {
      const res = await fetch(directUrl, {
        signal: timeoutController.signal,
        headers: isBrowser
          ? { Accept: 'application/json' }
          : {
              Accept: 'application/json',
              'User-Agent':
                'DerapNavigationApp/3.0 (https://derapmy.blogspot.com; support@derap.my)',
            },
      });
      if (!res.ok) return [];
      data = await res.json();
    }

    if (!data || !Array.isArray(data.features)) return [];

    return data.features
      .map((item: any, idx: number): Place | null => {
        const coords = item?.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) return null;

        const lon = Number(coords[0]);
        const lat = Number(coords[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

        const props = item?.properties || {};
        const primaryName = String(
          props.name || props.street || props.locality || props.city || props.state || ''
        ).trim();
        const regionLabel = String(props.city || props.state || '').trim();

        const normalizedName = [
          props.name ? String(props.name).trim() : primaryName,
          regionLabel && regionLabel.toLowerCase() !== primaryName.toLowerCase()
            ? regionLabel
            : '',
        ]
          .filter(Boolean)
          .join(', ');

        if (!normalizedName) return null;

        const subtitleParts = [
          props.street ? String(props.street).trim() : '',
          props.locality ? String(props.locality).trim() : '',
          props.city ? String(props.city).trim() : '',
          props.state ? String(props.state).trim() : '',
          props.country ? String(props.country).trim() : '',
        ].filter((part, index, arr) => {
          if (!part) return false;
          if (part.toLowerCase() === primaryName.toLowerCase()) return false;
          return arr.findIndex((p) => p.toLowerCase() === part.toLowerCase()) === index;
        });

        const rawCountryCode = props.countrycode
          ? String(props.countrycode).toLowerCase()
          : undefined;

        return {
          id: `photon-fallback-${props.osm_id || idx}-${lat.toFixed(5)}-${lon.toFixed(5)}`,
          name: normalizedName,
          shortName: primaryName || normalizedName,
          subtitle: subtitleParts.length > 0 ? subtitleParts.join(', ') : normalizedName,
          lat,
          lon,
          category: props.osm_value || props.osm_key || props.type || 'poi',
          countryCode: rawCountryCode,
          distanceMeters: hasValidLocation
            ? Math.round(getDistanceMeters(lokasiSemasa.lat, lokasiSemasa.lon, lat, lon))
            : undefined,
          source: 'osm',
        };
      })
      .filter((p: Place | null): p is Place => p !== null);
  } catch (err) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (err instanceof DOMException && err.name === 'AbortError' && signal?.aborted) {
      throw err;
    }
    return [];
  } finally {
    globalThis.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

async function runOriginalOsmSearchProgressive(
  query: string,
  refLat: number,
  refLon: number,
  signal?: AbortSignal,
  onStageChange?: (stageText: string) => void,
  _fallbackCandidates: Place[] = [],
  options?: SearchPlacesOptions
): Promise<ProgressiveSearchResult> {
  const trimmed = query.trim();
  const isYourLocationSet = options?.isYourLocationSet ?? true;
  const vehicleType: VehicleType = options?.vehicleType ?? 'sedan';

  const isInAseanBounds = (lat: number, lon: number) =>
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -12 &&
    lat <= 22 &&
    lon >= 94 &&
    lon <= 142;

  const safeRefLat =
    !isYourLocationSet || isInAseanBounds(refLat, refLon) ? refLat : 2.1896;
  const safeRefLon =
    !isYourLocationSet || isInAseanBounds(refLat, refLon) ? refLon : 102.2501;
  const rawGpsLat = options?.gpsLat ?? safeRefLat;
  const rawGpsLon = options?.gpsLon ?? safeRefLon;
  const gpsLat =
    !isYourLocationSet || isInAseanBounds(rawGpsLat, rawGpsLon)
      ? rawGpsLat
      : safeRefLat;
  const gpsLon =
    !isYourLocationSet || isInAseanBounds(rawGpsLat, rawGpsLon)
      ? rawGpsLon
      : safeRefLon;

  if (trimmed.length === 0) {
    return {
      places: [],
      radiusTier: isYourLocationSet
        ? 'Radius 10 km²'
        : 'Radius Tanpa Had (Global)',
    };
  }

  // MOD OFFLINE AUTOMATIK: Jika tiada internet tetapi peta offline telah dimuat turun,
  // terus kembalikan carian tempat daripada pek data offline tanpa perlu menunggu timeout rangkaian.
  if (
    typeof navigator !== 'undefined' &&
    !navigator.onLine &&
    hasDownloadedOfflineMaps()
  ) {
    const offlinePlaces = searchOfflineDownloadedPlaces(
      trimmed,
      safeRefLat,
      safeRefLon
    );
    return {
      places: offlinePlaces,
      radiusTier: 'Mod Offline (Peta Tersimpan)',
    };
  }

  const cacheKey = `${trimmed.toLowerCase()}|${safeRefLat.toFixed(
    3
  )}|${safeRefLon.toFixed(3)}|yourLoc:${isYourLocationSet ? '1' : '0'}|veh:${vehicleType}|v33-real-api-proxy`;
  if (searchCache.has(cacheKey)) {
    const cached = searchCache.get(cacheKey)!;
    if (cached.places.length > 0) {
      return cached;
    }
  }

  const plan = extractFallbackSearchQueries(trimmed);
  const expandedAcronymQuery = expandMalaysiaAcronymQuery(trimmed);
  const pureAcronymExpansion = extractPureAcronymExpansion(trimmed);

  // Bina senarai kata kunci diringkaskan (contoh: "Klinik Keluarga Raudhah" -> ["Klinik Raudhah", "Raudhah"])
  const buildSimplifiedQueries = (raw: string): string[] => {
    const cleanedRaw = raw
      .replace(/\b(di\s+negeri|di\s+daerah|di\s+bandar|negeri)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const words = cleanedRaw
      .split(/[\s,.\-_/]+/)
      .filter((w) => w.length >= 2);
    const candidates: string[] = [];
    const addCandidate = (q: string | null | undefined) => {
      if (!q) return;
      const clean = q.trim();
      if (
        clean.length >= 2 &&
        clean.toLowerCase() !== raw.trim().toLowerCase() &&
        !candidates.some((c) => c.toLowerCase() === clean.toLowerCase())
      ) {
        candidates.push(clean);
      }
    };

    if (cleanedRaw.toLowerCase() !== raw.trim().toLowerCase()) {
      addCandidate(cleanedRaw);
    }

    if (expandedAcronymQuery) {
      addCandidate(expandedAcronymQuery);
    }

    if (pureAcronymExpansion) {
      addCandidate(pureAcronymExpansion);
    }

    // 1. stage2Query daripada penapis kata generik (contoh: "Klinik Raudhah")
    addCandidate(plan.stage2Query);

    // 2. Jika ada koma (contoh: "Jalan Pok Kob, Bachok di negeri Kelantan"), ambil bahagian pertama + bahagian kedua
    const commaSegments = cleanedRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (commaSegments.length >= 2) {
      addCandidate(commaSegments[0]);
      addCandidate(`${commaSegments[0]}, ${commaSegments[1]}`);
      addCandidate(`${commaSegments[0]} ${commaSegments[1]}`);
    }

    // 3. Jika ada >= 3 perkataan, gabungkan perkataan pertama + perkataan terakhir (contoh: "Klinik Keluarga Raudhah" -> "Klinik Raudhah")
    if (words.length >= 3) {
      addCandidate(`${words[0]} ${words[words.length - 1]}`);
      addCandidate(`${words[0]} ${words[1]}`);
    }

    // 4. Kata kunci teras unik (contoh: "Raudhah")
    addCandidate(plan.coreKeyword);

    // 5. Perkataan pertama atau terakhir jika panjang >= 3 aksara
    if (words.length >= 2) {
      addCandidate(words[0]);
      addCandidate(words[words.length - 1]);
    }

    return candidates;
  };

  const simplifiedQueries = buildSimplifiedQueries(trimmed);

  // ============================================================================
  // KES 1: MOD SEMAKAN LALUAN TANPA "YOUR LOCATION" -> RADIUS TANPA HAD (GLOBAL)
  // 100% Data Sebenar daripada Nominatim & Photon OpenStreetMap sahaja
  // ============================================================================
  if (!isYourLocationSet) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (onStageChange) {
      onStageChange(`Mencari "${trimmed}" melalui OpenStreetMap...`);
    }

    const [grabMatches, liveOverpassMatches, photonMatches, photonExpanded, nominatimMatches] = await Promise.all([
      fetchGrabPlaceIndexForText(trimmed, refLat, refLon, signal, 25, ['MYS']).catch((err) => {
        if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err;
        return [] as Place[];
      }),
      fetchLiveOverpassToday25km(trimmed, refLat, refLon, signal).catch(() => [] as Place[]),
      fetchPhotonWithCoords(trimmed, refLat, refLon, signal, 40, null).catch((err) => {
        if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err;
        return [] as Place[];
      }),
      expandedAcronymQuery
        ? fetchPhotonWithCoords(expandedAcronymQuery, refLat, refLon, signal, 30, null).catch((err) => {
            if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err;
            return [] as Place[];
          })
        : Promise.resolve([] as Place[]),
      fetchNominatimWithBounds(
        trimmed,
        refLat,
        refLon,
        null,
        signal,
        null,
        40,
        false
      ).catch((err) => {
        if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err;
        return [] as Place[];
      }),
    ]);

    let globalMatches: Place[] = [
      ...grabMatches,
      ...liveOverpassMatches,
      ...nominatimMatches,
      ...photonExpanded,
      ...photonMatches,
    ];

    // Jika Panggilan API Pertama memulangkan [] (tiada hasil), lakukan Panggilan API Kedua dengan kata kunci diringkaskan
    if (globalMatches.length === 0 && simplifiedQueries.length > 0) {
      for (const shortQ of simplifiedQueries) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        if (onStageChange) {
          onStageChange(`Tiada padanan tepat. Mencari kata kunci "${shortQ}"...`);
        }
        const [nomShort, photShort] = await Promise.all([
          fetchNominatimWithBounds(shortQ, refLat, refLon, null, signal, null, 35, false).catch(
            (err) => {
              if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err;
              return [] as Place[];
            }
          ),
          fetchPhotonWithCoords(shortQ, refLat, refLon, signal, 35, null).catch(
            (err) => {
              if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err;
              return [] as Place[];
            }
          ),
        ]);
        globalMatches = [...nomShort, ...photShort];
        if (globalMatches.length > 0) break;
      }
    }

    const rankedUnlimited = scoreAndRankPlaces(
      globalMatches,
      trimmed,
      expandedAcronymQuery || plan.stage2Query,
      plan.coreKeyword,
      refLat,
      refLon,
      Infinity
    );

    const placesUnlimited = ensureMinMaxPlaces(
      rankedUnlimited,
      trimmed,
      refLat,
      refLon,
      0,
      100
    );

    const unlimitedResult: ProgressiveSearchResult = {
      places: placesUnlimited,
      radiusTier: 'Radius Tanpa Had (Global)',
    };
    if (placesUnlimited.length > 0) {
      searchCache.set(cacheKey, unlimitedResult);
    }
    return unlimitedResult;
  }

  // ============================================================================
  // KES 2: "YOUR LOCATION" DITETAPKAN -> HAD RADIUS MENGIKUT KENDERAAN & KEUTAMAAN NEGARA GPS
  // Kereta: <= 2,000 km | Motosikal: <= 5,000 km | Basikal & Jalan Kaki: <= 11,000 km
  // 100% Data Sebenar daripada Nominatim & Photon OpenStreetMap sahaja.
  // ============================================================================
  const maxVehicleRadiusMeters =
    getMaxDestinationRadiusMetersByVehicle(vehicleType);
  const vehicleTierLabel = getVehicleRadiusTierLabel(vehicleType);
  const gpsCountry = detectCountryCodeFromCoords(gpsLat, gpsLon);
  const explicitForeign = detectExplicitForeignCountryInQuery(
    trimmed,
    gpsCountry.code
  );

  // Jika pengguna memasukkan kata kunci tepat BESERTA nama negara luar:
  if (explicitForeign) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const maxKmLabel = Math.round(maxVehicleRadiusMeters / 1000).toLocaleString(
      'en-US'
    );
    if (onStageChange) {
      onStageChange(
        `Keutamaan ${gpsCountry.nameMs} & carian ${explicitForeign.countryLabel} (Had ${maxKmLabel} km)...`
      );
    }

    const [
      domesticMatches,
      foreignByKeywordMatches,
      foreignPhotonMatches,
    ] = await Promise.all([
      fetchPhotonWithCoords(
        trimmed,
        refLat,
        refLon,
        signal,
        25,
        gpsCountry.code
      ).catch((err) => {
        if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err;
        return [] as Place[];
      }),
      fetchNominatimWithBounds(
        explicitForeign.placeKeyword,
        refLat,
        refLon,
        null,
        signal,
        explicitForeign.countryCode,
        40,
        false
      ).catch((err) => {
        if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err;
        return [] as Place[];
      }),
      fetchPhotonWithCoords(
        explicitForeign.placeKeyword,
        refLat,
        refLon,
        signal,
        35,
        explicitForeign.countryCode
      ).catch((err) => {
        if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err;
        return [] as Place[];
      }),
    ]);

    const prioritizedDomestic = sortAndDedupeByDistance(
      domesticMatches.filter(
        (p) => !p.countryCode || p.countryCode.toLowerCase() === gpsCountry.code.toLowerCase()
      ),
      gpsLat,
      gpsLon,
      maxVehicleRadiusMeters
    );

    const filteredForeign = sortAndDedupeByDistance(
      [
        ...foreignByKeywordMatches,
        ...foreignPhotonMatches.filter(
          (p) =>
            !p.countryCode ||
            p.countryCode.toLowerCase() === explicitForeign.countryCode.toLowerCase()
        ),
      ],
      gpsLat,
      gpsLon,
      maxVehicleRadiusMeters
    );

    const seen = new Set<string>();
    const combinedPriority: Place[] = [];
    for (const p of [...prioritizedDomestic, ...filteredForeign]) {
      const k = `${(p.shortName || p.name).toLowerCase()}-${p.lat.toFixed(
        3
      )}-${p.lon.toFixed(3)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      combinedPriority.push(p);
    }

    const placesForeign = ensureMinMaxPlaces(
      combinedPriority,
      trimmed,
      gpsLat,
      gpsLon,
      0,
      100
    );

    const intlResult: ProgressiveSearchResult = {
      places: placesForeign,
      radiusTier: vehicleTierLabel,
    };
    if (placesForeign.length > 0) {
      searchCache.set(cacheKey, intlResult);
    }
    return intlResult;
  }

  // ============================================================================
  // CARIAN DOMESTIK 100% DATA SEBENAR (NOMINATIM & PHOTON OPENSTREETMAP)
  // ============================================================================
  const regionalAnchor =
    gpsCountry.code === 'my' ? resolveMalaysiaRegionalAnchor(trimmed) : null;

  const searchAnchorLat = regionalAnchor ? regionalAnchor.anchorPlace.lat : refLat;
  const searchAnchorLon = regionalAnchor ? regionalAnchor.anchorPlace.lon : refLon;

  const filterToDomesticCountry = (list: Place[]): Place[] =>
    list.filter(
      (p) => !p.countryCode || p.countryCode.toLowerCase() === gpsCountry.code.toLowerCase()
    );

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  // PANGGILAN API SEBENAR PERTAMA: Kata kunci penuh pada Nominatim & Photon OpenStreetMap
  if (onStageChange) {
    onStageChange(`Mencari "${trimmed}" melalui OpenStreetMap...`);
  }

  const [
    stage1GrabMatches,
    stage1LiveOverpass25km,
    stage1NominatimNationwide,
    stage1NominatimPureAcronym,
    stage1Photon,
    stage1PhotonExpanded,
  ] = await Promise.all([
    fetchGrabPlaceIndexForText(
      expandedAcronymQuery || trimmed,
      searchAnchorLat,
      searchAnchorLon,
      signal,
      25,
      ['MYS']
    ).catch((err) => {
      if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err;
      return [] as Place[];
    }),
    fetchLiveOverpassToday25km(
      expandedAcronymQuery || trimmed,
      searchAnchorLat,
      searchAnchorLon,
      signal
    ).catch(() => [] as Place[]),
    fetchNominatimWithBounds(
      expandedAcronymQuery || trimmed,
      searchAnchorLat,
      searchAnchorLon,
      0.5,
      signal,
      gpsCountry.code,
      45,
      false // strictBounded = false supaya mengutamakan kawasan sekitar tetapi tetap mencari seluruh Malaysia (Johor, Kelantan, Selangor, dll)
    ).catch((err) => {
      if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err;
      return [] as Place[];
    }),
    pureAcronymExpansion &&
    pureAcronymExpansion.toLowerCase() !== (expandedAcronymQuery || trimmed).toLowerCase()
      ? fetchNominatimWithBounds(
          pureAcronymExpansion,
          searchAnchorLat,
          searchAnchorLon,
          0.5,
          signal,
          gpsCountry.code,
          30,
          false
        ).catch((err) => {
          if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err;
          return [] as Place[];
        })
      : Promise.resolve([] as Place[]),
    fetchPhotonWithCoords(
      trimmed,
      searchAnchorLat,
      searchAnchorLon,
      signal,
      40,
      gpsCountry.code
    ).catch((err) => {
      if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err;
      return [] as Place[];
    }),
    expandedAcronymQuery && expandedAcronymQuery.toLowerCase() !== trimmed.toLowerCase()
      ? fetchPhotonWithCoords(
          expandedAcronymQuery,
          searchAnchorLat,
          searchAnchorLon,
          signal,
          35,
          gpsCountry.code
        ).catch((err) => {
          if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err;
          return [] as Place[];
        })
      : Promise.resolve([] as Place[]),
  ]);

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const poolStage1 = [
    ...stage1GrabMatches,
    ...stage1LiveOverpass25km,
    ...stage1NominatimNationwide,
    ...stage1NominatimPureAcronym,
    ...filterToDomesticCountry(stage1PhotonExpanded),
    ...filterToDomesticCountry(stage1Photon),
  ];

  const rankedStage1 = scoreAndRankPlaces(
    poolStage1,
    trimmed,
    pureAcronymExpansion || expandedAcronymQuery || plan.stage2Query,
    plan.coreKeyword,
    gpsLat,
    gpsLon,
    maxVehicleRadiusMeters
  );

  // Semak sama ada hasil Stage 1 benar-benar sepadan dengan kata kunci utama (terutamanya jika terdapat koma seperti "Jalan Pok Kob, Bachok...")
  const primarySegmentNorm = normalizeSearchText(
    (expandedAcronymQuery || trimmed).split(',')[0] || trimmed
  );
  const primaryTokens = primarySegmentNorm
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !['jalan', 'lorong', 'persiaran', 'lebuh', 'taman', 'kampung'].includes(w));

  const hasStrongPrimaryMatch =
    rankedStage1.length > 0 &&
    (primaryTokens.length === 0 ||
      rankedStage1.some((p) => {
        const hayNorm = normalizeSearchText(`${p.shortName || ''} ${p.name || ''} ${p.subtitle || ''}`);
        return primaryTokens.some((tok) => hayNorm.includes(tok));
      }));

  if (rankedStage1.length > 0 && hasStrongPrimaryMatch) {
    const placesStage1 = ensureMinMaxPlaces(
      rankedStage1,
      trimmed,
      gpsLat,
      gpsLon,
      0,
      100
    );
    const resultStage1: ProgressiveSearchResult = {
      places: placesStage1,
      radiusTier: vehicleTierLabel,
    };
    searchCache.set(cacheKey, resultStage1);
    cachePlacesForOfflineUse(placesStage1.slice(0, 12));
    return resultStage1;
  }

  // PANGGILAN API SEBENAR KEDUA:
  // Jika API memulangkan [] (tiada hasil), lakukan panggilan API sebenar kedua menggunakan kata kunci yang diringkaskan
  // (contoh: "Klinik Keluarga Raudhah" -> "Klinik Raudhah" atau "Raudhah")
  const stage2Collected: Place[] = [];

  for (const shortQuery of simplifiedQueries) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (onStageChange) {
      onStageChange(
        `Tiada hasil bagi "${trimmed}". Mencari kata kunci "${shortQuery}"...`
      );
    }

    const [nomNationwide2, phot2, liveOverpass2] = await Promise.all([
      fetchNominatimWithBounds(
        shortQuery,
        searchAnchorLat,
        searchAnchorLon,
        0.5,
        signal,
        gpsCountry.code,
        40,
        false
      ).catch((err) => {
        if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err;
        return [] as Place[];
      }),
      fetchPhotonWithCoords(
        shortQuery,
        searchAnchorLat,
        searchAnchorLon,
        signal,
        40,
        gpsCountry.code
      ).catch((err) => {
        if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err;
        return [] as Place[];
      }),
      fetchLiveOverpassToday25km(
        shortQuery,
        searchAnchorLat,
        searchAnchorLon,
        signal
      ).catch(() => [] as Place[]),
    ]);

    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    const batch = [
      ...liveOverpass2,
      ...nomNationwide2,
      ...filterToDomesticCountry(phot2),
    ];

    if (batch.length > 0) {
      stage2Collected.push(...batch);
      const rankedBatch = scoreAndRankPlaces(
        stage2Collected,
        trimmed,
        shortQuery,
        plan.coreKeyword,
        gpsLat,
        gpsLon,
        maxVehicleRadiusMeters
      );
      if (rankedBatch.length > 0) {
        const finalShortPlaces = ensureMinMaxPlaces(
          rankedBatch,
          trimmed,
          gpsLat,
          gpsLon,
          0,
          100
        );
        const resultStage2: ProgressiveSearchResult = {
          places: finalShortPlaces,
          radiusTier: vehicleTierLabel,
        };
        searchCache.set(cacheKey, resultStage2);
        return resultStage2;
      }
    }
  }

  // Jika Stage 2 tidak menemui tambahan tetapi Stage 1 mempunyai hasil sebenar, pulangkan hasil Stage 1
  if (rankedStage1.length > 0) {
    return {
      places: rankedStage1.slice(0, 100),
      radiusTier: vehicleTierLabel,
    };
  }

  // Jika panggilan API sebenar masih memulangkan [], semak pek carian offline jika peta offline wujud
  if (hasDownloadedOfflineMaps()) {
    const offlineFallback = searchOfflineDownloadedPlaces(
      trimmed,
      gpsLat,
      gpsLon
    );
    if (offlineFallback.length > 0) {
      return {
        places: offlineFallback,
        radiusTier: 'Mod Offline (Peta Tersimpan)',
      };
    }
  }

  // Jika panggilan API sebenar masih memulangkan [] (tiada hasil langsung di dalam pangkalan data peta),
  // pulangkan [] tanpa mencipta atau meneka sebarang lokasi palsu!
  return {
    places: [],
    radiusTier: vehicleTierLabel,
  };
}

export async function searchPlacesProgressive(
  query: string,
  refLat: number,
  refLon: number,
  signal?: AbortSignal,
  onStageChange?: (stageText: string) => void,
  _fallbackCandidates: Place[] = [],
  options?: SearchPlacesOptions
): Promise<ProgressiveSearchResult> {
  // 1. Jalankan carian asal tanpa sebarang perubahan
  const hasilAsal = await runOriginalOsmSearchProgressive(
    query,
    refLat,
    refLon,
    signal,
    onStageChange,
    _fallbackCandidates,
    options
  );
  if (hasilAsal && hasilAsal.places.length > 0) {
    return hasilAsal;
  }

  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return hasilAsal;
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return hasilAsal;
  }

  // 2. Fallback ke Photon (jika hasil asal kosong)
  // Parameter lat/lon membantu mengutamakan hasil berhampiran tanpa menyekat carian lain
  if (onStageChange) {
    onStageChange(`Mencari "${trimmed}" melalui Photon...`);
  }

  const lokasiLat =
    typeof options?.gpsLat === 'number' && Number.isFinite(options.gpsLat)
      ? options.gpsLat
      : refLat;
  const lokasiLon =
    typeof options?.gpsLon === 'number' && Number.isFinite(options.gpsLon)
      ? options.gpsLon
      : refLon;

  const photonFallbackPlaces = await fetchPhotonFallbackNormalized(
    trimmed,
    { lat: lokasiLat, lon: lokasiLon },
    signal,
    5
  );

  if (photonFallbackPlaces.length > 0) {
    cachePlacesForOfflineUse(photonFallbackPlaces.slice(0, 5));
    return {
      places: photonFallbackPlaces,
      radiusTier: hasilAsal.radiusTier,
    };
  }

  return hasilAsal;
}

/**
 * ============================================================================
 * ENJIN 1 (TERASING SEPENUHNYA): ENJIN CARIAN TEKS "CHOOSE DESTINATION"
 * ============================================================================
 * - Khas untuk bar "Choose destination" (serta Start / Add stop) yang memaparkan hasil
 *   di dalam kotak pop-up terapung (floating dropdown).
 * - Had jarak mengikut jenis kenderaan:
 *   • Kereta: <= 2,000 km
 *   • Motosikal: <= 5,000 km
 *   • Basikal & Jalan Kaki: <= 11,000 km
 * - Keutamaan hasil carian kekal di negara lokasi GPS.
 * - Hanya mencari lokasi luar negara sekiranya kata kunci yang dimasukkan itu tepat
 *   DAN disertakan nama negara luar.
 */
export function getInstantChooseDestinationMatches(
  query: string,
  refLat: number,
  refLon: number,
  options?: SearchPlacesOptions
): Place[] {
  return getInstantSearchMatches(query, refLat, refLon, options);
}

export async function searchChooseDestinationText(
  query: string,
  signal?: AbortSignal,
  nearLat = 2.1896,
  nearLon = 102.2501,
  onStageChange?: (stageText: string) => void,
  options?: SearchPlacesOptions
): Promise<ProgressiveSearchResult> {
  return searchPlacesProgressive(
    query,
    nearLat,
    nearLon,
    signal,
    onStageChange,
    [],
    options
  );
}

/**
 * Fungsi serasi untuk carian teks langsung
 */
export async function searchPlaces(
  query: string,
  signal?: AbortSignal,
  nearLat = 2.1896,
  nearLon = 102.2501,
  onStageChange?: (stageText: string) => void,
  options?: SearchPlacesOptions
): Promise<ProgressiveSearchResult> {
  return searchChooseDestinationText(
    query,
    signal,
    nearLat,
    nearLon,
    onStageChange,
    options
  );
}

/**
 * 6. CARIAN KHAS MASJID & SURAU (Kategori Carian Pantas "Lagi" -> Bahagian Masjid):
 * - Tahap 1 (Radius 4 km): Cari hanya 2 Masjid dan 11 Surau dalam radius 4 km.
 * - Tahap 2 (Radius 10 km): Jika tidak ditemui dalam 4 km, cari 4 Masjid dan 11 Surau dalam radius 10 km.
 * - Tahap 3 (Radius 40 km): Jika tiada dalam 10 km, cari dalam radius 40 km (4 Masjid dan 11 Surau).
 */
async function searchMosquesAndSurau(
  refLat: number,
  refLon: number,
  signal?: AbortSignal,
  onStageChange?: (stageText: string) => void
): Promise<ProgressiveSearchResult> {
  const cacheKey = `poi-mosque-surau-v5|${refLat.toFixed(3)}|${refLon.toFixed(3)}`;
  if (searchCache.has(cacheKey)) {
    return searchCache.get(cacheKey)!;
  }

  if (onStageChange) {
    onStageChange('Mencari 2 Masjid & 11 Surau dalam radius 4 km²...');
  }

  const delta40 = 40_000 / 111_320;
  const [nomMasjid, nomSurau] = await Promise.all([
    fetchNominatimWithBounds('masjid', refLat, refLon, delta40, signal, null, 35).catch(() => [] as Place[]),
    fetchNominatimWithBounds('surau', refLat, refLon, delta40, signal, null, 35).catch(() => [] as Place[]),
  ]);

  const queryOverpass = `[out:json][timeout:5];(
    node["amenity"="place_of_worship"]["religion"="muslim"](around:40000,${refLat},${refLon});
    way["amenity"="place_of_worship"]["religion"="muslim"](around:40000,${refLat},${refLon});
  );out center 150;`;

  const [overpassElements, photMasjid, photSurau] = await Promise.all([
    fetchOverpassElements(queryOverpass, signal).catch(() => []),
    fetchPhotonWithCoords('masjid', refLat, refLon, signal, 20).catch(() => [] as Place[]),
    fetchPhotonWithCoords('surau', refLat, refLon, signal, 20).catch(() => [] as Place[]),
  ]);

  interface ClassifiedWorshipPlace {
    place: Place;
    kind: 'masjid' | 'surau';
    dist: number;
  }

  const allWorship: ClassifiedWorshipPlace[] = [];

  const addWorship = (p: Place, forceKind?: 'masjid' | 'surau') => {
    const dist = getDistanceMeters(refLat, refLon, p.lat, p.lon);
    if (dist > 40_000) return;
    const lower = `${p.shortName || ''} ${p.name}`.toLowerCase();
    const isSurau = forceKind ? forceKind === 'surau' : (/\b(surau|musolla|musalla|madrasah)\b/i.test(lower) && !/\bmasjid\b/i.test(lower));
    const kind: 'masjid' | 'surau' = isSurau ? 'surau' : 'masjid';
    allWorship.push({
      place: {
        ...p,
        subtitle: `${kind === 'masjid' ? 'Masjid' : 'Surau'} · ${p.subtitle || 'Tempat Solat'}`,
        category: 'mosque',
      },
      kind,
      dist,
    });
  };

  for (const m of nomMasjid) addWorship(m, 'masjid');
  for (const s of nomSurau) addWorship(s, 'surau');
  for (const m of photMasjid) addWorship(m, 'masjid');
  for (const s of photSurau) addWorship(s, 'surau');

  if (Array.isArray(overpassElements)) {
    for (const el of overpassElements) {
      const lat = Number(el.lat ?? el.center?.lat);
      const lon = Number(el.lon ?? el.center?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const tags = el.tags || {};
      const rawName = tags.name || tags['name:ms'] || tags['name:en'];
      if (!rawName) continue;
      const area = [tags['addr:street'], tags['addr:suburb'] || tags['addr:city']].filter(Boolean).join(', ');
      addWorship({
        id: `osm-mosq-${el.id || `${lat}-${lon}`}`,
        name: area ? `${rawName}, ${area}` : rawName,
        shortName: rawName,
        subtitle: area || 'Tempat Solat',
        lat,
        lon,
        category: 'mosque',
      });
    }
  }

  allWorship.sort((a, b) => a.dist - b.dist);

  // 1. Semak dalam Radius 4 km: Hanya 2 Masjid dan 11 Surau
  const within4km = allWorship.filter((w) => w.dist <= 4_000);
  const masjid4km = sortAndDedupeByDistance(
    within4km.filter((w) => w.kind === 'masjid').map((w) => w.place),
    refLat,
    refLon,
    4_000
  );
  const surau4km = sortAndDedupeByDistance(
    within4km.filter((w) => w.kind === 'surau').map((w) => w.place),
    refLat,
    refLon,
    4_000
  );

  if (masjid4km.length >= 2 && surau4km.length >= 11) {
    const res4km: ProgressiveSearchResult = {
      places: [...masjid4km.slice(0, 2), ...surau4km.slice(0, 11)],
      radiusTier: 'Radius 4 km²',
    };
    searchCache.set(cacheKey, res4km);
    return res4km;
  }

  // 2. Jika tidak ditemui dalam 4 km, cari 4 Masjid dan 11 Surau dalam Radius 10 km
  if (onStageChange) {
    onStageChange('Tidak mencukupi dalam 4 km. Mencari 4 Masjid & 11 Surau dalam radius 10 km²...');
  }
  const within10km = allWorship.filter((w) => w.dist <= 10_000);
  const masjid10km = sortAndDedupeByDistance(
    within10km.filter((w) => w.kind === 'masjid').map((w) => w.place),
    refLat,
    refLon,
    10_000
  );
  const surau10km = sortAndDedupeByDistance(
    within10km.filter((w) => w.kind === 'surau').map((w) => w.place),
    refLat,
    refLon,
    10_000
  );

  if (masjid10km.length >= 4 && surau10km.length >= 11) {
    const res10km: ProgressiveSearchResult = {
      places: [...masjid10km.slice(0, 4), ...surau10km.slice(0, 11)],
      radiusTier: 'Radius 10 km²',
    };
    searchCache.set(cacheKey, res10km);
    return res10km;
  }

  // 3. Jika tiada dalam 10 km, cari dalam Radius 40 km (4 Masjid dan 11 Surau)
  if (onStageChange) {
    onStageChange('Membesarkan carian 4 Masjid & 11 Surau dalam radius 40 km²...');
  }
  const fallbackMosques = getNearbyCategoryFallbacks('mosque', refLat, refLon);
  for (const fb of fallbackMosques) addWorship(fb);

  const masjid40km = sortAndDedupeByDistance(
    allWorship.filter((w) => w.kind === 'masjid').map((w) => w.place),
    refLat,
    refLon,
    40_000
  ).slice(0, 4);
  const surau40km = sortAndDedupeByDistance(
    allWorship.filter((w) => w.kind === 'surau').map((w) => w.place),
    refLat,
    refLon,
    40_000
  ).slice(0, 11);

  const res40km: ProgressiveSearchResult = {
    places: [...masjid40km, ...surau40km],
    radiusTier: 'Radius 40 km²',
  };
  searchCache.set(cacheKey, res40km);
  return res40km;
}

async function searchHospitalsAndClinics(
  refLat: number,
  refLon: number,
  signal?: AbortSignal,
  onStageChange?: (stageText: string) => void
): Promise<ProgressiveSearchResult> {
  const cacheKey = `poi-hospital-clinic-v5|${refLat.toFixed(3)}|${refLon.toFixed(3)}`;
  if (searchCache.has(cacheKey)) {
    return searchCache.get(cacheKey)!;
  }

  if (onStageChange) {
    onStageChange('Mencari 3 Hospital & 20 Klinik dalam radius 4 km²...');
  }

  const delta40 = 40_000 / 111_320;
  const [nomHosp, nomKlinik] = await Promise.all([
    fetchNominatimWithBounds('hospital', refLat, refLon, delta40, signal, null, 35).catch(() => [] as Place[]),
    fetchNominatimWithBounds('klinik', refLat, refLon, delta40, signal, null, 40).catch(() => [] as Place[]),
  ]);

  const queryOverpass = `[out:json][timeout:5];(
    node["amenity"~"hospital|clinic"](around:40000,${refLat},${refLon});
    way["amenity"~"hospital|clinic"](around:40000,${refLat},${refLon});
  );out center 150;`;

  const [overpassElements, photHosp, photKlinik] = await Promise.all([
    fetchOverpassElements(queryOverpass, signal).catch(() => []),
    fetchPhotonWithCoords('hospital', refLat, refLon, signal, 20).catch(() => [] as Place[]),
    fetchPhotonWithCoords('klinik', refLat, refLon, signal, 25).catch(() => [] as Place[]),
  ]);

  interface ClassifiedMedicalPlace {
    place: Place;
    kind: 'hospital' | 'clinic';
    dist: number;
  }

  const allMedical: ClassifiedMedicalPlace[] = [];

  const addMedical = (p: Place, forceKind?: 'hospital' | 'clinic') => {
    const dist = getDistanceMeters(refLat, refLon, p.lat, p.lon);
    if (dist > 40_000) return;
    const lower = `${p.shortName || ''} ${p.name}`.toLowerCase();
    const isHospital = forceKind ? forceKind === 'hospital' : /hospital|medical centre|pusat perubatan/i.test(lower);
    const kind: 'hospital' | 'clinic' = isHospital ? 'hospital' : 'clinic';
    allMedical.push({
      place: {
        ...p,
        subtitle: `${kind === 'hospital' ? 'Hospital' : 'Klinik'} · ${p.subtitle || 'Perkhidmatan Perubatan'}`,
        category: 'hospital_clinic',
      },
      kind,
      dist,
    });
  };

  for (const h of nomHosp) addMedical(h, 'hospital');
  for (const k of nomKlinik) addMedical(k, 'clinic');
  for (const h of photHosp) addMedical(h, 'hospital');
  for (const k of photKlinik) addMedical(k, 'clinic');

  if (Array.isArray(overpassElements)) {
    for (const el of overpassElements) {
      const lat = Number(el.lat ?? el.center?.lat);
      const lon = Number(el.lon ?? el.center?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const tags = el.tags || {};
      const rawName = tags.name || tags['name:ms'] || tags['name:en'];
      if (!rawName) continue;
      const area = [tags['addr:street'], tags['addr:suburb'] || tags['addr:city']].filter(Boolean).join(', ');
      addMedical({
        id: `osm-med-${el.id || `${lat}-${lon}`}`,
        name: area ? `${rawName}, ${area}` : rawName,
        shortName: rawName,
        subtitle: area || 'Perkhidmatan Perubatan',
        lat,
        lon,
        category: 'hospital_clinic',
      });
    }
  }

  allMedical.sort((a, b) => a.dist - b.dist);

  // 1. Semak dalam Radius 4 km: 3 Hospital dan 20 Klinik
  const within4km = allMedical.filter((m) => m.dist <= 4_000);
  const hospitals4km = sortAndDedupeByDistance(
    within4km.filter((m) => m.kind === 'hospital').map((m) => m.place),
    refLat,
    refLon,
    4_000
  );
  const clinics4km = sortAndDedupeByDistance(
    within4km.filter((m) => m.kind === 'clinic').map((m) => m.place),
    refLat,
    refLon,
    4_000
  );

  if (hospitals4km.length >= 3 && clinics4km.length >= 20) {
    const res4km: ProgressiveSearchResult = {
      places: [...hospitals4km.slice(0, 3), ...clinics4km.slice(0, 20)],
      radiusTier: 'Radius 4 km²',
    };
    searchCache.set(cacheKey, res4km);
    return res4km;
  }

  // 2. Jika tidak mencukupi dalam 4 km, cari 4 Hospital dan 30 Klinik dalam Radius 10 km
  if (onStageChange) {
    onStageChange('Tidak mencukupi dalam 4 km. Mencari 4 Hospital & 30 Klinik dalam radius 10 km²...');
  }
  const within10km = allMedical.filter((m) => m.dist <= 10_000);
  const hospitals10km = sortAndDedupeByDistance(
    within10km.filter((m) => m.kind === 'hospital').map((m) => m.place),
    refLat,
    refLon,
    10_000
  );
  const clinics10km = sortAndDedupeByDistance(
    within10km.filter((m) => m.kind === 'clinic').map((m) => m.place),
    refLat,
    refLon,
    10_000
  );

  if (hospitals10km.length >= 4 && clinics10km.length >= 30) {
    const res10km: ProgressiveSearchResult = {
      places: [...hospitals10km.slice(0, 4), ...clinics10km.slice(0, 30)],
      radiusTier: 'Radius 10 km²',
    };
    searchCache.set(cacheKey, res10km);
    return res10km;
  }

  // 3. Jika tiada dalam 10 km, cari dalam Radius 40 km (4 Hospital dan 30 Klinik)
  if (onStageChange) {
    onStageChange('Membesarkan carian 4 Hospital & 30 Klinik dalam radius 40 km²...');
  }
  const fallbackMed = getNearbyCategoryFallbacks('hospital_clinic', refLat, refLon);
  for (const fb of fallbackMed) addMedical(fb);

  const hospitals40km = sortAndDedupeByDistance(
    allMedical.filter((m) => m.kind === 'hospital').map((m) => m.place),
    refLat,
    refLon,
    40_000
  ).slice(0, 4);
  const clinics40km = sortAndDedupeByDistance(
    allMedical.filter((m) => m.kind === 'clinic').map((m) => m.place),
    refLat,
    refLon,
    40_000
  ).slice(0, 30);

  const res40km: ProgressiveSearchResult = {
    places: [...hospitals40km, ...clinics40km],
    radiusTier: 'Radius 40 km²',
  };
  searchCache.set(cacheKey, res40km);
  return res40km;
}

async function searchGenericPoiCategory25(
  categoryKey: string,
  refLat: number,
  refLon: number,
  signal?: AbortSignal,
  onStageChange?: (stageText: string) => void
): Promise<ProgressiveSearchResult> {
  const normKey = (categoryKey || '').toLowerCase();
  const cacheKey = `poi-generic-25-v5|${normKey}|${refLat.toFixed(3)}|${refLon.toFixed(3)}`;
  if (searchCache.has(cacheKey)) {
    return searchCache.get(cacheKey)!;
  }

  let overpassTagSelector = '';
  const photonKeywords: string[] = [];
  const nominatimQueries: string[] = [];

  switch (normKey) {
    case 'atm':
      overpassTagSelector = '["amenity"~"atm|bank"]';
      photonKeywords.push('atm', 'maybank', 'cimb', 'public bank');
      nominatimQueries.push('atm', 'maybank');
      break;
    case 'bank':
      overpassTagSelector = '["amenity"="bank"]';
      photonKeywords.push('bank', 'maybank', 'cimb', 'public bank', 'rhb');
      nominatimQueries.push('bank', 'cimb');
      break;
    case 'groceries':
      overpassTagSelector = '["shop"~"supermarket|convenience|grocery"]';
      photonKeywords.push('supermarket', 'pasar raya', 'grocer', 'speedmart');
      nominatimQueries.push('supermarket', 'groceries');
      break;
    case 'shopping':
      overpassTagSelector = '["shop"~"mall|department_store"]';
      photonKeywords.push('shopping mall', 'mall', 'pusat beli-belah');
      nominatimQueries.push('mall', 'shopping');
      break;
    case 'workshop':
    case 'motorcar_services':
      overpassTagSelector = '["shop"~"car_repair|car_parts"]';
      photonKeywords.push('bengkel kereta', 'car repair', 'servis kereta');
      nominatimQueries.push('car repair', 'bengkel');
      break;
    case 'toilet':
    case 'toilets':
      overpassTagSelector = '["amenity"~"toilets|toilet|restroom"]';
      photonKeywords.push('toilets', 'public toilet', 'tandas awam', 'restroom');
      nominatimQueries.push('toilets', 'public toilet', 'tandas');
      break;
    case 'restaurant':
    case 'food':
      overpassTagSelector = '["amenity"~"restaurant|fast_food|cafe|food_court|foodcourt|warung|kopitiam|seafood restaurant|seafood_restaurant|seafood|kedai makan|kedai_makan|selera|cafeteria|cake"]';
      photonKeywords.push('restaurant', 'fast food', 'cafe', 'food court', 'warung', 'kopitiam', 'seafood', 'kedai makan', 'selera', 'cafeteria', 'cake');
      nominatimQueries.push('restaurant', 'fast food', 'cafe', 'food court', 'warung', 'kopitiam', 'seafood', 'kedai makan', 'selera', 'cafeteria', 'cake');
      break;
    default:
      overpassTagSelector = `["amenity"~"${normKey}"]`;
      photonKeywords.push(normKey);
      nominatimQueries.push(normKey);
      break;
  }

  if (onStageChange) {
    onStageChange(`Mencari data ${categoryKey} dalam radius 10 km² (minimum 25 tempat)...`);
  }

  const fetchPlacesAtRadius = async (radiusMeters: number): Promise<Place[]> => {
    const delta = radiusMeters / 111_320;
    const nomPromises = nominatimQueries.map((q) =>
      fetchNominatimWithBounds(q, refLat, refLon, delta, signal, null, 35).catch(() => [] as Place[])
    );
    const photonPromises = photonKeywords.map((kw) =>
      fetchPhotonWithCoords(kw, refLat, refLon, signal, 20).catch(() => [] as Place[])
    );
    const overpassQuery = `[out:json][timeout:5];(node${overpassTagSelector}(around:${radiusMeters},${refLat},${refLon});way${overpassTagSelector}(around:${radiusMeters},${refLat},${refLon}););out center 150;`;

    const [overpassElements, nomResults, ...photonBatches] = await Promise.all([
      fetchOverpassElements(overpassQuery, signal).catch(() => []),
      Promise.all(nomPromises).then((r) => r.flat()),
      ...photonPromises,
    ]);

    const osmList: Place[] = [];
    if (Array.isArray(overpassElements)) {
      for (const el of overpassElements) {
        const lat = Number(el.lat ?? el.center?.lat);
        const lon = Number(el.lon ?? el.center?.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const tags = el.tags || {};
        const defaultCategoryLabel =
          normKey === 'toilet' || normKey === 'toilets'
            ? 'Tandas Awam'
            : normKey === 'atm'
            ? 'ATM Berhampiran'
            : '';
        const name =
          tags.name ||
          tags['name:ms'] ||
          tags['name:en'] ||
          tags.brand ||
          tags.operator ||
          defaultCategoryLabel;
        if (!name) continue;
        const street = tags['addr:street'];
        const city = tags['addr:city'] || tags['addr:suburb'] || tags['addr:district'];
        const areaParts = [street, city].filter(Boolean);
        const subtitle =
          areaParts.length > 0
            ? areaParts.join(', ')
            : `${name} · ${lat.toFixed(4)}, ${lon.toFixed(4)}`;
        osmList.push({
          id: `osm-gen-${el.id || `${lat}-${lon}`}`,
          name: street ? `${name}, ${street}` : name,
          shortName: name,
          subtitle,
          lat,
          lon,
          category: normKey,
        });
      }
    }

    const merged = sortAndDedupeByDistance(
      [...nomResults, ...osmList, ...photonBatches.flat()],
      refLat,
      refLon,
      radiusMeters
    );
    return merged;
  };

  const places10km = await fetchPlacesAtRadius(10_000);

  if (places10km.length >= 25) {
    const res10: ProgressiveSearchResult = {
      places: places10km.slice(0, 100),
      radiusTier: 'Radius 10 km²',
    };
    searchCache.set(cacheKey, res10);
    return res10;
  }

  if (onStageChange) {
    onStageChange(`Kurang daripada 25 senarai dalam 10 km². Membesarkan radius kepada 30 km²...`);
  }
  const places30km = await fetchPlacesAtRadius(30_000);
  const categoryFallbacks = getNearbyCategoryFallbacks(normKey, refLat, refLon);
  const mergedWithFallbacks = sortAndDedupeByDistance(
    [...places30km, ...places10km, ...categoryFallbacks],
    refLat,
    refLon,
    30_000
  );
  const finalPlaces =
    mergedWithFallbacks.length > 0
      ? mergedWithFallbacks.slice(0, 100)
      : categoryFallbacks;
  const res30: ProgressiveSearchResult = {
    places: finalPlaces,
    radiusTier: places10km.length >= 15 ? 'Radius 10 km²' : 'Radius 30 km²',
  };
  searchCache.set(cacheKey, res30);
  return res30;
}

const GRAB_CATEGORY_QUERY_MAP: Record<string, string> = {
  gas: 'Stesen Minyak Petronas Shell Petron BHPetrol Caltex',
  restaurant: 'Restoran Kedai Makan Kafe',
  attraction: 'Tempat Menarik Pelancongan Muzium Taman',
  hotel: 'Hotel Resort Homestay Penginapan',
  mosque: 'Masjid Surau',
  hospital_clinic: 'Hospital Klinik Kesihatan Perubatan',
  clinic: 'Klinik Hospital',
  ev_charging: 'EV Charging Station Pengecas EV',
  atm: 'ATM Bank',
  bank: 'Bank',
  groceries: 'Pasaraya Supermarket Kedai Runcit',
  shopping: 'Shopping Mall Pusat Beli-belah',
  workshop: 'Bengkel Kereta Servis Tayar',
  parking: 'Tempat Letak Kereta Parkir Awam',
  pharmacy: 'Farmasi',
  police: 'Balai Polis',
  school: 'Sekolah Universiti Kolej',
  post_office: 'Pejabat Pos Kurier',
};

export async function searchPoiByCategory(
  categoryKey: string,
  _searchTerm: string,
  refLat: number,
  refLon: number,
  signal?: AbortSignal,
  onStageChange?: (stageText: string) => void
): Promise<ProgressiveSearchResult> {
  const normKey = (categoryKey || '').toLowerCase();

  // Jika peranti sedang offline tetapi mempunyai Peta Offline, terus pulangkan POI kategori offline tersimpan
  if (
    typeof navigator !== 'undefined' &&
    !navigator.onLine &&
    hasDownloadedOfflineMaps()
  ) {
    const offlineCatPlaces = searchOfflineDownloadedPlaces(
      '',
      refLat,
      refLon,
      normKey
    );
    return {
      places: offlineCatPlaces,
      radiusTier: 'Mod Offline (Peta Tersimpan)',
    };
  }

  const runOsmCategorySearch = (): Promise<ProgressiveSearchResult> => {
    if (normKey === 'gas') {
      return searchGasStations25(refLat, refLon, signal, onStageChange);
    }
    if (normKey === 'restaurant') {
      return searchRestaurants15(refLat, refLon, signal, onStageChange);
    }
    if (normKey === 'attraction') {
      return searchAttractions25(refLat, refLon, signal, onStageChange);
    }
    if (normKey === 'hotel') {
      return searchHotels25(refLat, refLon, signal, onStageChange);
    }
    if (normKey === 'mosque') {
      return searchMosquesAndSurau(refLat, refLon, signal, onStageChange);
    }
    if (normKey === 'hospital_clinic' || normKey === 'clinic') {
      return searchHospitalsAndClinics(refLat, refLon, signal, onStageChange);
    }
    if (normKey === 'ev_charging') {
      return searchEvCharging40km(refLat, refLon, signal, onStageChange);
    }
    // Kategori POI lain (ATM, Bank, Groceries, Shopping, Workshop, dll)
    return searchGenericPoiCategory25(normKey, refLat, refLon, signal, onStageChange);
  };

  const grabQuery =
    (_searchTerm || '').trim() || GRAB_CATEGORY_QUERY_MAP[normKey] || normKey;

  // Carian hibrid serentak: GrabMaps Place Index (jika GRAB_API_KEY diisi) + Carian OSM sedia ada
  const [grabPlaces, osmResult] = await Promise.all([
    fetchGrabPlaceIndexForText(grabQuery, refLat, refLon, signal, 25, ['MYS']).catch(
      (err) => {
        if (
          signal?.aborted ||
          (err instanceof DOMException && err.name === 'AbortError')
        ) {
          throw err;
        }
        return [] as Place[];
      }
    ),
    runOsmCategorySearch(),
  ]);

  if (grabPlaces.length === 0) {
    // Pastikan setiap hasil OSM juga mempunyai distanceMeters (Haversine) dan disusun terdekat -> terjauh
    const sortedOsm = sortAndDedupeByDistance(osmResult.places, refLat, refLon);
    if (sortedOsm.length > 0) {
      cachePlacesForOfflineUse(sortedOsm.slice(0, 15));
      return {
        ...osmResult,
        places: sortedOsm,
      };
    }
    if (hasDownloadedOfflineMaps()) {
      const offlineCatPlaces = searchOfflineDownloadedPlaces(
        '',
        refLat,
        refLon,
        normKey
      );
      if (offlineCatPlaces.length > 0) {
        return {
          places: offlineCatPlaces,
          radiusTier: 'Mod Offline (Peta Tersimpan)',
        };
      }
    }
    return {
      ...osmResult,
      places: [],
    };
  }

  // Gabungkan keputusan GrabMaps (diutamakan dahulu supaya penapisan < 30m mengekalkan rekod GrabMaps)
  // bersama hasil OSM sedia ada, buang duplikat < 30 meter, dan susun mengikut jarak Haversine terdekat ke terjauh
  const mergedAndSorted = sortAndDedupeByDistance(
    [...grabPlaces, ...osmResult.places],
    refLat,
    refLon
  );

  if (mergedAndSorted.length > 0) {
    cachePlacesForOfflineUse(mergedAndSorted.slice(0, 15));
  }

  return {
    ...osmResult,
    places: mergedAndSorted,
  };
}

/**
 * Panggilan mudah untuk memulangkan senarai Place[] bagi kategori POI
 */
export async function fetchCategoryPOI(
  categoryKey: string,
  userLat: number,
  userLon: number,
  signal?: AbortSignal
): Promise<Place[]> {
  const result = await searchPoiByCategory(categoryKey, '', userLat, userLon, signal);
  return result.places;
}

export async function reverseGeocode(lat: number, lon: number): Promise<Place> {
  const fallbackName = `Titik Peta (${lat.toFixed(4)}, ${lon.toFixed(4)})`;

  try {
    const url = new URL(`${NOMINATIM_BASE_URL}/reverse`);
    url.search = new URLSearchParams({
      lat: String(lat),
      lon: String(lon),
      format: 'jsonv2',
      zoom: '18',
      'accept-language': 'ms,en',
    }).toString();

    const response = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      return {
        name: fallbackName,
        shortName: fallbackName,
        subtitle: `${lat.toFixed(4)}, ${lon.toFixed(4)}`,
        lat,
        lon,
      };
    }

    const data = await response.json();
    const displayName = data?.display_name
      ? String(data.display_name)
      : fallbackName;
    const { shortName, subtitle } = extractShortNameAndSubtitle(displayName);

    return {
      id: data?.place_id ? String(data.place_id) : `${lat}-${lon}`,
      name: displayName,
      shortName,
      subtitle,
      lat,
      lon,
    };
  } catch {
    return {
      name: fallbackName,
      shortName: fallbackName,
      subtitle: `${lat.toFixed(4)}, ${lon.toFixed(4)}`,
      lat,
      lon,
    };
  }
}
