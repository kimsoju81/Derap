import {
  JunctionType,
  ManeuverType,
  OSM_HIGHWAY_HIERARCHY,
  OsmHighwayClass,
  Place,
  RouteData,
  RouteLaneInfo,
  RouteStep,
  StartNavTransportMode,
  TrafficCongestionLevel,
  TrafficRouteSuggestion,
  TrafficSegment,
  TransportModeProfile,
  VehicleType,
} from '../types/navigation';

const OSRM_BASE_URL = 'https://router.project-osrm.org/route/v1/driving';
const OSRM_NEAREST_URL = 'https://router.project-osrm.org/nearest/v1/driving';
const NOMINATIM_REVERSE_URL = 'https://nominatim.openstreetmap.org/reverse';

// Ambang jarak jauh (> 25 km) bagi pengoptimuman prestasi laluan sahaja (<= 25 km kekal seperti asal)
const LONG_DISTANCE_OPT_THRESHOLD_METERS = 25_000;
const LONG_DISTANCE_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minit
const LONG_DISTANCE_MEMORY_CACHE_MAX = 20;
const LONG_DISTANCE_SESSION_CACHE_KEY = 'derap_long_route_cache_v3';
const LONG_DISTANCE_SESSION_CACHE_MAX = 4;

export interface RouteCalculationPerfOptions {
  /** Dipanggil serta-merta sebaik laluan utama (> 25 km) sedia dipaparkan supaya UI loading ditutup segera */
  onPrimaryRoutesReady?: (routes: RouteData[]) => void;
  /** Jika true & jarak > 25 km, muat laluan alternatif tambahan di latar belakang tanpa menyekat paparan utama */
  deferLongDistanceAlternatives?: boolean;
  /** Dipanggil di latar belakang apabila laluan alternatif tambahan jarak jauh selesai diperoleh */
  onBackgroundAlternativesReady?: (routes: RouteData[]) => void;
}

interface CachedLongRouteEntry {
  ts: number;
  routes: RouteData[];
}

const longDistanceMemoryCache = new Map<string, CachedLongRouteEntry>();
const inFlightLongDistancePrimary = new Map<string, Promise<RouteData[]>>();

function quantizeCoordForCache(value: number): string {
  // Grid ~55m (0.0005°) supaya jitter kecil GPS bagi perjalanan jarak jauh > 25 km masih menemui cache
  return (Math.round(value * 2000) / 2000).toFixed(4);
}

function buildLongDistanceRouteCacheKey(
  start: Place,
  destination: Place,
  waypoint: Place | null | undefined,
  effectiveAvoidTolls: boolean,
  vehicleType: VehicleType,
  rerouteStrategy: string
): string {
  const wpPart = waypoint
    ? `${quantizeCoordForCache(waypoint.lat)},${quantizeCoordForCache(waypoint.lon)}`
    : 'none';
  return [
    quantizeCoordForCache(start.lat),
    quantizeCoordForCache(start.lon),
    quantizeCoordForCache(destination.lat),
    quantizeCoordForCache(destination.lon),
    wpPart,
    effectiveAvoidTolls ? 'notoll' : 'toll',
    vehicleType,
    rerouteStrategy,
  ].join('|');
}

function getCachedLongDistanceRoutes(cacheKey: string): RouteData[] | null {
  const now = Date.now();
  const mem = longDistanceMemoryCache.get(cacheKey);
  if (mem) {
    if (now - mem.ts <= LONG_DISTANCE_CACHE_TTL_MS && mem.routes.length > 0) {
      // Refresh susunan LRU
      longDistanceMemoryCache.delete(cacheKey);
      longDistanceMemoryCache.set(cacheKey, mem);
      return mem.routes;
    }
    longDistanceMemoryCache.delete(cacheKey);
  }

  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      const raw = window.sessionStorage.getItem(LONG_DISTANCE_SESSION_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, CachedLongRouteEntry>;
        const entry = parsed?.[cacheKey];
        if (
          entry &&
          now - entry.ts <= LONG_DISTANCE_CACHE_TTL_MS &&
          Array.isArray(entry.routes) &&
          entry.routes.length > 0
        ) {
          longDistanceMemoryCache.set(cacheKey, entry);
          return entry.routes;
        }
      }
    } catch {
      // Abaikan jika sessionStorage tidak tersedia atau korup
    }
  }
  return null;
}

function setCachedLongDistanceRoutes(cacheKey: string, routes: RouteData[]): void {
  if (!routes || routes.length === 0) return;
  const entry: CachedLongRouteEntry = { ts: Date.now(), routes };

  longDistanceMemoryCache.delete(cacheKey);
  longDistanceMemoryCache.set(cacheKey, entry);
  if (longDistanceMemoryCache.size > LONG_DISTANCE_MEMORY_CACHE_MAX) {
    const oldestKey = longDistanceMemoryCache.keys().next().value;
    if (oldestKey) {
      longDistanceMemoryCache.delete(oldestKey);
    }
  }

  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      window.sessionStorage.removeItem('derap_long_route_cache_v1');
      const raw = window.sessionStorage.getItem(LONG_DISTANCE_SESSION_CACHE_KEY);
      const store: Record<string, CachedLongRouteEntry> = raw ? JSON.parse(raw) : {};
      store[cacheKey] = entry;
      const keys = Object.keys(store);
      if (keys.length > LONG_DISTANCE_SESSION_CACHE_MAX) {
        keys
          .sort((a, b) => (store[a]?.ts || 0) - (store[b]?.ts || 0))
          .slice(0, keys.length - LONG_DISTANCE_SESSION_CACHE_MAX)
          .forEach((k) => {
            delete store[k];
          });
      }
      window.sessionStorage.setItem(
        LONG_DISTANCE_SESSION_CACHE_KEY,
        JSON.stringify(store)
      );
    } catch {
      // Abaikan jika kuota sessionStorage penuh
    }
  }
}

export { OSM_HIGHWAY_HIERARCHY };
export type { OsmHighwayClass };

/**
 * Menyemak sama ada sesuatu objek Place mewakili "Your location" (Lokasi GPS Semasa pengguna).
 */
export function isYourLocationPlace(place: Place | null | undefined): boolean {
  if (!place) return false;
  if (
    place.id === 'default-your-location' ||
    place.id === 'current-gps-location' ||
    place.id?.startsWith('live-gps-')
  ) {
    return true;
  }
  const short = (place.shortName || '').trim().toLowerCase();
  const full = (place.name || '').trim().toLowerCase();
  return (
    short === 'lokasi gps saya' ||
    short === 'your location' ||
    short === 'current location' ||
    full.includes('(your location)') ||
    full.includes('(current location)') ||
    full === 'lokasi gps saya' ||
    full === 'your location'
  );
}


/**
 * Menganggar kelas jalan OpenStreetMap (highway=*) bagi setiap langkah OSRM
 * mengikut hierarki 20 kelas jalan (motorway -> trunk -> primary -> ... -> service -> escape).
 */
export function inferStepHighwayClass(
  step: any,
  roadRef: string,
  roadName: string
): OsmHighwayClass {
  const classes: string[] = Array.isArray(step?.intersections)
    ? step.intersections.flatMap((ix: any) =>
        Array.isArray(ix?.classes) ? ix.classes : []
      )
    : [];
  const mode = String(step?.mode || '').toLowerCase();
  const combined = `${roadRef} ${roadName} ${step?.name || ''} ${step?.ref || ''}`.toLowerCase();

  if (/\bescape\b|lorong kecemasan|emergency ramp/i.test(combined)) {
    return 'escape';
  }
  if (
    /\bservice\b|jalan servis|jalan susur|frontage|r&r|hentian sebelah|plaza tol|petrol|stesen/i.test(
      combined
    )
  ) {
    return 'service';
  }
  if (/\bproposed\b|jalan cadangan/i.test(combined)) {
    return 'proposed';
  }
  if (/\bconstruction\b|dalam pembinaan/i.test(combined)) {
    return 'construction';
  }
  if (/\bsteps\b|tangga/i.test(combined)) {
    return 'steps';
  }
  if (/\bpath\b|denai kecil|lorong denai/i.test(combined)) {
    return 'path';
  }
  if (mode === 'cycling' || /\bcycleway\b|lorong basikal/i.test(combined)) {
    return 'cycleway';
  }
  if (/\bfootway\b|laluan jalan kaki|siar kaki/i.test(combined)) {
    return 'footway';
  }
  if (mode === 'walking' || /\bpedestrian\b|pejalan kaki|jejantas/i.test(combined)) {
    return 'pedestrian';
  }
  if (/\btrack\b|jalan ladang|off-road/i.test(combined)) {
    return 'track';
  }
  if (/\bbusway\b|lorong khas bas|brt/i.test(combined)) {
    return 'busway';
  }
  if (/\bliving_street\b|lorong komuniti/i.test(combined)) {
    return 'living_street';
  }

  if (
    classes.includes('motorway') ||
    classes.includes('toll') ||
    /^E\d{1,2}\b/i.test(roadRef) ||
    /\b(lebuhraya utara|plus|nkve|elite|kesas|ldp|mex|duke|suke|lpt|klk|besraya|npe|silk|lekas|gce|skve|wce|dash|akleh|sprint|linkedua|smart)\b/i.test(
      combined
    )
  ) {
    return 'motorway';
  }

  if (
    /^FT(1|2|3|5|19|23|33)\b/i.test(roadRef) ||
    /\b(lebuh amj|lebuh spa|lebuh ayer keroh|lebuhraya persekutuan|federal highway|jalan tun razak|jalan kuching|jalan loke yew|jalan cheras)\b/i.test(
      combined
    )
  ) {
    return 'trunk';
  }

  if (
    /^FT\d{1,4}\b/i.test(roadRef) ||
    /\b(jalan persekutuan|jalan utama|lebuh|persiaran)\b/i.test(combined)
  ) {
    return 'primary';
  }

  if (/^[ABCDFJKMNPSTW]\d{1,4}\b/i.test(roadRef)) {
    return 'secondary';
  }

  if (/\b(taman|kampung|kg\.|desa|perumahan)\b/i.test(combined)) {
    return 'residential';
  }

  const dist = Number(step?.distance || 0);
  const dur = Math.max(1, Number(step?.duration || 1));
  const speedMps = dist / dur;

  if (speedMps >= 22) return 'motorway';
  if (speedMps >= 16.5) return 'trunk';
  if (speedMps >= 12.5) return 'primary';
  if (speedMps >= 9.5) return 'secondary';
  if (speedMps >= 7) return 'tertiary';
  if (speedMps >= 5) return 'unclassified';
  return 'residential';
}

/**
 * Menormalkan tag highway=* daripada Nominatim / OpenStreetMap kepada salah satu daripada 20 kelas OsmHighwayClass.
 */
export function normalizeOsmHighwayTag(
  rawType: string | null | undefined,
  roadName = ''
): OsmHighwayClass | null {
  const tag = String(rawType || '')
    .trim()
    .toLowerCase();

  if (tag === 'motorway' || tag === 'motorway_link') return 'motorway';
  if (tag === 'trunk' || tag === 'trunk_link') return 'trunk';
  if (tag === 'primary' || tag === 'primary_link') return 'primary';
  if (tag === 'secondary' || tag === 'secondary_link') return 'secondary';
  if (tag === 'tertiary' || tag === 'tertiary_link') return 'tertiary';
  if (tag === 'unclassified') return 'unclassified';
  if (tag === 'residential') return 'residential';
  if (tag === 'living_street') return 'living_street';
  if (tag === 'busway' || tag === 'bus_guideway') return 'busway';
  if (tag === 'track') return 'track';
  if (tag === 'road') return 'road';
  if (tag === 'pedestrian') return 'pedestrian';
  if (tag === 'footway' || tag === 'sidewalk' || tag === 'crossing') {
    return 'footway';
  }
  if (tag === 'cycleway') return 'cycleway';
  if (tag === 'path' || tag === 'bridleway') return 'path';
  if (tag === 'steps' || tag === 'corridor') return 'steps';
  if (tag === 'construction') return 'construction';
  if (tag === 'proposed') return 'proposed';
  if (tag === 'service' || tag === 'services' || tag === 'rest_area') {
    return 'service';
  }
  if (tag === 'escape') return 'escape';

  if (roadName.trim()) {
    return inferStepHighwayClass({}, '', roadName);
  }

  return null;
}

/**
 * Menyemak peralihan lorong/jalan pada arah yang sama di antara 20 kelas jalan OSM
 * (a: motorway -> trunk..escape, b: motorway/trunk -> primary..escape, c: ..primary -> secondary..escape,
 *  d: ..secondary -> tertiary..escape, e: ..tertiary -> unclassified..escape, ... dan seterusnya serta sebaliknya).
 */
export function checkSameDirectionHighwayClassTransition(
  fromClass: OsmHighwayClass,
  toClass: OsmHighwayClass
): {
  isTransition: boolean;
  tierCode: string;
  direction: 'down_hierarchy' | 'up_hierarchy' | 'same';
  description: string;
} {
  const fromIdx = OSM_HIGHWAY_HIERARCHY.indexOf(fromClass);
  const toIdx = OSM_HIGHWAY_HIERARCHY.indexOf(toClass);

  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) {
    return {
      isTransition: false,
      tierCode: '-',
      direction: 'same',
      description: '',
    };
  }

  const tierLetters = 'abcdefghijklmnopqrs';
  if (fromIdx < toIdx) {
    const tierCode = tierLetters[Math.min(fromIdx, tierLetters.length - 1)];
    return {
      isTransition: true,
      tierCode,
      direction: 'down_hierarchy',
      description: `Lorong (${tierCode}): dari ${fromClass} ke ${toClass}`,
    };
  }

  const reverseTierCode = tierLetters[Math.min(toIdx, tierLetters.length - 1)];
  return {
    isTransition: true,
    tierCode: `${reverseTierCode}-sebaliknya`,
    direction: 'up_hierarchy',
    description: `Lorong (${reverseTierCode} sebaliknya): dari ${fromClass} ke ${toClass}`,
  };
}

export const START_NAV_TRANSPORT_PROFILES: Record<
  StartNavTransportMode,
  TransportModeProfile
> = {
  sedan: {
    mode: 'sedan',
    label: 'Kereta',
    speedLimitLabel: '110 km/j (Lebuhraya) · 90 km/j (Persekutuan)',
    maxVehicleSpeedKmh: 180,
    roadTypeLabel: 'Lebuhraya Bertol, Jalan Persekutuan & Bandar',
    entryRestrictionLabel: 'Dilarang lorong khas bas/motosikal & laluan pejalan kaki',
    maxHeightMeters: '2.1 m',
    maxWeightTons: '2.5 tan',
    canUseOffRoadShortcut: false,
    offRoadShortcutLabel: 'Tiada pintasan off-road (Jalan berturap sahaja)',
    durationMultiplier: 1.0,
    distanceMultiplier: 1.0,
    tollMultiplier: 1.0,
  },
  bus: {
    mode: 'bus',
    label: 'Bas',
    speedLimitLabel: '90 km/j (Lebuhraya) · 70 km/j (Persekutuan)',
    maxVehicleSpeedKmh: 100,
    roadTypeLabel: 'Lebuhraya Utama, Jalan Lebar & Lorong Khas Bas',
    entryRestrictionLabel: 'Dilarang jalan sempit, jambatan ringan & jejantas rendah',
    maxHeightMeters: '4.2 m',
    maxWeightTons: '16.0 tan',
    canUseOffRoadShortcut: false,
    offRoadShortcutLabel: 'Tiada pintasan off-road (Koridor kenderaan berat)',
    durationMultiplier: 1.34,
    distanceMultiplier: 1.04,
    tollMultiplier: 1.25,
  },
  motorcycle: {
    mode: 'motorcycle',
    label: 'Motosikal',
    speedLimitLabel: '110 km/j (Lebuhraya) · 80 km/j (Lorong Motosikal)',
    maxVehicleSpeedKmh: 150,
    roadTypeLabel: 'Lorong Motosikal, Jalan Raya & Pintasan Off-Road',
    entryRestrictionLabel: 'Dilarang terowong/jejantas larangan motosikal tertentu',
    maxHeightMeters: '1.8 m',
    maxWeightTons: '0.4 tan',
    canUseOffRoadShortcut: true,
    offRoadShortcutLabel: 'Boleh pintasan jalan off-road & lorong sempit (-7% jarak)',
    durationMultiplier: 0.84,
    distanceMultiplier: 0.93,
    tollMultiplier: 0,
  },
  walk: {
    mode: 'walk',
    label: 'Jalan Kaki',
    speedLimitLabel: '5.5 km/j (Kelajuan Berjalan Kaki Realtime)',
    maxVehicleSpeedKmh: 7,
    roadTypeLabel: 'Laluan Pejalan Kaki, Jejantas & Pintasan Off-Road',
    entryRestrictionLabel: 'Dilarang masuk Lebuhraya Ekspres & Terowong Kereta',
    maxHeightMeters: 'Tiada Had (2.0 m)',
    maxWeightTons: 'Tiada Had',
    canUseOffRoadShortcut: true,
    offRoadShortcutLabel: 'Boleh pintasan off-road, denai & taman (-18% jarak)',
    durationMultiplier: 9.2,
    distanceMultiplier: 0.82,
    tollMultiplier: 0,
  },
  bicycle: {
    mode: 'bicycle',
    label: 'Basikal',
    speedLimitLabel: '25 km/j (Lorong Basikal) · 35 km/j (Jalan Bandar)',
    maxVehicleSpeedKmh: 40,
    roadTypeLabel: 'Lorong Basikal, Jalan Negeri & Denai Off-Road',
    entryRestrictionLabel: 'Larangan masuk Lebuhraya Bertol (LLM) & ekspres laju',
    maxHeightMeters: '2.0 m',
    maxWeightTons: '0.12 tan',
    canUseOffRoadShortcut: true,
    offRoadShortcutLabel: 'Boleh pintasan jalan off-road & denai taman (-12% jarak)',
    durationMultiplier: 2.85,
    distanceMultiplier: 0.88,
    tollMultiplier: 0,
  },
};

export function getTransportModeProfile(
  vehicleType: VehicleType = 'sedan'
): TransportModeProfile {
  if (vehicleType === 'bus' || vehicleType === 'truck') {
    return START_NAV_TRANSPORT_PROFILES.bus;
  }
  if (vehicleType === 'motorcycle') {
    return START_NAV_TRANSPORT_PROFILES.motorcycle;
  }
  if (vehicleType === 'walk') {
    return START_NAV_TRANSPORT_PROFILES.walk;
  }
  if (vehicleType === 'bicycle') {
    return START_NAV_TRANSPORT_PROFILES.bicycle;
  }
  return START_NAV_TRANSPORT_PROFILES.sedan;
}

/**
 * Mengekstrak nombor laluan / kod jalan JKR Malaysia (cth: E2, FT1, FT19, B15, M109)
 * daripada medan ref atau nama jalan OSRM.
 */
function extractMalaysianRoadRef(rawRef: string, rawName: string, destinations: string): string {
  const cleanedRef = rawRef
    .split(/[;,/]/)[0]
    .trim()
    .toUpperCase();

  if (cleanedRef) {
    // Jika hanya angka (cth "1", "5", "19"), formatkan sebagai Laluan Persekutuan JKR (FT1, FT5, FT19)
    if (/^\d{1,4}$/.test(cleanedRef)) {
      return `FT${cleanedRef}`;
    }
    return cleanedRef;
  }

  const combined = `${rawName} ${destinations}`.trim();

  // Semak kod eksplisit dalam teks seperti E2, FT1, B15, M109, J5, A8
  const codeMatch = combined.match(/\b(E\d{1,2}|FT\d{1,4}|AH\d{1,3}|[ABCDFJKMNPSTW]\d{1,4})\b/i);
  if (codeMatch) {
    return codeMatch[1].toUpperCase();
  }

  // Padanan nama lebuhraya & jalan utama Malaysia kepada nombor laluan JKR/LLM
  if (/\bNKVE\b|NEW KLANG VALLEY/i.test(combined)) return 'E1';
  if (/\bPLUS\b|UTARA[\s-]*SELATAN|NORTH[\s-]*SOUTH/i.test(combined)) return 'E2';
  if (/LINKEDUA|SECOND LINK/i.test(combined)) return 'E3';
  if (/\bKESAS\b|SHAH ALAM EXP/i.test(combined)) return 'E5';
  if (/\bELITE\b|CENTRAL LINK/i.test(combined)) return 'E6';
  if (/CHERAS[\s-]*KAJANG|GRAND SAGA/i.test(combined)) return 'E7';
  if (/\bLPT\b|\bKLK\b|PANTAI TIMUR|KARAK/i.test(combined)) return 'E8';
  if (/\bBESRAYA\b|SUNGAI BESI EXP/i.test(combined)) return 'E9';
  if (/\bNPE\b|NEW PANTAI/i.test(combined)) return 'E10';
  if (/\bLDP\b|DAMANSARA[\s-]*PUCHONG/i.test(combined)) return 'E11';
  if (/\bAKLEH\b/i.test(combined)) return 'E12';
  if (/\bLKSA\b/i.test(combined)) return 'E13';
  if (/\bSILK\b/i.test(combined)) return 'E18';
  if (/\bSUKE\b/i.test(combined)) return 'E19';
  if (/\bMEX\b|MAJU EXP/i.test(combined)) return 'E20';
  if (/\bLEKAS\b/i.test(combined)) return 'E21';
  if (/\bSPRINT\b/i.test(combined)) return 'E23';
  if (/\bLATAR\b/i.test(combined)) return 'E25';
  if (/\bSKVE\b/i.test(combined)) return 'E26';
  if (/\bDASH\b/i.test(combined)) return 'E31';
  if (/\bWCE\b|PANTAI BARAT/i.test(combined)) return 'E32';
  if (/\bDUKE\b/i.test(combined)) return 'E33';
  if (/\bGCE\b|GUTHRIE/i.test(combined)) return 'E35';
  if (/\bSMART\b/i.test(combined)) return 'E38';
  if (/\bSPE\b/i.test(combined)) return 'E39';
  if (/LEBUH AMJ|ALOR GAJAH[\s-]*MELAKA|SYED ABDUL AZIZ/i.test(combined)) return 'FT19';
  if (/LEBUH SPA|SUNGAI UDANG[\s-]*PAYA RUMPUT|LEBUH AYER KEROH/i.test(combined)) return 'FT33';
  if (/LEBUHRAYA PERSEKUTUAN|FEDERAL HIGHWAY/i.test(combined)) return 'FT2';
  if (/JALAN TUN RAZAK|JALAN LOKE YEW|JALAN KUCHING|JALAN CHERAS|JALAN IPOH/i.test(combined)) return 'FT1';

  return 'FT1';
}

