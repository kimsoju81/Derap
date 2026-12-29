export interface Place {
  id?: string;
  name: string;
  shortName?: string;
  subtitle?: string;
  lat: number;
  lon: number;
  category?: string;
  countryCode?: string;
  isQuerySuggestion?: boolean;
  distanceMeters?: number;
  source?: 'grab' | 'osm';
}

export type AppLayer = 'home' | 'search' | 'map';

export type MapLayerType =
  | 'ofm-3d'
  | 'ofm-fiord'
  | 'ofm-bright'
  | 'transport'
  | 'standard'
  | 'satellite'
  | 'topo'
  | 'positron';

export type NavMapViewMode = 'perspective-2d' | 'perspective-3d' | 'normal-2d';

export type VehicleType =
  | 'sedan'
  | 'bus'
  | 'motorcycle'
  | 'walk'
  | 'bicycle'
  | 'suv'
  | 'truck'
  | 'ev';

export type StartNavTransportMode =
  | 'sedan'
  | 'bus'
  | 'motorcycle'
  | 'walk'
  | 'bicycle';

export interface TransportModeProfile {
  mode: StartNavTransportMode;
  label: string;
  speedLimitLabel: string;
  maxVehicleSpeedKmh: number;
  roadTypeLabel: string;
  entryRestrictionLabel: string;
  maxHeightMeters: string;
  maxWeightTons: string;
  canUseOffRoadShortcut: boolean;
  offRoadShortcutLabel: string;
  durationMultiplier: number;
  distanceMultiplier: number;
  tollMultiplier: number;
}

export type VehicleIconType =
  | 'default'
  | 'car'
  | 'mpv'
  | 'car3d'
  | 'motorcycle'
  | 'lorry'
  | 'bus'
  | 'walk'
  | 'bicycle';

export type BatterySaverMode = 'off' | 'auto' | 'on';

export interface RouteWeatherWarning {
  id: string;
  lat: number;
  lon: number;
  type: 'rain' | 'flood' | 'storm';
  title: string;
  detail: string;
  roadName: string;
  precipitationMm: number;
  windKmh: number;
  tempC: number;
  detectedAtMs: number;
  expiresAtMs: number; // Berkelip selama 10 minit dan kemudian dipadam secara automatik
}

export type AppLanguageType = 'ms' | 'en';

export type CoordinateFormatType =
  | 'dms'
  | 'latlong'
  | 'dd'
  | 'mgrs6'
  | 'mgrs8';

export type VoiceLanguageType = 'ms' | 'en' | 'zh';

export type VoiceGenderType = 'male' | 'female';

export type VoicePromptLengthType = 'full' | 'short';

export type TrafficCongestionLevel = 'lancar' | 'sederhana' | 'sesak';

export interface TrafficSegment {
  id: string;
  coordinates: [number, number][];
  level: TrafficCongestionLevel;
  speedKmh: number;
  delaySeconds: number;
  roadName: string;
}

export interface DerapSettings {
  appLanguage?: AppLanguageType;
  mapType: MapLayerType;
  autoDayNightMap?: boolean;
  showTrafficOverlay: boolean;
  osmandTrafficOverlay: boolean;
  themeMode: 'day' | 'night' | 'auto';
  fontSize: 'normal' | 'large';
  showSpeedometerOnMap: boolean;
  batterySaverMode?: BatterySaverMode;
  avoidTolls: boolean;
  autoReroute: boolean;
  turnAlertDistance: 35 | 50 | 100;
  vehicleType: VehicleType;
  vehicleIcon: VehicleIconType;
  vehiclePlate: string;
  vehicleFuel: 'RON95' | 'RON97' | 'Diesel' | 'EV';
  vehicleColor: string;
  locationSharingActive: boolean;
  coordinateFormat: CoordinateFormatType;
  voiceLanguage: VoiceLanguageType;
  voiceGender: VoiceGenderType;
  voicePromptLength?: VoicePromptLengthType;
  downloadedVoicePacks: string[];
  carPlayAndroidAutoEnabled?: boolean;
  gpsSignalStrength?: 'saver' | 'normal' | 'strong';
}

export type ManeuverType =
  | 'turn-left'
  | 'turn-slight-left'
  | 'turn-sharp-left'
  | 'turn-right'
  | 'turn-slight-right'
  | 'turn-sharp-right'
  | 'uturn'
  | 'roundabout'
  | 'exit'
  | 'merge'
  | 'fork-left'
  | 'fork-right'
  | 'depart'
  | 'arrive'
  | 'straight';