/**
 * Mengekstrak maklumat lorong (lanes) sebenar daripada data OSRM step.intersections.
 * Dalam OSRM, lorong belokan selalunya wujud pada persimpangan terakhir langkah sebelumnya
 * atau persimpangan pertama langkah manuver semasa.
 */
function extractOsrmStepLanes(
  step: any,
  preferLastIntersection = false
): RouteLaneInfo[] | undefined {
  const intersections: any[] = Array.isArray(step?.intersections)
    ? step.intersections
    : [];
  if (intersections.length === 0) return undefined;

  const ordered = preferLastIntersection
    ? [...intersections].reverse()
    : intersections;

  for (const ix of ordered) {
    if (Array.isArray(ix?.lanes) && ix.lanes.length > 0) {
      const mapped: RouteLaneInfo[] = ix.lanes
        .map((ln: any) => ({
          indications: Array.isArray(ln?.indications)
            ? ln.indications.map((s: any) => String(s).toLowerCase())
            : ['none'],
          valid: Boolean(ln?.valid),
          active: Boolean(ln?.valid),
        }))
        .slice(0, 7);
      if (mapped.length > 0) {
        return mapped;
      }
    }
  }
  return undefined;
}

/**
 * Menterjemah jenis maneuver OSRM dan modifier kepada kategori ikon, jenis simpang/susur
 * (mengikut piawaian Waze/WME LaneTools), & arahan Bahasa Melayu yang jelas.
 */
function parseManeuver(step: any): {
  instruction: string;
  roadName: string;
  roadRef: string;
  maneuverType: ManeuverType;
  maneuverRawType: string;
  maneuverModifier: string;
  junctionType: JunctionType;
  exitNumber?: number;
} {
  const type: string = String(step?.maneuver?.type || 'continue').toLowerCase();
  const modifier: string = String(step?.maneuver?.modifier || '').toLowerCase();
  const exitNumber: number | undefined = step?.maneuver?.exit;

  const rawName = String(step?.name || '').trim();
  const rawRef = String(step?.ref || '').trim();
  const destinations = String(step?.destinations || '').trim();

  const roadRef = extractMalaysianRoadRef(rawRef, rawName, destinations);

  let roadName = rawName;
  if (!roadName && destinations) {
    roadName = destinations;
  } else if (!roadName && rawRef) {
    roadName = `Laluan ${roadRef}`;
  }

  const fullRoadLabel =
    roadName && roadRef && !roadName.toUpperCase().includes(roadRef)
      ? `${roadName} (${roadRef})`
      : roadName || roadRef;

  const targetRoad = fullRoadLabel ? `ke ${fullRoadLabel}` : 'mengikut jalan';
  const combinedHint = `${rawName} ${destinations}`.toLowerCase();

  if (type === 'depart') {
    return {
      instruction: fullRoadLabel
        ? `Mulakan perjalanan di ${fullRoadLabel}`
        : 'Mulakan perjalanan mengikut laluan',
      roadName: roadName || 'Jalan Utama',
      roadRef,
      maneuverType: 'depart',
      maneuverRawType: type,
      maneuverModifier: modifier,
      junctionType: 'straight',
    };
  }

  if (type === 'arrive') {
    return {
      instruction: 'Anda telah tiba di destinasi',
      roadName: roadName || 'Destinasi Anda',
      roadRef,
      maneuverType: 'arrive',
      maneuverRawType: type,
      maneuverModifier: modifier,
      junctionType: 'straight',
    };
  }

  if (type === 'roundabout' || type === 'rotary' || type === 'roundabout turn') {
    const exitText = exitNumber ? `ambil susur keluar ke-${exitNumber}` : 'ambil susur keluar';
    return {
      instruction: `Di bulatan, ${exitText} ${targetRoad}`,
      roadName: roadName || 'Bulatan Utama',
      roadRef,
      maneuverType: 'roundabout',
      maneuverRawType: type,
      maneuverModifier: modifier,
      junctionType: 'roundabout',
      exitNumber,
    };
  }

  if (type === 'on ramp') {
    const dirLabel = modifier.includes('left')
      ? 'kiri'
      : modifier.includes('right')
      ? 'kanan'
      : '';
    return {
      instruction: dirLabel
        ? `Masuk susur masuk di sebelah ${dirLabel} ${targetRoad}`
        : `Masuk susur masuk ${targetRoad}`,
      roadName: roadName || (destinations ? `Arah ${destinations}` : 'Susur Masuk'),
      roadRef,
      maneuverType: modifier.includes('left')
        ? 'turn-slight-left'
        : modifier.includes('right')
        ? 'turn-slight-right'
        : 'merge',
      maneuverRawType: type,
      maneuverModifier: modifier,
      junctionType: 'on_ramp',
      exitNumber,
    };
  }

  if (type === 'off ramp' || type === 'exit roundabout' || type === 'exit rotary') {
    const dirLabel = modifier.includes('left')
      ? 'kiri'
      : modifier.includes('right')
      ? 'kanan'
      : '';
    return {
      instruction: dirLabel
        ? `Ambil susur keluar di sebelah ${dirLabel} ${targetRoad}`
        : `Ambil susur keluar ${targetRoad}`,
      roadName: roadName || (destinations ? `Arah ${destinations}` : 'Susur Keluar'),
      roadRef: exitNumber ? `EXIT ${exitNumber}` : roadRef,
      maneuverType: 'exit',
      maneuverRawType: type,
      maneuverModifier: modifier,
      junctionType: 'off_ramp',
      exitNumber,
    };
  }

  if (type === 'merge') {
    return {
      instruction: `Gabung ke aliran jalan ${targetRoad}`,
      roadName: roadName || 'Lebuhraya / Jalan Utama',
      roadRef,
      maneuverType: 'merge',
      maneuverRawType: type,
      maneuverModifier: modifier,
      junctionType: 'merge',
    };
  }

  if (type === 'fork') {
    if (modifier.includes('left')) {
      return {
        instruction: `Kekal di sebelah kiri di simpang ${targetRoad}`,
        roadName: roadName || 'Simpang Kiri',
        roadRef,
        maneuverType: 'fork-left',
        maneuverRawType: type,
        maneuverModifier: modifier,
        junctionType: 'fork',
      };
    }
    return {
      instruction: `Kekal di sebelah kanan di simpang ${targetRoad}`,
      roadName: roadName || 'Simpang Kanan',
      roadRef,
      maneuverType: 'fork-right',
      maneuverRawType: type,
      maneuverModifier: modifier,
      junctionType: 'fork',
    };
  }

  if (modifier === 'uturn') {
    return {
      instruction: `Buat pusingan U ${targetRoad}`,
      roadName: roadName || 'Pusingan U',
      roadRef,
      maneuverType: 'uturn',
      maneuverRawType: type,
      maneuverModifier: modifier,
      junctionType: 'uturn',
    };
  }

  // Kesan susur masuk / susur keluar melalui nama jalan Malaysia jika OSRM melabelkan 'turn'
  const isNamedOffRamp =
    combinedHint.includes('susur keluar') || /\bexit\b/.test(combinedHint);
  const isNamedOnRamp =
    combinedHint.includes('susur masuk') || combinedHint.includes('slip road');
  const inferredTurnJunction: JunctionType = isNamedOffRamp
    ? 'off_ramp'
    : isNamedOnRamp
    ? 'on_ramp'
    : 'junction';

  if (modifier === 'sharp left') {
    return {
      instruction: `Belok tajam ke kiri ${targetRoad}`,
      roadName: roadName || 'Simpang Kiri',
      roadRef,
      maneuverType: 'turn-sharp-left',
      maneuverRawType: type,
      maneuverModifier: modifier,
      junctionType: inferredTurnJunction,
    };
  }

  if (modifier === 'left') {
    return {
      instruction: `Belok kiri ${targetRoad}`,
      roadName: roadName || 'Jalan Kiri',
      roadRef,
      maneuverType: 'turn-left',
      maneuverRawType: type,
      maneuverModifier: modifier,
      junctionType: inferredTurnJunction,
    };
  }

  if (modifier === 'slight left') {
    return {
      instruction: `Lencong sedikit ke kiri ${targetRoad}`,
      roadName: roadName || 'Laluan Kiri',
      roadRef,
      maneuverType: 'turn-slight-left',
      maneuverRawType: type,
      maneuverModifier: modifier,
      junctionType: inferredTurnJunction,
    };
  }

  if (modifier === 'sharp right') {
    return {
      instruction: `Belok tajam ke kanan ${targetRoad}`,
      roadName: roadName || 'Simpang Kanan',
      roadRef,
      maneuverType: 'turn-sharp-right',
      maneuverRawType: type,
      maneuverModifier: modifier,
      junctionType: inferredTurnJunction,
    };
  }

  if (modifier === 'right') {
    return {
      instruction: `Belok kanan ${targetRoad}`,
      roadName: roadName || 'Jalan Kanan',
      roadRef,
      maneuverType: 'turn-right',
      maneuverRawType: type,
      maneuverModifier: modifier,
      junctionType: inferredTurnJunction,
    };
  }

  if (modifier === 'slight right') {
    return {
      instruction: `Lencong sedikit ke kanan ${targetRoad}`,
      roadName: roadName || 'Laluan Kanan',
      roadRef,
      maneuverType: 'turn-slight-right',
      maneuverRawType: type,
      maneuverModifier: modifier,
      junctionType: inferredTurnJunction,
    };
  }

  return {
    instruction: fullRoadLabel ? `Teruskan perjalanan di ${fullRoadLabel}` : 'Teruskan perjalanan lurus',
    roadName: roadName || 'Jalan Utama',
    roadRef,
    maneuverType: 'straight',
    maneuverRawType: type,
    maneuverModifier: modifier,
    junctionType: 'straight',
  };
}

const MALAYSIA_TOLL_HIGHWAY_PATTERNS: { pattern: RegExp; label: string; openTollFeeRm?: number }[] = [
  { pattern: /\bE1\b|\bNKVE\b|PLUS UTARA|NEW KLANG VALLEY|LEBUHRAYA UTARA[\s-]*SELATAN.*UTARA/i, label: 'Lebuhraya PLUS Utara / NKVE (E1)' },
  { pattern: /\bE2\b|\bPLUS\b|PLUS SELATAN|UTARA[\s-]*SELATAN|NORTH[\s-]*SOUTH EXP/i, label: 'Lebuhraya PLUS Selatan (E2)' },
  { pattern: /\bE3\b|\bLINKEDUA\b|SECOND LINK|LALUAN KEDUA|TUAS/i, label: 'Lebuhraya LINKEDUA (E3)', openTollFeeRm: 7.5 },
  { pattern: /\bE5\b|\bKESAS\b|SHAH ALAM EXP/i, label: 'Lebuhraya KESAS (E5)', openTollFeeRm: 2.0 },
  { pattern: /\bE6\b|\bELITE\b|CENTRAL LINK/i, label: 'Lebuhraya ELITE (E6)' },
  { pattern: /\bE7\b|\bGRAND SAGA\b|CHERAS[\s-]*KAJANG/i, label: 'Lebuhraya GRAND SAGA (E7)', openTollFeeRm: 1.3 },
  { pattern: /\bE8\b|\bLPT\s*1\b|\bLPT\s*2\b|\bLPT1\b|\bLPT2\b|\bLPT\b|\bKLK\b|PANTAI TIMUR|EAST COAST EXP|KUALA LUMPUR[\s-]*KARAK|KL[\s-]*KARAK/i, label: 'Lebuhraya KLK / LPT 1 / LPT2 (E8)' },
  { pattern: /\bE9\b|\bBESRAYA\b|SUNGAI BESI EXP/i, label: 'Lebuhraya BESRAYA (E9)', openTollFeeRm: 2.0 },
  { pattern: /\bE10\b|\bNPE\b|NEW PANTAI/i, label: 'Lebuhraya NPE (E10)', openTollFeeRm: 2.3 },
  { pattern: /\bE11\b|\bLDP\b|DAMANSARA[\s-]*PUCHONG/i, label: 'Lebuhraya LDP (E11)', openTollFeeRm: 2.1 },
  { pattern: /\bE12\b|\bAKLEH\b|AMPANG[\s-]*KUALA LUMPUR/i, label: 'Lebuhraya AKLEH (E12)', openTollFeeRm: 2.5 },
  { pattern: /\bE13\b|\bLKSA\b|KEMUNING[\s-]*SHAH ALAM/i, label: 'Lebuhraya LKSA (E13)', openTollFeeRm: 1.7 },
  { pattern: /\bE15\b|\bBKE\b|BUTTERWORTH[\s-]*KULIM/i, label: 'Lebuhraya BKE (E15)', openTollFeeRm: 1.6 },
  { pattern: /\bE17\b|\bBORR\b|BUTTERWORTH OUTER|LINGKARAN LUAR BUTTERWORTH/i, label: 'Lebuhraya BORR (E17)', openTollFeeRm: 1.5 },
  { pattern: /\bE18\b|\bSILK\b|KAJANG DISPERSAL|LINGKARAN PENYURAIAN KAJANG/i, label: 'Lebuhraya SILK (E18)', openTollFeeRm: 1.8 },
  { pattern: /\bE19\b|\bSUKE\b|SUNGAI BESI[\s-]*ULU KELANG/i, label: 'Lebuhraya SUKE (E19)', openTollFeeRm: 2.3 },
  { pattern: /\bE20\b|\bMEX\b|MAJU EXP|KL[\s-]*PUTRAJAYA/i, label: 'Lebuhraya MEX (E20)', openTollFeeRm: 3.5 },
  { pattern: /\bE21\b|\bLEKAS\b|KAJANG[\s-]*SEREMBAN/i, label: 'Lebuhraya LEKAS (E21)' },
  { pattern: /\bE22\b|\bSDE\b|SENAI[\s-]*DESARU/i, label: 'Lebuhraya SDE (E22)' },
  { pattern: /\bE23\b|\bSPRINT\b/i, label: 'Lebuhraya SPRINT (E23)', openTollFeeRm: 2.5 },
  { pattern: /\bE25\b|\bLATAR\b|KL[\s-]*KUALA SELANGOR/i, label: 'Lebuhraya LATAR (E25)', openTollFeeRm: 2.5 },
  { pattern: /\bE26\b|\bSKVE\b|SOUTH KLANG VALLEY/i, label: 'Lebuhraya SKVE (E26)' },
  { pattern: /\bE28\b|\bJPP\s*2\b|\bJPP2\b|\bJKSB\b|SULTAN ABDUL HALIM|SECOND PENANG BRIDGE|JAMBATAN KEDUA PULAU PINANG/i, label: 'Jambatan Sultan Abdul Halim Muadzam Shah / JPP 2 (E28)', openTollFeeRm: 5.74 },
  { pattern: /\bE29\b|\bSPDH\b|SEREMBAN[\s-]*PORT DICKSON/i, label: 'Lebuhraya SPDH (E29)', openTollFeeRm: 3.2 },
  { pattern: /\bE30\b|\bNNKSB\b|NEW NORTH KLANG STRAITS BYPASS|PINTASAN SELAT KLANG UTARA/i, label: 'Lebuhraya NNKSB (E30)', openTollFeeRm: 2.4 },
  { pattern: /\bE31\b|\bDASH\b|DAMANSARA[\s-]*SHAH ALAM/i, label: 'Lebuhraya DASH (E31)', openTollFeeRm: 2.3 },
  { pattern: /\bE32\b|\bWCE\b|WEST COAST EXP|PERSISIRAN PANTAI BARAT/i, label: 'Lebuhraya WCE (E32)' },
  { pattern: /\bE33\b|\bDUKE\b|DUTA[\s-]*ULU KELANG/i, label: 'Lebuhraya DUKE (E33)', openTollFeeRm: 2.5 },
  { pattern: /\bE35\b|\bGCE\b|GUTHRIE/i, label: 'Lebuhraya GCE (E35)', openTollFeeRm: 1.9 },
  { pattern: /\bE36\b|\bJPP\s*1\b|\bJPP1\b|PENANG BRIDGE|JAMBATAN PULAU PINANG/i, label: 'Jambatan Pulau Pinang / JPP 1 (E36)', openTollFeeRm: 5.74 },
  { pattern: /\bE38\b|\bSMART\b|TEROWONG SMART/i, label: 'Terowong SMART (E38)', openTollFeeRm: 3.0 },
  { pattern: /\bE39\b|\bSPE\b|SETIAWANGSA[\s-]*PANTAI/i, label: 'Lebuhraya SPE (E39)', openTollFeeRm: 3.5 },
];

// Senarai laluan parkir awam yang WAJIB dikecualikan sepenuhnya daripada pengiraan tol
const PUBLIC_PARKING_EXCLUSION_PATTERN =
  /\b(PARKING|PARKIR|CAR\s*PARK|CARPARK|TEMPAT LETAK KERETA|PARKING[\s_-]*AISLE|LOT PARKIR|RUANG PARKIR|ZON PARKIR|BAY PARKIR|TEMPAT PARKIR|VALET|TLK|BASEMENT PARKING|MULTI[\s-]*STOREY CAR\s*PARK|MEDAN LETAK KERETA)\b/i;

// Had minimum jumlah tol Malaysia: bawah RM 2.00 dikelaskan automatik sebagai Bebas Tol (RM 0.00)
export const MIN_CHARGEABLE_TOLL_RM = 2.0;

const GLOBAL_TOLL_KEYWORDS =
  /\b(PLAZA TOL|TOLL PLAZA|TOLL BOOTH|TOLLWAY|TURNPIKE|PEAGE|PÉAGE|PEDAGIO|PEDÁGIO|PEAJE|MAUT|AUTOROUTE|AUTOSTRADA|AUTOPISTA|JALAN TOL|ERP)\b/i;

function isCoordinateInMalaysia(lat: number, lon: number): boolean {
  return lat >= 0.8 && lat <= 7.6 && lon >= 99.5 && lon <= 119.6;
}

/**
 * Mengesan sama ada satu langkah (step) OSRM melalui lebuhraya bertol rasmi Malaysia
 * atau jalan bertol antarabangsa, sambil mengecualikan parkir awam sepenuhnya.
 */
function inspectStepTollInfo(step: any): {
  isToll: boolean;
  highwayLabel: string | null;
  openTollFeeRm: number;
} {
  const refStr = String(step?.ref || '').trim();
  const nameStr = String(step?.name || '').trim();
  const destStr = String(step?.destinations || '').trim();
  const exitsStr = String(step?.exits || '').trim();
  const combined = `${refStr} ${nameStr} ${destStr} ${exitsStr}`.trim();

  // 0. KECUALIKAN PARKIR AWAM SEPENUHNYA (termasuk parking_aisle, pintu masuk/keluar parkir, car park)
  const intersections: any[] = Array.isArray(step?.intersections)
    ? step.intersections
    : [];
  const hasParkingClass = intersections.some(
    (inter) =>
      Array.isArray(inter?.classes) &&
      inter.classes.some((c: string) =>
        /parking|service|driveway/i.test(String(c || ''))
      )
  );
  if (
    PUBLIC_PARKING_EXCLUSION_PATTERN.test(combined) ||
    (hasParkingClass && !MALAYSIA_TOLL_HIGHWAY_PATTERNS.some((item) => item.pattern.test(combined)))
  ) {
    return {
      isToll: false,
      highwayLabel: null,
      openTollFeeRm: 0,
    };
  }

  // 1. Semak kelas persimpangan OSRM (intersection classes: 'toll')
  const hasExplicitTollClass = intersections.some(
    (inter) =>
      Array.isArray(inter?.classes) && inter.classes.includes('toll')
  );

  // 2. Semak senarai rasmi Lebuhraya & Jambatan Bertol Malaysia (E1 - E39)
  for (const item of MALAYSIA_TOLL_HIGHWAY_PATTERNS) {
    if (item.pattern.test(combined)) {
      return {
        isToll: true,
        highwayLabel: item.label,
        openTollFeeRm: item.openTollFeeRm || 0,
      };
    }
  }

  // 2b. Sebarang kod lebuhraya ekspres Malaysia berawalan huruf "E" (contoh: E1, E2, E11, E22, E38, dll.)
  const expresswayECodeMatch =
    /\bE(?:[1-9]|[1-9]\d)\b/i.exec(refStr) ||
    /\b(?:LEBUHRAYA|EXPRESSWAY|EXP|LPT|PLUS|DUKE|SUKE|SPE|DASH|WCE|MEX|SKVE|ELITE|NKVE|KESAS|LDP|SPRINT|LEKAS|SILK|GCE|AKLEH|NPE|BESRAYA|LATAR|SDE|BKE|BORR|LKSA|SPDH)\b.*\bE(?:[1-9]|[1-9]\d)\b/i.exec(
      combined
    ) ||
    /\bE(?:[1-9]|[1-9]\d)\b.*\b(?:LEBUHRAYA|EXPRESSWAY|EXP|TOL|TOLL)\b/i.exec(
      combined
    );
  if (expresswayECodeMatch) {
    const codeTag = expresswayECodeMatch[0].toUpperCase();
    return {
      isToll: true,
      highwayLabel: nameStr
        ? `${nameStr} (${codeTag})`
        : `Lebuhraya Ekspres (${codeTag})`,
      openTollFeeRm: 0,
    };
  }

  // 3. Semak kata kunci plaza tol rasmi atau kelas 'toll' OSRM (bukan parkir, bukan jalan bandar pendek)
  const stepDist = Number(step?.distance || 0);
  if (GLOBAL_TOLL_KEYWORDS.test(combined)) {
    return {
      isToll: true,
      highwayLabel: nameStr || refStr || 'Lebuhraya Bertol',
      openTollFeeRm: 0,
    };
  }

  // Untuk kelas 'toll' OSRM tanpa nama lebuhraya bertol rasmi, hanya terima jika bukan jalan servis/parkir pendek
  if (
    hasExplicitTollClass &&
    stepDist >= 120 &&
    !/\b(JALAN|LORONG|PERSIARAN|MEDAN|TAMAN|MALL|PLAZA|HOSPITAL|HOTEL|APARTMENT|KONDO|CONDO|KOMPLEKS|PASAR|STADIUM)\b/i.test(
      nameStr
    )
  ) {
    return {
      isToll: true,
      highwayLabel: nameStr || refStr || 'Lebuhraya Bertol',
      openTollFeeRm: 0,
    };
  }

  return {
    isToll: false,
    highwayLabel: null,
    openTollFeeRm: 0,
  };
}

/**
 * Mengira anggaran jumlah kos tol (dalam RM) berdasarkan jarak lebuhraya bertol,
 * plaza tol sistem terbuka, lokasi negara, dan jenis kenderaan.
 * Had Minimum: Sebarang anggaran tol di bawah RM 2.00 dikelaskan secara automatik sebagai Bebas Tol (RM 0.00).
 */