export const OSM_HIGHWAY_HIERARCHY = [
  'motorway',
  'trunk',
  'primary',
  'secondary',
  'tertiary',
  'unclassified',
  'residential',
  'living_street',
  'busway',
  'track',
  'road',
  'pedestrian',
  'footway',
  'cycleway',
  'path',
  'steps',
  'construction',
  'proposed',
  'service',
  'escape',
] as const;

export type OsmHighwayClass = (typeof OSM_HIGHWAY_HIERARCHY)[number];

export interface RouteLaneInfo {
  indications: string[];
  valid: boolean;
  active?: boolean;
}

export type JunctionType =
  | 'junction'
  | 'on_ramp'
  | 'off_ramp'
  | 'merge'
  | 'fork'
  | 'roundabout'
  | 'uturn'
  | 'straight';

export interface RouteStep {
  instruction: string;
  roadName: string;
  roadRef?: string;
  highwayClass?: OsmHighwayClass;
  distance: number;
  duration: number;
  maneuverType: ManeuverType;
  maneuverRawType?: string;
  maneuverModifier?: string;
  junctionType?: JunctionType;
  lanes?: RouteLaneInfo[];
  location: [number, number]; // [lat, lon]
  exitNumber?: number;
}

export interface RouteData {
  id?: string;
  routeLabel?: string;
  isTollFree?: boolean;
  estimatedTollRm?: number;
  tollDistanceMeters?: number;
  tollRoadNames?: string[];
  tollCurrencyLabel?: string;
  distance: number; // meters
  duration: number; // seconds (adjusted for traffic when OsmAnd Overlay is active)
  baseDurationSeconds?: number;
  trafficDelaySeconds?: number;
  congestionLevel?: TrafficCongestionLevel;
  trafficSegments?: TrafficSegment[];
  isTrafficFasterAlternative?: boolean;
  trafficSavedMinutes?: number;
  trafficRefreshedAt?: string;
  coordinates: [number, number][]; // [lat, lon][]
  steps: RouteStep[];
  summaryName: string;
}

export interface TrafficRouteSuggestion {
  id: string;
  routeIndex: number;
  route: RouteData;
  savedMinutes: number;
  reason: string;
  refreshedAt: string;
}

export type MapPickMode = 'start' | 'waypoint' | 'destination' | null;

export type ReportCategory =
  | 'traffic'
  | 'police'
  | 'accident'
  | 'hazard'
  | 'weather'
  | 'gas_price'
  | 'map_issue'
  | 'camera'
  | 'road_closed';

export interface LocalReport {
  id: string;
  category: ReportCategory;
  subtype: string;
  label: string;
  lat: number;
  lon: number;
  createdAt: string;
  locationName: string;
}

export interface GpsPosition {
  lat: number;
  lon: number;
  speedKmh: number | null;
  heading: number | null;
  accuracy: number | null;
  timestamp: number;
}

export interface TripHistoryItem {
  id: string;
  destinationName: string;
  destinationSubtitle?: string;
  fromName?: string;
  lat: number;
  lon: number;
  distanceMeters: number;
  visitedAt: string;
}

export interface UserStatsMonthlyEntry {
  monthKey: string; // Format: 'YYYY-MM', contoh: '2026-10'
  monthLabel: string; // Contoh: 'Okt 2026'
  distanceMeters: number;
  tripsCount: number;
  usageMinutes: number;
  incidentReports: number;
}

export interface DerapUserStatistics {
  currentDayKey: string; // Format: 'YYYY-MM-DD'
  currentMonthKey: string; // Format: 'YYYY-MM'
  currentYearKey: string; // Format: 'YYYY'
  monthlyDistanceMeters: number; // Statistik jarak perjalanan bulanan (meter)
  yearlyDistanceMeters: number; // Statistik jarak perjalanan tahunan (meter)
  dailyUsageMinutes: number; // Jumlah minit penggunaan harian
  monthlyUsageMinutes: number; // Jumlah minit penggunaan bulanan
  overallUsageMinutes: number; // Jumlah minit penggunaan keseluruhan
  dailyIncidentReports: number; // Jumlah laporan insiden harian
  monthlyIncidentReports: number; // Jumlah laporan insiden bulanan
  overallIncidentReports: number; // Jumlah laporan insiden keseluruhan
  monthlyBreakdown: UserStatsMonthlyEntry[]; // Rekod bulanan sepanjang tahun
}

export type SearchAlongRouteCategoryId =
  | 'gas'
  | 'ev_charging'
  | 'toilet'
  | 'atm'
  | 'restaurant'
  | 'clinic'
  | 'mosque';

export interface SearchAlongRoutePoi {
  place: Place;
  category: SearchAlongRouteCategoryId;
  rating: number;
  detourMinutes: number;
  distanceFromUserMeters: number;
}