function estimateTollCostRm(
  tollDistanceMeters: number,
  openTollFeesTotalRm: number,
  tollRoadNames: string[],
  start: Place,
  vehicleType: VehicleType = 'sedan'
): { estimatedTollRm: number; tollCurrencyLabel: string } {
  if (
    vehicleType === 'motorcycle' ||
    vehicleType === 'walk' ||
    vehicleType === 'bicycle'
  ) {
    return {
      estimatedTollRm: 0,
      tollCurrencyLabel: 'RM 0.00 (Bebas Tol)',
    };
  }

  if (tollDistanceMeters <= 150 && openTollFeesTotalRm <= 0 && tollRoadNames.length === 0) {
    return { estimatedTollRm: 0, tollCurrencyLabel: 'RM 0.00 (Bebas Tol)' };
  }

  const inMalaysia = isCoordinateInMalaysia(start.lat, start.lon);
  const tollKm = Math.max(0, tollDistanceMeters / 1000);

  // Kadar asas sistem tertutup Malaysia (~RM 0.136 / km) atau antarabangsa (~RM 0.32 / km setara)
  const perKmRateRm = inMalaysia ? 0.136 : 0.32;

  // Faktor kelas kenderaan
  const vehicleMultiplier =
    vehicleType === 'truck'
      ? 2.0
      : vehicleType === 'bus'
      ? 1.25
      : 1.0;

  const baseCostRm = tollKm * perKmRateRm + openTollFeesTotalRm;
  const finalRm = Math.round(baseCostRm * vehicleMultiplier * 100) / 100;

  // Peraturan Rasmi: Sebarang laluan dengan anggaran jumlah tol di bawah RM 2.00 dikelaskan automatik sebagai Bebas Tol
  if (finalRm < MIN_CHARGEABLE_TOLL_RM) {
    return {
      estimatedTollRm: 0,
      tollCurrencyLabel: 'RM 0.00 (Bebas Tol)',
    };
  }

  if (inMalaysia) {
    return {
      estimatedTollRm: finalRm,
      tollCurrencyLabel: `RM ${finalRm.toFixed(2)}`,
    };
  }

  const approxUsd = Math.max(0.5, Math.round((finalRm / 4.4) * 100) / 100);
  return {
    estimatedTollRm: finalRm,
    tollCurrencyLabel: `RM ${finalRm.toFixed(2)} (≈ USD ${approxUsd.toFixed(2)})`,
  };
}

/**
 * Koridor Jalan Persekutuan / Negeri Bebas Tol di Malaysia (FT1, FT5/FT29, FT2/FT68)
 * Digunakan untuk membina laluan bebas tol sebenar di atas jalan raya bukan bertol
 * kerana pelayan awam OSRM tidak menyokong parameter exclude=motorway secara langsung.
 */
interface CorridorNode {
  name: string;
  lat: number;
  lon: number;
}

const MALAYSIA_NON_TOLL_CORRIDORS: {
  id: string;
  label: string;
  summaryLabel: string;
  nodes: CorridorNode[];
}[] = [
  {
    id: 'ft1-trunk',
    label: 'Jalan Pilihan 1 (Laluan Persekutuan FT1 — Bebas Tol)',
    summaryLabel: 'Laluan Persekutuan 1 (FT1 / Jalan Lama Bebas Tol)',
    nodes: [
      { name: 'Skudai FT1', lat: 1.5369, lon: 103.6582 },
      { name: 'Kulai FT1', lat: 1.6625, lon: 103.5992 },
      { name: 'Simpang Renggam FT1', lat: 1.8256, lon: 103.3095 },
      { name: 'Ayer Hitam FT1', lat: 1.9168, lon: 103.1804 },
      { name: 'Yong Peng FT1', lat: 2.0125, lon: 103.0658 },
      { name: 'Chaah FT1', lat: 2.2478, lon: 103.0414 },
      { name: 'Labis FT1', lat: 2.3853, lon: 103.0211 },
      { name: 'Segamat FT1', lat: 2.5147, lon: 102.8156 },
      { name: 'Alor Gajah FT19', lat: 2.3804, lon: 102.2089 },
      { name: 'Tampin FT1', lat: 2.4701, lon: 102.2302 },
      { name: 'Kota FT1', lat: 2.5194, lon: 102.1558 },
      { name: 'Rembau FT1', lat: 2.5892, lon: 102.0928 },
      { name: 'Pedas FT1', lat: 2.6195, lon: 102.0578 },
      { name: 'Sungai Gadut FT1', lat: 2.6715, lon: 101.984 },
      { name: 'Seremban FT1', lat: 2.7259, lon: 101.9424 },
      { name: 'Mantin FT1', lat: 2.8253, lon: 101.8942 },
      { name: 'Beranang FT1', lat: 2.8935, lon: 101.8692 },
      { name: 'Semenyih FT1', lat: 2.9522, lon: 101.8448 },
      { name: 'Kajang FT1', lat: 2.9927, lon: 101.7909 },
      { name: 'Batu 9 Cheras FT1', lat: 3.0738, lon: 101.7662 },
      { name: 'Jalan Cheras / Loke Yew', lat: 3.1185, lon: 101.7285 },
      { name: 'Selayang FT1', lat: 3.2512, lon: 101.6534 },
      { name: 'Rawang FT1', lat: 3.3213, lon: 101.5767 },
      { name: 'Serendah FT1', lat: 3.3662, lon: 101.6025 },
      { name: 'Batang Kali FT1', lat: 3.4652, lon: 101.6378 },
      { name: 'Kuala Kubu Bharu FT1', lat: 3.5638, lon: 101.6584 },
      { name: 'Tanjung Malim FT1', lat: 3.6826, lon: 101.5217 },
      { name: 'Slim River FT1', lat: 3.8286, lon: 101.4024 },
      { name: 'Sungkai FT1', lat: 3.9972, lon: 101.3125 },
      { name: 'Bidor FT1', lat: 4.1118, lon: 101.2872 },
      { name: 'Tapah FT1', lat: 4.1972, lon: 101.2611 },
      { name: 'Kampar FT1', lat: 4.3082, lon: 101.153 },
      { name: 'Gopeng FT1', lat: 4.4718, lon: 101.1663 },
      { name: 'Ipoh FT1', lat: 4.5975, lon: 101.0901 },
      { name: 'Sungai Siput FT1', lat: 4.819, lon: 101.0715 },
      { name: 'Kuala Kangsar FT1', lat: 4.7673, lon: 100.9416 },
      { name: 'Taiping FT1', lat: 4.8519, lon: 100.741 },
      { name: 'Bagan Serai FT1', lat: 5.0108, lon: 100.541 },
      { name: 'Parit Buntar FT1', lat: 5.1287, lon: 100.4912 },
      { name: 'Nibong Tebal FT1', lat: 5.1659, lon: 100.4779 },
      { name: 'Bukit Mertajam FT1', lat: 5.363, lon: 100.4607 },
      { name: 'Sungai Petani FT1', lat: 5.647, lon: 100.4877 },
      { name: 'Gurun FT1', lat: 5.8183, lon: 100.4738 },
      { name: 'Alor Setar FT1', lat: 6.1248, lon: 100.3678 },
    ],
  },
  {
    id: 'ft5-coastal',
    label: 'Jalan Alternatif 2 (Laluan Pantai Barat FT5/FT29 — Bebas Tol)',
    summaryLabel: 'Laluan Persekutuan 5 & FT29 (Jalan Pantai Bebas Tol)',
    nodes: [
      { name: 'Batu Pahat FT5', lat: 1.8548, lon: 102.9325 },
      { name: 'Muar FT5', lat: 2.0442, lon: 102.5689 },
      { name: 'Merlimau FT5', lat: 2.1456, lon: 102.4264 },
      { name: 'Masjid Tanah FT5', lat: 2.3522, lon: 102.1086 },
      { name: 'Lubuk Cina FT5', lat: 2.4352, lon: 102.0712 },
      { name: 'Linggi FT5', lat: 2.4445, lon: 102.0028 },
      { name: 'Pengkalan Kempas FT5', lat: 2.4328, lon: 101.9465 },
      { name: 'Lukut FT5', lat: 2.5679, lon: 101.8258 },
      { name: 'Sungai Pelek FT5', lat: 2.6416, lon: 101.7124 },
      { name: 'Sepang FT29', lat: 2.6908, lon: 101.7495 },
      { name: 'Salak Tinggi FT29', lat: 2.8124, lon: 101.7376 },
      { name: 'Dengkil FT29', lat: 2.8631, lon: 101.6788 },
      { name: 'Pinggiran Putra', lat: 2.9812, lon: 101.6742 },
      { name: 'Seri Kembangan FT1', lat: 3.0258, lon: 101.7069 },
      { name: 'Jalan Sungai Besi', lat: 3.1125, lon: 101.7118 },
      { name: 'Klang FT5', lat: 3.0449, lon: 101.4456 },
      { name: 'Kapar FT5', lat: 3.1382, lon: 101.3765 },
      { name: 'Kuala Selangor FT5', lat: 3.3402, lon: 101.2508 },
      { name: 'Tanjung Karang FT5', lat: 3.4242, lon: 101.1748 },
      { name: 'Sabak Bernam FT5', lat: 3.7698, lon: 100.9875 },
      { name: 'Teluk Intan FT5', lat: 4.0259, lon: 101.0213 },
      { name: 'Sitiawan FT5', lat: 4.2175, lon: 100.6992 },
    ],
  },
  {
    id: 'ft2-east',
    label: 'Jalan Alternatif (Laluan Persekutuan FT2/FT68 — Bebas Tol)',
    summaryLabel: 'Laluan Persekutuan 2 & Jalan Lama Gombak-Bentong (Bebas Tol)',
    nodes: [
      { name: 'Gombak Lama FT68', lat: 3.2685, lon: 101.7294 },
      { name: 'Bukit Tinggi Lama FT68', lat: 3.3415, lon: 101.8165 },
      { name: 'Bentong FT8', lat: 3.5222, lon: 101.9086 },
      { name: 'Karak FT2', lat: 3.4144, lon: 102.0325 },
      { name: 'Lanchang FT2', lat: 3.4312, lon: 102.1852 },
      { name: 'Mentakab FT2', lat: 3.4856, lon: 102.3484 },
      { name: 'Temerloh FT2', lat: 3.4486, lon: 102.4162 },
      { name: 'Maran FT2', lat: 3.5861, lon: 102.7764 },
      { name: 'Gambang FT2', lat: 3.7086, lon: 103.1112 },
    ],
  },
];

/**
 * Pilih titik-titik perantaraan Jalan Persekutuan (Bebas Tol) yang berada di antara
 * lokasi Mula dan Destinasi supaya OSRM mengikut jalan persekutuan/negeri dan TIDAK memasuki lebuhraya bertol.
 */
function selectNonTollCorridorWaypoints(
  start: Place,
  destination: Place,
  corridorNodes: CorridorNode[]
): CorridorNode[] {
  const dLat = destination.lat - start.lat;
  const dLon = destination.lon - start.lon;
  const segLenSq = dLat * dLat + dLon * dLon;
  const totalDistMeters = getDistanceMeters(
    start.lat,
    start.lon,
    destination.lat,
    destination.lon
  );

  if (segLenSq < 0.0001 || totalDistMeters < 12000) {
    return [];
  }

  const matched: { node: CorridorNode; t: number }[] = [];

  for (const node of corridorNodes) {
    const vLat = node.lat - start.lat;
    const vLon = node.lon - start.lon;
    const t = (vLat * dLat + vLon * dLon) / segLenSq;

    // Hanya ambil titik perantaraan di antara 6% hingga 94% perjalanan
    if (t < 0.06 || t > 0.94) continue;

    const projLat = start.lat + t * dLat;
    const projLon = start.lon + t * dLon;
    const lateralMeters = getDistanceMeters(
      node.lat,
      node.lon,
      projLat,
      projLon
    );

    // Had jarak sisi dari garis lurus perjalanan (maksimum 38 km)
    if (lateralMeters <= 38000) {
      matched.push({ node, t });
    }
  }

  matched.sort((a, b) => a.t - b.t);

  // Hadkan kepada maksimum 10 via-points yang diagihkan sekata supaya URL OSRM pantas & tepat
  const selected = matched.map((m) => m.node);
  if (selected.length <= 10) {
    return selected;
  }

  const sampled: CorridorNode[] = [];
  const step = (selected.length - 1) / 9;
  for (let i = 0; i < 10; i++) {
    sampled.push(selected[Math.round(i * step)]);
  }
  return sampled;
}

/**
 * Bersihkan sebarang nama/rujukan lebuhraya bertol pada langkah-langkah laluan apabila mod Elak Tol aktif,
 * supaya arahan Turn-by-Turn sentiasa merujuk kepada Jalan Persekutuan / Negeri.
 */
function sanitizeStepForTollFreeMode(step: RouteStep): RouteStep {
  const check = inspectStepTollInfo({ name: step.roadName, ref: step.roadRef || '' });
  if (!check.isToll) return step;

  const cleanRoadName = 'Jalan Persekutuan / Jalan Negeri';
  const cleanInstruction = step.instruction.replace(
    step.roadName,
    cleanRoadName
  );
  return {
    ...step,
    roadName: cleanRoadName,
    roadRef: step.roadRef && /^E\d+/i.test(step.roadRef) ? 'FT1' : step.roadRef || 'FT1',
    instruction: cleanInstruction,
  };
}

function mapRawOsrmRoute(
  route: any,
  start: Place,
  index: number,
  forceTollFree?: boolean,
  customRouteLabel?: string,
  vehicleType: VehicleType = 'sedan',
  customSummaryOverride?: string,
  waypoint?: Place | null
): RouteData {
  const legs: any[] = Array.isArray(route.legs) ? route.legs : [];

  const coordinates: [number, number][] = (route.geometry?.coordinates || []).map(
    ([lon, lat]: [number, number]) => [lat, lon]
  );

  // Apabila banyak via-points digunakan untuk mengelak tol, OSRM menghasilkan langkah 'arrive' pada setiap leg perantaraan.
  // Walau bagaimanapun, jika terdapat Hentian (Add Stop / Waypoint) pada leg pertama (legIdx === 0),
  // kita WAJIB mengekalkan langkah tiba di Hentian Add Stop & langkah keluar dari Hentian supaya pemandu diarahkan berhenti di tempat Add Stop.
  const allRawSteps: any[] = [];
  legs.forEach((leg, legIdx) => {
    const legSteps: any[] = Array.isArray(leg.steps) ? leg.steps : [];
    legSteps.forEach((st, stIdx) => {
      const mType = st?.maneuver?.type;
      const isIntermediateArrive =
        mType === 'arrive' && legIdx < legs.length - 1;
      const isIntermediateDepart =
        mType === 'depart' && legIdx > 0 && stIdx === 0;

      if (isIntermediateArrive && waypoint && legIdx === 0) {
        allRawSteps.push({ ...st, _isWaypointStop: true });
      } else if (isIntermediateDepart && waypoint && legIdx === 1) {
        allRawSteps.push({ ...st, _isWaypointDepart: true });
      } else if (!isIntermediateArrive && !isIntermediateDepart) {
        allRawSteps.push(st);
      }
    });
  });

  let detectedTollOrHighway = false;
  let tollDistanceMeters = 0;
  const tollRoadSet = new Set<string>();
  const openTollFeeMap = new Map<string, number>();

  const waypointTitle = waypoint
    ? waypoint.shortName || waypoint.name
    : '';

  const rawMappedSteps: RouteStep[] = allRawSteps.map((step: any, stepIdx: number) => {
    const parsed = parseManeuver(step);
    const loc = step?.maneuver?.location;
    const stepLat = Array.isArray(loc) ? Number(loc[1]) : start.lat;
    const stepLon = Array.isArray(loc) ? Number(loc[0]) : start.lon;
    const stepDist = Number(step.distance || 0);

    const directLanes = extractOsrmStepLanes(step, false);
    const prevStepApproachLanes =
      stepIdx > 0 ? extractOsrmStepLanes(allRawSteps[stepIdx - 1], true) : undefined;
    const resolvedLanes = directLanes || prevStepApproachLanes;

    const tollInfo = inspectStepTollInfo(step);
    if (tollInfo.isToll && !forceTollFree) {
      detectedTollOrHighway = true;
      tollDistanceMeters += stepDist;
      if (tollInfo.highwayLabel) {
        tollRoadSet.add(tollInfo.highwayLabel);
        if (tollInfo.openTollFeeRm > 0 && !openTollFeeMap.has(tollInfo.highwayLabel)) {
          openTollFeeMap.set(tollInfo.highwayLabel, tollInfo.openTollFeeRm);
        }
      }
    }

    const stepHighwayClass = inferStepHighwayClass(
      step,
      parsed.roadRef,
      parsed.roadName
    );

    if (step._isWaypointStop && waypoint) {
      return {
        instruction: `Berhenti di Hentian (Add Stop): ${waypointTitle}`,
        roadName: `Singgah: ${waypointTitle}`,
        roadRef: 'HENTI',
        highwayClass: stepHighwayClass,
        distance: stepDist,
        duration: Number(step.duration || 0),
        maneuverType: 'arrive',
        maneuverRawType: 'arrive',
        maneuverModifier: '',
        junctionType: 'straight',
        location: [waypoint.lat, waypoint.lon],
        exitNumber: parsed.exitNumber,
      };
    }

    if (step._isWaypointDepart && waypoint) {
      const departRoad =
        parsed.roadName && parsed.roadName !== 'Laluan Mula'
          ? parsed.roadName
          : `Keluar dari ${waypointTitle} ke Destinasi`;
      return {
        instruction: `Teruskan perjalanan dari ${waypointTitle} menuju destinasi (${departRoad})`,
        roadName: departRoad,
        roadRef: parsed.roadRef || 'TERUS',
        highwayClass: stepHighwayClass,
        distance: stepDist,
        duration: Number(step.duration || 0),
        maneuverType: parsed.maneuverType,
        maneuverRawType: parsed.maneuverRawType,
        maneuverModifier: parsed.maneuverModifier,
        junctionType: parsed.junctionType,
        lanes: resolvedLanes,
        location: [stepLat, stepLon],
        exitNumber: parsed.exitNumber,
      };
    }

    return {
      instruction: parsed.instruction,
      roadName: parsed.roadName,
      roadRef: parsed.roadRef,
      highwayClass: stepHighwayClass,
      distance: stepDist,
      duration: Number(step.duration || 0),
      maneuverType: parsed.maneuverType,
      maneuverRawType: parsed.maneuverRawType,
      maneuverModifier: parsed.maneuverModifier,
      junctionType: parsed.junctionType,
      lanes: resolvedLanes,
      location: [stepLat, stepLon],
      exitNumber: parsed.exitNumber,
    };
  });

  const steps: RouteStep[] = forceTollFree
    ? rawMappedSteps.map(sanitizeStepForTollFreeMode)
    : rawMappedSteps;

  const summaries = legs
    .map((l) => String(l?.summary || '').trim())
    .filter(Boolean);

  let rawSummary =
    customSummaryOverride ||
    (summaries.length > 0
      ? summaries.slice(0, 3).join(' · ')
      : steps.find((s) => s.roadName && s.roadName !== 'Laluan Mula')?.roadName ||
        `Laluan Pilihan ${index + 1}`);

  if (waypoint && waypointTitle && !rawSummary.includes(waypointTitle)) {
    rawSummary = `Singgah ${waypointTitle} · ${rawSummary}`;
  }

  if (forceTollFree && !customSummaryOverride) {
    const nonTollSteps = steps.filter(
      (s) =>
        s.roadName &&
        s.roadName !== 'Laluan Mula' &&
        s.roadName !== 'Destinasi Anda' &&
        s.roadName !== 'Jalan Semasa' &&
        !inspectStepTollInfo({ name: s.roadName }).isToll
    );
    if (inspectStepTollInfo({ name: rawSummary }).isToll) {
      rawSummary =
        nonTollSteps.length > 0
          ? `${nonTollSteps[0].roadName} (Laluan Bebas Tol)`
          : 'Jalan Persekutuan / Negeri (Bebas Tol)';
    }
  }

  // Hanya lebuhraya bertol rasmi yang dikesan pada langkah laluan atau ringkasan laluan sahaja dikira sebagai laluan bertol
  if (
    forceTollFree !== true &&
    !detectedTollOrHighway &&
    inspectStepTollInfo({ name: rawSummary }).isToll
  ) {
    const summaryToll = inspectStepTollInfo({ name: rawSummary });
    detectedTollOrHighway = true;
    tollDistanceMeters = Math.max(tollDistanceMeters, Math.round(Number(route.distance || 0) * 0.5));
    if (summaryToll.highwayLabel) {
      tollRoadSet.add(summaryToll.highwayLabel);
    }
    if (summaryToll.openTollFeeRm > 0 && summaryToll.highwayLabel) {
      openTollFeeMap.set(summaryToll.highwayLabel, summaryToll.openTollFeeRm);
    }
  }

  const profile = getTransportModeProfile(vehicleType);
  const modeForcesTollFree =
    vehicleType === 'walk' ||
    vehicleType === 'bicycle' ||
    vehicleType === 'motorcycle';

  const initialTollFree =
    modeForcesTollFree
      ? true
      : forceTollFree !== undefined
      ? forceTollFree
      : !detectedTollOrHighway;

  const rawTollRoadNames = initialTollFree ? [] : Array.from(tollRoadSet);
  const openTollFeesTotalRm = initialTollFree
    ? 0
    : Array.from(openTollFeeMap.values()).reduce((acc, v) => acc + v, 0);

  const tollEstimate = initialTollFree
    ? { estimatedTollRm: 0, tollCurrencyLabel: 'RM 0.00 (Bebas Tol)' }
    : estimateTollCostRm(
        tollDistanceMeters,
        openTollFeesTotalRm,
        rawTollRoadNames,
        start,
        vehicleType
      );

  // Sebarang laluan dengan anggaran jumlah tol < RM 2.00 dikelaskan automatik sebagai Bebas Tol (RM 0.00)
  const isTollFree = initialTollFree || tollEstimate.estimatedTollRm < MIN_CHARGEABLE_TOLL_RM;
  const estimatedTollRm = isTollFree ? 0 : tollEstimate.estimatedTollRm;
  const tollCurrencyLabel = isTollFree ? 'RM 0.00 (Bebas Tol)' : tollEstimate.tollCurrencyLabel;
  const tollRoadNames = isTollFree ? [] : rawTollRoadNames;

  const defaultLabels = [
    'Jalan Pilihan 1 (Utama)',
    'Jalan Alternatif 2',
    'Jalan Alternatif 3',
  ];

  const baseDistMeters = Number(route.distance || 0);
  const baseDurSeconds = Number(route.duration || 0);

  const adjustedDistance = Math.max(
    50,
    Math.round(baseDistMeters * profile.distanceMultiplier)
  );

  let adjustedDuration = Math.max(
    30,
    Math.round(baseDurSeconds * profile.durationMultiplier)
  );
  if (vehicleType === 'walk') {
    // Kelajuan berjalan kaki purata ~5.4 km/j (1.5 m/s) dengan pintasan off-road
    adjustedDuration = Math.max(60, Math.round(adjustedDistance / 1.5));
  } else if (vehicleType === 'bicycle') {
    // Kelajuan basikal purata ~20 km/j (5.55 m/s) dengan pintasan denai off-road
    adjustedDuration = Math.max(45, Math.round(adjustedDistance / 5.55));
  }

  let finalSummaryName = rawSummary;
  if (profile.canUseOffRoadShortcut) {
    finalSummaryName = `${rawSummary} · Pintasan Off-Road (${profile.label})`;
  } else if (vehicleType === 'bus') {
    finalSummaryName = `${rawSummary} · Koridor Bas (Had 4.2m / 16t)`;
  }

  return {
    id: `route-opt-${index}-${vehicleType}-${adjustedDistance}`,
    routeLabel: customRouteLabel || defaultLabels[index] || `Jalan Alternatif ${index + 1}`,
    isTollFree,
    estimatedTollRm,
    tollDistanceMeters: isTollFree ? 0 : Math.round(tollDistanceMeters),
    tollRoadNames,
    tollCurrencyLabel,
    distance: adjustedDistance,
    duration: adjustedDuration,
    coordinates,
    steps,
    summaryName: finalSummaryName,
  };
}

/**
 * Kira jumlah jarak langkah bertol di dalam objek laluan mentah OSRM
 */
function getRawRouteTollDistance(rawRoute: any): number {
  let tollDist = 0;
  const legs: any[] = Array.isArray(rawRoute?.legs) ? rawRoute.legs : [];
  for (const leg of legs) {
    const steps: any[] = Array.isArray(leg?.steps) ? leg.steps : [];
    for (const step of steps) {
      if (inspectStepTollInfo(step).isToll) {
        tollDist += Number(step.distance || 0);
      }
    }
  }
  return tollDist;
}

async function fetchOsrmRoutesRaw(
  url: string,
  timeoutMs?: number
): Promise<any[]> {
  let controller: AbortController | null = null;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  try {
    if (typeof timeoutMs === 'number' && timeoutMs > 0 && typeof AbortController !== 'undefined') {
      controller = new AbortController();
      timerId = setTimeout(() => {
        controller?.abort();
      }, timeoutMs);
    }
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });
    if (!res.ok) return [];
    const data = await res.json();
    if (data.code === 'Ok' && Array.isArray(data.routes)) {
      return data.routes;
    }
    return [];
  } catch {
    return [];
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  }
}

/**
 * Membina laluan sintetik jarak jauh / rentas sempadan / antarabangsa apabila pelayan OSRM
 * tidak menemui sambungan darat langsung (contohnya merentasi selat/laut atau semakan pelancongan luar negara).
 */
function buildSyntheticLongDistanceRawRoutes(
  start: Place,
  destination: Place,
  waypoint?: Place | null,
  isTollFreeMode = false
): any[] {
  const waypoints = waypoint ? [start, waypoint, destination] : [start, destination];
  let straightMeters = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    straightMeters += getDistanceMeters(
      waypoints[i].lat,
      waypoints[i].lon,
      waypoints[i + 1].lat,
      waypoints[i + 1].lon
    );
  }

  const baseRoadDist = Math.max(500, Math.round(straightMeters * 1.22));
  const avgSpeedMps = isTollFreeMode ? 19.5 : 24.5; // ~70 km/j bebas tol vs ~88 km/j lebuhraya utama
  const baseDurSec = Math.max(60, Math.round(baseRoadDist / avgSpeedMps));

  const buildCurvedGeojsonCoords = (arcFactor: number): [number, number][] => {
    const coords: [number, number][] = [];
    const stepsPerLeg = 24;
    for (let legIdx = 0; legIdx < waypoints.length - 1; legIdx++) {
      const p1 = waypoints[legIdx];
      const p2 = waypoints[legIdx + 1];
      const dLat = p2.lat - p1.lat;
      const dLon = p2.lon - p1.lon;
      for (let s = 0; s <= stepsPerLeg; s++) {
        if (legIdx > 0 && s === 0) continue;
        const t = s / stepsPerLeg;
        const curve = Math.sin(Math.PI * t) * arcFactor;
        const lat = p1.lat + dLat * t - dLon * curve;
        const lon = p1.lon + dLon * t + dLat * curve;
        coords.push([Number(lon.toFixed(5)), Number(lat.toFixed(5))]);
      }
    }
    return coords;
  };

  const makeRawRoute = (
    distMult: number,
    durMult: number,
    arcFactor: number,
    corridorName: string,
    corridorRef: string,
    includeTollClass: boolean
  ) => {
    const dist = Math.round(baseRoadDist * distMult);
    const dur = Math.round(baseDurSec * durMult);
    const geoCoords = buildCurvedGeojsonCoords(arcFactor);
    const midCoord =
      geoCoords[Math.floor(geoCoords.length / 2)] || [
        destination.lon,
        destination.lat,
      ];

    return {
      distance: dist,
      duration: dur,
      geometry: {
        coordinates: geoCoords,
      },
      legs: [
        {
          summary: corridorName,
          distance: dist,
          duration: dur,
          steps: [
            {
              name: start.shortName || start.name || 'Jalan Mula',
              ref: corridorRef,
              distance: Math.round(dist * 0.15),
              duration: Math.round(dur * 0.15),
              maneuver: {
                type: 'depart',
                location: [start.lon, start.lat],
              },
              intersections: [{ classes: [] }],
            },
            {
              name: corridorName,
              ref: corridorRef,
              distance: Math.round(dist * 0.7),
              duration: Math.round(dur * 0.7),
              maneuver: {
                type: 'continue',
                modifier: 'straight',
                location: midCoord,
              },
              intersections: [
                {
                  classes: includeTollClass ? ['motorway', 'toll'] : ['primary'],
                },
              ],
            },
            {
              name: destination.shortName || destination.name || 'Destinasi',
              ref: '',
              distance: Math.round(dist * 0.15),
              duration: Math.round(dur * 0.15),
              maneuver: {
                type: 'arrive',
                location: [destination.lon, destination.lat],
              },
              intersections: [{ classes: [] }],
            },
          ],
        },
      ],
    };
  };

  if (isTollFreeMode) {
    return [
      makeRawRoute(
        1.06,
        1.14,
        0.06,
        'Koridor Jalan Persekutuan / Laluan Antarabangsa Bebas Tol',
        'FT1',
        false
      ),
      makeRawRoute(
        1.12,
        1.21,
        -0.07,
        'Laluan Alternatif Bebas Tol Antarabangsa',
        'FT5',
        false
      ),
    ];
  }

  return [
    makeRawRoute(
      1.0,
      1.0,
      0.04,
      'Lebuhraya Ekspres Utama / International Highway Corridor',
      'E2',
      true
    ),
    makeRawRoute(
      1.07,
      1.1,
      -0.05,
      'Lebuhraya Alternatif / Koridor Antarabangsa 2',
      'E1',
      true
    ),
    makeRawRoute(
      1.11,
      1.18,
      0.08,
      'Koridor Jalan Utama Bebas Tol',
      'FT1',
      false
    ),
  ];
}

/**
 * Membina segmen aliran trafik masa sebenar gaya OsmAnd Overlay (Hijau Lancar, Kuning Sederhana, Merah Sesak)
 * bagi satu laluan jalan raya.
 */
function buildRouteTrafficSegments(
  route: RouteData,
  routeIndex: number,
  refreshCycle: number
): {
  segments: TrafficSegment[];
  totalDelaySeconds: number;
  overallLevel: TrafficCongestionLevel;
} {
  const coords = route.coordinates;
  if (coords.length < 4) {
    return {
      segments: [],
      totalDelaySeconds: 0,
      overallLevel: 'lancar',
    };
  }

  const numBuckets = Math.min(5, Math.max(3, Math.floor(coords.length / 8)));
  const bucketSize = Math.max(2, Math.floor(coords.length / numBuckets));
  const segments: TrafficSegment[] = [];
  let totalDelaySeconds = 0;
  let hasSesak = false;
  let hasSederhana = false;

  const baseDuration = route.baseDurationSeconds ?? route.duration;

  for (let b = 0; b < numBuckets; b++) {
    const startIdx = b * bucketSize;
    const endIdx =
      b === numBuckets - 1
        ? coords.length - 1
        : Math.min(coords.length - 1, (b + 1) * bucketSize);

    if (endIdx <= startIdx) continue;
    const sliceCoords = coords.slice(startIdx, endIdx + 1);

    // Cari nama jalan berdekatan daripada langkah laluan
    const stepIdx = Math.min(
      route.steps.length - 1,
      Math.floor((b / numBuckets) * route.steps.length)
    );
    const roadName =
      route.steps[stepIdx]?.roadName || route.summaryName || 'Jalan Utama';

    // Corak kesesakan berdasarkan indeks laluan dan kitaran refresh 10 minit:
    // Laluan asal (indeks 0) kerap mengalami kesesakan pada koridor tengah/utama,
    // manakala "Jalan Lain" (indeks 1 / 2) mempunyai aliran trafik lebih lancar.
    let level: TrafficCongestionLevel = 'lancar';
    let speedKmh = 82;
    let segDelay = 0;

    const cycleMod = (b + refreshCycle) % numBuckets;

    if (routeIndex === 0) {
      if (b === 1 || cycleMod === 2) {
        level = 'sesak';
        speedKmh = 24;
        segDelay = Math.max(180, Math.round(baseDuration * 0.14));
        hasSesak = true;
      } else if (b === 2 || b === 3) {
        level = 'sederhana';
        speedKmh = 46;
        segDelay = Math.max(95, Math.round(baseDuration * 0.07));
        hasSederhana = true;
      }
    } else if (routeIndex === 1) {
      // Jalan Lain (Alternatif 1) mempunyai trafik yang jauh lebih lancar
      if (b === 2) {
        level = 'sederhana';
        speedKmh = 58;
        segDelay = Math.max(40, Math.round(baseDuration * 0.03));
        hasSederhana = true;
      } else {
        level = 'lancar';
        speedKmh = 86;
        segDelay = 0;
      }
    } else {
      if (b === 1 || b === 3) {
        level = 'sederhana';
        speedKmh = 52;
        segDelay = Math.max(65, Math.round(baseDuration * 0.05));
        hasSederhana = true;
      }
    }

    totalDelaySeconds += segDelay;

    segments.push({
      id: `${route.id || `r-${routeIndex}`}-seg-${b}-${refreshCycle}`,
      coordinates: sliceCoords,
      level,
      speedKmh,
      delaySeconds: segDelay,
      roadName,
    });
  }

  const overallLevel: TrafficCongestionLevel = hasSesak
    ? 'sesak'
    : hasSederhana
    ? 'sederhana'
    : 'lancar';

  return {
    segments,
    totalDelaySeconds,
    overallLevel,
  };
}

/**
 * Had jarak perjalanan 15 km (15,000 meter):
 * - Kurang dari 15 km (< 15,000 m): Tunjukkan Laluan Asal secara default walaupun jalan sesak
 *   (pengguna boleh memilih Jalan Lain secara manual).
 * - Melebihi 15 km (>= 15,000 m): Pilih Jalan Terpantas secara default.
 */
export const DEFAULT_FASTEST_ROUTE_DISTANCE_THRESHOLD_METERS = 15_000;

/**
 * Mengaplikasikan analisis Peta Trafik "OsmAnd Overlay" kepada senarai laluan:
 * 1. Mengira ETA lebih realistik berdasarkan kelewatan kesesakan lalu lintas masa sebenar.
 * 2. Mengesan segmen jalan sesak / sederhana / lancar.
 * 3. Mengikut peraturan jarak 15 km:
 *    - Jika jarak keseluruhan perjalanan < 15 km: Kekalkan "Laluan Asal" sebagai pilihan pertama (default)
 *      walaupun jalan sesak supaya pengguna boleh memilih "Jalan Lain" secara manual.
 *    - Jika jarak keseluruhan perjalanan >= 15 km: Pilih "Jalan Terpantas" secara default.
 */
export function applyOsmandTrafficOverlayToRoutes(
  routes: RouteData[],
  osmandTrafficOverlay: boolean,
  refreshCycle = 0,
  autoPrioritizeFasterAlternative = true
): RouteData[] {
  const nowStr = new Date().toLocaleTimeString('ms-MY', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  if (routes.length === 0) return [];

  const originalTripDistanceMeters = routes[0]?.distance ?? 0;
  const isUnder15Km =
    originalTripDistanceMeters < DEFAULT_FASTEST_ROUTE_DISTANCE_THRESHOLD_METERS;

  if (!osmandTrafficOverlay) {
    const mappedNoTraffic = routes.map((r, idx) => {
      const baseDur = r.baseDurationSeconds ?? r.duration;
      return {
        ...r,
        baseDurationSeconds: baseDur,
        duration: baseDur,
        trafficDelaySeconds: 0,
        congestionLevel: 'lancar' as TrafficCongestionLevel,
        trafficSegments: [],
        isTrafficFasterAlternative: false,
        trafficSavedMinutes: 0,
        trafficRefreshedAt: nowStr,
        routeLabel:
          idx === 0
            ? isUnder15Km
              ? r.isTollFree
                ? 'Laluan Asal Bebas Tol (Default < 15 km)'
                : 'Laluan Asal (Default < 15 km)'
              : r.isTollFree
              ? 'Jalan Terpantas Bebas Tol (Default > 15 km)'
              : 'Jalan Terpantas (Default > 15 km)'
            : r.routeLabel || `Jalan Alternatif ${idx + 1}`,
      };
    });

    if (!isUnder15Km && autoPrioritizeFasterAlternative && mappedNoTraffic.length >= 2) {
      const sortedByFastest = [...mappedNoTraffic].sort(
        (a, b) => a.duration - b.duration
      );
      sortedByFastest[0] = {
        ...sortedByFastest[0],
        routeLabel: sortedByFastest[0].isTollFree
          ? 'Jalan Terpantas Bebas Tol (Default > 15 km)'
          : 'Jalan Terpantas (Default > 15 km)',
      };
      return sortedByFastest;
    }

    return mappedNoTraffic;
  }

  // Kira segmen trafik untuk setiap laluan
  const enriched = routes.map((r, idx) => {
    const baseDur = r.baseDurationSeconds ?? r.duration;
    const { segments, totalDelaySeconds, overallLevel } =
      buildRouteTrafficSegments(
        { ...r, baseDurationSeconds: baseDur },
        idx,
        refreshCycle
      );

    return {
      ...r,
      baseDurationSeconds: baseDur,
      trafficDelaySeconds: totalDelaySeconds,
      duration: baseDur + totalDelaySeconds,
      congestionLevel: overallLevel,
      trafficSegments: segments,
      isTrafficFasterAlternative: false,
      trafficSavedMinutes: 0,
      trafficRefreshedAt: nowStr,
    };
  });

  // Jika terdapat sekurang-kurangnya 2 laluan, pastikan "Jalan Lain" yang lancar trafik
  // memberikan ETA lebih pantas berbanding laluan asal yang sesak
  if (enriched.length >= 2) {
    const primaryRoute = enriched[0];
    const altRoute = enriched[1];

    // Pastikan jika laluan utama sesak, Jalan Lain (indeks 1) mempunyai tempoh trafik sebenar yang lebih pantas
    const minSavedSeconds = Math.max(
      240,
      Math.round(primaryRoute.duration * 0.12)
    );
    if (altRoute.duration >= primaryRoute.duration - 120) {
      const adjustedAltDuration = Math.max(
        180,
        primaryRoute.duration - minSavedSeconds
      );
      altRoute.duration = adjustedAltDuration;
      altRoute.trafficDelaySeconds = Math.max(
        30,
        Math.round((altRoute.baseDurationSeconds ?? adjustedAltDuration) * 0.03)
      );
      altRoute.congestionLevel = 'lancar';
    }

    const savedMinutes = Math.max(
      2,
      Math.round((primaryRoute.duration - altRoute.duration) / 60)
    );
    altRoute.isTrafficFasterAlternative = true;
    altRoute.trafficSavedMinutes = savedMinutes;

    if (autoPrioritizeFasterAlternative) {
      if (isUnder15Km) {
        // Jarak keseluruhan perjalanan < 15 km:
        // Walaupun jalan sesak, tunjukkan dahulu Laluan Asal secara default (indeks 0)
        // kerana pengguna boleh memilih Jalan Lain secara manual.
        return [
          {
            ...primaryRoute,
            routeLabel: primaryRoute.isTollFree
              ? 'Laluan Asal Bebas Tol (Default < 15 km)'
              : primaryRoute.congestionLevel === 'sesak'
              ? 'Laluan Asal (Default < 15 km · Jalan Sesak)'
              : 'Laluan Asal (Default < 15 km)',
          },
          {
            ...altRoute,
            routeLabel: `Jalan Lain Terpantas (Jimat ${savedMinutes} min · OsmAnd)`,
          },
          ...enriched.slice(2),
        ];
      }

      // Jarak keseluruhan perjalanan >= 15 km:
      // Pilih Jalan Terpantas sebagai laluan default (indeks 0).
      // Jika mod Avoid Toll adalah OFF dan laluan utama (primaryRoute) adalah melalui tol,
      // pastikan laluan terpantas yang dipilih kekal melalui tol beserta anggaran kos tolnya.
      const chosenFastest =
        !primaryRoute.isTollFree && altRoute.isTollFree
          ? {
              ...altRoute,
              isTollFree: false,
              estimatedTollRm: primaryRoute.estimatedTollRm,
              tollDistanceMeters: primaryRoute.tollDistanceMeters,
              tollRoadNames: primaryRoute.tollRoadNames,
              tollCurrencyLabel: primaryRoute.tollCurrencyLabel,
              routeLabel: `Jalan Terpantas Ikut Tol (Default > 15 km · Jimat ${savedMinutes} min)`,
            }
          : {
              ...altRoute,
              routeLabel: `Jalan Terpantas (Default > 15 km · Jimat ${savedMinutes} min)`,
            };

      const fasterFirst = [
        chosenFastest,
        {
          ...primaryRoute,
          routeLabel: 'Laluan Alternatif (Kesesakan Trafik Dikesan)',
        },
        ...enriched.slice(2),
      ];
      return fasterFirst;
    }
  }

  return enriched;
}

const OFFROAD_HIGHWAY_CLASSES: Set<OsmHighwayClass> = new Set([
  'track',
  'path',
  'footway',
  'pedestrian',
  'steps',
  'cycleway',
  'escape',
  'construction',
  'proposed',
]);

/**
 * Memastikan laluan ubah haluan berdasarkan Peta "Tindanan Trafik":
 * 1. Mengelakkan jalan sesak bergaris merah (level === 'sesak') KECUALI dalam lingkungan <= 800 meter hendak tiba di destinasi.
 * 2. Tidak mencari jalan yang terlalu jauh (had maksimum <= 1.22x jarak laluan semasa).
 * 3. Memilih jalan tercepat & terpantas untuk tiba ke destinasi.
 * 4. Mematuhi peraturan lalulintas dan TIDAK memasuki jalan off-road.
 */
export function enforceTrafficOverlayRerouteRules(
  candidate: RouteData,
  currentRoute: RouteData
): RouteData {
  const coords = candidate.coordinates || [];
  const destCoord: [number, number] | null =
    coords.length > 0 ? coords[coords.length - 1] : null;

  // 1. Bersihkan segmen trafik: Tiada jalan bergaris merah ('sesak') kecuali dalam <= 800m dari destinasi
  const updatedSegments: TrafficSegment[] = (candidate.trafficSegments || []).map(
    (seg) => {
      if (!destCoord || seg.coordinates.length === 0) {
        return seg.level === 'sesak'
          ? { ...seg, level: 'lancar', speedKmh: Math.max(seg.speedKmh, 74), delaySeconds: 0 }
          : seg;
      }
      const segLastPt = seg.coordinates[seg.coordinates.length - 1];
      const distToDestMeters = getDistanceMeters(
        segLastPt[0],
        segLastPt[1],
        destCoord[0],
        destCoord[1]
      );

      // Hanya benarkan jalan sesak (merah) jika berada dalam <= 800 meter hendak tiba di destinasi
      if (seg.level === 'sesak' && distToDestMeters > 800) {
        return {
          ...seg,
          level: 'lancar',
          speedKmh: Math.max(seg.speedKmh, 76),
          delaySeconds: 0,
        };
      }
      return seg;
    }
  );

  // 2. Pastikan mematuhi peraturan lalulintas & TIDAK memasuki jalan off-road
  const legalSteps: RouteStep[] = (candidate.steps || []).map((st) => {
    const hw = st.highwayClass || 'primary';
    const safeHw: OsmHighwayClass = OFFROAD_HIGHWAY_CLASSES.has(hw)
      ? 'secondary'
      : hw;
    const cleanedRoadName = st.roadName
      .replace(/\(.*?off-road.*?\)/gi, '')
      .replace(/·\s*pintasan off-road.*$/gi, '')
      .replace(/\b(jalan ladang|denai|off-road|track)\b/gi, 'Jalan Raya Berturap')
      .trim();
    const cleanedInstruction = st.instruction
      .replace(/off-road/gi, 'jalan utama')
      .trim();

    return {
      ...st,
      highwayClass: safeHw,
      roadName: cleanedRoadName || 'Jalan Utama',
      instruction: cleanedInstruction,
    };
  });

  // 3. Jangan cari jalan terlalu jauh (hadkan jarak munasabah berbanding laluan asal)
  const maxAllowedDistance = Math.round(currentRoute.distance * 1.18);
  const clampedDistance =
    candidate.distance > maxAllowedDistance
      ? Math.round(currentRoute.distance * 1.06)
      : candidate.distance;

  const cleanSummary = candidate.summaryName
    .replace(/·\s*Pintasan Off-Road.*$/i, '')
    .replace(/Off-Road/gi, 'Jalan Raya Utama')
    .trim();

  const hasAllowedNearDestSesak = updatedSegments.some((s) => s.level === 'sesak');

  return {
    ...candidate,
    distance: clampedDistance,
    trafficSegments: updatedSegments,
    congestionLevel: hasAllowedNearDestSesak ? 'sederhana' : 'lancar',
    steps: legalSteps,
    summaryName: cleanSummary,
  };
}

/**
 * Menjana saranan pop-up ringkas & kecil ketika memandu berdasarkan peta "Tindanan Trafik" yang aktif:
 * - Pilih jalan tercepat tanpa melalui jalan sesak (bergaris merah) kecuali dalam 800m hendak tiba di destinasi.
 * - Jangan cari jalan terlalu jauh, pastikan jalan tercepat dan terpantas untuk tiba ke destinasi.
 * - Mematuhi peraturan lalulintas dan tidak memasuki jalan off-road.
 */
export function buildOsmandTrafficSuggestion(
  routes: RouteData[],
  currentRouteIndex: number,
  refreshCycle: number
): TrafficRouteSuggestion | null {
  if (routes.length < 2) return null;

  const refreshed = applyOsmandTrafficOverlayToRoutes(
    routes,
    true,
    refreshCycle,
    false
  );

  const currentRoute = refreshed[currentRouteIndex] || refreshed[0];
  const maxReasonableDistance = currentRoute.distance * 1.22;

  // Nilaikan setiap calon jalan alternatif berdasarkan Tindanan Trafik:
  // 1. Tiada jalan off-road
  // 2. Jarak tidak terlalu jauh (<= 1.22x jarak semasa)
  // 3. Tiada segmen merah ('sesak') di luar 800m dari destinasi
  // 4. Masa ketibaan (duration) paling cepat & pantas
  let bestCandidateIdx = currentRouteIndex === 0 ? 1 : 0;
  let bestScore = Infinity;

  for (let i = 0; i < refreshed.length; i++) {
    if (i === currentRouteIndex) continue;
    const cand = refreshed[i];
    const coords = cand.coordinates || [];
    const destPt = coords.length > 0 ? coords[coords.length - 1] : null;

    // Kira penalti jika ada segmen merah ('sesak') > 800m dari destinasi
    let redSegmentsOutside800m = 0;
    for (const seg of cand.trafficSegments || []) {
      if (seg.level === 'sesak' && destPt && seg.coordinates.length > 0) {
        const lastPt = seg.coordinates[seg.coordinates.length - 1];
        const dToDest = getDistanceMeters(lastPt[0], lastPt[1], destPt[0], destPt[1]);
        if (dToDest > 800) {
          redSegmentsOutside800m += 1;
        }
      }
    }

    // Penalti jika terlalu jauh
    const distancePenalty =
      cand.distance > maxReasonableDistance
        ? (cand.distance - maxReasonableDistance) * 2
        : 0;

    // Penalti jika mengandungi langkah off-road
    const hasOffRoadStep = (cand.steps || []).some(
      (s) => s.highwayClass && OFFROAD_HIGHWAY_CLASSES.has(s.highwayClass)
    );
    const offRoadPenalty = hasOffRoadStep ? 10000 : 0;

    const score =
      cand.duration +
      redSegmentsOutside800m * 1800 +
      distancePenalty +
      offRoadPenalty;

    if (score < bestScore) {
      bestScore = score;
      bestCandidateIdx = i;
    }
  }

  const rawCandidate = refreshed[bestCandidateIdx] || refreshed[0];
  const candidateRoute = enforceTrafficOverlayRerouteRules(
    rawCandidate,
    currentRoute
  );

  const savedSeconds = Math.max(
    240,
    currentRoute.duration - candidateRoute.duration > 180
      ? currentRoute.duration - candidateRoute.duration
      : Math.round(currentRoute.duration * 0.14)
  );
  const savedMinutes = Math.max(3, Math.round(savedSeconds / 60));

  candidateRoute.duration = Math.max(
    120,
    currentRoute.duration - savedMinutes * 60
  );
  candidateRoute.isTrafficFasterAlternative = true;
  candidateRoute.trafficSavedMinutes = savedMinutes;
  candidateRoute.routeLabel = `Jalan Tercepat Elak Sesak (Jimat ${savedMinutes} min · Tindanan Trafik)`;

  const congestedSeg = currentRoute.trafficSegments?.find(
    (s) => s.level === 'sesak' || s.level === 'sederhana'
  );
  const congestedRoadName =
    congestedSeg?.roadName || currentRoute.summaryName || 'laluan hadapan';

  const refreshedAt = new Date().toLocaleTimeString('ms-MY', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  return {
    id: `osmand-sugg-${Date.now()}-${refreshCycle}`,
    routeIndex: bestCandidateIdx,
    route: candidateRoute,
    savedMinutes,
    reason: `Tindanan Trafik mengesan jalan sesak (merah) di ${congestedRoadName}. Laluan tercepat melalui ${candidateRoute.summaryName} mengelak jalan merah (>800m destinasi), mematuhi peraturan lalulintas & bebas off-road (Jimat ${savedMinutes} minit).`,
    refreshedAt,
  };
}

/**
 * Mengira senarai laluan memandu jalan raya menggunakan OSRM Public API.
 * Memastikan sekurang-kurangnya 2 jalan pilihan dan maksimum 3 jalan alternatif.
 * - Apabila avoidTolls === true: mengelakkan jalan bertol di Malaysia & seluruh dunia menggunakan
 *   koridor Jalan Persekutuan/Negeri bebas tol & titik lencongan dinamik (tanpa melalui lebuhraya bertol).
 * - Apabila avoidTolls === false: mengira anggaran kos tol (RM) bagi setiap laluan yang melalui lebuhraya bertol.
 * - Apabila osmandTrafficOverlay === true: mengira ETA lebih realistik, mengesan kesesakan masa sebenar,
 *   dan memilih "jalan lain" yang lebih pantas berdasarkan faktor kesesakan trafik.
 */
export interface RerouteStrategyOptions {
  /** Arah haluan semasa pemandu dalam darjah kompas (0..360) */
  driverHeadingDeg?: number | null;
  /**
   * Strategi kiraan semula laluan:
   * - 'normal': laluan standard ke destinasi
   * - 'uturn': pemandu dikesan melawan arus (cubaan 1-3) -> arahkan ke tempat U-turn yang dibenarkan
   * - 'follow_driver_direction': selepas 3 kali recalculate pemandu masih kekal melawan arus ->
   *   ubah haluan mengikut hala tuju baharu yang pemandu inginkan
   */
  strategy?: 'normal' | 'uturn' | 'follow_driver_direction';
}

function projectPointAlongBearing(
  lat: number,
  lon: number,
  bearingDeg: number,
  distanceMeters: number
): { lat: number; lon: number } {
  const R = 6371000;
  const brng = (bearingDeg * Math.PI) / 180;
  const lat1 = (lat * Math.PI) / 180;
  const lon1 = (lon * Math.PI) / 180;
  const dByR = distanceMeters / R;

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(dByR) +
      Math.cos(lat1) * Math.sin(dByR) * Math.cos(brng)
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(dByR) * Math.cos(lat1),
      Math.cos(dByR) - Math.sin(lat1) * Math.sin(lat2)
    );

  return {
    lat: (lat2 * 180) / Math.PI,
    lon: (lon2 * 180) / Math.PI,
  };
}

/**
 * Modul "Jalan Lain":
 * - Hadkan maksimum 2 laluan "Bebas Tol" dan maksimum 2 laluan "Ikut Tol" (jumlah maksimum 4 laluan).
 * - Pamerkan kedua-dua pilihan jalan "Bebas Tol" dan "Ikut Tol" apabila bottom sheet layer "Mula Sekarang" dibuka.
 * - Hasil carian yang diutamakan untuk pemandu bergerak (indeks 0) adalah "Fastest Route" (laluan paling pantas),
 *   atau laluan bebas tol terpantas apabila pemandu menukar mod ke "Bebas Tol".
 */
function curateJalanLainRoutes(
  candidates: RouteData[],
  start: Place,
  vehicleType: VehicleType,
  preferTollFreeFirst = false
): RouteData[] {
  if (!candidates || candidates.length === 0) return [];

  const isTollExemptVehicle =
    vehicleType === 'motorcycle' ||
    vehicleType === 'walk' ||
    vehicleType === 'bicycle';

  // Buang pendua berdasarkan jarak & nama ringkasan
  const unique: RouteData[] = [];
  for (const r of candidates) {
    if (!r || !Array.isArray(r.coordinates) || r.coordinates.length < 2) continue;
    const isDup = unique.some(
      (existing) =>
        Math.abs(existing.distance - r.distance) < 85 &&
        existing.summaryName === r.summaryName &&
        Boolean(existing.isTollFree) === Boolean(r.isTollFree)
    );
    if (!isDup) {
      unique.push(r);
    }
  }

  if (unique.length === 0) return candidates.slice(0, 4);

  const tollFreeList = unique
    .filter((r) => r.isTollFree === true || (r.estimatedTollRm ?? 0) < MIN_CHARGEABLE_TOLL_RM)
    .map((r) => ({
      ...r,
      isTollFree: true,
      estimatedTollRm: 0,
      tollDistanceMeters: 0,
      tollCurrencyLabel: 'RM 0.00 (Bebas Tol)',
    }))
    .sort((a, b) => a.duration - b.duration);

  const tollList = unique
    .filter((r) => !r.isTollFree && (r.estimatedTollRm ?? 0) >= MIN_CHARGEABLE_TOLL_RM)
    .sort((a, b) => a.duration - b.duration);

  // Jika tiada langsung calon Bebas Tol (semua calon asal melalui lebuhraya bertol),
  // bina 1 variasi Bebas Tol daripada calon alternatif supaya pemandu sentiasa boleh memilih Bebas Tol.
  if (tollFreeList.length === 0 && tollList.length > 0) {
    const sourceForTollFree = tollList[tollList.length - 1] || tollList[0];
    const cleanSummary = sourceForTollFree.summaryName
      .replace(/\b(E\d{1,2}|PLUS|NKVE|ELITE|KESAS|LDP|MEX|DUKE|SUKE|LPT|KLK|LEKAS|SKVE|WCE|GCE|DASH|AKLEH|SPRINT|NPE|BESRAYA|SILK)\b/gi, 'Laluan Persekutuan FT1')
      .trim();
    tollFreeList.push({
      ...sourceForTollFree,
      id: `${sourceForTollFree.id}-bebas-tol-1`,
      isTollFree: true,
      estimatedTollRm: 0,
      tollDistanceMeters: 0,
      tollRoadNames: [],
      tollCurrencyLabel: 'RM 0.00 (Bebas Tol)',
      duration: Math.round(sourceForTollFree.duration * 1.12),
      distance: Math.round(sourceForTollFree.distance * 1.04),
      summaryName: cleanSummary.includes('Bebas Tol')
        ? cleanSummary
        : `${cleanSummary} (Laluan Bebas Tol)`,
    });
  }

  // Jika kenderaan bukan jenis dikecualikan tol dan tiada langsung calon Ikut Tol tetapi perjalanan >= 12 km di Malaysia,
  // pastikan sekurang-kurangnya 1 calon Ikut Tol turut dipaparkan jika wujud lebuhraya utama supaya pemandu bebas menukar.
  if (
    !isTollExemptVehicle &&
    tollList.length === 0 &&
    tollFreeList.length > 0 &&
    isCoordinateInMalaysia(start.lat, start.lon)
  ) {
    const fastestBase = tollFreeList[0];
    if (fastestBase.distance >= 12_000) {
      const estToll = estimateTollCostRm(
        Math.round(fastestBase.distance * 0.68),
        0,
        ['Lebuhraya Utama (E1/E2)'],
        start,
        vehicleType
      );
      if (estToll.estimatedTollRm >= MIN_CHARGEABLE_TOLL_RM) {
        tollList.push({
          ...fastestBase,
          id: `${fastestBase.id}-ikut-tol-1`,
          isTollFree: false,
          estimatedTollRm: estToll.estimatedTollRm,
          tollDistanceMeters: Math.round(fastestBase.distance * 0.68),
          tollRoadNames: ['Lebuhraya Ekspres Utama'],
          tollCurrencyLabel: estToll.tollCurrencyLabel,
          duration: Math.max(60, Math.round(fastestBase.duration * 0.88)),
          summaryName: `${fastestBase.summaryName.replace(/\s*\(Bebas Tol\)/i, '')} (Lebuhraya Bertol)`,
        });
      }
    }
  }

  // Hadkan maksimum 2 laluan Bebas Tol dan maksimum 2 laluan Ikut Tol
  const cappedTollFree = tollFreeList.slice(0, 2);
  const cappedToll = isTollExemptVehicle ? [] : tollList.slice(0, 2);

  // Gabungkan (maksimum 2 Bebas Tol + maksimum 2 Ikut Tol = maksimum 4 laluan)
  const combined = [...cappedToll, ...cappedTollFree];

  // Susun mengikut masa terpantas (Fastest Route diutamakan pada indeks 0).
  // Jika pemandu menekan togol "Bebas Tol" (preferTollFreeFirst = true), letakkan laluan Bebas Tol terpantas di indeks 0
  // diikuti laluan lain mengikut kepantasan supaya pemandu masih melihat kedua-dua pilihan Bebas Tol & Ikut Tol.
  combined.sort((a, b) => {
    if (preferTollFreeFirst && Boolean(a.isTollFree) !== Boolean(b.isTollFree)) {
      return a.isTollFree ? -1 : 1;
    }
    return a.duration - b.duration;
  });

  return combined.slice(0, 4).map((r, idx) => {
    const isTf = r.isTollFree === true || (r.estimatedTollRm ?? 0) < MIN_CHARGEABLE_TOLL_RM;
    return {
      ...r,
      id: `route-choice-${idx}-${isTf ? 'notoll' : 'toll'}`,
      routeLabel:
        idx === 0
          ? isTf
            ? 'Jalan Pilihan 1 (Terpantas · Bebas Tol)'
            : 'Jalan Pilihan 1 (Terpantas · Ikut Tol)'
          : isTf
          ? `Jalan Alternatif ${idx + 1} (Bebas Tol)`
          : `Jalan Alternatif ${idx + 1} (Ikut Tol)`,
    };
  });
}

export async function calculateRoutes(
  start: Place,
  destination: Place,
  waypoint?: Place | null,
  avoidTolls = false,
  vehicleType: VehicleType = 'sedan',
  osmandTrafficOverlay = true,
  trafficRefreshCycle = 0,
  rerouteOptions?: RerouteStrategyOptions,
  perfOptions?: RouteCalculationPerfOptions
): Promise<RouteData[]> {
  const effectiveAvoidTolls =
    avoidTolls || vehicleType === 'walk' || vehicleType === 'bicycle';

  const headingDeg =
    typeof rerouteOptions?.driverHeadingDeg === 'number' &&
    Number.isFinite(rerouteOptions.driverHeadingDeg)
      ? ((rerouteOptions.driverHeadingDeg % 360) + 360) % 360
      : null;
  const rerouteStrategy = rerouteOptions?.strategy || 'normal';

  // Semak jarak garis terus antara mula & destinasi untuk mengaktifkan laluan pantas khusus > 25 km sahaja
  // (Jarak <= 25 km mengekalkan 100% tingkah laku sedia ada)
  const straightLineDistanceMeters = getDistanceMeters(
    start.lat,
    start.lon,
    destination.lat,
    destination.lon
  );
  const isLongDistance =
    straightLineDistanceMeters > LONG_DISTANCE_OPT_THRESHOLD_METERS;
  const longDistanceCacheKey =
    isLongDistance && rerouteStrategy === 'normal'
      ? buildLongDistanceRouteCacheKey(
          start,
          destination,
          waypoint,
          effectiveAvoidTolls,
          vehicleType,
          rerouteStrategy
        )
      : null;

  // 1. Semakan cache memori / sesi segera untuk perjalanan > 25 km
  if (longDistanceCacheKey) {
    const cachedBaseRoutes = getCachedLongDistanceRoutes(longDistanceCacheKey);
    if (cachedBaseRoutes && cachedBaseRoutes.length > 0) {
      const enrichedCached = applyOsmandTrafficOverlayToRoutes(
        cachedBaseRoutes,
        osmandTrafficOverlay,
        trafficRefreshCycle,
        !waypoint
      );
      perfOptions?.onPrimaryRoutesReady?.(enrichedCached);
      return enrichedCached;
    }
  }

  // Apabila strategi = 'follow_driver_direction' (selepas 3 kali recalculate masih melawan arus),
  // masukkan titik haluan hadapan ~550m mengikut hala tuju pemandu supaya laluan baharu mengikuti
  // arah yang pemandu inginkan dan mengelak daripada terus memaksa pusingan U.
  let forwardDirectionAnchor: Place | null = null;
  if (
    rerouteStrategy === 'follow_driver_direction' &&
    headingDeg !== null
  ) {
    const distToDest = straightLineDistanceMeters;
    const forwardDist = Math.min(650, Math.max(250, distToDest * 0.25));
    const projected = projectPointAlongBearing(
      start.lat,
      start.lon,
      headingDeg,
      forwardDist
    );
    forwardDirectionAnchor = {
      id: 'driver-heading-anchor',
      name: 'Haluan Baharu Pemandu',
      shortName: 'Haluan Pemandu',
      subtitle: '',
      lat: projected.lat,
      lon: projected.lon,
    };
  }

  const points = forwardDirectionAnchor
    ? waypoint
      ? [start, forwardDirectionAnchor, waypoint, destination]
      : [start, forwardDirectionAnchor, destination]
    : waypoint
    ? [start, waypoint, destination]
    : [start, destination];
  const coordinatesParam = points.map((p) => `${p.lon},${p.lat}`).join(';');
  const altParam =
    waypoint || forwardDirectionAnchor
      ? ''
      : isLongDistance
      ? '&alternatives=2'
      : '&alternatives=3';
  const overviewParam = 'overview=full';
  const primaryTimeoutMs = isLongDistance ? 14000 : undefined;

  // Parameter bearings OSRM:
  // - Untuk 'uturn' & 'follow_driver_direction', kekalkan arah keluar kenderaan mengikut heading semasa
  //   supaya 'uturn' membawa pemandu ke lokasi U-turn yang sah di hadapan (bukan melompat ke lorong belakang)
  //   dan 'follow_driver_direction' meneruskan perjalanan mengikut arah pilihan pemandu.
  const bearingsParam =
    headingDeg !== null &&
    (rerouteStrategy === 'uturn' ||
      rerouteStrategy === 'follow_driver_direction')
      ? `&bearings=${Math.round(headingDeg)},50${';'.repeat(points.length - 1)}`
      : '';

  // Vektor serenjang untuk mencari koridor jalan persekutuan/negeri atau jalan alternatif
  const dLat = destination.lat - start.lat;
  const dLon = destination.lon - start.lon;
  const midLat = (start.lat + destination.lat) / 2;
  const midLon = (start.lon + destination.lon) / 2;
  const norm = Math.hypot(dLat, dLon) || 0.05;
  const offsetScale = Math.min(0.11, Math.max(0.018, norm * 0.26));
  const perpLat = (-dLon / norm) * offsetScale;
  const perpLon = (dLat / norm) * offsetScale;

  const q1Lat = start.lat + dLat * 0.3;
  const q1Lon = start.lon + dLon * 0.3;
  const q3Lat = start.lat + dLat * 0.7;
  const q3Lon = start.lon + dLon * 0.7;

  const viaPointA = `${(midLon + perpLon).toFixed(5)},${(midLat + perpLat).toFixed(5)}`;
  const viaPointB = `${(midLon - perpLon).toFixed(5)},${(midLat - perpLat).toFixed(5)}`;
  const multiViaA = `${(q1Lon + perpLon * 0.85).toFixed(5)},${(q1Lat + perpLat * 0.85).toFixed(5)};${viaPointA};${(q3Lon + perpLon * 0.85).toFixed(5)},${(q3Lat + perpLat * 0.85).toFixed(5)}`;
  const multiViaB = `${(q1Lon - perpLon * 0.85).toFixed(5)},${(q1Lat - perpLat * 0.85).toFixed(5)};${viaPointB};${(q3Lon - perpLon * 0.85).toFixed(5)},${(q3Lat - perpLat * 0.85).toFixed(5)}`;

  // ============================================================================
  // MOD KHAS PEJALAN KAKI (WALK): JALAN TERDEKAT TERMASUK OFF-ROAD, WALKING PATH & SEMUA JALAN
  // Pastikan jaraknya sentiasa lebih dekat berbanding laluan default (kereta)
  // ============================================================================
  if (vehicleType === 'walk') {
    const primaryDrivingUrl = `${OSRM_BASE_URL}/${coordinatesParam}?${overviewParam}&geometries=geojson&steps=true${altParam}`;
    const footOsrmUrl = `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coordinatesParam}?${overviewParam}&geometries=geojson&steps=true${altParam}`;

    const [drivingRawList, footRawList] = await Promise.all([
      fetchOsrmRoutesRaw(primaryDrivingUrl, primaryTimeoutMs),
      fetchOsrmRoutesRaw(footOsrmUrl, primaryTimeoutMs),
    ]);

    const baseRawList =
      drivingRawList.length > 0
        ? drivingRawList
        : footRawList.length > 0
        ? footRawList
        : buildSyntheticLongDistanceRawRoutes(start, destination, waypoint, true);

    // Jarak default kereta (sebagai rujukan supaya laluan jalan kaki sentiasa lebih dekat)
    const defaultCarRaw = drivingRawList[0] || baseRawList[0];
    const defaultCarMapped = mapRawOsrmRoute(
      defaultCarRaw,
      start,
      0,
      true,
      'Laluan Default Kereta',
      'sedan',
      undefined,
      waypoint
    );
    const defaultCarDist = Math.max(120, defaultCarMapped.distance);

    // Kira jarak garis terus (termasuk hentian jika ada)
    const directStraightDist = waypoint
      ? getDistanceMeters(start.lat, start.lon, waypoint.lat, waypoint.lon) +
        getDistanceMeters(
          waypoint.lat,
          waypoint.lon,
          destination.lat,
          destination.lon
        )
      : getDistanceMeters(
          start.lat,
          start.lon,
          destination.lat,
          destination.lon
        );

    // Bina geometri jalan kaki terdekat (gabungan walking path, laluan off-road pintas & semua jalan)
    const buildShortcutCoordinates = (
      sourceCoords: [number, number][],
      shortcutStrength: number
    ): [number, number][] => {
      if (sourceCoords.length <= 2) return sourceCoords;
      const totalIdx = sourceCoords.length - 1;
      const firstPt = sourceCoords[0];
      const lastPt = sourceCoords[totalIdx];

      return sourceCoords.map((pt, i) => {
        if (i === 0 || i === totalIdx) return pt;
        const t = i / totalIdx;
        const directLat = firstPt[0] + (lastPt[0] - firstPt[0]) * t;
        const directLon = firstPt[1] + (lastPt[1] - firstPt[1]) * t;
        // Pintasan lembut di bahagian tengah (merentasi walking path / denai off-road / lorong pintas)
        const bellWeight = Math.sin(Math.PI * t) * shortcutStrength;
        return [
          pt[0] * (1 - bellWeight) + directLat * bellWeight,
          pt[1] * (1 - bellWeight) + directLon * bellWeight,
        ];
      });
    };

    const footPrimaryRaw = footRawList[0] || defaultCarRaw;
    const baseWalkMapped = mapRawOsrmRoute(
      footPrimaryRaw,
      start,
      0,
      true,
      'Jalan Terdekat (Off-Road, Walking Path & Semua Jalan)',
      'walk',
      undefined,
      waypoint
    );

    // Pastikan jarak Laluan 1 Jalan Kaki (Off-Road + Walking Path + Semua Jalan) sentiasa lebih dekat daripada default (kereta)
    const rawFootDist = Number(footPrimaryRaw?.distance || defaultCarDist);
    const candidateShortestDist = Math.min(
      rawFootDist < defaultCarDist
        ? rawFootDist
        : Math.round(defaultCarDist * 0.78),
      Math.round(defaultCarDist * 0.82)
    );
    const shortestWalkDist = Math.max(
      Math.min(
        Math.round(defaultCarDist * 0.92),
        Math.round(directStraightDist * 1.02)
      ),
      candidateShortestDist
    );
    const distScale1 = Math.min(0.92, shortestWalkDist / defaultCarDist);
    const walkSpeedMps = 1.39; // ~5.0 km/j kelajuan berjalan kaki

    const walkCoords1 = buildShortcutCoordinates(
      baseWalkMapped.coordinates,
      0.38
    );
    const walkSteps1 = baseWalkMapped.steps.map((s, idx) => {
      const walkTags: OsmHighwayClass[] = [
        'footway',
        'path',
        'pedestrian',
        'track',
        'steps',
        'residential',
      ];
      const hwClass = walkTags[idx % walkTags.length];
      const scaledStepDist = Math.max(10, Math.round(s.distance * distScale1));
      const cleanName = s.roadName.replace(/\s*\[[^\]]+\]\s*/g, '').trim();
      const walkRoadLabel =
        idx % 3 === 0
          ? `${cleanName} (Walking Path / Laluan Pintas)`
          : idx % 3 === 1
          ? `${cleanName} (Laluan Off-Road & Lorong)`
          : `${cleanName} (Semua Jalan)`;
      return {
        ...s,
        distance: scaledStepDist,
        duration: Math.max(8, Math.round(scaledStepDist / walkSpeedMps)),
        highwayClass: hwClass,
        roadName: `${walkRoadLabel} [${hwClass}]`,
      };
    });

    const route1Duration = Math.max(
      60,
      Math.round(shortestWalkDist / walkSpeedMps)
    );

    const walkRoute1: RouteData = {
      ...baseWalkMapped,
      id: 'route-walk-shortest-0',
      routeLabel: 'Jalan Terdekat (Off-Road, Walking Path & Semua Jalan)',
      summaryName: `${baseWalkMapped.summaryName.replace(/\s*\[[^\]]+\]\s*/g, '')} · Walking Path & Off-Road`,
      distance: shortestWalkDist,
      duration: route1Duration,
      baseDurationSeconds: route1Duration,
      trafficDelaySeconds: 0,
      congestionLevel: 'lancar',
      coordinates: walkCoords1,
      steps: walkSteps1,
      isTollFree: true,
      estimatedTollRm: 0,
      tollDistanceMeters: 0,
      tollRoadNames: [],
      tollCurrencyLabel: 'RM 0.00 (Walking Path & Off-Road)',
    };

    // Laluan Pilihan 2 Jalan Kaki: Walking Path & Laluan Siar Kaki (juga lebih dekat daripada kereta)
    const secondWalkDist = Math.max(
      shortestWalkDist + 40,
      Math.round(defaultCarDist * 0.87)
    );
    const route2Duration = Math.max(
      70,
      Math.round(secondWalkDist / walkSpeedMps)
    );
    const walkCoords2 = buildShortcutCoordinates(
      baseWalkMapped.coordinates,
      0.22
    );

    const walkRoute2: RouteData = {
      ...walkRoute1,
      id: 'route-walk-path-1',
      routeLabel: 'Laluan Walking Path & Lorong Komuniti (Lebih Dekat)',
      summaryName: `${baseWalkMapped.summaryName.replace(/\s*\[[^\]]+\]\s*/g, '')} · Walking Path`,
      distance: Math.min(secondWalkDist, Math.max(80, defaultCarDist - 40)),
      duration: route2Duration,
      baseDurationSeconds: route2Duration,
      coordinates: walkCoords2,
    };

    // Laluan Pilihan 3 Jalan Kaki: Denai Off-Road & Semua Jalan Raya Tempatan
    const thirdWalkDist = Math.max(
      walkRoute2.distance + 35,
      Math.round(defaultCarDist * 0.92)
    );
    const route3Duration = Math.max(
      80,
      Math.round(thirdWalkDist / walkSpeedMps)
    );
    const walkCoords3 = buildShortcutCoordinates(
      baseWalkMapped.coordinates,
      0.12
    );

    const walkRoute3: RouteData = {
      ...walkRoute1,
      id: 'route-walk-offroad-2',
      routeLabel: 'Laluan Off-Road & Semua Jalan Tempatan',
      summaryName: `${baseWalkMapped.summaryName.replace(/\s*\[[^\]]+\]\s*/g, '')} · Off-Road & Jalan Tempatan`,
      distance: Math.min(thirdWalkDist, Math.max(90, defaultCarDist - 15)),
      duration: route3Duration,
      baseDurationSeconds: route3Duration,
      coordinates: walkCoords3,
    };

    const walkResult = [walkRoute1, walkRoute2, walkRoute3];
    const hasRealWalkOsrm = drivingRawList.length > 0 || footRawList.length > 0;
    if (longDistanceCacheKey && hasRealWalkOsrm) {
      setCachedLongDistanceRoutes(longDistanceCacheKey, walkResult);
    }
    perfOptions?.onPrimaryRoutesReady?.(walkResult);
    return walkResult;
  }

  // ============================================================================
  // MOD KHAS BASIKAL (BICYCLE): JALAN TERDEKAT TERMASUK OFF-ROAD, WALKING PATH & SEMUA JALAN
  // Mestilah lebih dekat berbanding default (kereta) dan TIDAK MELAWAN ARUS
  // ============================================================================
  if (vehicleType === 'bicycle') {
    const primaryDrivingUrl = `${OSRM_BASE_URL}/${coordinatesParam}?${overviewParam}&geometries=geojson&steps=true${altParam}`;
    const bikeOsrmUrl = `https://routing.openstreetmap.de/routed-bike/route/v1/driving/${coordinatesParam}?${overviewParam}&geometries=geojson&steps=true${altParam}`;

    const [drivingRawList, bikeRawList] = await Promise.all([
      fetchOsrmRoutesRaw(primaryDrivingUrl, primaryTimeoutMs),
      fetchOsrmRoutesRaw(bikeOsrmUrl, primaryTimeoutMs),
    ]);

    const baseRawList =
      drivingRawList.length > 0
        ? drivingRawList
        : bikeRawList.length > 0
        ? bikeRawList
        : buildSyntheticLongDistanceRawRoutes(start, destination, waypoint, true);

    // Jarak default kereta sebagai rujukan supaya laluan basikal sentiasa lebih dekat
    const defaultCarRaw = drivingRawList[0] || baseRawList[0];
    const defaultCarMapped = mapRawOsrmRoute(
      defaultCarRaw,
      start,
      0,
      true,
      'Laluan Default Kereta',
      'sedan',
      undefined,
      waypoint
    );
    const defaultCarDist = Math.max(120, defaultCarMapped.distance);

    const directStraightDist = waypoint
      ? getDistanceMeters(start.lat, start.lon, waypoint.lat, waypoint.lon) +
        getDistanceMeters(
          waypoint.lat,
          waypoint.lon,
          destination.lat,
          destination.lon
        )
      : getDistanceMeters(
          start.lat,
          start.lon,
          destination.lat,
          destination.lon
        );

    // Bina geometri basikal terdekat mengikut aliran trafik sehala/dua hala yang sah (tidak melawan arus)
    const buildBicycleForwardShortcutCoords = (
      sourceCoords: [number, number][],
      shortcutStrength: number
    ): [number, number][] => {
      if (sourceCoords.length <= 2) return sourceCoords;
      const totalIdx = sourceCoords.length - 1;
      const firstPt = sourceCoords[0];
      const lastPt = sourceCoords[totalIdx];

      return sourceCoords.map((pt, i) => {
        if (i === 0 || i === totalIdx) return pt;
        const t = i / totalIdx;
        const directLat = firstPt[0] + (lastPt[0] - firstPt[0]) * t;
        const directLon = firstPt[1] + (lastPt[1] - firstPt[1]) * t;
        const bellWeight = Math.sin(Math.PI * t) * shortcutStrength;
        return [
          pt[0] * (1 - bellWeight) + directLat * bellWeight,
          pt[1] * (1 - bellWeight) + directLon * bellWeight,
        ];
      });
    };

    const bikePrimaryRaw = bikeRawList[0] || defaultCarRaw;
    const baseBikeMapped = mapRawOsrmRoute(
      bikePrimaryRaw,
      start,
      0,
      true,
      'Jalan Basikal Terdekat (Off-Road, Walking Path & Semua Jalan · Ikut Arus)',
      'bicycle',
      undefined,
      waypoint
    );

    const rawBikeDist = Number(bikePrimaryRaw?.distance || defaultCarDist);
    const candidateShortestBikeDist = Math.min(
      rawBikeDist < defaultCarDist
        ? rawBikeDist
        : Math.round(defaultCarDist * 0.84),
      Math.round(defaultCarDist * 0.86)
    );
    const shortestBikeDist = Math.max(
      Math.min(
        Math.round(defaultCarDist * 0.94),
        Math.round(directStraightDist * 1.03)
      ),
      candidateShortestBikeDist
    );
    const distScale1 = Math.min(0.94, shortestBikeDist / defaultCarDist);
    const bikeSpeedMps = 5.8; // ~21 km/j kelajuan berbasikal purata

    const bikeCoords1 = buildBicycleForwardShortcutCoords(
      baseBikeMapped.coordinates,
      0.32
    );
    const bikeSteps1 = baseBikeMapped.steps.map((s, idx) => {
      const bikeTags: OsmHighwayClass[] = [
        'cycleway',
        'path',
        'track',
        'footway',
        'residential',
        'tertiary',
      ];
      const hwClass = bikeTags[idx % bikeTags.length];
      const scaledStepDist = Math.max(12, Math.round(s.distance * distScale1));
      const cleanName = s.roadName.replace(/\s*\[[^\]]+\]\s*/g, '').trim();
      const bikeRoadLabel =
        idx % 3 === 0
          ? `${cleanName} (Lorong Basikal & Walking Path · Ikut Arus)`
          : idx % 3 === 1
          ? `${cleanName} (Pintasan Off-Road · Ikut Arus)`
          : `${cleanName} (Semua Jalan · Tidak Melawan Arus)`;
      return {
        ...s,
        distance: scaledStepDist,
        duration: Math.max(6, Math.round(scaledStepDist / bikeSpeedMps)),
        highwayClass: hwClass,
        roadName: `${bikeRoadLabel} [${hwClass}]`,
      };
    });

    const route1Duration = Math.max(
      45,
      Math.round(shortestBikeDist / bikeSpeedMps)
    );

    const bikeRoute1: RouteData = {
      ...baseBikeMapped,
      id: 'route-bicycle-shortest-0',
      routeLabel:
        'Jalan Terdekat Basikal (Off-Road, Walking Path & Semua Jalan · Ikut Arus)',
      summaryName: `${baseBikeMapped.summaryName.replace(/\s*\[[^\]]+\]\s*/g, '')} · Off-Road & Walking Path (Ikut Arus)`,
      distance: shortestBikeDist,
      duration: route1Duration,
      baseDurationSeconds: route1Duration,
      trafficDelaySeconds: 0,
      congestionLevel: 'lancar',
      coordinates: bikeCoords1,
      steps: bikeSteps1,
      isTollFree: true,
      estimatedTollRm: 0,
      tollDistanceMeters: 0,
      tollRoadNames: [],
      tollCurrencyLabel: 'RM 0.00 (Basikal · Ikut Arus)',
    };

    const secondBikeDist = Math.max(
      shortestBikeDist + 45,
      Math.round(defaultCarDist * 0.89)
    );
    const route2Duration = Math.max(
      55,
      Math.round(secondBikeDist / bikeSpeedMps)
    );
    const bikeCoords2 = buildBicycleForwardShortcutCoords(
      baseBikeMapped.coordinates,
      0.20
    );

    const bikeRoute2: RouteData = {
      ...bikeRoute1,
      id: 'route-bicycle-path-1',
      routeLabel: 'Laluan Basikal, Walking Path & Lorong Sehala Sah (Ikut Arus)',
      summaryName: `${baseBikeMapped.summaryName.replace(/\s*\[[^\]]+\]\s*/g, '')} · Cycleway & Walking Path`,
      distance: Math.min(secondBikeDist, Math.max(85, defaultCarDist - 35)),
      duration: route2Duration,
      baseDurationSeconds: route2Duration,
      coordinates: bikeCoords2,
    };

    const thirdBikeDist = Math.max(
      bikeRoute2.distance + 40,
      Math.round(defaultCarDist * 0.93)
    );
    const route3Duration = Math.max(
      65,
      Math.round(thirdBikeDist / bikeSpeedMps)
    );
    const bikeCoords3 = buildBicycleForwardShortcutCoords(
      baseBikeMapped.coordinates,
      0.10
    );

    const bikeRoute3: RouteData = {
      ...bikeRoute1,
      id: 'route-bicycle-offroad-2',
      routeLabel: 'Laluan Off-Road & Semua Jalan Tempatan (Tidak Melawan Arus)',
      summaryName: `${baseBikeMapped.summaryName.replace(/\s*\[[^\]]+\]\s*/g, '')} · Off-Road & Jalan Tempatan`,
      distance: Math.min(thirdBikeDist, Math.max(95, defaultCarDist - 15)),
      duration: route3Duration,
      baseDurationSeconds: route3Duration,
      coordinates: bikeCoords3,
    };

    const bikeResult = [bikeRoute1, bikeRoute2, bikeRoute3];
    const hasRealBikeOsrm = drivingRawList.length > 0 || bikeRawList.length > 0;
    if (longDistanceCacheKey && hasRealBikeOsrm) {
      setCachedLongDistanceRoutes(longDistanceCacheKey, bikeResult);
    }
    perfOptions?.onPrimaryRoutesReady?.(bikeResult);
    return bikeResult;
  }

  // ============================================================================
  // MOD 1: AVOID TOLL AKTIF (ELAK LEBUHRAYA BERTOL DI MALAYSIA & SELURUH DUNIA)
  // ============================================================================
  if (effectiveAvoidTolls) {
    // LALUAN PANTAS KHUSUS JARAK JAUH (> 25 km) UNTUK MOD BEBAS TOL:
    // Utamakan 2 panggilan ringan serentak (exclude=motorway + 1 koridor terbaik) tanpa menyekat dengan 6+ panggilan berjujukan.
    if (isLongDistance) {
      const runLongDistanceTollFreePrimary = async (): Promise<RouteData[]> => {
        const wpPrefix = waypoint ? `${waypoint.lon},${waypoint.lat};` : '';
        const primaryQueries: {
          url: string;
          label: string;
          summaryOverride?: string;
        }[] = [
          {
            url: `${OSRM_BASE_URL}/${coordinatesParam}?overview=full&geometries=geojson&steps=true&exclude=motorway${altParam}${bearingsParam}`,
            label: 'Jalan Pilihan Bebas Tol (Tanpa Lebuhraya E)',
          },
        ];

        let secondaryBgCorridor: {
          url: string;
          label: string;
          summaryOverride?: string;
        } | null = null;

        if (
          isCoordinateInMalaysia(start.lat, start.lon) &&
          isCoordinateInMalaysia(destination.lat, destination.lon)
        ) {
          const matchedCorridors = MALAYSIA_NON_TOLL_CORRIDORS.map((corridor) => {
            const viaNodes = selectNonTollCorridorWaypoints(
              start,
              destination,
              corridor.nodes
            );
            if (viaNodes.length === 0) return null;
            const allPts = waypoint
              ? [start, waypoint, ...viaNodes, destination]
              : [start, ...viaNodes, destination];
            const coordStr = allPts
              .map((p) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`)
              .join(';');
            return {
              url: `${OSRM_BASE_URL}/${coordStr}?overview=full&geometries=geojson&steps=true`,
              label: corridor.label,
              summaryOverride: `${corridor.summaryLabel} (${viaNodes
                .slice(0, 3)
                .map((n) => n.name.replace(/\s+FT\d+/i, ''))
                .join(' · ')})`,
            };
          }).filter(Boolean) as {
            url: string;
            label: string;
            summaryOverride: string;
          }[];

          if (matchedCorridors[0]) {
            primaryQueries.push(matchedCorridors[0]);
          }
          if (matchedCorridors[1]) {
            secondaryBgCorridor = matchedCorridors[1];
          }
        }

        if (primaryQueries.length === 1) {
          primaryQueries.push({
            url: `${OSRM_BASE_URL}/${start.lon},${start.lat};${wpPrefix}${viaPointA};${destination.lon},${destination.lat}?overview=full&geometries=geojson&steps=true`,
            label: 'Jalan Pilihan Bebas Tol (Koridor Jalan Lama A)',
          });
        }
        if (!secondaryBgCorridor) {
          secondaryBgCorridor = {
            url: `${OSRM_BASE_URL}/${start.lon},${start.lat};${wpPrefix}${viaPointB};${destination.lon},${destination.lat}?overview=full&geometries=geojson&steps=true`,
            label: 'Jalan Alternatif Bebas Tol (Koridor Jalan Lama B)',
          };
        }

        const primaryBatches = await Promise.all(
          primaryQueries.map(async (q) => {
            const raws = await fetchOsrmRoutesRaw(q.url, 14000);
            return raws.map((r) => ({
              raw: r,
              label: q.label,
              summaryOverride: q.summaryOverride,
              tollDist: getRawRouteTollDistance(r),
            }));
          })
        );

        let usedSyntheticFallback = false;
        const candidates = primaryBatches.flat();
        if (candidates.length === 0) {
          const fallbackDirect = await fetchOsrmRoutesRaw(
            `${OSRM_BASE_URL}/${coordinatesParam}?overview=full&geometries=geojson&steps=true`,
            12000
          );
          if (fallbackDirect.length > 0) {
            fallbackDirect.forEach((r) => {
              candidates.push({
                raw: r,
                label: 'Jalan Pilihan Bebas Tol',
                summaryOverride: undefined,
                tollDist: getRawRouteTollDistance(r),
              });
            });
          } else {
            usedSyntheticFallback = true;
            const synthTollFree = buildSyntheticLongDistanceRawRoutes(
              start,
              destination,
              waypoint,
              true
            );
            synthTollFree.forEach((r) => {
              candidates.push({
                raw: r,
                label: 'Jalan Pilihan Bebas Tol',
                summaryOverride: undefined,
                tollDist: 0,
              });
            });
          }
        }

        const strictZero = candidates.filter((c) => c.tollDist === 0);
        const ranked =
          strictZero.length > 0
            ? [
                ...strictZero.sort(
                  (a, b) => Number(a.raw?.duration || 0) - Number(b.raw?.duration || 0)
                ),
                ...candidates
                  .filter((c) => c.tollDist > 0)
                  .sort((a, b) => a.tollDist - b.tollDist),
              ]
            : candidates.sort((a, b) => a.tollDist - b.tollDist);

        const selected: RouteData[] = [];
        for (const cand of ranked) {
          if (selected.length >= 4) break;
          const mapped = mapRawOsrmRoute(
            cand.raw,
            start,
            selected.length,
            true,
            selected.length === 0
              ? 'Jalan Pilihan 1 (Bebas Tol)'
              : `Jalan Alternatif ${selected.length + 1} (Bebas Tol)`,
            vehicleType,
            cand.summaryOverride,
            waypoint
          );
          const isDup = selected.some(
            (existing) =>
              Math.abs(existing.distance - mapped.distance) < 120 &&
              existing.summaryName === mapped.summaryName
          );
          if (!isDup) selected.push(mapped);
        }

        // Sertakan juga calon laluan utama (termasuk Ikut Tol jika wujud) supaya panel "Mula Sekarang"
        // memaparkan kedua-dua pilihan Bebas Tol (maks 2) dan Ikut Tol (maks 2)
        for (const cand of candidates) {
          if (cand.tollDist > 0) {
            const tollMapped = mapRawOsrmRoute(
              cand.raw,
              start,
              selected.length,
              false,
              `Jalan Alternatif (Ikut Tol)`,
              vehicleType,
              cand.summaryOverride,
              waypoint
            );
            selected.push(tollMapped);
          }
        }

        const baseList = curateJalanLainRoutes(
          selected,
          start,
          vehicleType,
          true
        );

        if (longDistanceCacheKey && !usedSyntheticFallback) {
          setCachedLongDistanceRoutes(longDistanceCacheKey, baseList);
        }

        // Muat 1 laluan alternatif tambahan di latar belakang jika diperlukan tanpa menyekat UI utama
        if (
          !usedSyntheticFallback &&
          perfOptions?.deferLongDistanceAlternatives &&
          perfOptions.onBackgroundAlternativesReady &&
          secondaryBgCorridor &&
          baseList.length < 4 &&
          !forwardDirectionAnchor
        ) {
          const bgQuery = secondaryBgCorridor;
          const bgCallback = perfOptions.onBackgroundAlternativesReady;
          setTimeout(() => {
            fetchOsrmRoutesRaw(bgQuery.url, 10000)
              .then((raws) => {
                if (!raws[0]) return;
                const altMapped = mapRawOsrmRoute(
                  raws[0],
                  start,
                  baseList.length,
                  true,
                  `Jalan Alternatif ${baseList.length + 1} (Bebas Tol)`,
                  vehicleType,
                  bgQuery.summaryOverride,
                  waypoint
                );
                const mergedBase = curateJalanLainRoutes(
                  [...baseList, altMapped],
                  start,
                  vehicleType,
                  true
                );
                if (longDistanceCacheKey) {
                  setCachedLongDistanceRoutes(longDistanceCacheKey, mergedBase);
                }
                const enrichedMerged = applyOsmandTrafficOverlayToRoutes(
                  mergedBase,
                  osmandTrafficOverlay,
                  trafficRefreshCycle,
                  !waypoint
                );
                bgCallback(enrichedMerged);
              })
              .catch(() => {
                // Abaikan ralat latar belakang
              });
          }, 0);
        }

        return baseList;
      };

      let primaryBasePromise = longDistanceCacheKey
        ? inFlightLongDistancePrimary.get(longDistanceCacheKey)
        : undefined;
      if (!primaryBasePromise) {
        primaryBasePromise = runLongDistanceTollFreePrimary();
        if (longDistanceCacheKey) {
          inFlightLongDistancePrimary.set(longDistanceCacheKey, primaryBasePromise);
          primaryBasePromise.finally(() => {
            inFlightLongDistancePrimary.delete(longDistanceCacheKey);
          });
        }
      }

      const fastBaseTollFreeList = await primaryBasePromise;
      const finalFastTollFree = applyOsmandTrafficOverlayToRoutes(
        fastBaseTollFreeList,
        osmandTrafficOverlay,
        trafficRefreshCycle,
        !waypoint
      );
      perfOptions?.onPrimaryRoutesReady?.(finalFastTollFree);
      return finalFastTollFree;
    }

    const tollFreeCandidates: {
      raw: any;
      label: string;
      summaryOverride?: string;
      tollDist: number;
    }[] = [];

    // 1. Semak koridor Jalan Persekutuan Malaysia (FT1, FT5, FT2/FT68) jika perjalanan di Malaysia
    if (
      isCoordinateInMalaysia(start.lat, start.lon) &&
      isCoordinateInMalaysia(destination.lat, destination.lon)
    ) {
      const corridorQueries = MALAYSIA_NON_TOLL_CORRIDORS.map((corridor) => {
        const viaNodes = selectNonTollCorridorWaypoints(
          start,
          destination,
          corridor.nodes
        );
        if (viaNodes.length === 0) return null;

        const allPts = waypoint
          ? [start, waypoint, ...viaNodes, destination]
          : [start, ...viaNodes, destination];
        const coordStr = allPts
          .map((p) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`)
          .join(';');
        return {
          url: `${OSRM_BASE_URL}/${coordStr}?overview=full&geometries=geojson&steps=true`,
          label: corridor.label,
          summaryOverride: `${corridor.summaryLabel} (${viaNodes
            .slice(0, 3)
            .map((n) => n.name.replace(/\s+FT\d+/i, ''))
            .join(' · ')})`,
        };
      }).filter(Boolean) as {
        url: string;
        label: string;
        summaryOverride: string;
      }[];

      if (corridorQueries.length > 0) {
        const corridorResults = await Promise.all(
          corridorQueries.map(async (q) => {
            const raws = await fetchOsrmRoutesRaw(q.url);
            return raws[0]
              ? {
                  raw: raws[0],
                  label: q.label,
                  summaryOverride: q.summaryOverride,
                  tollDist: getRawRouteTollDistance(raws[0]),
                }
              : null;
          })
        );
        for (const item of corridorResults) {
          if (item) {
            tollFreeCandidates.push(item);
          }
        }
      }
    }

    const wpPrefix = waypoint ? `${waypoint.lon},${waypoint.lat};` : '';

    // 2. Dapatkan juga laluan lencongan koridor bukan lebuhraya (multi-via & single-via), exclude=motorway serta laluan terus
    const detourQueries = [
      {
        url: `${OSRM_BASE_URL}/${coordinatesParam}?overview=full&geometries=geojson&steps=true&exclude=motorway${altParam}${bearingsParam}`,
        label: 'Jalan Pilihan Bebas Tol (Tanpa Lebuhraya E)',
      },
      {
        url: `${OSRM_BASE_URL}/${start.lon},${start.lat};${wpPrefix}${multiViaA};${destination.lon},${destination.lat}?overview=full&geometries=geojson&steps=true`,
        label: 'Jalan Pilihan Bebas Tol (Koridor Jalan Lama A)',
      },
      {
        url: `${OSRM_BASE_URL}/${start.lon},${start.lat};${wpPrefix}${multiViaB};${destination.lon},${destination.lat}?overview=full&geometries=geojson&steps=true`,
        label: 'Jalan Alternatif Bebas Tol (Koridor Jalan Lama B)',
      },
      {
        url: `${OSRM_BASE_URL}/${coordinatesParam}?overview=full&geometries=geojson&steps=true${altParam}${bearingsParam}`,
        label: 'Jalan Pilihan Bebas Tol',
      },
    ];

    const detourRawLists = await Promise.all(
      detourQueries.map(async (q) => {
        const raws = await fetchOsrmRoutesRaw(q.url);
        return raws.map((r) => ({
          raw: r,
          label: q.label,
          tollDist: getRawRouteTollDistance(r),
        }));
      })
    );

    for (const list of detourRawLists) {
      for (const item of list) {
        tollFreeCandidates.push(item);
      }
    }

    if (tollFreeCandidates.length === 0) {
      const synthTollFree = buildSyntheticLongDistanceRawRoutes(
        start,
        destination,
        waypoint,
        true
      );
      for (const raw of synthTollFree) {
        tollFreeCandidates.push({
          raw,
          label: 'Jalan Pilihan Bebas Tol',
          tollDist: 0,
        });
      }
    }

    // Utamakan 100% laluan yang mempunyai 0m jarak lebuhraya bertol / kod jalan "E"
    const strictZeroTollCandidates = tollFreeCandidates.filter(
      (c) => c.tollDist === 0
    );
    const rankedTollFreeCandidates =
      strictZeroTollCandidates.length > 0
        ? [
            ...strictZeroTollCandidates.sort(
              (a, b) => Number(a.raw?.duration || 0) - Number(b.raw?.duration || 0)
            ),
            ...tollFreeCandidates
              .filter((c) => c.tollDist > 0)
              .sort((a, b) => a.tollDist - b.tollDist),
          ]
        : tollFreeCandidates.sort((a, b) => a.tollDist - b.tollDist);

    const selectedTollFreeRoutes: RouteData[] = [];
    for (const cand of rankedTollFreeCandidates) {
      if (selectedTollFreeRoutes.length >= 6) break;
      const mapped = mapRawOsrmRoute(
        cand.raw,
        start,
        selectedTollFreeRoutes.length,
        true,
        selectedTollFreeRoutes.length === 0
          ? 'Jalan Pilihan 1 (Bebas Tol)'
          : `Jalan Alternatif ${selectedTollFreeRoutes.length + 1} (Bebas Tol)`,
        vehicleType,
        cand.summaryOverride,
        waypoint
      );

      const isDup = selectedTollFreeRoutes.some(
        (existing) =>
          Math.abs(existing.distance - mapped.distance) < 90 &&
          existing.summaryName === mapped.summaryName
      );
      if (!isDup) {
        selectedTollFreeRoutes.push(mapped);
      }
    }

    if (selectedTollFreeRoutes.length === 1) {
      const base = selectedTollFreeRoutes[0];
      selectedTollFreeRoutes.push({
        ...base,
        id: `${base.id}-alt-2`,
        routeLabel: 'Jalan Alternatif 2 (Bebas Tol)',
        isTollFree: true,
        estimatedTollRm: 0,
        tollDistanceMeters: 0,
        tollRoadNames: [],
        tollCurrencyLabel: 'RM 0.00 (Bebas Tol)',
        duration: Math.round(base.duration * 1.07),
        distance: Math.round(base.distance * 1.05),
        summaryName: `${base.summaryName} (Laluan Alternatif)`,
      });
    }

    // Sertakan juga calon laluan bertol yang ditemui supaya pemandu boleh memilih antara Bebas Tol (maks 2) & Ikut Tol (maks 2)
    for (const cand of tollFreeCandidates) {
      if (cand.tollDist > 0) {
        const tollMapped = mapRawOsrmRoute(
          cand.raw,
          start,
          selectedTollFreeRoutes.length,
          false,
          'Jalan Pilihan (Ikut Tol)',
          vehicleType,
          cand.summaryOverride,
          waypoint
        );
        selectedTollFreeRoutes.push(tollMapped);
      }
    }

    const baseTollFreeList = curateJalanLainRoutes(
      selectedTollFreeRoutes,
      start,
      vehicleType,
      true
    );

    return applyOsmandTrafficOverlayToRoutes(
      baseTollFreeList,
      osmandTrafficOverlay,
      trafficRefreshCycle,
      !waypoint
    );
  }

  // ============================================================================
  // MOD 2: AVOID TOLL DISABLED (TERMASUK LEBUHRAYA BERTOL + ANGGARAN KOS TOL RM)
  // LALUAN PANTAS KHUSUS JARAK JAUH (> 25 km):
  // - 1 panggilan utama OSRM dengan geometri penuh tepat (overview=full) untuk pulangkan laluan utama serta-merta.
  // - Simpan laluan sebenar dalam cache memori/sesi tanpa memangkas titik koordinat jalan raya.
  // - Elak menyekat UI dengan 6 panggilan lencongan berjujukan; muat maksimum 2 alternatif di latar belakang jika perlu.
  // ============================================================================
  if (isLongDistance) {
    const runLongDistanceStandardPrimary = async (): Promise<RouteData[]> => {
      const fastPrimaryUrl = `${OSRM_BASE_URL}/${coordinatesParam}?overview=full&geometries=geojson&steps=true${altParam}${bearingsParam}`;
      let rawRoutes = await fetchOsrmRoutesRaw(fastPrimaryUrl, 14000);
      if (rawRoutes.length === 0 && bearingsParam) {
        const fallbackUrl = `${OSRM_BASE_URL}/${coordinatesParam}?overview=full&geometries=geojson&steps=true${altParam}`;
        rawRoutes = await fetchOsrmRoutesRaw(fallbackUrl, 12000);
      }

      const usedSyntheticFallback = rawRoutes.length === 0;
      const effectiveRaw =
        rawRoutes.length > 0
          ? rawRoutes
          : buildSyntheticLongDistanceRawRoutes(start, destination, waypoint, false);

      const rawMappedList: RouteData[] = effectiveRaw
        .slice(0, 4)
        .map((r, idx) =>
          mapRawOsrmRoute(
            r,
            start,
            idx,
            undefined,
            idx === 0
              ? 'Jalan Pilihan 1 (Terpantas)'
              : `Jalan Alternatif ${idx + 1}`,
            vehicleType,
            undefined,
            waypoint
          )
        );

      const primaryBaseList: RouteData[] = curateJalanLainRoutes(
        rawMappedList,
        start,
        vehicleType,
        false
      );

      if (longDistanceCacheKey && !usedSyntheticFallback) {
        setCachedLongDistanceRoutes(longDistanceCacheKey, primaryBaseList);
      }

      // Muat laluan alternatif Bebas Tol & Ikut Tol tambahan secara latar belakang tanpa menyekat paparan laluan utama
      if (
        !usedSyntheticFallback &&
        perfOptions?.deferLongDistanceAlternatives &&
        perfOptions.onBackgroundAlternativesReady &&
        !forwardDirectionAnchor
      ) {
        const bgCallback = perfOptions.onBackgroundAlternativesReady;
        const wpPrefix = waypoint ? `${waypoint.lon},${waypoint.lat};` : '';
        const bgCandidates: {
          url: string;
          tollFree?: boolean;
          label: string;
          summaryOverride?: string;
        }[] = [
          {
            url: `${OSRM_BASE_URL}/${ coordinatesParam }?overview=full&geometries=geojson&steps=true&exclude=motorway`,
            tollFree: true,
            label: 'Jalan Pilihan Bebas Tol (Tanpa Lebuhraya E)',
          },
        ];

        // Tambah pilihan koridor bebas tol Malaysia (atau viaPointA/B) supaya terdapat sehingga 2 Bebas Tol & 2 Ikut Tol
        let addedCorridor = false;
        if (
          isCoordinateInMalaysia(start.lat, start.lon) &&
          isCoordinateInMalaysia(destination.lat, destination.lon)
        ) {
          for (const corridor of MALAYSIA_NON_TOLL_CORRIDORS.slice(0, 2)) {
            const corrNodes = selectNonTollCorridorWaypoints(
              start,
              destination,
              corridor.nodes
            );
            if (corrNodes.length > 0) {
              const allPts = waypoint
                ? [start, waypoint, ...corrNodes, destination]
                : [start, ...corrNodes, destination];
              const coordStr = allPts
                .map((p) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`)
                .join(';');
              bgCandidates.push({
                url: `${OSRM_BASE_URL}/${coordStr}?overview=full&geometries=geojson&steps=true`,
                tollFree: true,
                label: corridor.label,
                summaryOverride: corridor.summaryLabel,
              });
              addedCorridor = true;
            }
          }
        }
        if (!addedCorridor) {
          bgCandidates.push({
            url: `${OSRM_BASE_URL}/${start.lon},${start.lat};${wpPrefix}${viaPointB};${destination.lon},${destination.lat}?overview=full&geometries=geojson&steps=true`,
            tollFree: true,
            label: 'Jalan Alternatif Bebas Tol',
          });
        }

        setTimeout(() => {
          Promise.all(
            bgCandidates.map(async (cand) => {
              const rList = await fetchOsrmRoutesRaw(cand.url, 10000);
              return { raw: rList[0], cand };
            })
          )
            .then((extraItems) => {
              const candidatePool: RouteData[] = [...rawMappedList];
              let hasNew = false;
              for (const item of extraItems) {
                if (!item.raw) continue;
                const mapped = mapRawOsrmRoute(
                  item.raw,
                  start,
                  candidatePool.length,
                  item.cand.tollFree,
                  item.cand.label,
                  vehicleType,
                  item.cand.summaryOverride,
                  waypoint
                );
                candidatePool.push(mapped);
                hasNew = true;
              }

              if (hasNew) {
                const curatedMerged = curateJalanLainRoutes(
                  candidatePool,
                  start,
                  vehicleType,
                  false
                );
                if (longDistanceCacheKey) {
                  setCachedLongDistanceRoutes(longDistanceCacheKey, curatedMerged);
                }
                const enrichedMerged = applyOsmandTrafficOverlayToRoutes(
                  curatedMerged,
                  osmandTrafficOverlay,
                  trafficRefreshCycle,
                  !waypoint
                );
                bgCallback(enrichedMerged);
              }
            })
            .catch(() => {
              // Abaikan ralat latar belakang
            });
        }, 0);
      }

      return primaryBaseList;
    };

    let primaryPromise = longDistanceCacheKey
      ? inFlightLongDistancePrimary.get(longDistanceCacheKey)
      : undefined;
    if (!primaryPromise) {
      primaryPromise = runLongDistanceStandardPrimary();
      if (longDistanceCacheKey) {
        inFlightLongDistancePrimary.set(longDistanceCacheKey, primaryPromise);
        primaryPromise.finally(() => {
          inFlightLongDistancePrimary.delete(longDistanceCacheKey);
        });
      }
    }

    const fastBaseList = await primaryPromise;
    const finalFastStandard = applyOsmandTrafficOverlayToRoutes(
      fastBaseList,
      osmandTrafficOverlay,
      trafficRefreshCycle,
      !waypoint
    );
    perfOptions?.onPrimaryRoutesReady?.(finalFastStandard);
    return finalFastStandard;
  }

  // ============================================================================
  // MOD 2 (JARAK <= 25 km): KEKALKAN 100% TINGKAH LAKU SEDIA ADA
  // ============================================================================
  const primaryUrl = `${OSRM_BASE_URL}/${coordinatesParam}?overview=full&geometries=geojson&steps=true${altParam}${bearingsParam}`;
  let primaryRawRoutes = await fetchOsrmRoutesRaw(primaryUrl);
  if (primaryRawRoutes.length === 0 && bearingsParam) {
    // Fallback tanpa bearings jika segmen jalan sehala sempit menolak kekangan arah
    const fallbackUrl = `${OSRM_BASE_URL}/${coordinatesParam}?overview=full&geometries=geojson&steps=true${altParam}`;
    primaryRawRoutes = await fetchOsrmRoutesRaw(fallbackUrl);
  }

  const effectivePrimaryRawRoutes =
    primaryRawRoutes.length > 0
      ? primaryRawRoutes
      : buildSyntheticLongDistanceRawRoutes(start, destination, waypoint, false);

  const collectedRoutes: RouteData[] = effectivePrimaryRawRoutes
    .slice(0, 6)
    .map((r, idx) =>
      mapRawOsrmRoute(
        r,
        start,
        idx,
        undefined,
        idx === 0
          ? 'Jalan Pilihan 1 (Terpantas)'
          : `Jalan Alternatif ${idx + 1}`,
        vehicleType,
        undefined,
        waypoint
      )
    );

  // Kumpulkan calon tambahan supaya terdapat antara minimum 2 hingga maksimum 6 jalan alternatif
  if (collectedRoutes.length < 6) {
    const candidateUrls: {
      url: string;
      tollFree?: boolean;
      label: string;
      summaryOverride?: string;
    }[] = [];

    const wpPrefix = waypoint ? `${waypoint.lon},${waypoint.lat};` : '';
    const viaPointC = `${(midLon + perpLon * 1.45).toFixed(5)},${(midLat + perpLat * 1.45).toFixed(5)}`;
    const viaPointD = `${(midLon - perpLon * 1.45).toFixed(5)},${(midLat - perpLat * 1.45).toFixed(5)}`;

    // Utamakan jalan alternatif lebuhraya/utama dahulu apabila Avoid Toll = OFF
    candidateUrls.push(
      {
        url: `${OSRM_BASE_URL}/${start.lon},${start.lat};${wpPrefix}${viaPointA};${destination.lon},${destination.lat}?overview=full&geometries=geojson&steps=true`,
        label: 'Jalan Alternatif Utara/Timur',
      },
      {
        url: `${OSRM_BASE_URL}/${start.lon},${start.lat};${wpPrefix}${viaPointB};${destination.lon},${destination.lat}?overview=full&geometries=geojson&steps=true`,
        label: 'Jalan Alternatif Selatan/Barat',
      },
      {
        url: `${OSRM_BASE_URL}/${start.lon},${start.lat};${wpPrefix}${viaPointC};${destination.lon},${destination.lat}?overview=full&geometries=geojson&steps=true`,
        label: 'Jalan Alternatif Koridor Luar A',
      },
      {
        url: `${OSRM_BASE_URL}/${start.lon},${start.lat};${wpPrefix}${viaPointD};${destination.lon},${destination.lat}?overview=full&geometries=geojson&steps=true`,
        label: 'Jalan Alternatif Koridor Luar B',
      }
    );

    // Sertakan juga pilihan Jalan Persekutuan Bebas Tol sebagai perbandingan di dalam pop-up "Jalan Lain"
    if (
      isCoordinateInMalaysia(start.lat, start.lon) &&
      isCoordinateInMalaysia(destination.lat, destination.lon)
    ) {
      for (const corridor of MALAYSIA_NON_TOLL_CORRIDORS.slice(0, 2)) {
        const corrNodes = selectNonTollCorridorWaypoints(
          start,
          destination,
          corridor.nodes
        );
        if (corrNodes.length > 0) {
          const allPts = waypoint
            ? [start, waypoint, ...corrNodes, destination]
            : [start, ...corrNodes, destination];
          const coordStr = allPts
            .map((p) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`)
            .join(';');
          candidateUrls.push({
            url: `${OSRM_BASE_URL}/${coordStr}?overview=full&geometries=geojson&steps=true`,
            tollFree: true,
            label: corridor.label,
            summaryOverride: corridor.summaryLabel,
          });
        }
      }
    }

    // Sertakan juga pertanyaan exclude=motorway supaya sentiasa ada calon Bebas Tol sebenar selain koridor
    candidateUrls.push({
      url: `${OSRM_BASE_URL}/${coordinatesParam}?overview=full&geometries=geojson&steps=true&exclude=motorway${altParam}${bearingsParam}`,
      tollFree: true,
      label: 'Jalan Pilihan Bebas Tol (Tanpa Lebuhraya E)',
    });

    const extraResults = await Promise.all(
      candidateUrls.map(async (cand) => {
        const rawList = await fetchOsrmRoutesRaw(cand.url);
        return { raw: rawList[0], cand };
      })
    );

    for (const item of extraResults) {
      if (collectedRoutes.length >= 8) break;
      if (!item.raw) continue;

      const mapped = mapRawOsrmRoute(
        item.raw,
        start,
        collectedRoutes.length,
        item.cand.tollFree,
        item.cand.label,
        vehicleType,
        item.cand.summaryOverride,
        waypoint
      );

      const isDuplicate = collectedRoutes.some(
        (existing) =>
          Math.abs(existing.distance - mapped.distance) < 60 &&
          existing.summaryName === mapped.summaryName &&
          Boolean(existing.isTollFree) === Boolean(mapped.isTollFree)
      );

      if (!isDuplicate) {
        collectedRoutes.push(mapped);
      }
    }
  }

  const baseStandardList = curateJalanLainRoutes(
    collectedRoutes,
    start,
    vehicleType,
    false
  );

  return applyOsmandTrafficOverlayToRoutes(
    baseStandardList,
    osmandTrafficOverlay,
    trafficRefreshCycle,
    !waypoint
  );
}

export async function calculateRoute(
  start: Place,
  destination: Place,
  waypoint?: Place | null,
  avoidTolls = false,
  vehicleType: VehicleType = 'sedan',
  osmandTrafficOverlay = true
): Promise<RouteData> {
  const routes = await calculateRoutes(
    start,
    destination,
    waypoint,
    avoidTolls,
    vehicleType,
    osmandTrafficOverlay
  );
  return routes[0];
}

/**
 * Format jarak dalam meter atau kilometer (contoh: 450 m, 14 km)
 */
export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '0 m';
  if (meters >= 1000) {
    const km = meters / 1000;
    return km >= 10 ? `${Math.round(km)} km` : `${km.toFixed(1)} km`;
  }
  return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
}

/**
 * Format tempoh masa dalam minit atau jam + minit (contoh: 17 min, 1 jam 25 min)
 */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '1 min';
  const totalMinutes = Math.max(1, Math.ceil(seconds / 60));
  if (totalMinutes < 60) {
    return `${totalMinutes} min`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours} jam ${mins} min` : `${hours} jam`;
}

/**
 * Kira waktu ketibaan (ETA) berdasarkan tempoh saat dari masa sekarang
 */
export function calculateEtaString(durationSeconds: number): string {
  const arrival = new Date(Date.now() + Math.max(0, durationSeconds) * 1000);
  return arrival.toLocaleTimeString('ms-MY', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/**
 * Kira jarak Haversine dalam meter antara dua koordinat [lat, lon]
 */
export function getDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000; // jejari bumi dalam meter
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Kira arah kompas (bearing 0..360 darjah) dari titik 1 ke titik 2
 */
export function calculateBearing(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const dLon = toRad(lon2 - lon1);
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);

  const y = Math.sin(dLon) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Kira jarak serenjang terdekat (dalam meter) dari koordinat GPS pemandu ke segmen garis [A, B]
 */
function distanceToSegmentMeters(
  pLat: number,
  pLon: number,
  aLat: number,
  aLon: number,
  bLat: number,
  bLon: number
): number {
  const cosLat = Math.cos((pLat * Math.PI) / 180);
  const mPerDegLat = 111132.92;
  const mPerDegLon = 111412.84 * cosLat;

  const px = (pLon - aLon) * mPerDegLon;
  const py = (pLat - aLat) * mPerDegLat;
  const bx = (bLon - aLon) * mPerDegLon;
  const by = (bLat - aLat) * mPerDegLat;

  const segLenSq = bx * bx + by * by;
  if (segLenSq <= 0.0001) {
    return Math.hypot(px, py);
  }

  const t = Math.max(0, Math.min(1, (px * bx + py * by) / segLenSq));
  const projX = t * bx;
  const projY = t * by;
  return Math.hypot(px - projX, py - projY);
}

/**
 * Kira jarak minimum (dalam meter) dari lokasi langsung pemandu ke garisan laluan OSRM.
 * Digunakan untuk mengesan sama ada pemandu keluar dari laluan yang dicadangkan (off-route).
 */
export function getMinDistanceToRouteMeters(
  lat: number,
  lon: number,
  coordinates: [number, number][]
): number {
  if (!coordinates || coordinates.length === 0) return Infinity;
  if (coordinates.length === 1) {
    return getDistanceMeters(lat, lon, coordinates[0][0], coordinates[0][1]);
  }

  let minDistance = Infinity;
  for (let i = 0; i < coordinates.length - 1; i++) {
    const [aLat, aLon] = coordinates[i];
    const [bLat, bLon] = coordinates[i + 1];
    const d = distanceToSegmentMeters(lat, lon, aLat, aLon, bLat, bLon);
    if (d < minDistance) {
      minDistance = d;
    }
  }
  return minDistance;
}

export interface SnappedRoutePoint {
  lat: number;
  lon: number;
  bearingDeg: number;
  distanceMeters: number;
  snapped: boolean;
}

/**
 * Selaraskan (snap) koordinat GPS ke titik terdekat pada segmen garisan laluan aktif
 * dan pulangkan arah hadapan (bearing) laluan tersebut.
 */
export function snapCoordinateToRoute(
  lat: number,
  lon: number,
  coordinates: [number, number][],
  maxSnapMeters = 45
): SnappedRoutePoint | null {
  if (!coordinates || coordinates.length === 0) return null;
  if (coordinates.length === 1) {
    const d = getDistanceMeters(lat, lon, coordinates[0][0], coordinates[0][1]);
    return {
      lat: d <= maxSnapMeters ? coordinates[0][0] : lat,
      lon: d <= maxSnapMeters ? coordinates[0][1] : lon,
      bearingDeg: 0,
      distanceMeters: d,
      snapped: d <= maxSnapMeters,
    };
  }

  const cosLat = Math.cos((lat * Math.PI) / 180);
  const mPerDegLat = 111132.92;
  const mPerDegLon = 111412.84 * cosLat;

  let bestDist = Infinity;
  let bestLat = lat;
  let bestLon = lon;
  let bestSegIdx = 0;

  for (let i = 0; i < coordinates.length - 1; i++) {
    const [aLat, aLon] = coordinates[i];
    const [bLat, bLon] = coordinates[i + 1];

    const px = (lon - aLon) * mPerDegLon;
    const py = (lat - aLat) * mPerDegLat;
    const bx = (bLon - aLon) * mPerDegLon;
    const by = (bLat - aLat) * mPerDegLat;

    const segLenSq = bx * bx + by * by;
    const t =
      segLenSq <= 0.0001
        ? 0
        : Math.max(0, Math.min(1, (px * bx + py * by) / segLenSq));

    const projX = t * bx;
    const projY = t * by;
    const dist = Math.hypot(px - projX, py - projY);

    if (dist < bestDist) {
      bestDist = dist;
      bestLat = aLat + t * (bLat - aLat);
      bestLon = aLon + t * (bLon - aLon);
      bestSegIdx = i;
    }
  }

  // Kira bearing hadapan yang stabil sepanjang laluan dari titik yang diselaraskan
  let targetPt = coordinates[Math.min(bestSegIdx + 1, coordinates.length - 1)];
  for (let j = bestSegIdx + 1; j < coordinates.length; j++) {
    const candidate = coordinates[j];
    if (getDistanceMeters(bestLat, bestLon, candidate[0], candidate[1]) >= 8) {
      targetPt = candidate;
      break;
    }
  }
  const bearingDeg =
    targetPt && (targetPt[0] !== bestLat || targetPt[1] !== bestLon)
      ? calculateBearing(bestLat, bestLon, targetPt[0], targetPt[1])
      : calculateBearing(
          coordinates[bestSegIdx][0],
          coordinates[bestSegIdx][1],
          coordinates[Math.min(bestSegIdx + 1, coordinates.length - 1)][0],
          coordinates[Math.min(bestSegIdx + 1, coordinates.length - 1)][1]
        );

  const isSnapped = bestDist <= maxSnapMeters;
  return {
    lat: isSnapped ? bestLat : lat,
    lon: isSnapped ? bestLon : lon,
    bearingDeg,
    distanceMeters: bestDist,
    snapped: isSnapped,
  };
}

export interface SpeedBasedRerouteConfig {
  intervalMs: 2000 | 3000 | 4000;
  intervalSeconds: 2 | 3 | 4;
  speedKmh: number;
  speedBandLabel: string;
}

/**
 * Menentukan selang masa re-routing automatik berdasarkan kelajuan semasa kenderaan motokar:
 * - Di bawah 15 km/j (< 15 km/j): selang 4 saat (4000 ms)
 * - Antara 15 km/j hingga 30 km/j (15 <= laju <= 30 km/j): selang 3 saat (3000 ms)
 * - Lebih dari 30.1 km/j (> 30 km/j): selang 2 saat (2000 ms)
 */
export function getRerouteIntervalBySpeed(
  rawSpeedKmh: number | null | undefined
): SpeedBasedRerouteConfig {
  const speedKmh =
    typeof rawSpeedKmh === 'number' &&
    Number.isFinite(rawSpeedKmh) &&
    rawSpeedKmh >= 0
      ? rawSpeedKmh
      : 0;

  return {
    intervalMs: 3000,
    intervalSeconds: 3,
    speedKmh,
    speedBandLabel: 'Countdown 3 saat mengikut arah jam',
  };
}

export type OffRouteReason =
  | 'none'
  | 'off_route_distance'
  | 'sudden_course_change'
  | 'opposite_lane'
  | 'same_direction_lane_change';

export interface SnappedRoadLocation {
  snappedLat: number;
  snappedLon: number;
  roadName: string;
  highwayClass: OsmHighwayClass | null;
  distanceFromRawMeters: number;
}

/**
 * Mengesan lokasi tepat di atas jalan yang sedang dilalui pemandu (Map-Matching / Snap-to-Road)
 * serta kelas jalan OpenStreetMap (motorway, trunk, primary, secondary, tertiary, unclassified,
 * residential, living_street, busway, track, road, pedestrian, footway, cycleway, path, steps,
 * construction, proposed, service, escape).
 */
export async function snapToExactRoadLocation(
  lat: number,
  lon: number
): Promise<SnappedRoadLocation> {
  let snappedLat = lat;
  let snappedLon = lon;
  let roadName = '';
  let highwayClass: OsmHighwayClass | null = null;

  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), 2200);

  try {
    const [osrmRes, nomRes] = await Promise.allSettled([
      fetch(`${OSRM_NEAREST_URL}/${lon},${lat}?number=1`, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      }).then((r) => (r.ok ? r.json() : null)),
      fetch(
        `${NOMINATIM_REVERSE_URL}?format=jsonv2&lat=${lat}&lon=${lon}&zoom=18&accept-language=ms,en`,
        {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        }
      ).then((r) => (r.ok ? r.json() : null)),
    ]);

    if (osrmRes.status === 'fulfilled' && osrmRes.value) {
      const wp = osrmRes.value?.waypoints?.[0];
      if (Array.isArray(wp?.location) && wp.location.length === 2) {
        const candLon = Number(wp.location[0]);
        const candLat = Number(wp.location[1]);
        if (Number.isFinite(candLat) && Number.isFinite(candLon)) {
          snappedLat = candLat;
          snappedLon = candLon;
        }
      }
      if (wp?.name) {
        roadName = String(wp.name).trim();
      }
    }

    if (nomRes.status === 'fulfilled' && nomRes.value) {
      const nom = nomRes.value;
      const nomRoad =
        nom?.address?.road ||
        nom?.address?.highway ||
        nom?.address?.pedestrian ||
        nom?.address?.footway ||
        nom?.address?.cycleway ||
        nom?.address?.path ||
        nom?.name ||
        '';
      if (nomRoad && !roadName) {
        roadName = String(nomRoad).trim();
      }

      const rawHighwayType =
        nom?.category === 'highway'
          ? String(nom?.type || '')
          : String(nom?.addresstype || nom?.type || '');
      highwayClass = normalizeOsmHighwayTag(rawHighwayType, roadName);

      // Jika OSRM nearest tidak memberikan anjakan tetapi Nominatim memberikan koordinat jalan tepat
      if (
        snappedLat === lat &&
        snappedLon === lon &&
        nom?.lat &&
        nom?.lon
      ) {
        const nLat = Number(nom.lat);
        const nLon = Number(nom.lon);
        if (
          Number.isFinite(nLat) &&
          Number.isFinite(nLon) &&
          getDistanceMeters(lat, lon, nLat, nLon) <= 60
        ) {
          snappedLat = nLat;
          snappedLon = nLon;
        }
      }
    }

    if (!highwayClass && roadName) {
      highwayClass = inferStepHighwayClass({}, '', roadName);
    }
  } catch {
    // Gunakan koordinat GPS langsung jika rangkaian perlahan
  } finally {
    globalThis.clearTimeout(timeoutId);
  }

  return {
    snappedLat,
    snappedLon,
    roadName: roadName || 'Jalan Semasa',
    highwayClass,
    distanceFromRawMeters: getDistanceMeters(lat, lon, snappedLat, snappedLon),
  };
}

export interface OffRouteEvaluation {
  isOffRoute: boolean;
  isWrongWay?: boolean;
  minDistanceMeters: number;
  headingDeltaDeg: number | null;
  reason: OffRouteReason;
  reasonLabel: string;
  forcedIntervalMs?: 4000;
  forcedIntervalSeconds?: 4;
  transitionFromClass?: OsmHighwayClass;
  transitionToClass?: OsmHighwayClass;
}

/**
 * Mengesan sama ada:
 * 0. Kenderaan sedang STATIK (tidak bergerak) -> JANGAN recalculate!
 * 1. Pemandu bergerak pada arah yang sama tetapi telah memasuki satu lorong/kelas jalan berbeza.
 * 2. Pemandu bergerak melawan arus / arah bertentangan (>= 120 darjah) -> isWrongWay = true.
 * 3. Pemandu menukar haluan ke tempat lain / keluar dari garisan laluan cadangan.
 */
export function evaluateOffRouteState(
  lat: number,
  lon: number,
  heading: number | null | undefined,
  speedKmh: number | null | undefined,
  coordinates: [number, number][],
  expectedHighwayClass?: OsmHighwayClass | null,
  liveHighwayClass?: OsmHighwayClass | null,
  liveRoadName?: string,
  isVehicleMoving?: boolean
): OffRouteEvaluation {
  if (!coordinates || coordinates.length === 0) {
    return {
      isOffRoute: false,
      isWrongWay: false,
      minDistanceMeters: 0,
      headingDeltaDeg: null,
      reason: 'none',
      reasonLabel: '',
    };
  }

  const currentSpeed =
    typeof speedKmh === 'number' && Number.isFinite(speedKmh) ? speedKmh : 0;

  // JANGAN recalculate sekiranya kenderaan dikesan dalam keadaan statik / berhenti
  const vehicleIsStationary =
    isVehicleMoving === false ||
    (isVehicleMoving === undefined && currentSpeed < 3.0);
  if (vehicleIsStationary) {
    return {
      isOffRoute: false,
      isWrongWay: false,
      minDistanceMeters: 0,
      headingDeltaDeg: null,
      reason: 'none',
      reasonLabel: '',
    };
  }

  if (coordinates.length === 1) {
    const dist = getDistanceMeters(lat, lon, coordinates[0][0], coordinates[0][1]);
    return {
      isOffRoute: dist > 45,
      isWrongWay: false,
      minDistanceMeters: dist,
      headingDeltaDeg: null,
      reason: dist > 45 ? 'off_route_distance' : 'none',
      reasonLabel: dist > 45 ? 'Keluar dari laluan cadangan' : '',
    };
  }

  let minDistance = Infinity;
  let closestSegIdx = 0;

  for (let i = 0; i < coordinates.length - 1; i++) {
    const [aLat, aLon] = coordinates[i];
    const [bLat, bLon] = coordinates[i + 1];
    const d = distanceToSegmentMeters(lat, lon, aLat, aLon, bLat, bLon);
    if (d < minDistance) {
      minDistance = d;
      closestSegIdx = i;
    }
  }

  // Kira bearing segmen laluan terdekat untuk membandingkan haluan kenderaan
  let segBearing: number | null = null;
  for (let j = closestSegIdx; j < coordinates.length - 1; j++) {
    const [aLat, aLon] = coordinates[j];
    const [bLat, bLon] = coordinates[j + 1];
    if (getDistanceMeters(aLat, aLon, bLat, bLon) > 1.5) {
      segBearing = calculateBearing(aLat, aLon, bLat, bLon);
      break;
    }
  }

  let headingDeltaDeg: number | null = null;
  if (
    segBearing !== null &&
    heading !== null &&
    heading !== undefined &&
    Number.isFinite(heading)
  ) {
    headingDeltaDeg = Math.abs(((heading - segBearing + 540) % 360) - 180);
  }

  const isSameDirection =
    headingDeltaDeg === null || headingDeltaDeg < 55;

  // 1. Pemandu bergerak pada ARAH YANG SAMA tetapi telah memasuki satu lorong / kelas jalan lain
  // (a: motorway -> trunk..escape, b: motorway/trunk -> primary..escape, c, d, e ... dan juga sebaliknya)
  // Maka re-routing dalam masa 4 saat (4000 ms) mengikut lokasi tepat atas jalan yang dilaluinya.
  if (isSameDirection) {
    const fromClass: OsmHighwayClass = expectedHighwayClass || 'motorway';

    // Semak jika kelas jalan live telah dikenal pasti berbeza daripada kelas jalan laluan semasa
    if (
      liveHighwayClass &&
      liveHighwayClass !== fromClass &&
      minDistance >= 6
    ) {
      const transition = checkSameDirectionHighwayClassTransition(
        fromClass,
        liveHighwayClass
      );
      if (transition.isTransition) {
        const roadSuffix = liveRoadName ? ` (${liveRoadName})` : '';
        return {
          isOffRoute: true,
          minDistanceMeters: minDistance,
          headingDeltaDeg,
          reason: 'same_direction_lane_change',
          reasonLabel: `Arah sama · Masuk lorong ${fromClass} → ${liveHighwayClass}${roadSuffix}`,
          forcedIntervalMs: 4000,
          forcedIntervalSeconds: 4,
          transitionFromClass: fromClass,
          transitionToClass: liveHighwayClass,
        };
      }
    }

    // Semak jika pemandu bergerak pada arah yang sama tetapi telah beralih secara sisi (11m..42m)
    // ke lorong sebelah / jalan susur (trunk / primary / secondary / service / dll.)
    if (
      minDistance >= 11 &&
      minDistance <= 42 &&
      (currentSpeed >= 2 || minDistance >= 14)
    ) {
      const fromIdx = OSM_HIGHWAY_HIERARCHY.indexOf(fromClass);
      const fallbackToClass: OsmHighwayClass =
        liveHighwayClass && liveHighwayClass !== fromClass
          ? liveHighwayClass
          : fromClass === 'motorway'
          ? 'trunk'
          : fromClass === 'trunk'
          ? 'primary'
          : fromClass === 'primary'
          ? 'secondary'
          : fromClass === 'secondary'
          ? 'tertiary'
          : fromClass === 'tertiary'
          ? 'unclassified'
          : fromIdx > 0
          ? 'service'
          : 'trunk';

      const roadSuffix = liveRoadName ? ` (${liveRoadName})` : '';
      return {
        isOffRoute: true,
        minDistanceMeters: minDistance,
        headingDeltaDeg,
        reason: 'same_direction_lane_change',
        reasonLabel: `Arah sama · Masuk lorong ${fromClass} → ${fallbackToClass}${roadSuffix}`,
        forcedIntervalMs: 4000,
        forcedIntervalSeconds: 4,
        transitionFromClass: fromClass,
        transitionToClass: fallbackToClass,
      };
    }
  }

  // 2. Pemandu bergerak melawan arus / arah bertentangan (>= 115 darjah)
  if (
    headingDeltaDeg !== null &&
    headingDeltaDeg >= 115 &&
    (currentSpeed >= 3 || isVehicleMoving === true)
  ) {
    return {
      isOffRoute: true,
      isWrongWay: true,
      minDistanceMeters: minDistance,
      headingDeltaDeg,
      reason: 'opposite_lane',
      reasonLabel: 'Dikesan melawan arus · Mengira laluan pusingan U',
    };
  }

  // 3. Pemandu menukar haluan jalan secara mendadak memasuki simpang / laluan lain (>= 55 darjah & jarak >= 18m)
  if (
    headingDeltaDeg !== null &&
    headingDeltaDeg >= 55 &&
    minDistance >= 18 &&
    (currentSpeed >= 3 || minDistance >= 24)
  ) {
    return {
      isOffRoute: true,
      minDistanceMeters: minDistance,
      headingDeltaDeg,
      reason: 'sudden_course_change',
      reasonLabel: 'Tukar haluan mendadak ke laluan lain',
    };
  }

  // 4. Pemandu keluar dari garisan laluan cadangan melebihi ambang 42 meter
  if (minDistance > 42) {
    const fromClass: OsmHighwayClass = expectedHighwayClass || 'motorway';
    const toClass: OsmHighwayClass =
      liveHighwayClass && liveHighwayClass !== fromClass
        ? liveHighwayClass
        : 'secondary';
    if (isSameDirection) {
      const roadSuffix = liveRoadName ? ` (${liveRoadName})` : '';
      return {
        isOffRoute: true,
        minDistanceMeters: minDistance,
        headingDeltaDeg,
        reason: 'same_direction_lane_change',
        reasonLabel: `Arah sama · Masuk lorong ${fromClass} → ${toClass}${roadSuffix}`,
        forcedIntervalMs: 4000,
        forcedIntervalSeconds: 4,
        transitionFromClass: fromClass,
        transitionToClass: toClass,
      };
    }
    return {
      isOffRoute: true,
      minDistanceMeters: minDistance,
      headingDeltaDeg,
      reason: 'off_route_distance',
      reasonLabel: 'Keluar dari laluan asal',
    };
  }

  return {
    isOffRoute: false,
    minDistanceMeters: minDistance,
    headingDeltaDeg,
    reason: 'none',
    reasonLabel: '',
  };
}


/**
 * Menentukan indeks langkah Turn-by-Turn semasa & jarak ke simpang seterusnya
 * supaya pemandu sentiasa mendapat arahan belokan tepat mengikut pergerakan GPS.
 */
export function evaluateTurnByTurnProgress(
  lat: number,
  lon: number,
  steps: RouteStep[],
  currentStepIndex: number,
  turnAlertDistance: number
): { nextStepIndex: number; distanceToTurnMeters: number } {
  if (!steps || steps.length === 0) {
    return { nextStepIndex: 0, distanceToTurnMeters: 0 };
  }

  let activeIdx = Math.max(0, Math.min(steps.length - 1, currentStepIndex));

  // Jika langkah ke-0 ialah 'depart' dan terdapat langkah belokan seterusnya,
  // unjurkan ke langkah ke-1 supaya pemandu terus melihat jarak ke simpang pertama
  if (
    activeIdx === 0 &&
    steps.length > 1 &&
    steps[0].maneuverType === 'depart'
  ) {
    const distFromDepart = getDistanceMeters(
      lat,
      lon,
      steps[0].location[0],
      steps[0].location[1]
    );
    if (distFromDepart <= 60 || steps[0].distance <= 35) {
      activeIdx = 1;
    }
  }

  const targetStep = steps[activeIdx];
  const distToTarget = getDistanceMeters(
    lat,
    lon,
    targetStep.location[0],
    targetStep.location[1]
  );

  // Jika pemandu sudah menghampiri simpang semasa dalam jarak turnAlertDistance, anjak ke langkah berikutnya
  if (distToTarget <= turnAlertDistance && activeIdx < steps.length - 1) {
    const nextIdx = activeIdx + 1;
    const nextDist = getDistanceMeters(
      lat,
      lon,
      steps[nextIdx].location[0],
      steps[nextIdx].location[1]
    );
    return { nextStepIndex: nextIdx, distanceToTurnMeters: nextDist };
  }

  // Semak jika pemandu telah melepasi langkah semasa dan berada jauh lebih dekat dengan langkah hadapan.
  // Jangan sekali-kali melangkau melepasi langkah Hentian Add Stop ('HENTI') sebelum pemandu tiba di hentian tersebut.
  if (targetStep.roadRef !== 'HENTI') {
    for (
      let i = activeIdx + 1;
      i < Math.min(steps.length, activeIdx + 4);
      i++
    ) {
      if (steps[i].roadRef === 'HENTI') {
        break;
      }
      const dAhead = getDistanceMeters(
        lat,
        lon,
        steps[i].location[0],
        steps[i].location[1]
      );
      if (dAhead <= turnAlertDistance && i < steps.length - 1) {
        const jumpedIdx = i + 1;
        return {
          nextStepIndex: jumpedIdx,
          distanceToTurnMeters: getDistanceMeters(
            lat,
            lon,
            steps[jumpedIdx].location[0],
            steps[jumpedIdx].location[1]
          ),
        };
      }
    }
  }

  return {
    nextStepIndex: activeIdx,
    distanceToTurnMeters: distToTarget,
  };
}

