/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bath,
  Building2,
  Check,
  ChevronDown,
  Fuel,
  GitFork,
  HeartPulse,
  Home,
  Landmark,
  Loader2,
  LogOut,
  Map as MapIcon,
  Navigation,
  Search,
  Star,
  Trash2,
  Utensils,
  X,
  Zap,
} from 'lucide-react';
import {
  AppLayer,
  DerapSettings,
  DerapUserStatistics,
  GpsPosition,
  LocalReport,
  MapLayerType,
  MapPickMode,
  NavMapViewMode,
  Place,
  RouteData,
  RouteWeatherWarning,
  SearchAlongRouteCategoryId,
  SearchAlongRoutePoi,
  TrafficRouteSuggestion,
  TripHistoryItem,
} from './types/navigation';
import {
  MALAYSIA_PRESET_PLACES,
  fetchCategoryPOI,
  reverseGeocode,
  searchPoiByCategory,
  syncLatestMapDataNov2026,
} from './services/geocoding';
import {
  SnappedRoadLocation,
  buildOsmandTrafficSuggestion,
  calculateBearing,
  calculateRoutes,
  enforceTrafficOverlayRerouteRules,
  evaluateOffRouteState,
  evaluateTurnByTurnProgress,
  formatDistance,
  getDistanceMeters,
  getMinDistanceToRouteMeters,
  getRerouteIntervalBySpeed,
  isYourLocationPlace,
  snapToExactRoadLocation,
} from './services/routing';
import {
  VOICE_PACKS,
  buildTurnByTurnVoicePrompt,
  getVoicePackSampleText,
  speakTurnByTurn,
  stopTurnByTurnSpeech,
  unlockNavigationVoice,
} from './utils/voiceGuidance';
import { scanRouteSevereWeather } from './utils/weatherMoonTide';
import {
  publishAndroidAutoTelemetry,
  registerAndroidAutoClientBridge,
} from './services/androidAutoBridge';
import {
  clearDerapLiveShadeNotification,
  hasAndroidNotifierBridge,
  keepAndroidScreenAwake,
  showDerapShadeNotification,
  updateDerapLiveShadeNotification,
} from './services/androidNotifier';
import { DEFAULT_MALAYSIA_CENTER, MapPoiPin, MapView } from './components/MapView';
import { DerapHomeMenu } from './components/DerapHomeMenu';
import { RouteSummary } from './components/RouteSummary';
import { NavigationPanel } from './components/NavigationPanel';
import { LocationButton } from './components/LocationButton';
import { ManeuverIcon } from './components/ManeuverIcon';
import {
  PeralatanModal,
  PetaPilihanAndaPopoutModal,
} from './components/PeralatanModal';
import { FloatingNavMiniWindow } from './components/FloatingNavMiniWindow';
import {
  registerDerapBackgroundSync,
  registerDerapPeriodicSync,
} from './hooks/usePWAInstall';
const REWARD_POINTS_STORAGE_KEY = 'derap_my_reward_points_v2_real';
const TRIP_HISTORY_STORAGE_KEY = 'derap_my_trip_history_v2_real';
const USER_STATS_STORAGE_KEY = 'derap_my_user_stats_v2_real';
const SETTINGS_STORAGE_KEY = 'derap_my_settings_v3';
const PREV_SETTINGS_STORAGE_KEY = 'derap_my_settings_v2';
const LEGACY_SETTINGS_STORAGE_KEY = 'derap_my_settings_v1';

const MONTH_SHORT_NAMES_MS = [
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

function getCurrentDateKeys() {
  const now = new Date();
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const monthLabel = `${MONTH_SHORT_NAMES_MS[now.getMonth()] || 'Okt'} ${yyyy}`;
  return {
    dayKey: `${yyyy}-${mm}-${dd}`,
    monthKey: `${yyyy}-${mm}`,
    yearKey: yyyy,
    monthLabel,
  };
}

function buildDefaultUserStatistics(): DerapUserStatistics {
  const { dayKey, monthKey, yearKey, monthLabel } = getCurrentDateKeys();
  return {
    currentDayKey: dayKey,
    currentMonthKey: monthKey,
    currentYearKey: yearKey,
    monthlyDistanceMeters: 0,
    yearlyDistanceMeters: 0,
    dailyUsageMinutes: 0,
    monthlyUsageMinutes: 0,
    overallUsageMinutes: 0,
    dailyIncidentReports: 0,
    monthlyIncidentReports: 0,
    overallIncidentReports: 0,
    monthlyBreakdown: [
      {
        monthKey,
        monthLabel,
        distanceMeters: 0,
        tripsCount: 0,
        usageMinutes: 0,
        incidentReports: 0,
      },
    ],
  };
}

const DEFAULT_TRIP_HISTORY: TripHistoryItem[] = [];

export function getDayNightMapType(now: Date = new Date()): MapLayerType {
  const hour = now.getHours();
  return hour >= 7 && hour < 19 ? 'topo' : 'satellite';
}

const DEFAULT_SETTINGS: DerapSettings = {
  appLanguage: 'ms',
  mapType: 'positron', // Peta Positron (MapTiler) sebagai peta default
  autoDayNightMap: false,
  showTrafficOverlay: true,
  osmandTrafficOverlay: true,
  themeMode: 'auto',
  fontSize: 'normal',
  showSpeedometerOnMap: true,
  batterySaverMode: 'auto',
  avoidTolls: false,
  autoReroute: true,
  turnAlertDistance: 35,
  vehicleType: 'sedan',
  vehicleIcon: 'default',
  vehiclePlate: 'VAA 8899',
  vehicleFuel: 'RON95',
  vehicleColor: '#10b981',
  locationSharingActive: false,
  coordinateFormat: 'latlong',
  voiceLanguage: 'ms',
  voiceGender: 'female',
  voicePromptLength: 'full',
  downloadedVoicePacks: ['ms-female'],
  carPlayAndroidAutoEnabled: false,
  gpsSignalStrength: 'normal',
};

function resolveOfflineMapLabelFromStorage(
  refLat?: number,
  refLon?: number
): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem('derap_offline_maps_v1');
    if (!raw) return null;
    const list = JSON.parse(raw) as Array<{
      id: string;
      daerah: string;
      negeri: string;
      lat: number;
      lon: number;
    }>;
    if (!Array.isArray(list) || list.length === 0) return null;

    if (
      typeof refLat !== 'number' ||
      typeof refLon !== 'number' ||
      !Number.isFinite(refLat) ||
      !Number.isFinite(refLon)
    ) {
      return list[0].daerah && list[0].daerah !== list[0].negeri
        ? `${list[0].daerah} (${list[0].negeri})`
        : list[0].negeri;
    }

    let nearest = list[0];
    let minDist = Infinity;
    for (const item of list) {
      const d = getDistanceMeters(refLat, refLon, item.lat, item.lon);
      if (d < minDist) {
        minDist = d;
        nearest = item;
      }
    }
    return nearest.daerah && nearest.daerah !== nearest.negeri
      ? `${nearest.daerah} (${nearest.negeri})`
      : nearest.negeri;
  } catch {
    return null;
  }
}

export default function App() {
  // Welcome Screen putih 3 saat dengan logo baharu Derap
  const [showWelcomeScreen, setShowWelcomeScreen] = useState(true);
  const [welcomeFadingOut, setWelcomeFadingOut] = useState(false);

  useEffect(() => {
    const fadeTimer = window.setTimeout(() => {
      setWelcomeFadingOut(true);
    }, 2650);
    const hideTimer = window.setTimeout(() => {
      setShowWelcomeScreen(false);
    }, 3000);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, []);

  // Kemaskini data peta kepada tarikh terkini secara automatik sebaik sahaja aplikasi dilancarkan
  useEffect(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return;
    }
    syncLatestMapDataNov2026().catch(() => {
      // Abaikan jika gagal ketika luar talian
    });
  }, []);

  // Layer Utama Aplikasi
  const [activeLayer, setActiveLayer] = useState<AppLayer>('home');
  const [autoFocusHomeSearchNonce, setAutoFocusHomeSearchNonce] = useState(0);

  // Tetapan Aplikasi & Kenderaan
  const [settings, setSettings] = useState<DerapSettings>(() => {
    try {
      const validMapTypes: MapLayerType[] = [
        'standard',
        'satellite',
        'positron',
        'ofm-3d',
        'topo',
      ];
      const savedV3 = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (savedV3) {
        const parsed = JSON.parse(savedV3);
        const normalizedMapType =
          parsed.mapType === 'traffic' ||
          parsed.mapType === 'grab' ||
          parsed.mapType === 'transport' ||
          parsed.mapType === 'standard'
            ? 'positron'
            : parsed.mapType;
        const autoDayNight = parsed.autoDayNightMap === true;
        const resolvedMapType: MapLayerType = autoDayNight
          ? getDayNightMapType()
          : validMapTypes.includes(normalizedMapType)
          ? (normalizedMapType as MapLayerType)
          : 'positron';

        return {
          ...DEFAULT_SETTINGS,
          ...parsed,
          autoDayNightMap: autoDayNight,
          mapType: resolvedMapType,
          showTrafficOverlay: parsed.showTrafficOverlay !== false,
          osmandTrafficOverlay: parsed.osmandTrafficOverlay !== false,
          appLanguage: parsed.appLanguage || 'ms',
          batterySaverMode: parsed.batterySaverMode || 'auto',
          vehicleIcon:
            parsed.vehicleIcon === 'car3d'
              ? 'mpv'
              : parsed.vehicleIcon || 'default',
          voicePromptLength: parsed.voicePromptLength || 'full',
          themeMode:
            parsed.themeMode === 'day' ||
            parsed.themeMode === 'night' ||
            parsed.themeMode === 'auto'
              ? parsed.themeMode
              : 'auto',
          avoidTolls: false,
          // Secara default semasa pertama kali buka aplikasi, kekalkan bentuk potret asal
          carPlayAndroidAutoEnabled: false,
          gpsSignalStrength: parsed.gpsSignalStrength || 'normal',
        };
      }
      const savedPrev =
        window.localStorage.getItem(PREV_SETTINGS_STORAGE_KEY) ||
        window.localStorage.getItem(LEGACY_SETTINGS_STORAGE_KEY);
      if (savedPrev) {
        const parsedPrev = JSON.parse(savedPrev);
        const migrated: DerapSettings = {
          ...DEFAULT_SETTINGS,
          ...parsedPrev,
          appLanguage: parsedPrev.appLanguage || 'ms',
          mapType: 'positron',
          autoDayNightMap: false,
          showTrafficOverlay: parsedPrev.showTrafficOverlay !== false,
          osmandTrafficOverlay: parsedPrev.osmandTrafficOverlay !== false,
          avoidTolls: false,
          carPlayAndroidAutoEnabled: false,
        };
        window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(migrated));
        return migrated;
      }
      return DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  });

  const handleUpdateSettings = useCallback((partial: Partial<DerapSettings>) => {
    setSettings((prev) => {
      const updated = { ...prev, ...partial };
      try {
        window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // Abaikan ralat storan
      }
      return updated;
    });
  }, []);

  // Penukaran peta automatik Day/Night (07:00-19:00 Peta Positron, 19:00-07:00 Peta Fiord) apabila Day/Night ON
  useEffect(() => {
    if (settings.autoDayNightMap === false) return;
    const syncDayNightMap = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      const targetMap = getDayNightMapType();
      setSettings((prev) => {
        if (prev.autoDayNightMap === false || prev.mapType === targetMap) {
          return prev;
        }
        const updated = { ...prev, mapType: targetMap };
        try {
          window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(updated));
        } catch {
          // Abaikan ralat storan
        }
        return updated;
      });
    };
    syncDayNightMap();
    const timerId = window.setInterval(syncDayNightMap, 60000);
    document.addEventListener('visibilitychange', syncDayNightMap);
    return () => {
      window.clearInterval(timerId);
      document.removeEventListener('visibilitychange', syncDayNightMap);
    };
  }, [settings.autoDayNightMap]);

  // Jam masa nyata untuk Mod Tema Peta "Automatik" (7:00 mlm - 7:00 pg -> Mod Malam; 7:00 pg - 7:00 mlm -> Mod Siang)
  const [currentHour, setCurrentHour] = useState<number>(() =>
    new Date().getHours()
  );

  useEffect(() => {
    const syncClockHour = () => {
      const nextHour = new Date().getHours();
      setCurrentHour((prev) => (prev === nextHour ? prev : nextHour));
    };
    syncClockHour();
    const timerId = window.setInterval(syncClockHour, 30000);
    document.addEventListener('visibilitychange', syncClockHour);
    return () => {
      window.clearInterval(timerId);
      document.removeEventListener('visibilitychange', syncClockHour);
    };
  }, []);

  // Modal Peralatan & Pop-out Menu Peta Pilihan Anda
  const [isPeralatanOpen, setIsPeralatanOpen] = useState(false);
  const [isMapPickerPopoutOpen, setIsMapPickerPopoutOpen] = useState(false);

  // Sokongan Android Auto & Auto Landscape Display (Panel & Bar Kiri 1/3 Skrin · Peta Kanan 2/3 Skrin)
  // Dilancarkan secara automatik HANYA apabila peranti dalam keadaan lanskap; tidak dilancarkan dalam potret.
  const [isDeviceLandscape, setIsDeviceLandscape] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    if (typeof window.matchMedia === 'function') {
      return window.matchMedia('(orientation: landscape)').matches;
    }
    return window.innerWidth > window.innerHeight;
  });

  useEffect(() => {
    const syncOrientation = () => {
      const nextLandscape =
        typeof window.matchMedia === 'function'
          ? window.matchMedia('(orientation: landscape)').matches
          : window.innerWidth > window.innerHeight;
      setIsDeviceLandscape(nextLandscape);
    };

    syncOrientation();

    const mediaQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(orientation: landscape)')
        : null;

    window.addEventListener('resize', syncOrientation);
    window.addEventListener('orientationchange', syncOrientation);
    mediaQuery?.addEventListener?.('change', syncOrientation);

    return () => {
      window.removeEventListener('resize', syncOrientation);
      window.removeEventListener('orientationchange', syncOrientation);
      mediaQuery?.removeEventListener?.('change', syncOrientation);
    };
  }, []);

  const isAutoLandscape = isDeviceLandscape;

  useEffect(() => {
    setSettings((prev) => {
      if (Boolean(prev.carPlayAndroidAutoEnabled) === isDeviceLandscape) {
        return prev;
      }
      const updated = { ...prev, carPlayAndroidAutoEnabled: isDeviceLandscape };
      try {
        window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // Abaikan ralat storan
      }
      return updated;
    });
  }, [isDeviceLandscape]);

  // Lokasi Mula, Perhentian (A) & Destinasi
  // Apabila pemandu baru melancarkan aplikasi, set semula jalan tanpa sebarang laluan dan destinasi
  const [start, setStart] = useState<Place | null>({
    id: 'default-your-location',
    name: 'Bandaraya Melaka (Your location)',
    shortName: 'Lokasi GPS Saya',
    subtitle: 'Melaka, Malaysia',
    lat: 2.1896,
    lon: 102.2501,
  });
  const [waypoint, setWaypoint] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  const [alternativeRoutes, setAlternativeRoutes] = useState<RouteData[]>([]);
  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0);
  const route = alternativeRoutes[selectedRouteIndex] || alternativeRoutes[0] || null;

  // Keadaan Kotak Notifikasi GPS ("Hidupkan GPS" setiap 5s), Internet ("Hidupkan internet" setiap 5s), Offline Map & Freeze Screen 10s
  const [showGpsDisabledModal, setShowGpsDisabledModal] = useState(false);
  const [isAppShutDown, setIsAppShutDown] = useState(false);
  const [shutdownReason, setShutdownReason] = useState('');
  const [showExitConfirmModal, setShowExitConfirmModal] = useState(false);
  const [isOfflineNoInternet, setIsOfflineNoInternet] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [activeOfflineMapName, setActiveOfflineMapName] = useState<
    string | null
  >(() =>
    typeof navigator !== 'undefined' && !navigator.onLine
      ? resolveOfflineMapLabelFromStorage()
      : null
  );
  const [showInternetReminderModal, setShowInternetReminderModal] =
    useState<boolean>(() =>
      typeof navigator !== 'undefined'
        ? !navigator.onLine && !resolveOfflineMapLabelFromStorage()
        : false
    );
  const [isOfflineScreenFrozen, setIsOfflineScreenFrozen] =
    useState<boolean>(false);
  const [isInitialLaunchBlackScreen, setIsInitialLaunchBlackScreen] =
    useState<boolean>(() =>
      typeof navigator !== 'undefined'
        ? !navigator.onLine && !resolveOfflineMapLabelFromStorage()
        : false
    );

  const isHardwareGpsActiveRef = useRef(false);
  const showGpsDisabledModalRef = useRef(false);
  showGpsDisabledModalRef.current = showGpsDisabledModal;
  const gpsRecheckTimerRef = useRef<number | null>(null);
  const lastGpsFixSuccessMsRef = useRef<number>(0);
  const isGpsCheckInFlightRef = useRef<boolean>(false);
  const [gpsWatchRestartToken, setGpsWatchRestartToken] = useState(0);
  const isNetworkOfflineRef = useRef<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const internetReminderTimerRef = useRef<number | null>(null);
  const offlineFreezeTimerRef = useRef<number | null>(null);
  const latestStartRef = useRef<Place | null>(start);
  const appLaunchTimeMsRef = useRef<number>(Date.now());
  const bestLaunchAccuracyRef = useRef<number>(Infinity);

  // Keadaan Antara Muka & Peta
  const [mapPickMode, setMapPickMode] = useState<MapPickMode>('destination');
  const [pickingFromSearch, setPickingFromSearch] = useState(false);
  const [isMapMenuTabOpen, setIsMapMenuTabOpen] = useState(false);
  const [isMapAlternativesOpen, setIsMapAlternativesOpen] = useState(false);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [, setError] = useState('');

  // Keadaan Navigasi Aktif & Turn-by-Turn (Termasuk Auto-Recalculate 2 Saat)
  const [navigating, setNavigating] = useState(false);
  const [isAppBackgrounded, setIsAppBackgrounded] = useState(false);
  const [navMapViewMode, setNavMapViewMode] =
    useState<NavMapViewMode>('perspective-3d');
  const [stepIndex, setStepIndex] = useState(0);
  const [distanceToNextTurn, setDistanceToNextTurn] = useState<number | null>(null);
  const [isFollowingGps, setIsFollowingGps] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [isSimulating, setIsSimulating] = useState(false);
  const [isOffRoute, setIsOffRoute] = useState(false);
  const [offRouteDistanceMeters, setOffRouteDistanceMeters] = useState<number | null>(
    null
  );
  const [offRouteReasonLabel, setOffRouteReasonLabel] = useState<string>('');
  const [rerouteIntervalSeconds, setRerouteIntervalSeconds] = useState<2 | 3 | 4>(3);
  const [liveSnappedRoad, setLiveSnappedRoad] =
    useState<SnappedRoadLocation | null>(null);
  const [isRecalculatingRoute, setIsRecalculatingRoute] = useState(false);
  const [isAlwaysOnActive, setIsAlwaysOnActive] = useState(true);
  const [hasArrived, setHasArrived] = useState(false);
  const [arrivalCountdown, setArrivalCountdown] = useState<number | null>(null);
  const [showArrivalStopPopup, setShowArrivalStopPopup] = useState(false);
  const [trafficRefreshCycle, setTrafficRefreshCycle] = useState(0);
  const trafficRefreshCycleRef = useRef(0);
  const navigatingRef = useRef(false);
  navigatingRef.current = navigating;
  const pendingDistanceMetersRef = useRef(0);
  const lastStatsFlushMsRef = useRef(0);
  const [trafficSuggestion, setTrafficSuggestion] =
    useState<TrafficRouteSuggestion | null>(null);

  useEffect(() => {
    trafficRefreshCycleRef.current = trafficRefreshCycle;
  }, [trafficRefreshCycle]);

  // Kedudukan GPS Semasa
  const [gps, setGps] = useState<GpsPosition | null>(null);

  // Kawalan Kamera Peta
  const [externalCenterCommand, setExternalCenterCommand] = useState<{
    lat: number;
    lon: number;
    zoom?: number;
    ts: number;
  } | null>(null);
  const [zoomDeltaCommand, setZoomDeltaCommand] = useState<{
    delta: number;
    ts: number;
  } | null>(null);

  // Lapisan Search Along Route / Add Stop (Aktif hanya semasa navigasi berlangsung)
  const [isAddStopCategoryBarOpen, setIsAddStopCategoryBarOpen] =
    useState(false);
  const [searchAlongRouteCategory, setSearchAlongRouteCategory] =
    useState<SearchAlongRouteCategoryId | null>(null);
  const [searchAlongRouteLoading, setSearchAlongRouteLoading] = useState(false);
  const [searchAlongRoutePois, setSearchAlongRoutePois] = useState<
    SearchAlongRoutePoi[]
  >([]);
  const [searchAlongRouteFitVersion, setSearchAlongRouteFitVersion] =
    useState(0);
  const [selectedPreviewStopPoi, setSelectedPreviewStopPoi] =
    useState<SearchAlongRoutePoi | null>(null);
  const [previewDetourCoordinates, setPreviewDetourCoordinates] = useState<
    [number, number][] | null
  >(null);
  const [previewDetourStats, setPreviewDetourStats] = useState<{
    distanceMeters: number;
    detourMinutes: number;
  } | null>(null);
  const [isLoadingPreviewDetour, setIsLoadingPreviewDetour] = useState(false);
  const searchAlongRouteAbortRef = useRef<AbortController | null>(null);
  const previewDetourReqIdRef = useRef<number>(0);

  // Pastikan kamera peta sentiasa kembali mengekori kenderaan secara automatik selepas 3.5 saat jika tersentuh semasa navigasi
  useEffect(() => {
    if (!navigating || isFollowingGps || isAddStopCategoryBarOpen || selectedPreviewStopPoi) {
      return;
    }
    const timer = window.setTimeout(() => {
      setIsFollowingGps(true);
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [navigating, isFollowingGps, isAddStopCategoryBarOpen, selectedPreviewStopPoi]);

  // Semua ikon POI atas peta (dipilih daripada Layer "Ke mana?" & paparan automatik semasa navigasi)
  const [userMapPois, setUserMapPois] = useState<MapPoiPin[]>([]);
  const [navAutoPois, setNavAutoPois] = useState<MapPoiPin[]>([]);

  // Pengira 3x Recalculate Melawan Arus (U-Turn) & Sauh Pergerakan Statik
  const wrongWayRerouteCountRef = useRef<number>(0);
  const lastEvalMovementAnchorRef = useRef<{
    lat: number;
    lon: number;
    ts: number;
  } | null>(null);

  const displayedMapPois = useMemo<MapPoiPin[]>(() => {
    const merged: MapPoiPin[] = [];
    const seen = new Set<string>();
    const pushUnique = (pin: MapPoiPin) => {
      const key = `${pin.place.lat.toFixed(4)}:${pin.place.lon.toFixed(4)}:${pin.categoryId}`;
      if (seen.has(key)) return;
      seen.add(key);
      merged.push(pin);
    };
    userMapPois.forEach(pushUnique);
    if (navigating) {
      navAutoPois.forEach(pushUnique);
    }
    return merged;
  }, [userMapPois, navAutoPois, navigating]);

  // Paparkan semua ikon POI (termasuk logo jenama stesen minyak) ketika sedang navigasi aktif
  useEffect(() => {
    if (!navigating) {
      setNavAutoPois([]);
      return;
    }
    const refLat =
      gps?.lat ?? route?.coordinates?.[0]?.[0] ?? DEFAULT_MALAYSIA_CENTER[0];
    const refLon =
      gps?.lon ?? route?.coordinates?.[0]?.[1] ?? DEFAULT_MALAYSIA_CENTER[1];
    let cancelled = false;

    const loadNavigationPois = async () => {
      try {
        const categoriesToShow: string[] = ['gas', 'food', 'mosque', 'atm'];
        const results = await Promise.all(
          categoriesToShow.map(async (catId) => {
            const list = await fetchCategoryPOI(catId, refLat, refLon);
            const cap = catId === 'gas' ? 18 : 8;
            return list.slice(0, cap).map((place) => ({
              place,
              categoryId: catId,
            }));
          })
        );
        if (!cancelled) {
          setNavAutoPois(results.flat());
        }
      } catch {
        // Kekalkan POI sedia ada jika panggilan rangkaian gagal
      }
    };

    loadNavigationPois();
    return () => {
      cancelled = true;
    };
    // Muat semula apabila navigasi bermula atau laluan utama bertukar
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigating, route?.id]);

  const emptyReports: LocalReport[] = [];
  // Statistik Jarak Perjalanan (Bulanan & Tahunan) serta Mata Ganjaran (Minit Penggunaan & Laporan Insiden: Harian, Bulanan & Keseluruhan)
  const [userStats, setUserStats] = useState<DerapUserStatistics>(() => {
    const defaults = buildDefaultUserStatistics();
    try {
      const raw = window.localStorage.getItem(USER_STATS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<DerapUserStatistics>;
        const { dayKey, monthKey, yearKey, monthLabel } = getCurrentDateKeys();
        const isSameDay = parsed.currentDayKey === dayKey;
        const isSameMonth = parsed.currentMonthKey === monthKey;
        const isSameYear = parsed.currentYearKey === yearKey;

        const baseBreakdown = Array.isArray(parsed.monthlyBreakdown)
          ? parsed.monthlyBreakdown
          : defaults.monthlyBreakdown;
        const hasCurrentMonth = baseBreakdown.some((b) => b.monthKey === monthKey);
        const updatedBreakdown = hasCurrentMonth
          ? baseBreakdown
          : [
              {
                monthKey,
                monthLabel,
                distanceMeters: 0,
                tripsCount: 0,
                usageMinutes: 0,
                incidentReports: 0,
              },
              ...baseBreakdown,
            ].slice(0, 12);

        return {
          currentDayKey: dayKey,
          currentMonthKey: monthKey,
          currentYearKey: yearKey,
          monthlyDistanceMeters: isSameMonth
            ? Number(parsed.monthlyDistanceMeters ?? defaults.monthlyDistanceMeters)
            : 0,
          yearlyDistanceMeters: isSameYear
            ? Number(parsed.yearlyDistanceMeters ?? defaults.yearlyDistanceMeters)
            : 0,
          dailyUsageMinutes: isSameDay
            ? Number(parsed.dailyUsageMinutes ?? defaults.dailyUsageMinutes)
            : 0,
          monthlyUsageMinutes: isSameMonth
            ? Number(parsed.monthlyUsageMinutes ?? defaults.monthlyUsageMinutes)
            : 0,
          overallUsageMinutes: Number(
            parsed.overallUsageMinutes ?? defaults.overallUsageMinutes
          ),
          dailyIncidentReports: isSameDay
            ? Number(parsed.dailyIncidentReports ?? defaults.dailyIncidentReports)
            : 0,
          monthlyIncidentReports: isSameMonth
            ? Number(parsed.monthlyIncidentReports ?? defaults.monthlyIncidentReports)
            : 0,
          overallIncidentReports: Number(
            parsed.overallIncidentReports ?? defaults.overallIncidentReports
          ),
          monthlyBreakdown: updatedBreakdown,
        };
      }
      return defaults;
    } catch {
      return defaults;
    }
  });

  // Jumlah mata ganjaran terkumpul keseluruhan = Jumlah Minit Penggunaan Keseluruhan + Jumlah Laporan Insiden Keseluruhan
  const rewardPoints =
    userStats.overallUsageMinutes + userStats.overallIncidentReports;

  const handleUpdateUserStats = useCallback(
    (
      updater:
        | Partial<DerapUserStatistics>
        | ((prev: DerapUserStatistics) => DerapUserStatistics)
    ) => {
      setUserStats((prev) => {
        const next =
          typeof updater === 'function' ? updater(prev) : { ...prev, ...updater };
        try {
          window.localStorage.setItem(USER_STATS_STORAGE_KEY, JSON.stringify(next));
          window.localStorage.setItem(
            REWARD_POINTS_STORAGE_KEY,
            String(next.overallUsageMinutes + next.overallIncidentReports)
          );
        } catch {
          // Abaikan ralat storan
        }
        return next;
      });
    },
    []
  );

  // Kiraan Minit Penggunaan Secara Automatik (Setiap 60 saat penggunaan aplikasi/navigasi menambah +1 minit pada Harian, Bulanan & Keseluruhan)
  useEffect(() => {
    const minuteTimer = window.setInterval(() => {
      const { dayKey, monthKey, yearKey, monthLabel } = getCurrentDateKeys();
      handleUpdateUserStats((prev) => {
        const isSameDay = prev.currentDayKey === dayKey;
        const isSameMonth = prev.currentMonthKey === monthKey;
        const isSameYear = prev.currentYearKey === yearKey;

        const nextDailyMins = (isSameDay ? prev.dailyUsageMinutes : 0) + 1;
        const nextMonthlyMins = (isSameMonth ? prev.monthlyUsageMinutes : 0) + 1;
        const nextOverallMins = prev.overallUsageMinutes + 1;

        const existingMonthIdx = prev.monthlyBreakdown.findIndex(
          (m) => m.monthKey === monthKey
        );
        const nextBreakdown =
          existingMonthIdx >= 0
            ? prev.monthlyBreakdown.map((m, idx) =>
                idx === existingMonthIdx
                  ? { ...m, usageMinutes: m.usageMinutes + 1 }
                  : m
              )
            : [
                {
                  monthKey,
                  monthLabel,
                  distanceMeters: 0,
                  tripsCount: 0,
                  usageMinutes: 1,
                  incidentReports: 0,
                },
                ...prev.monthlyBreakdown,
              ].slice(0, 12);

        return {
          ...prev,
          currentDayKey: dayKey,
          currentMonthKey: monthKey,
          currentYearKey: yearKey,
          monthlyDistanceMeters: isSameMonth ? prev.monthlyDistanceMeters : 0,
          yearlyDistanceMeters: isSameYear ? prev.yearlyDistanceMeters : 0,
          dailyUsageMinutes: nextDailyMins,
          monthlyUsageMinutes: nextMonthlyMins,
          overallUsageMinutes: nextOverallMins,
          dailyIncidentReports: isSameDay ? prev.dailyIncidentReports : 0,
          monthlyIncidentReports: isSameMonth ? prev.monthlyIncidentReports : 0,
          monthlyBreakdown: nextBreakdown,
        };
      });
    }, 60000);

    return () => window.clearInterval(minuteTimer);
  }, [handleUpdateUserStats]);

  // Sejarah Perjalanan: Senarai 5 destinasi terakhir yang dilawati & jumlah jarak direkodkan
  const [tripHistory, setTripHistory] = useState<TripHistoryItem[]>(() => {
    try {
      const saved = window.localStorage.getItem(TRIP_HISTORY_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.slice(0, 5);
        }
      }
      return DEFAULT_TRIP_HISTORY;
    } catch {
      return DEFAULT_TRIP_HISTORY;
    }
  });

  const [isSpeakingVoice, setIsSpeakingVoice] = useState(false);

  // Keadaan Bateri Peranti & Mod Penjimat Bateri (Battery Saver Mode)
  const [batteryLevelPct, setBatteryLevelPct] = useState<number | null>(null);
  const [isBatteryCharging, setIsBatteryCharging] = useState<boolean>(false);

  // Keadaan Amaran Cuaca Laluan (Open-Meteo Weather Service API · Berkelip 10 Minit & Padam)
  const [routeWeatherWarnings, setRouteWeatherWarnings] = useState<
    RouteWeatherWarning[]
  >([]);

  const lastSpokenStepRef = useRef<number>(-1);
  const spokenMilestonesRef = useRef<Set<string>>(new Set());
  const lastSpokenTimeRef = useRef<number>(0);
  const lastSpokenGpsRef = useRef<{ lat: number; lon: number } | null>(null);
  const offRouteTimerRef = useRef<number | null>(null);
  const offRouteDetectedAtMsRef = useRef<number | null>(null);
  const lastRoadSnapCheckMsRef = useRef<number>(0);
  const latestSnappedRoadRef = useRef<SnappedRoadLocation | null>(null);
  const isRecalculatingRef = useRef<boolean>(false);
  const latestGpsRef = useRef<GpsPosition | null>(null);
  const latestWaypointRef = useRef<Place | null>(waypoint);
  const latestDestinationRef = useRef<Place | null>(destination);
  const wakeLockSentinelRef = useRef<any>(null);
  const lastGpsWatchUpdateMsRef = useRef<number>(0);
  const lastRouteEvalMsRef = useRef<number>(0);
  const isPageVisibleRef = useRef<boolean>(
    typeof document !== 'undefined' ? document.visibilityState === 'visible' : true
  );

  // Mod Penjimat Suhu Automatik (Page Visibility):
  // Pantau status skrin telefon (aktif vs dimatikan / latar belakang)
  useEffect(() => {
    const onVisChange = () => {
      isPageVisibleRef.current = document.visibilityState === 'visible';
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, []);

  // Pantau paras bateri peranti sebenar melalui Web Battery Status API
  useEffect(() => {
    let batteryManager: any = null;

    const updateBatteryState = () => {
      if (!batteryManager) return;
      if (typeof batteryManager.level === 'number') {
        setBatteryLevelPct(Math.round(batteryManager.level * 100));
      }
      if (typeof batteryManager.charging === 'boolean') {
        setIsBatteryCharging(batteryManager.charging);
      }
    };

    if (typeof navigator !== 'undefined' && 'getBattery' in navigator) {
      (navigator as any)
        .getBattery()
        .then((bm: any) => {
          batteryManager = bm;
          updateBatteryState();
          bm.addEventListener?.('levelchange', updateBatteryState);
          bm.addEventListener?.('chargingchange', updateBatteryState);
        })
        .catch(() => {
          // Pelayar tidak mendedahkan Battery API
        });
    }

    return () => {
      if (batteryManager) {
        batteryManager.removeEventListener?.('levelchange', updateBatteryState);
        batteryManager.removeEventListener?.('chargingchange', updateBatteryState);
      }
    };
  }, []);

  // Tentukan sama ada Mod Penjimat Bateri (Battery Saver) sedang aktif:
  // - 'on': Sentiasa aktif
  // - 'auto': Aktif secara automatik apabila bateri peranti rendah (≤ 20%) dan tidak sedang dicas
  // - 'off': Dimatikan
  const batterySaverMode = settings.batterySaverMode || 'auto';
  const isBatterySaverActive =
    batterySaverMode === 'on' ||
    (batterySaverMode === 'auto' &&
      batteryLevelPct !== null &&
      batteryLevelPct <= 20 &&
      !isBatteryCharging);

  // Semak cuaca buruk sepanjang laluan navigasi semasa menggunakan Weather Service API
  // Ikon amaran kecil (hujan / banjir) berkelip selama 10 minit dan kemudian dipadam secara automatik
  useEffect(() => {
    if (!navigating || !route || route.coordinates.length < 2) {
      setRouteWeatherWarnings([]);
      return;
    }

    let cancelled = false;
    scanRouteSevereWeather(route)
      .then((warnings) => {
        if (!cancelled) {
          setRouteWeatherWarnings(warnings);
          if (warnings.length > 0) {
            const firstWarn = warnings[0];
            showDerapShadeNotification(
              'Amaran Cuaca Laluan Derap',
              `${firstWarn.title} di ${firstWarn.roadName || route.summaryName || 'hadapan'} (${firstWarn.tempC}°C). Berhati-hati memandu.`,
              {
                tag: 'derap-weather-warning',
                dedupeKey: `weather-${firstWarn.type}-${firstWarn.roadName}`,
                cooldownMs: 300000,
              }
            );
          }
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [navigating, route]);

  // Pemasa automatik untuk memadamkan ikon amaran cuaca laluan sebaik sahaja tempoh berkelip 10 minit tamat
  useEffect(() => {
    if (routeWeatherWarnings.length === 0) return;

    const expiryTimer = window.setInterval(() => {
      const now = Date.now();
      setRouteWeatherWarnings((prev) => {
        const active = prev.filter((w) => w.expiresAtMs > now);
        return active.length === prev.length ? prev : active;
      });
    }, 2000);

    return () => window.clearInterval(expiryTimer);
  }, [routeWeatherWarnings.length]);

  useEffect(() => {
    latestGpsRef.current = gps;
  }, [gps]);

  useEffect(() => {
    latestStartRef.current = start;
  }, [start]);

  useEffect(() => {
    latestWaypointRef.current = waypoint;
  }, [waypoint]);

  useEffect(() => {
    latestDestinationRef.current = destination;
  }, [destination]);

  const [isHomeBottomSheetOpen, setIsHomeBottomSheetOpen] = useState(false);

  useEffect(() => {
    if (activeLayer !== 'home') {
      setIsHomeBottomSheetOpen(false);
    }
  }, [activeLayer]);

  // Always On Display (Screen Wake Lock API + Android FLAG_KEEP_SCREEN_ON):
  // Kekalkan skrin sentiasa hidup sepanjang aplikasi Derap dibuka dan kelihatan
  useEffect(() => {
    let cancelled = false;
    let requesting = false;

    keepAndroidScreenAwake(true);

    async function requestScreenWakeLock() {
      if (cancelled || requesting) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }

      setIsAlwaysOnActive(true);
      keepAndroidScreenAwake(true);

      if (wakeLockSentinelRef.current && !wakeLockSentinelRef.current.released) {
        return;
      }

      requesting = true;
      try {
        if ('wakeLock' in navigator && (navigator as any).wakeLock?.request) {
          const sentinel = await (navigator as any).wakeLock.request('screen');
          if (cancelled) {
            sentinel.release().catch(() => {});
            return;
          }
          wakeLockSentinelRef.current = sentinel;
          sentinel.addEventListener?.('release', () => {
            if (!cancelled && document.visibilityState === 'visible') {
              window.setTimeout(() => {
                void requestScreenWakeLock();
              }, 300);
            }
          });
        }
      } catch {
        // Pelayar sesetengah peranti memerlukan interaksi sentuhan pertama atau menyekat WakeLock dalam iframe;
        // cuba semula secara automatik apabila pengguna menyentuh skrin atau kembali ke tab.
      } finally {
        requesting = false;
      }
    }

    void requestScreenWakeLock();

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void requestScreenWakeLock();
      }
    };

    const handleUserInteraction = () => {
      if (!wakeLockSentinelRef.current || wakeLockSentinelRef.current.released) {
        void requestScreenWakeLock();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('pointerdown', handleUserInteraction, { passive: true });
    window.addEventListener('touchstart', handleUserInteraction, { passive: true });
    window.addEventListener('click', handleUserInteraction, { passive: true });

    // Semakan berkala setiap 20 saat supaya skrin kekal hidup sepanjang aplikasi dibuka
    const keepAliveInterval = window.setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        (!wakeLockSentinelRef.current || wakeLockSentinelRef.current.released)
      ) {
        void requestScreenWakeLock();
      }
    }, 20000);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('pointerdown', handleUserInteraction);
      window.removeEventListener('touchstart', handleUserInteraction);
      window.removeEventListener('click', handleUserInteraction);
      window.clearInterval(keepAliveInterval);
      if (wakeLockSentinelRef.current) {
        wakeLockSentinelRef.current.release().catch(() => {});
        wakeLockSentinelRef.current = null;
      }
    };
  }, []);


  // Daftar Service Worker untuk notifikasi sistem laci peranti, Background Sync, Periodic Sync & Web Push
  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js')
        .then(() => {
          void registerDerapPeriodicSync();
          void registerDerapBackgroundSync('derap-background-sync');
        })
        .catch(() => {});

      const handleOnlineSync = () => {
        void registerDerapBackgroundSync('derap-background-sync');
      };
      window.addEventListener('online', handleOnlineSync);
      return () => {
        window.removeEventListener('online', handleOnlineSync);
      };
    }
  }, []);

  // Tutup notifikasi laci navigasi sistem apabila navigasi ditamatkan
  const clearLiveDrawerNotification = useCallback(() => {
    clearDerapLiveShadeNotification();
  }, []);

  // Kemas kini notifikasi drawer telefon pintar sebenar secara langsung
  // (Jambatan AndroidNotifier NotificationChannel + fallback Web Notifications / Service Worker)
  const updateLiveDrawerNotification = useCallback(() => {
    if (!navigating || !route) {
      clearLiveDrawerNotification();
      return;
    }

    const canUseAndroidBridge = hasAndroidNotifierBridge();
    const canUseWebNotif =
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'granted';

    if (!canUseAndroidBridge && !canUseWebNotif) {
      return;
    }

    const remainingSeconds = Math.max(60, Math.round(route.duration));
    const remainingMins = Math.ceil(remainingSeconds / 60);
    const arrivalDate = new Date(Date.now() + remainingSeconds * 1000);
    const arrivalTimeStr = arrivalDate.toLocaleTimeString('ms-MY', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const remainingDistKm = (route.distance / 1000).toFixed(1);

    const currentStep = route.steps?.[stepIndex];
    const stepInstruction =
      currentStep?.instruction || `Terus di ${route.summaryName || 'laluan utama'}`;
    const distText =
      distanceToNextTurn !== null && distanceToNextTurn > 0
        ? distanceToNextTurn >= 1000
          ? ` • Dalam ${(distanceToNextTurn / 1000).toFixed(1)} km`
          : ` • Dalam ${Math.round(distanceToNextTurn)} m`
        : '';

    const title = `Derap • ETA ${arrivalTimeStr} (${remainingMins} min • ${remainingDistKm} km)`;
    const body = `${stepInstruction}${distText}`;

    updateDerapLiveShadeNotification(title, body);
  }, [navigating, route, stepIndex, distanceToNextTurn, clearLiveDrawerNotification]);

  // Pantau dan kemas kini notifikasi sistem drawer telefon semasa navigasi sedang aktif
  useEffect(() => {
    if (navigating && route) {
      updateLiveDrawerNotification();
    } else {
      clearLiveDrawerNotification();
    }
  }, [navigating, route, stepIndex, distanceToNextTurn, updateLiveDrawerNotification, clearLiveDrawerNotification]);

  // Sembunyikan app ke latar belakang telefon semasa navigasi memandu (Swipe Down / Swipe Up to Background)
  const hideAppToBackground = useCallback(() => {
    // 1. Pastikan drawer notification sistem telefon dikemas kini dengan maklumat navigasi terkini
    updateLiveDrawerNotification();

    // 2. Keluar daripada mod skrin penuh jika peranti berada dalam fullscreen
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }

    // 3. Alihkan fokus tetingkap ke latar belakang sistem
    try {
      window.blur();
    } catch {}

    // 4. Tetapkan status backgrounded untuk meminimumkan antaramuka
    setIsAppBackgrounded(true);
  }, [updateLiveDrawerNotification]);

  // Pengendalian gesture leretan semasa memandu (Navigasi):
  // 1. Halang sebarang refresh/pull-to-refresh
  // 2. Swipe down atau swipe up semasa memandu berfungsi menyembunyikan app ke latar belakang (hide app to background)
  useEffect(() => {
    let startY = 0;
    let startX = 0;
    let startTime = 0;
    let startedInsideScrollable = false;

    const isInsideAllowedScrollArea = (target: EventTarget | null): boolean => {
      if (!(target instanceof Element)) return false;
      return Boolean(
        target.closest('[data-allow-horizontal-scroll="true"]')
      );
    };

    const handleTouchStart = (e: TouchEvent) => {
      startedInsideScrollable = isInsideAllowedScrollArea(e.target);
      if (e.touches && e.touches.length === 1) {
        startY = e.touches[0].clientY;
        startX = e.touches[0].clientX;
        startTime = Date.now();
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (startedInsideScrollable || isInsideAllowedScrollArea(e.target)) {
        return;
      }
      if (e.touches && e.touches.length === 1) {
        const currentY = e.touches[0].clientY;
        const currentX = e.touches[0].clientX;
        const deltaY = currentY - startY;
        const deltaX = currentX - startX;

        // Semasa sedang dalam navigasi memandu, swipe ke bawah BUKAN refresh!
        // Halang sebarang pull-to-refresh secara mutlak
        if (navigating) {
          if (e.cancelable) {
            e.preventDefault();
          }
        } else if (deltaY > 10 && Math.abs(deltaY) > Math.abs(deltaX)) {
          if (window.scrollY <= 0 && e.cancelable) {
            e.preventDefault();
          }
        }
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (startedInsideScrollable) {
        startedInsideScrollable = false;
        return;
      }
      if (!navigating) return;
      if (e.changedTouches && e.changedTouches.length === 1) {
        const endY = e.changedTouches[0].clientY;
        const endX = e.changedTouches[0].clientX;
        const deltaY = endY - startY;
        const deltaX = endX - startX;
        const elapsed = Date.now() - startTime;

        // Semasa sedang dalam navigasi memandu:
        // Swipe ke bawah (deltaY > 50) atau swipe ke atas (deltaY < -50)
        // sama-sama berfungsi untuk hide app to background!
        if (
          Math.abs(deltaY) > 50 &&
          Math.abs(deltaY) > Math.abs(deltaX) * 1.2 &&
          elapsed < 800
        ) {
          hideAppToBackground();
        }
      }
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: false });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
    };
  }, [navigating, hideAppToBackground]);

  // Apabila tetingkap dibuka semula / mendapat fokus semula, kembalikan ke skrin navigasi penuh
  useEffect(() => {
    const handleFocus = () => {
      setIsAppBackgrounded(false);
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      window.removeEventListener('focus', handleFocus);
    };
  }, []);

  useEffect(() => {
    if (!navigating) {
      setIsAppBackgrounded(false);
    }
  }, [navigating]);

  // Jambatan pembatalan automatik Search Along Route apabila keluar dari mod navigasi
  useEffect(() => {
    if (!navigating) {
      if (searchAlongRouteAbortRef.current) {
        searchAlongRouteAbortRef.current.abort();
        searchAlongRouteAbortRef.current = null;
      }
      previewDetourReqIdRef.current += 1;
      setIsAddStopCategoryBarOpen(false);
      setSearchAlongRouteCategory(null);
      setSearchAlongRouteLoading(false);
      setSearchAlongRoutePois([]);
      setSelectedPreviewStopPoi(null);
      setPreviewDetourCoordinates(null);
      setPreviewDetourStats(null);
      setIsLoadingPreviewDetour(false);
    }
  }, [navigating]);

  // Fungsi Suara Arahan Turn-by-Turn (Audio Sebenar /api/tts + Web Audio API + Pilihan Bahasa & Jantina)
  const speakInstruction = useCallback(
    (text: string, chimeType: 'turn' | 'now' | 'reroute' = 'turn') => {
      if (!voiceEnabled) return;
      lastSpokenTimeRef.current = Date.now();
      if (latestGpsRef.current) {
        lastSpokenGpsRef.current = {
          lat: latestGpsRef.current.lat,
          lon: latestGpsRef.current.lon,
        };
      }
      speakTurnByTurn(text, {
        lang: settings.voiceLanguage,
        gender: settings.voiceGender,
        chimeType,
        onStart: () => setIsSpeakingVoice(true),
        onEnd: () => setIsSpeakingVoice(false),
      });
    },
    [voiceEnabled, settings.voiceLanguage, settings.voiceGender]
  );

  // Dapatkan Lokasi GPS Pengguna & Pusatkan Peta Serta-Merta (Tanpa Glitch / Tanpa Ganggu Laluan Aktif)
  const locateMe = useCallback(
    (silentOnInit = false, forceUpdateStart = false) => {
      if (!silentOnInit) {
        setError('');
        setIsFollowingGps(true);

        // Pusatkan peta serta-merta (0ms) ke lokasi terbaik yang diketahui sementara menunggu bacaan GPS perkakasan
        const immediateCoord = latestGpsRef.current
          ? { lat: latestGpsRef.current.lat, lon: latestGpsRef.current.lon }
          : gps
          ? { lat: gps.lat, lon: gps.lon }
          : start
          ? { lat: start.lat, lon: start.lon }
          : route && route.coordinates.length > 0
          ? { lat: route.coordinates[0][0], lon: route.coordinates[0][1] }
          : {
              lat: DEFAULT_MALAYSIA_CENTER[0],
              lon: DEFAULT_MALAYSIA_CENTER[1],
            };

        if (!latestGpsRef.current && !gps) {
          setGps({
            lat: immediateCoord.lat,
            lon: immediateCoord.lon,
            speedKmh: 0,
            heading: 0,
            accuracy: 18,
            timestamp: Date.now(),
          });
        }

        setExternalCenterCommand({
          lat: immediateCoord.lat,
          lon: immediateCoord.lon,
          zoom: navigating ? 17 : 16,
          ts: Date.now(),
        });

        if (forceUpdateStart) {
          setStart({
            id: 'current-gps-location',
            name: 'Lokasi GPS Saya (Current Location)',
            shortName: 'Lokasi GPS Saya',
            subtitle: `${immediateCoord.lat.toFixed(4)}, ${immediateCoord.lon.toFixed(4)}`,
            lat: immediateCoord.lat,
            lon: immediateCoord.lon,
          });
        }
      }

      if (!navigator.geolocation) {
        return;
      }

      navigator.geolocation.getCurrentPosition(
        (position) => {
          const lat = position.coords.latitude;
          const lon = position.coords.longitude;
          const speedKmh =
            position.coords.speed !== null && position.coords.speed >= 0
              ? position.coords.speed * 3.6
              : null;

          const newGps: GpsPosition = {
            lat,
            lon,
            speedKmh,
            heading: position.coords.heading,
            accuracy: position.coords.accuracy,
            timestamp: position.timestamp,
          };

          isHardwareGpsActiveRef.current = true;
          lastGpsFixSuccessMsRef.current = Date.now();
          setShowGpsDisabledModal(false);
          if (gpsRecheckTimerRef.current !== null) {
            window.clearTimeout(gpsRecheckTimerRef.current);
            gpsRecheckTimerRef.current = null;
          }

          latestGpsRef.current = newGps;
          setGps(newGps);
          setIsFollowingGps(true);
          setExternalCenterCommand({
            lat,
            lon,
            zoom: navigating ? 17 : 16,
            ts: Date.now(),
          });

          const hasActiveDestination = Boolean(
            latestDestinationRef.current ||
              destination ||
              latestWaypointRef.current ||
              waypoint
          );

          // Kemas kini titik mula hanya jika diminta secara eksplisit (dalam Route Info) atau jika tiada destinasi aktif
          // supaya menekan Butang Lokasi Semasa pada peta tidak memaksa pengiraan semula laluan & zum keluar (fitBounds)
          if (forceUpdateStart || (!navigating && !hasActiveDestination)) {
            setStart({
              name: 'Lokasi GPS Saya',
              shortName: 'Lokasi GPS Saya',
              subtitle: `${lat.toFixed(4)}, ${lon.toFixed(4)}`,
              lat,
              lon,
            });
          }
        },
        (err) => {
          if (err && (err.code === 1 || err.code === 2)) {
            isHardwareGpsActiveRef.current = false;
          }
        },
        {
          enableHighAccuracy: true,
          timeout: 8000,
          maximumAge: 5000,
        }
      );
    },
    [gps, start, route, navigating, destination, waypoint]
  );

  // Kemas kini kedudukan GPS masa nyata (real-time) dengan penapis akurasi terbaik (< 5 saat selepas pelancaran)
  // Serta segerakkan terus ke titik mula ("Your location") walaupun pemandu telah memilih destinasi dalam < 5 saat
  const applyRealtimeHardwareGps = useCallback(
    (
      position: GeolocationPosition,
      options?: { forceAcceptEvenIfStationary?: boolean }
    ) => {
      const lat = position.coords.latitude;
      const lon = position.coords.longitude;
      const accuracy =
        typeof position.coords.accuracy === 'number' &&
        position.coords.accuracy > 0
          ? position.coords.accuracy
          : 15;

      const wasGpsInactive = !isHardwareGpsActiveRef.current;
      const wasModalOpen = showGpsDisabledModalRef.current;

      const elapsedSinceLaunchMs = Date.now() - appLaunchTimeMsRef.current;
      // Dalam tempoh 8 saat pertama pelancaran, elakkan bacaan kasar (coarse cell/wifi) daripada menimpa bacaan satelit yang jauh lebih tepat
      if (
        !wasGpsInactive &&
        !wasModalOpen &&
        elapsedSinceLaunchMs <= 8000 &&
        bestLaunchAccuracyRef.current <= 25 &&
        accuracy > bestLaunchAccuracyRef.current * 2.2
      ) {
        return;
      }

      bestLaunchAccuracyRef.current = Math.min(
        bestLaunchAccuracyRef.current,
        accuracy
      );
      isHardwareGpsActiveRef.current = true;
      lastGpsFixSuccessMsRef.current = Date.now();

      if (gpsRecheckTimerRef.current !== null) {
        window.clearTimeout(gpsRecheckTimerRef.current);
        gpsRecheckTimerRef.current = null;
      }
      if (wasModalOpen) {
        setShowGpsDisabledModal(false);
      }
      if (wasGpsInactive || wasModalOpen) {
        // Mulakan semula langganan watchPosition supaya penyemak imbas terus membaca isyarat GPS baharu tanpa perlu restart app
        setGpsWatchRestartToken((n) => n + 1);
      }

      const prev = latestGpsRef.current;
      let computedHeading = position.coords.heading;
      let computedSpeedKmh =
        position.coords.speed !== null && position.coords.speed >= 0
          ? position.coords.speed * 3.6
          : null;

      if (prev) {
        const movedMeters = getDistanceMeters(prev.lat, prev.lon, lat, lon);

        // Abaikan perubahan GPS yang terlalu kecil (noise < 3.5 meter),
        // KECUALI apabila GPS baru sahaja dihidupkan semula daripada keadaan mati/modal terbuka
        if (
          !wasGpsInactive &&
          !wasModalOpen &&
          !options?.forceAcceptEvenIfStationary &&
          movedMeters < 3.5
        ) {
          return;
        }

        if (
          (computedHeading === null || Number.isNaN(computedHeading)) &&
          movedMeters >= 3.5
        ) {
          computedHeading = calculateBearing(prev.lat, prev.lon, lat, lon);
        } else if (computedHeading === null || Number.isNaN(computedHeading)) {
          computedHeading = prev.heading;
        }

        // Kekalkan heading lama jika perubahan sudut <= 5° untuk mengelakkan gegaran kompas
        if (
          prev.heading !== null &&
          prev.heading !== undefined &&
          computedHeading !== null &&
          computedHeading !== undefined
        ) {
          const headingDiff = Math.abs(
            ((((computedHeading - prev.heading) % 360) + 540) % 360) - 180
          );
          if (headingDiff <= 5) {
            computedHeading = prev.heading;
          }
        }

        if (computedSpeedKmh === null) {
          const dtSec = Math.max(
            0.5,
            (position.timestamp - prev.timestamp) / 1000
          );
          computedSpeedKmh =
            movedMeters >= 3.5 ? (movedMeters / dtSec) * 3.6 : 0;
        }

        // Rekod jarak pergerakan GPS sebenar pemandu (antara 3.5m hingga 500m bagi setiap senggatan GPS untuk menapis jitter pegun)
        // Dikumpulkan dan disimpan ke localStorage maksimum sekali setiap 30 saat bagi mengelakkan peranti panas
        if (movedMeters >= 3.5 && movedMeters <= 500) {
          pendingDistanceMetersRef.current += Math.round(movedMeters);
          const nowFlushMs = Date.now();
          if (nowFlushMs - lastStatsFlushMsRef.current >= 30000) {
            const realAddedMeters = pendingDistanceMetersRef.current;
            pendingDistanceMetersRef.current = 0;
            lastStatsFlushMsRef.current = nowFlushMs;
            const { dayKey, monthKey, yearKey, monthLabel } = getCurrentDateKeys();
            handleUpdateUserStats((prevStats) => {
              const isSameMonth = prevStats.currentMonthKey === monthKey;
              const isSameYear = prevStats.currentYearKey === yearKey;
              const nextMonthlyDist =
                (isSameMonth ? prevStats.monthlyDistanceMeters : 0) +
                realAddedMeters;
              const nextYearlyDist =
                (isSameYear ? prevStats.yearlyDistanceMeters : 0) +
                realAddedMeters;

              const existingMonthIdx = prevStats.monthlyBreakdown.findIndex(
                (m) => m.monthKey === monthKey
              );
              const nextBreakdown =
                existingMonthIdx >= 0
                  ? prevStats.monthlyBreakdown.map((m, idx) =>
                      idx === existingMonthIdx
                        ? {
                            ...m,
                            distanceMeters: m.distanceMeters + realAddedMeters,
                          }
                        : m
                    )
                  : [
                      {
                        monthKey,
                        monthLabel,
                        distanceMeters: realAddedMeters,
                        tripsCount: 0,
                        usageMinutes: isSameMonth
                          ? prevStats.monthlyUsageMinutes
                          : 0,
                        incidentReports: isSameMonth
                          ? prevStats.monthlyIncidentReports
                          : 0,
                      },
                      ...prevStats.monthlyBreakdown,
                    ].slice(0, 12);

              return {
                ...prevStats,
                currentDayKey: dayKey,
                currentMonthKey: monthKey,
                currentYearKey: yearKey,
                monthlyDistanceMeters: nextMonthlyDist,
                yearlyDistanceMeters: nextYearlyDist,
                monthlyBreakdown: nextBreakdown,
              };
            });

            setTripHistory((prevHistory) => {
              if (prevHistory.length === 0) return prevHistory;
              const [latestTrip, ...restTrips] = prevHistory;
              const updatedHistory = [
                {
                  ...latestTrip,
                  distanceMeters: (latestTrip.distanceMeters || 0) + realAddedMeters,
                },
                ...restTrips,
              ];
              try {
                window.localStorage.setItem(
                  TRIP_HISTORY_STORAGE_KEY,
                  JSON.stringify(updatedHistory)
                );
              } catch {
                // Abaikan ralat storan
              }
              return updatedHistory;
            });
          }
        }
      }

      const newGps: GpsPosition = {
        lat,
        lon,
        speedKmh: computedSpeedKmh,
        heading: computedHeading,
        accuracy,
        timestamp: position.timestamp || Date.now(),
      };

      latestGpsRef.current = newGps;
      setGps(newGps);

      // Apabila GPS baru sahaja dihidupkan semula, pusatkan peta terus ke kedudukan pemandu supaya bersedia untuk navigasi
      if (wasGpsInactive || wasModalOpen) {
        setIsFollowingGps(true);
        setExternalCenterCommand({
          lat,
          lon,
          zoom: navigatingRef.current ? 19 : 16,
          ts: Date.now(),
        });
      }

      // Pastikan apabila pemandu segera menekan "Tempat Dituju" dan memilih destinasi (< 5 saat),
      // titik mula "Your location" dikemas kini serta-merta kepada kedudukan sebenar real-time pemandu.
      // Jangan ubah state `start` setiap 5m semasa sedang navigasi memandu bagi mengelakkan render semula peta & ikon berulang kali.
      const currentStart = latestStartRef.current;
      if (!currentStart || isYourLocationPlace(currentStart)) {
        const isStillDefaultPlaceholder =
          !currentStart ||
          currentStart.id === 'default-your-location' ||
          (Math.abs(currentStart.lat - 2.1896) < 0.0005 &&
            Math.abs(currentStart.lon - 102.2501) < 0.0005);
        const movedFromStartMeters = currentStart
          ? getDistanceMeters(currentStart.lat, currentStart.lon, lat, lon)
          : Infinity;

        if (
          wasGpsInactive ||
          wasModalOpen ||
          isStillDefaultPlaceholder ||
          (!navigatingRef.current && movedFromStartMeters >= 15)
        ) {
          const updatedStart: Place = {
            id: 'live-your-location',
            name: 'Lokasi GPS Saya (Your location)',
            shortName: 'Lokasi GPS Saya',
            subtitle: `${lat.toFixed(5)}, ${lon.toFixed(5)} (±${Math.round(accuracy)}m)`,
            lat,
            lon,
          };
          latestStartRef.current = updatedStart;
          setStart(updatedStart);
        }
      }
    },
    [handleUpdateUserStats]
  );

  // Semak status GPS perkakasan & keluarkan kotak notifikasi "Hidupkan GPS" jika GPS benar-benar off.
  // Jika mana-mana bacaan (A-GPS/Rangkaian atau Satelit High-Accuracy) berjaya, segera tutup modal & bersedia untuk navigasi.
  const checkGpsActiveOrPrompt = useCallback(
    (probeOptions?: { silentIfFailed?: boolean }) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        isHardwareGpsActiveRef.current = false;
        if (!probeOptions?.silentIfFailed) {
          setShowGpsDisabledModal(true);
        }
        return;
      }

      if (isGpsCheckInFlightRef.current) {
        return;
      }
      isGpsCheckInFlightRef.current = true;

      let resolvedAnySuccess = false;
      let completedProbes = 0;
      let sawDeniedOrUnavailable = false;
      const totalProbes = 2;

      const finishProbe = (err?: GeolocationPositionError) => {
        completedProbes += 1;
        if (err && (err.code === 1 || err.code === 2)) {
          sawDeniedOrUnavailable = true;
        }
        if (completedProbes < totalProbes) {
          return;
        }
        isGpsCheckInFlightRef.current = false;
        if (resolvedAnySuccess) {
          return;
        }

        // Elakkan false-positive daripada timeout sementara jika baru sahaja menerima isyarat GPS dalam 15 saat terakhir
        const recentlyHadFix =
          Date.now() - lastGpsFixSuccessMsRef.current < 15000;
        if (sawDeniedOrUnavailable || !recentlyHadFix) {
          isHardwareGpsActiveRef.current = false;
          if (!probeOptions?.silentIfFailed) {
            setShowGpsDisabledModal(true);
          }
        }
      };

      const handleSuccess = (position: GeolocationPosition) => {
        resolvedAnySuccess = true;
        applyRealtimeHardwareGps(position, {
          forceAcceptEvenIfStationary: true,
        });
        finishProbe();
      };

      // Fasa 1: Bacaan pantas (A-GPS / Rangkaian) — membuktikan servis Lokasi/GPS peranti telah dihidupkan
      navigator.geolocation.getCurrentPosition(
        handleSuccess,
        (err) => finishProbe(err),
        {
          enableHighAccuracy: false,
          timeout: 2200,
          maximumAge: 8000,
        }
      );

      // Fasa 2: Bacaan satelit berketepatan tinggi (High Accuracy Real-Time)
      navigator.geolocation.getCurrentPosition(
        handleSuccess,
        (err) => finishProbe(err),
        {
          enableHighAccuracy: true,
          timeout: 4500,
          maximumAge: 5000,
        }
      );
    },
    [applyRealtimeHardwareGps]
  );

  // Baca senarai Peta Offline yang telah dimuat turun oleh pemandu dalam Peralatan -> Privacy -> Offline Map
  const getDownloadedOfflineMapLabel = useCallback((): string | null => {
    const refPos = latestGpsRef.current || latestStartRef.current;
    return resolveOfflineMapLabelFromStorage(refPos?.lat, refPos?.lon);
  }, []);

  // Pengendali apabila sambungan Data / Wi-Fi terputus atau pulih:
  // - MOD OFFLINE AUTOMATIK: Jika peta offline telah dimuat turun dalam Peralatan -> Privacy -> Offline Map,
  //   aktifkan Mod Offline secara automatik (tanpa butang tambahan) dan TERUSKAN menjalankan aplikasi Derap tanpa membekukan skrin atau memaparkan modal halangan.
  // - Hanya jika TIADA peta offline dimuat turun barulah paparkan peringatan "Hidupkan internet" dan pembekuan skrin 10 saat.
  const triggerNetworkOfflineFlow = useCallback(() => {
    const wasAlreadyOffline = isNetworkOfflineRef.current;
    isNetworkOfflineRef.current = true;
    setIsOfflineNoInternet(true);

    const downloadedLabel = getDownloadedOfflineMapLabel();
    setActiveOfflineMapName(downloadedLabel);

    if (downloadedLabel) {
      // Peta offline wujud -> Mod offline automatik ON, jangan sekat atau bekukan aplikasi!
      setIsInitialLaunchBlackScreen(false);
      setShowInternetReminderModal(false);
      setIsOfflineScreenFrozen(false);
      if (internetReminderTimerRef.current !== null) {
        window.clearTimeout(internetReminderTimerRef.current);
        internetReminderTimerRef.current = null;
      }
      if (offlineFreezeTimerRef.current !== null) {
        window.clearTimeout(offlineFreezeTimerRef.current);
        offlineFreezeTimerRef.current = null;
      }
      return;
    }

    // Jika aplikasi baru dibuka (< 3 saat) dan tiada peta offline dimuat turun, paparkan black screen amaran
    if (
      Date.now() - appLaunchTimeMsRef.current < 3000 &&
      !navigating
    ) {
      setIsInitialLaunchBlackScreen(true);
    }

    if (!wasAlreadyOffline || !offlineFreezeTimerRef.current) {
      setShowInternetReminderModal(true);

      if (offlineFreezeTimerRef.current !== null) {
        window.clearTimeout(offlineFreezeTimerRef.current);
      }
      // Selepas 10 saat masih tiada data dan Wi-Fi (serta tiada peta offline) -> Freeze screen sementara
      offlineFreezeTimerRef.current = window.setTimeout(() => {
        offlineFreezeTimerRef.current = null;
        if (isNetworkOfflineRef.current && !getDownloadedOfflineMapLabel()) {
          setIsOfflineScreenFrozen(true);
          setShowInternetReminderModal(true);
        }
      }, 10000);
    }
  }, [getDownloadedOfflineMapLabel, navigating]);

  const triggerNetworkOnlineRecovery = useCallback(() => {
    isNetworkOfflineRef.current = false;
    setIsOfflineNoInternet(false);
    setIsInitialLaunchBlackScreen(false);
    setShowInternetReminderModal(false);
    setIsOfflineScreenFrozen(false);
    setActiveOfflineMapName(null);

    if (internetReminderTimerRef.current !== null) {
      window.clearTimeout(internetReminderTimerRef.current);
      internetReminderTimerRef.current = null;
    }
    if (offlineFreezeTimerRef.current !== null) {
      window.clearTimeout(offlineFreezeTimerRef.current);
      offlineFreezeTimerRef.current = null;
    }
  }, []);

  // Pantau sambungan Data / Wi-Fi secara berterusan ketika menggunakan aplikasi & terutama semasa navigasi
  useEffect(() => {
    const verifyNetworkConnection = async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        triggerNetworkOfflineFlow();
        return;
      }
      try {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 3200);
        await fetch(`${window.location.origin}/?net_ping=${Date.now()}`, {
          method: 'HEAD',
          cache: 'no-store',
          signal: controller.signal,
        });
        window.clearTimeout(timer);
        if (isNetworkOfflineRef.current) {
          triggerNetworkOnlineRecovery();
        }
      } catch {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          triggerNetworkOfflineFlow();
        }
      }
    };

    verifyNetworkConnection();

    const handleOffline = () => {
      triggerNetworkOfflineFlow();
    };
    const handleOnline = () => {
      triggerNetworkOnlineRecovery();
      verifyNetworkConnection();
    };
    const handleOfflineMapsUpdated = () => {
      if (
        isNetworkOfflineRef.current ||
        (typeof navigator !== 'undefined' && !navigator.onLine)
      ) {
        triggerNetworkOfflineFlow();
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    window.addEventListener('derap:offline-maps-updated', handleOfflineMapsUpdated);

    // Semakan pemulihan rangkaian hanya apabila peranti sedang offline dan skrin aktif (jimat CPU & radio)
    const netMonitorInterval = window.setInterval(() => {
      if (!isPageVisibleRef.current) return;
      if (isNetworkOfflineRef.current || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        verifyNetworkConnection();
      }
    }, 10000);

    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('derap:offline-maps-updated', handleOfflineMapsUpdated);
      window.clearInterval(netMonitorInterval);
    };
  }, [triggerNetworkOfflineFlow, triggerNetworkOnlineRecovery]);

  // Butang "Okay" pada notifikasi "Hidupkan internet":
  // Tutup kotak notifikasi & jika masih offline selepas 5 saat (tanpa peta offline), ingatkan lagi
  const handleInternetModalOkay = useCallback(() => {
    setShowInternetReminderModal(false);
    setIsInitialLaunchBlackScreen(false);
    if (getDownloadedOfflineMapLabel()) {
      triggerNetworkOfflineFlow();
      return;
    }
    if (internetReminderTimerRef.current !== null) {
      window.clearTimeout(internetReminderTimerRef.current);
    }
    internetReminderTimerRef.current = window.setTimeout(() => {
      internetReminderTimerRef.current = null;
      if (getDownloadedOfflineMapLabel()) {
        triggerNetworkOfflineFlow();
        return;
      }
      if (
        isNetworkOfflineRef.current ||
        (typeof navigator !== 'undefined' && !navigator.onLine)
      ) {
        setShowInternetReminderModal(true);
      } else {
        triggerNetworkOnlineRecovery();
      }
    }, 5000);
  }, [getDownloadedOfflineMapLabel, triggerNetworkOfflineFlow, triggerNetworkOnlineRecovery]);

  // Apabila pemandu baru melancarkan aplikasi:
  // 1. Set semula jalan tanpa sebarang laluan dan destinasi.
  // 2. Tingkatkan akurasi GPS masa nyata (< 5 saat) supaya apabila pemandu segera menekan "Tempat Dituju" & memilih destinasi, kedudukan sebenar pemandu terus dikesan.
  // 3. Cold GPS akan lambat mengesan GPS: sentiasa refresh GPS secara latar belakang tanpa sebarang notifikasi (sekali setiap 1 saat, ulang sebanyak 5 kali).
  // 4. Jika mendapati tetapan GPS disable atau off, keluarkan kotak notifikasi "Hidupkan GPS".
  useEffect(() => {
    appLaunchTimeMsRef.current = Date.now();
    bestLaunchAccuracyRef.current = Infinity;

    // 1. Pastikan jalan diset semula tanpa sebarang laluan & destinasi semasa aplikasi dilancarkan
    setWaypoint(null);
    setDestination(null);
    setAlternativeRoutes([]);
    setSelectedRouteIndex(0);
    setNavigating(false);

    // Semak awal sama ada GPS disable/off
    if (typeof navigator !== 'undefined' && 'permissions' in navigator) {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((perm) => {
          if (perm.state === 'denied') {
            isHardwareGpsActiveRef.current = false;
            setShowGpsDisabledModal(true);
          }
          perm.onchange = () => {
            if (perm.state === 'denied') {
              isHardwareGpsActiveRef.current = false;
              setShowGpsDisabledModal(true);
            } else if (perm.state === 'granted') {
              checkGpsActiveOrPrompt();
            }
          };
        })
        .catch(() => {});
    }
    checkGpsActiveOrPrompt();

    return () => {
      if (gpsRecheckTimerRef.current !== null) {
        window.clearTimeout(gpsRecheckTimerRef.current);
        gpsRecheckTimerRef.current = null;
      }
    };
  }, [checkGpsActiveOrPrompt]);

  // Pengesanan automatik apabila GPS dihidupkan semula:
  // Semasa dialog "Hidupkan GPS" terbuka atau apabila pengguna kembali ke aplikasi selepas membuka GPS di tetapan peranti,
  // terus semak GPS setiap 1.5s. Sebaik sahaja GPS dikesan hidup, segera tutup dialog & bersedia untuk navigasi tanpa perlu restart app.
  useEffect(() => {
    if (isSimulating || typeof navigator === 'undefined' || !navigator.geolocation) {
      return;
    }

    const probeWhenVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }
      if (!isHardwareGpsActiveRef.current || showGpsDisabledModalRef.current) {
        checkGpsActiveOrPrompt({ silentIfFailed: true });
      }
    };

    window.addEventListener('focus', probeWhenVisible);
    window.addEventListener('pageshow', probeWhenVisible);
    document.addEventListener('visibilitychange', probeWhenVisible);

    let modalPollTimer: number | null = null;
    if (showGpsDisabledModal) {
      probeWhenVisible();
      modalPollTimer = window.setInterval(probeWhenVisible, 1600);
    }

    return () => {
      window.removeEventListener('focus', probeWhenVisible);
      window.removeEventListener('pageshow', probeWhenVisible);
      document.removeEventListener('visibilitychange', probeWhenVisible);
      if (modalPollTimer !== null) {
        window.clearInterval(modalPollTimer);
      }
    };
  }, [showGpsDisabledModal, isSimulating, checkGpsActiveOrPrompt]);

  // Pengendali butang "Okay" pada kotak notifikasi "Hidupkan GPS":
  // Tutup kotak notifikasi, semak segera jika pengguna sudah menghidupkan GPS, & jika masih off selepas 5 saat, ingatkan lagi.
  const handleGpsModalOkay = useCallback(() => {
    setShowGpsDisabledModal(false);
    if (gpsRecheckTimerRef.current !== null) {
      window.clearTimeout(gpsRecheckTimerRef.current);
    }
    window.setTimeout(() => {
      checkGpsActiveOrPrompt({ silentIfFailed: true });
    }, 250);
    gpsRecheckTimerRef.current = window.setTimeout(() => {
      gpsRecheckTimerRef.current = null;
      if (!isHardwareGpsActiveRef.current) {
        checkGpsActiveOrPrompt();
      }
    }, 5000);
  }, [checkGpsActiveOrPrompt]);

  // Sokongan butang "Ya" & "Tidak"
  const handleGpsModalYes = handleGpsModalOkay;

  const handleGpsModalNoShutdown = useCallback(() => {
    setShowGpsDisabledModal(false);
    if (gpsRecheckTimerRef.current !== null) {
      window.clearTimeout(gpsRecheckTimerRef.current);
      gpsRecheckTimerRef.current = null;
    }
    // Elakkan force quit secara automatik semasa sedang memandu — wajib keluarkan dialog "Keluar Derap?" dahulu
    if (navigatingRef.current) {
      setPendingNavExitAction('stop-to-route');
      setShowExitConfirmModal(true);
      return;
    }
    setPendingNavExitAction('exit-app');
    setShowExitConfirmModal(true);
  }, []);

  // Fungsi Pengiraan Semula Laluan Baharu (Recalculate Route) dari Lokasi Langsung Pemandu
  const recalculateRouteFromLiveGps = useCallback(
    async (
      liveLat: number,
      liveLon: number,
      options?: { isWrongWay?: boolean; driverHeadingDeg?: number | null }
    ) => {
      const currentDest = latestDestinationRef.current || destination;
      const currentWp = latestWaypointRef.current ?? waypoint;
      const effectiveDest = currentDest || currentWp;
      if (!effectiveDest || isRecalculatingRef.current) return;

      isRecalculatingRef.current = true;
      setIsRecalculatingRoute(true);
      setError('');

      // Tentukan strategi recalculate bagi situasi melawan arus:
      // 1-3 kali pertama: arahkan ke jalan yang dibenarkan untuk U-turn ('uturn')
      // Selepas 3 kali masih melawan arus: ubah haluan mengikut hala tuju baharu pemandu ('follow_driver_direction')
      let rerouteStrategy: 'normal' | 'uturn' | 'follow_driver_direction' = 'normal';
      const activeHeading =
        options?.driverHeadingDeg ?? latestGpsRef.current?.heading ?? null;

      if (options?.isWrongWay) {
        wrongWayRerouteCountRef.current += 1;
        rerouteStrategy =
          wrongWayRerouteCountRef.current <= 3
            ? 'uturn'
            : 'follow_driver_direction';
      } else {
        wrongWayRerouteCountRef.current = 0;
      }

      // Padankan koordinat GPS pemandu kepada lokasi tepat di atas jalan yang sedang dilaluinya (Map-Matching / Snap-to-Road)
      const snappedRoad = await snapToExactRoadLocation(liveLat, liveLon);
      latestSnappedRoadRef.current = snappedRoad;
      setLiveSnappedRoad(snappedRoad);

      const exactRoadLat = snappedRoad.snappedLat;
      const exactRoadLon = snappedRoad.snappedLon;

      // Semak sama ada perhentian (Add Stop / Waypoint A) sudah tiba (< 35m)
      let effectiveWaypoint = currentDest && currentWp ? currentWp : null;
      if (
        effectiveWaypoint &&
        getDistanceMeters(
          exactRoadLat,
          exactRoadLon,
          effectiveWaypoint.lat,
          effectiveWaypoint.lon
        ) < 35
      ) {
        effectiveWaypoint = null;
        latestWaypointRef.current = null;
        setWaypoint(null);
      }

      const roadClassBadge = snappedRoad.highwayClass
        ? ` [${snappedRoad.highwayClass}]`
        : '';
      const liveStartPlace: Place = {
        id: 'live-gps-reroute',
        name:
          snappedRoad.roadName && snappedRoad.roadName !== 'Jalan Semasa'
            ? `${snappedRoad.roadName}${roadClassBadge}`
            : 'Lokasi Tepat Atas Jalan Semasa',
        shortName: snappedRoad.roadName || 'Lokasi Semasa',
        subtitle: `${exactRoadLat.toFixed(5)}, ${exactRoadLon.toFixed(5)}${roadClassBadge}`,
        lat: exactRoadLat,
        lon: exactRoadLon,
      };

      try {
        const newRoutes = await calculateRoutes(
          liveStartPlace,
          effectiveDest,
          effectiveWaypoint,
          settings.avoidTolls,
          settings.vehicleType,
          settings.osmandTrafficOverlay,
          trafficRefreshCycleRef.current,
          {
            driverHeadingDeg: activeHeading,
            strategy: rerouteStrategy,
          }
        );

        if (newRoutes.length > 0) {
          const primaryNewRoute = newRoutes[0];
          const initialStepIdx =
            primaryNewRoute.steps.length > 1 &&
            primaryNewRoute.steps[0].maneuverType === 'depart'
              ? 1
              : 0;

          if (rerouteStrategy === 'follow_driver_direction') {
            // Pemandu telah diarahkan mengikut haluan baharu pilihannya; set semula pengira 3x
            wrongWayRerouteCountRef.current = 0;
          }

          latestStartRef.current = liveStartPlace;
          setStart(liveStartPlace);
          setAlternativeRoutes(newRoutes);
          setSelectedRouteIndex(0);
          setStepIndex(initialStepIdx);
          setIsFollowingGps(true);
          setIsOffRoute(false);
          setOffRouteDistanceMeters(null);
          setOffRouteReasonLabel('');
          offRouteDetectedAtMsRef.current = null;

          const nextTurnStep = primaryNewRoute.steps[initialStepIdx];
          if (nextTurnStep) {
            const distMeters = getDistanceMeters(
              exactRoadLat,
              exactRoadLon,
              nextTurnStep.location[0],
              nextTurnStep.location[1]
            );
            setDistanceToNextTurn(distMeters);
            lastSpokenStepRef.current = initialStepIdx;
            if (distMeters <= 300) {
              speakInstruction(
                buildTurnByTurnVoicePrompt(
                  nextTurnStep,
                  distMeters,
                  'reroute',
                  settings.voiceLanguage,
                  settings.voicePromptLength || 'full'
                ),
                'reroute'
              );
            }
          }

          showDerapShadeNotification(
            'Laluan Dikira Semula',
            `Laluan baharu ke ${effectiveDest.shortName || effectiveDest.name} melalui ${primaryNewRoute.summaryName || 'laluan semasa'}.`,
            {
              tag: 'derap-reroute',
              dedupeKey: 'derap-reroute',
              cooldownMs: 20000,
            }
          );
        }
      } catch {
        // Biarkan laluan sedia ada jika rangkaian sementara terganggu
      } finally {
        isRecalculatingRef.current = false;
        setIsRecalculatingRoute(false);
      }
    },
    [
      destination,
      waypoint,
      settings.avoidTolls,
      settings.vehicleType,
      settings.osmandTrafficOverlay,
      settings.voiceLanguage,
      settings.voicePromptLength,
      speakInstruction,
    ]
  );

  // Kemas kini kedudukan GPS secara berterusan semasa menggunakan aplikasi & terutama ketika sedang navigasi memandu
  // Mematuhi 3 tahap Kekuatan Signal:
  // - Saver: Rendahkan signal GPS jika bateri di bawah 20%.
  // - Normal: Ketepatan GPS 9m hingga 12m.
  // - Strong: Ketepatan GPS di bawah 8m.
  useEffect(() => {
    if (isSimulating || typeof navigator === 'undefined' || !navigator.geolocation) {
      return;
    }

    const signalStrength = settings.gpsSignalStrength || 'normal';
    const isSaverLowBattery =
      signalStrength === 'saver' &&
      batteryLevelPct !== null &&
      batteryLevelPct <= 20;

    const isHighAccuracy =
      signalStrength === 'strong'
        ? true
        : isSaverLowBattery
        ? false
        : !isBatterySaverActive;

    const maxAge =
      signalStrength === 'strong'
        ? 1500
        : isSaverLowBattery
        ? 15000
        : navigating
        ? isBatterySaverActive ? 6000 : 1800
        : 2000;

    const timeout =
      signalStrength === 'strong'
        ? 5000
        : isSaverLowBattery
        ? 12000
        : navigating
        ? 8000
        : 6000;

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        // Jika skrin telefon dimatikan / aplikasi di latar belakang, abaikan kemas kini render UI
        if (!isPageVisibleRef.current) {
          return;
        }

        const nowMs = Date.now();
        // Mekanisme throttle: kitaran kemas kini lokasi, pergerakan peta, dan pengiraan laluan
        // HANYA dijalankan maksimum sekali setiap 1.5 hingga 2 saat (1500ms - 2000ms)
        const minIntervalMs = isSaverLowBattery
          ? 4000
          : isBatterySaverActive
          ? 3200
          : signalStrength === 'strong'
          ? 1500
          : 1800;

        if (
          isHardwareGpsActiveRef.current &&
          !showGpsDisabledModalRef.current &&
          latestGpsRef.current !== null &&
          nowMs - lastGpsWatchUpdateMsRef.current < minIntervalMs
        ) {
          return;
        }

        // Abaikan perubahan GPS yang terlalu kecil (noise < 3.5 meter),
        // tetapi JANGAN abaikan jika GPS baru sahaja dipulihkan daripada keadaan mati/modal terbuka
        const prev = latestGpsRef.current;
        if (
          prev &&
          isHardwareGpsActiveRef.current &&
          !showGpsDisabledModalRef.current
        ) {
          const movedDist = getDistanceMeters(
            prev.lat,
            prev.lon,
            position.coords.latitude,
            position.coords.longitude
          );
          if (movedDist < 3.5) {
            return;
          }
        }

        lastGpsWatchUpdateMsRef.current = nowMs;
        applyRealtimeHardwareGps(position);
      },
      (err) => {
        // Jika akses GPS ditolak atau servis lokasi dimatikan, sahkan dahulu dengan checkGpsActiveOrPrompt()
        if (err && err.code === 1) {
          isHardwareGpsActiveRef.current = false;
          if (gpsRecheckTimerRef.current === null) {
            setShowGpsDisabledModal(true);
          }
        } else if (err && err.code === 2) {
          // Sahkan dahulu melalui semakan dwi-fasa sebelum menandakan GPS mati (mengelakkan false-positive)
          checkGpsActiveOrPrompt();
        }
      },
      {
        enableHighAccuracy: isHighAccuracy,
        maximumAge: maxAge,
        timeout: timeout,
      }
    );

    // Semakan kesihatan GPS berterusan semasa sedang navigasi atau apabila GPS masih belum aktif
    const navGpsHealthInterval = window.setInterval(() => {
      if (!isPageVisibleRef.current) return;
      if (!isHardwareGpsActiveRef.current && gpsRecheckTimerRef.current === null) {
        checkGpsActiveOrPrompt();
      }
    }, 10000);

    return () => {
      navigator.geolocation.clearWatch(watchId);
      window.clearInterval(navGpsHealthInterval);
    };
  }, [
    navigating,
    isSimulating,
    isBatterySaverActive,
    settings.gpsSignalStrength,
    batteryLevelPct,
    gpsWatchRestartToken,
    applyRealtimeHardwareGps,
    checkGpsActiveOrPrompt,
  ]);

  // Penjejakan Turn-by-Turn & Pengesanan Off-Route / Pertukaran Lorong Kelas Jalan Sama Arah (4 saat) / Pertukaran Haluan Mendadak
  // Dihadkan maksimum sekali setiap 1.5 saat (1500ms) dan dihentikan sementara apabila skrin dimatikan
  useEffect(() => {
    if (!navigating || !route || !gps) {
      setDistanceToNextTurn(null);
      setIsOffRoute(false);
      setOffRouteDistanceMeters(null);
      setOffRouteReasonLabel('');
      setLiveSnappedRoad(null);
      latestSnappedRoadRef.current = null;
      offRouteDetectedAtMsRef.current = null;
      if (offRouteTimerRef.current) {
        window.clearTimeout(offRouteTimerRef.current);
        offRouteTimerRef.current = null;
      }
      return;
    }

    if (!isPageVisibleRef.current) {
      return;
    }

    const nowMs = Date.now();
    if (
      lastRouteEvalMsRef.current > 0 &&
      nowMs - lastRouteEvalMsRef.current < 1500
    ) {
      return;
    }
    lastRouteEvalMsRef.current = nowMs;

    const effectiveSpeedKmh =
      gps.speedKmh !== null && gps.speedKmh !== undefined
        ? gps.speedKmh
        : isSimulating
        ? 68
        : 0;

    // Semak sama ada kenderaan benar-benar sedang bergerak (bukan statik/berhenti)
    const prevAnchor = lastEvalMovementAnchorRef.current;
    let movedSinceAnchor = 0;
    if (!prevAnchor) {
      lastEvalMovementAnchorRef.current = {
        lat: gps.lat,
        lon: gps.lon,
        ts: nowMs,
      };
    } else {
      movedSinceAnchor = getDistanceMeters(
        prevAnchor.lat,
        prevAnchor.lon,
        gps.lat,
        gps.lon
      );
      if (movedSinceAnchor >= 8) {
        lastEvalMovementAnchorRef.current = {
          lat: gps.lat,
          lon: gps.lon,
          ts: nowMs,
        };
      }
    }

    const isVehicleMoving =
      isSimulating || effectiveSpeedKmh >= 3.0 || movedSinceAnchor >= 8;

    // Semak jarak serenjang untuk menentukan sama ada perlu menyemak kelas jalan live (Snap-to-Road)
    // Dihadkan hanya apabila menyimpang >= 18m dan setiap >= 12 saat supaya tidak membebankan rangkaian & bateri/suhu peranti
    const rawDistToRoute = getMinDistanceToRouteMeters(
      gps.lat,
      gps.lon,
      route.coordinates
    );
    if (
      isVehicleMoving &&
      rawDistToRoute >= 18 &&
      nowMs - lastRoadSnapCheckMsRef.current >= 12000
    ) {
      lastRoadSnapCheckMsRef.current = nowMs;
      snapToExactRoadLocation(gps.lat, gps.lon)
        .then((snapped) => {
          latestSnappedRoadRef.current = snapped;
          setLiveSnappedRoad(snapped);
        })
        .catch(() => {
          // Kekalkan maklumat jalan sedia ada
        });
    } else if (rawDistToRoute < 10 && latestSnappedRoadRef.current) {
      latestSnappedRoadRef.current = null;
      setLiveSnappedRoad(null);
    }

    const expectedStepHighwayClass =
      route.steps[stepIndex]?.highwayClass ||
      route.steps[0]?.highwayClass ||
      'motorway';
    const currentSnapped = latestSnappedRoadRef.current || liveSnappedRoad;

    // 1. Semak off-route / melawan arus / menukar haluan HANYA apabila kenderaan sedang bergerak
    //    Jika kenderaan dalam keadaan statik, jangan recalculate laluan.
    const offRouteEval = evaluateOffRouteState(
      gps.lat,
      gps.lon,
      gps.heading,
      effectiveSpeedKmh,
      route.coordinates,
      expectedStepHighwayClass,
      currentSnapped?.highwayClass ?? null,
      currentSnapped?.roadName,
      isVehicleMoving
    );

    const targetIntervalMs = 3000;
    const targetIntervalSeconds: 2 | 3 | 4 = 3;

    setRerouteIntervalSeconds(targetIntervalSeconds);

    if (!isVehicleMoving) {
      if (offRouteTimerRef.current) {
        window.clearTimeout(offRouteTimerRef.current);
        offRouteTimerRef.current = null;
      }
      offRouteDetectedAtMsRef.current = null;
      setIsOffRoute(false);
      setOffRouteDistanceMeters(null);
      setOffRouteReasonLabel('');
    } else if (offRouteEval.isOffRoute) {
      const detectedWrongWay = Boolean(offRouteEval.isWrongWay);
      setIsOffRoute(true);
      setOffRouteDistanceMeters(offRouteEval.minDistanceMeters);
      setOffRouteReasonLabel(offRouteEval.reasonLabel);

      if (settings.autoReroute !== false && !isRecalculatingRef.current) {
        if (offRouteDetectedAtMsRef.current === null) {
          offRouteDetectedAtMsRef.current = Date.now();
        }

        const elapsedMs = Date.now() - offRouteDetectedAtMsRef.current;
        const remainingDelayMs = Math.max(50, targetIntervalMs - elapsedMs);

        if (offRouteTimerRef.current) {
          window.clearTimeout(offRouteTimerRef.current);
          offRouteTimerRef.current = null;
        }

        offRouteTimerRef.current = window.setTimeout(() => {
          offRouteTimerRef.current = null;
          offRouteDetectedAtMsRef.current = Date.now();
          const currentPos = latestGpsRef.current;
          const latestSnap = latestSnappedRoadRef.current;
          if (currentPos) {
            const targetLat =
              latestSnap &&
              getDistanceMeters(
                currentPos.lat,
                currentPos.lon,
                latestSnap.snappedLat,
                latestSnap.snappedLon
              ) <= 55
                ? latestSnap.snappedLat
                : currentPos.lat;
            const targetLon =
              latestSnap &&
              getDistanceMeters(
                currentPos.lat,
                currentPos.lon,
                latestSnap.snappedLat,
                latestSnap.snappedLon
              ) <= 55
                ? latestSnap.snappedLon
                : currentPos.lon;
            recalculateRouteFromLiveGps(targetLat, targetLon, {
              isWrongWay: detectedWrongWay,
              driverHeadingDeg: currentPos.heading,
            });
          }
        }, remainingDelayMs);
      }
    } else {
      // Pemandu kembali berada di atas laluan dan lorong kelas jalan yang betul
      wrongWayRerouteCountRef.current = 0;
      if (offRouteTimerRef.current) {
        window.clearTimeout(offRouteTimerRef.current);
        offRouteTimerRef.current = null;
      }
      offRouteDetectedAtMsRef.current = null;
      setIsOffRoute(false);
      setOffRouteDistanceMeters(null);
      setOffRouteReasonLabel('');
    }

    // 2. Kemas kini langkah Turn-by-Turn & jarak ke simpang seterusnya
    const progress = evaluateTurnByTurnProgress(
      gps.lat,
      gps.lon,
      route.steps,
      stepIndex,
      settings.turnAlertDistance
    );

    setDistanceToNextTurn(progress.distanceToTurnMeters);

    if (progress.nextStepIndex !== stepIndex) {
      setStepIndex(progress.nextStepIndex);
    }

    // Semak sama ada terdapat langkah Hentian Add Stop ('HENTI') yang masih belum dilalui
    const waypointStepIdx = route.steps.findIndex((s) => s.roadRef === 'HENTI');
    const hasPendingWaypointStop =
      waypointStepIdx !== -1 && progress.nextStepIndex <= waypointStepIdx;

    // Jika pemandu telah tiba di lokasi Add Stop (dalam jarak 35m dari Hentian), tandakan hentian telah disinggah
    if (
      waypoint &&
      destination &&
      getDistanceMeters(gps.lat, gps.lon, waypoint.lat, waypoint.lon) <= 35 &&
      waypointStepIdx !== -1 &&
      progress.nextStepIndex >= waypointStepIdx
    ) {
      latestWaypointRef.current = null;
      setWaypoint(null);
    }

    // Semak sama ada pemandu telah tiba di destinasi akhir (dalam lingkungan 50m dari titik akhir laluan/destinasi)
    const finalRouteCoord =
      route.coordinates.length > 0
        ? route.coordinates[route.coordinates.length - 1]
        : null;
    const destLat =
      destination?.lat ?? waypoint?.lat ?? finalRouteCoord?.[0] ?? null;
    const destLon =
      destination?.lon ?? waypoint?.lon ?? finalRouteCoord?.[1] ?? null;
    const distToFinalDest =
      destLat !== null && destLon !== null
        ? getDistanceMeters(gps.lat, gps.lon, destLat, destLon)
        : Infinity;

    const isAtFinalStep =
      progress.nextStepIndex >= route.steps.length - 1 &&
      progress.distanceToTurnMeters <= 50;

    if (
      !hasPendingWaypointStop &&
      (distToFinalDest <= 50 || isAtFinalStep) &&
      !hasArrived
    ) {
      const lastIdx = Math.max(0, route.steps.length - 1);
      setStepIndex(lastIdx);
      setDistanceToNextTurn(0);
      setIsSimulating(false);
      setHasArrived(true);
      const arrivedLabel = destination?.shortName || destination?.name || waypoint?.shortName || waypoint?.name || 'Destinasi anda';
      showDerapShadeNotification(
        'Anda Telah Tiba!',
        `Tiba di ${arrivedLabel}. Terima kasih menggunakan Derap Navigasi.`,
        {
          tag: 'derap-arrival',
          dedupeKey: `arrival-${arrivedLabel}`,
          cooldownMs: 30000,
        }
      );
      const arriveStep = route.steps[lastIdx];
      if (arriveStep && voiceEnabled && lastSpokenStepRef.current !== lastIdx) {
        lastSpokenStepRef.current = lastIdx;
        speakInstruction(
          buildTurnByTurnVoicePrompt(
            arriveStep,
            0,
            'now',
            settings.voiceLanguage,
            settings.voicePromptLength || 'full'
          ),
          'now'
        );
      }
      return;
    }

    // 3. Panduan Suara Turn-by-Turn Kurang Bercakap (Hanya Beri Arahan Apabila <= 300 Meter Dari Simpang / Susur / Belokan / Bulatan)
    const activeStepIdx = progress.nextStepIndex;
    const activeStep = route.steps[activeStepIdx];
    const distMeters = progress.distanceToTurnMeters;
    const lang = settings.voiceLanguage;
    const promptLen = settings.voicePromptLength || 'full';

    if (activeStep && voiceEnabled) {
      if (lastSpokenStepRef.current !== activeStepIdx) {
        lastSpokenStepRef.current = activeStepIdx;
        spokenMilestonesRef.current.clear();
      }

      // Jangan beri sebarang arahan suara selagi simpang, susur masuk, susur keluar, belok, exit, merge atau roundabout masih > 300 meter
      if (distMeters <= 300) {
        const elapsedMs = Date.now() - lastSpokenTimeRef.current;

        if (
          distMeters <= 75 &&
          !spokenMilestonesRef.current.has(`${activeStepIdx}-now`) &&
          elapsedMs > 1800
        ) {
          spokenMilestonesRef.current.add(`${activeStepIdx}-now`);
          spokenMilestonesRef.current.add(`${activeStepIdx}-300m`);
          speakInstruction(
            buildTurnByTurnVoicePrompt(activeStep, distMeters, 'now', lang, promptLen),
            'now'
          );
        } else if (
          distMeters > 75 &&
          distMeters <= 300 &&
          !spokenMilestonesRef.current.has(`${activeStepIdx}-300m`) &&
          elapsedMs > 2200
        ) {
          spokenMilestonesRef.current.add(`${activeStepIdx}-300m`);
          speakInstruction(
            buildTurnByTurnVoicePrompt(activeStep, distMeters, '200m', lang, promptLen),
            'turn'
          );
        }
      }
    }
  }, [
    gps,
    navigating,
    route,
    stepIndex,
    hasArrived,
    destination,
    waypoint,
    voiceEnabled,
    settings.turnAlertDistance,
    settings.voiceLanguage,
    settings.voicePromptLength,
    recalculateRouteFromLiveGps,
    speakInstruction,
  ]);

  // Apabila telah sampai di destinasi: setelah 10 saat, keluarkan pop-up kecil hentikan navigasi di bahagian butang "Henti!"
  useEffect(() => {
    if (!navigating || !hasArrived) {
      setArrivalCountdown(null);
      setShowArrivalStopPopup(false);
      return;
    }

    setArrivalCountdown(10);
    setShowArrivalStopPopup(false);

    const countdownInterval = window.setInterval(() => {
      setArrivalCountdown((prev) =>
        prev !== null && prev > 1 ? prev - 1 : prev
      );
    }, 1000);

    const popupTimer = window.setTimeout(() => {
      setArrivalCountdown(0);
      setShowArrivalStopPopup(true);
    }, 10000);

    return () => {
      window.clearInterval(countdownInterval);
      window.clearTimeout(popupTimer);
    };
  }, [navigating, hasArrived]);

  // Segar semula kesesakan trafik "OsmAnd Overlay" setiap 10 minit (600,000 ms) ketika memandu
  // dan keluarkan saranan pop-up ringkas & kecil jika ada "jalan lain" yang lebih pantas
  const triggerOsmandTrafficRefresh = useCallback(
    async (cycleOverride?: number) => {
      if (!navigating || !settings.osmandTrafficOverlay || !isPageVisibleRef.current) return;
      const nextCycle =
        cycleOverride !== undefined
          ? cycleOverride
          : trafficRefreshCycleRef.current + 1;
      trafficRefreshCycleRef.current = nextCycle;
      setTrafficRefreshCycle(nextCycle);

      const effectiveDest =
        latestDestinationRef.current ||
        destination ||
        latestWaypointRef.current ||
        waypoint;
      const currentPos = latestGpsRef.current;

      // Hanya kira laluan alternatif trafik dari kedudukan GPS semasa yang sah (bukan titik mula 10 minit lepas)
      if (currentPos && effectiveDest) {
        const remainingMeters = getDistanceMeters(
          currentPos.lat,
          currentPos.lon,
          effectiveDest.lat,
          effectiveDest.lon
        );
        if (remainingMeters < 1200) {
          return;
        }
        const activeWp =
          (latestDestinationRef.current || destination) &&
          (latestWaypointRef.current || waypoint)
            ? latestWaypointRef.current || waypoint
            : null;
        try {
          const freshRoutes = await calculateRoutes(
            {
              id: 'live-traffic-refresh-origin',
              name: 'Lokasi Pemanduan Semasa',
              shortName: 'Lokasi Semasa',
              lat: currentPos.lat,
              lon: currentPos.lon,
            },
            effectiveDest,
            activeWp,
            settings.avoidTolls,
            settings.vehicleType,
            true,
            nextCycle
          );
          if (freshRoutes.length >= 2) {
            const suggestion = buildOsmandTrafficSuggestion(
              freshRoutes,
              0,
              nextCycle
            );
            if (suggestion && suggestion.route.coordinates.length >= 2) {
              setTrafficSuggestion(suggestion);
              showDerapShadeNotification(
                'Laluan Lebih Pantas Ditemui',
                `Jimat ${suggestion.savedMinutes} minit melalui ${suggestion.route.summaryName || 'laluan alternatif'}.`,
                {
                  tag: 'derap-traffic-suggestion',
                  dedupeKey: `traffic-${suggestion.route.summaryName}-${suggestion.savedMinutes}`,
                  cooldownMs: 120000,
                }
              );
              return;
            }
          }
        } catch {
          // Kekalkan laluan semasa tanpa mengganggu peta visual
        }
      }
    },
    [
      navigating,
      settings.osmandTrafficOverlay,
      settings.avoidTolls,
      settings.vehicleType,
      destination,
      waypoint,
    ]
  );

  useEffect(() => {
    if (!navigating || !settings.osmandTrafficOverlay || hasArrived) {
      return;
    }

    // Semakan awal kesesakan trafik masa sebenar semasa memandu (selepas 8 saat)
    const initialTrafficCheck = window.setTimeout(() => {
      triggerOsmandTrafficRefresh(trafficRefreshCycleRef.current + 1);
    }, 8000);

    // Refresh berkala kesesakan lalu lintas setiap 10 minit (600,000 ms)
    const tenMinInterval = window.setInterval(() => {
      triggerOsmandTrafficRefresh();
    }, 600000);

    return () => {
      window.clearTimeout(initialTrafficCheck);
      window.clearInterval(tenMinInterval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigating, settings.osmandTrafficOverlay, hasArrived]);

  // Simulasi pergerakan sepanjang geometri laluan OSRM dengan kelajuan dinamik & suara Turn-by-Turn
  useEffect(() => {
    if (!navigating || !isSimulating || !route || route.coordinates.length < 2) {
      return;
    }

    let coordIndex = 0;
    const timer = window.setInterval(() => {
      if (coordIndex >= route.coordinates.length) {
        const [endLat, endLon] =
          route.coordinates[route.coordinates.length - 1];
        setGps((prev) => {
          const finalGps: GpsPosition = {
            lat: endLat,
            lon: endLon,
            speedKmh: 0,
            heading: prev?.heading ?? 0,
            accuracy: 10,
            timestamp: Date.now(),
          };
          latestGpsRef.current = finalGps;
          return finalGps;
        });
        setStepIndex(Math.max(0, route.steps.length - 1));
        setDistanceToNextTurn(0);
        setIsSimulating(false);
        setHasArrived(true);
        return;
      }

      const [lat, lon] = route.coordinates[coordIndex];
      const nextCoord =
        route.coordinates[Math.min(coordIndex + 1, route.coordinates.length - 1)];

      const dLon = ((nextCoord[1] - lon) * Math.PI) / 180;
      const lat1 = (lat * Math.PI) / 180;
      const lat2 = (nextCoord[0] * Math.PI) / 180;
      const y = Math.sin(dLon) * Math.cos(lat2);
      const x =
        Math.cos(lat1) * Math.sin(lat2) -
        Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
      const brng = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;

      // Kelajuan simulasi berombak secara realistik antara 52 km/j hingga 96 km/j supaya gelang Speedometer bergerak dinamik
      const simulatedSpeed = Math.round(
        52 + 44 * Math.abs(Math.sin(coordIndex * 0.25))
      );

      const simGps: GpsPosition = {
        lat,
        lon,
        speedKmh: simulatedSpeed,
        heading: brng,
        accuracy: 12,
        timestamp: Date.now(),
      };
      latestGpsRef.current = simGps;
      setGps(simGps);

      coordIndex += 1;
    }, isBatterySaverActive ? 2800 : 1350);

    return () => window.clearInterval(timer);
  }, [navigating, isSimulating, route, isBatterySaverActive]);

  const routeCalcRequestIdRef = useRef<number>(0);

  // Pengiraan Laluan OSRM (Sekurang-kurangnya 2, Maksimum 3 Jalan Pilihan + Sokongan Avoid Toll & Mod Semakan Tanpa Your Location)
  const handleCalculateRoute = useCallback(async () => {
    const reqId = ++routeCalcRequestIdRef.current;

    const fallbackOriginPlace: Place = {
      id: 'review-origin-fallback',
      name: 'Titik Rujukan Semakan Laluan',
      shortName: 'Titik Rujukan',
      lat: latestGpsRef.current?.lat ?? DEFAULT_MALAYSIA_CENTER[0],
      lon: latestGpsRef.current?.lon ?? DEFAULT_MALAYSIA_CENTER[1],
    };

    let effectiveStart: Place | null = start;
    let effectiveDest: Place | null = destination || waypoint;
    let effectiveWaypoint: Place | null =
      destination && waypoint ? waypoint : null;

    if (!effectiveStart && effectiveDest) {
      if (destination && waypoint) {
        effectiveStart = waypoint;
        effectiveDest = destination;
        effectiveWaypoint = null;
      } else {
        effectiveStart = fallbackOriginPlace;
      }
    } else if (
      effectiveStart &&
      !isYourLocationPlace(effectiveStart) &&
      !effectiveDest
    ) {
      effectiveDest = effectiveStart;
      effectiveStart = fallbackOriginPlace;
      effectiveWaypoint = null;
    }

    if (!effectiveStart || !effectiveDest) {
      setAlternativeRoutes([]);
      setSelectedRouteIndex(0);
      setLoadingRoute(false);
      return;
    }

    setLoadingRoute(true);
    setError('');

    // Jika pemandu baru membuka aplikasi dan memilih destinasi dalam masa < 5 saat sementara titik mula ialah "Your location",
    // pastikan kita menggunakan kedudukan GPS sebenar real-time yang paling baharu
    if (isYourLocationPlace(effectiveStart)) {
      if (
        !isHardwareGpsActiveRef.current &&
        typeof navigator !== 'undefined' &&
        navigator.geolocation
      ) {
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (!settled) {
              settled = true;
              resolve();
            }
          };
          const timer = window.setTimeout(finish, 1400);
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              window.clearTimeout(timer);
              applyRealtimeHardwareGps(pos);
              finish();
            },
            () => {
              window.clearTimeout(timer);
              finish();
            },
            {
              enableHighAccuracy: true,
              maximumAge: 0,
              timeout: 1350,
            }
          );
        });
      }

      if (reqId !== routeCalcRequestIdRef.current) return;

      if (isHardwareGpsActiveRef.current && latestGpsRef.current) {
        effectiveStart = {
          ...effectiveStart,
          id: 'live-your-location',
          name: 'Lokasi GPS Saya (Your location)',
          shortName: 'Lokasi GPS Saya',
          subtitle: `${latestGpsRef.current.lat.toFixed(5)}, ${latestGpsRef.current.lon.toFixed(5)}`,
          lat: latestGpsRef.current.lat,
          lon: latestGpsRef.current.lon,
        };
      }
    }

    let primaryAlreadyApplied = false;

    try {
      const routesList = await calculateRoutes(
        effectiveStart,
        effectiveDest,
        effectiveWaypoint,
        settings.avoidTolls,
        settings.vehicleType,
        settings.osmandTrafficOverlay,
        trafficRefreshCycleRef.current,
        undefined,
        {
          deferLongDistanceAlternatives: true,
          onPrimaryRoutesReady: (primaryRoutes) => {
            if (reqId !== routeCalcRequestIdRef.current) return;
            if (primaryRoutes.length > 0) {
              primaryAlreadyApplied = true;
              setAlternativeRoutes(primaryRoutes);
              setSelectedRouteIndex(0);
              setStepIndex(0);
              setLoadingRoute(false);
            }
          },
          onBackgroundAlternativesReady: (fullRoutes) => {
            if (reqId !== routeCalcRequestIdRef.current) return;
            if (fullRoutes.length > 0) {
              setAlternativeRoutes((prev) =>
                fullRoutes.length > prev.length ? fullRoutes : prev
              );
            }
          },
        }
      );
      if (reqId !== routeCalcRequestIdRef.current) return;
      if (!primaryAlreadyApplied) {
        setAlternativeRoutes(routesList);
        setSelectedRouteIndex(0);
        setStepIndex(0);
      }
    } catch (err) {
      if (reqId !== routeCalcRequestIdRef.current) return;
      setAlternativeRoutes([]);
      setSelectedRouteIndex(0);
      setError(
        err instanceof Error
          ? err.message
          : 'Pengiraan laluan gagal. Sila cuba lagi.'
      );
    } finally {
      if (reqId === routeCalcRequestIdRef.current) {
        setLoadingRoute(false);
      }
    }
  }, [
    start,
    waypoint,
    destination,
    settings.avoidTolls,
    settings.vehicleType,
    settings.osmandTrafficOverlay,
    applyRealtimeHardwareGps,
  ]);

  useEffect(() => {
    const hasCustomStartOnly = Boolean(start && !isYourLocationPlace(start));
    if ((destination || waypoint || hasCustomStartOnly) && !navigating) {
      handleCalculateRoute();
    } else if (!destination && !waypoint && !hasCustomStartOnly) {
      setAlternativeRoutes([]);
      setSelectedRouteIndex(0);
    }
  }, [start, waypoint, destination, navigating, handleCalculateRoute]);

  // Klik pada peta:
  // - Semasa navigasi aktif: menggerakkan kedudukan kenderaan langsung (membolehkan ujian memandu / keluar laluan terus pada peta)
  // - Semasa mod biasa: menetapkan titik Mula / Perhentian A / Destinasi
  async function handleMapClickPoint(lat: number, lon: number) {
    if (navigating) {
      const prev = latestGpsRef.current;
      const newHeading = prev
        ? calculateBearing(prev.lat, prev.lon, lat, lon)
        : 0;
      setIsSimulating(false);
      setGps({
        lat,
        lon,
        speedKmh: 62,
        heading: newHeading,
        accuracy: 10,
        timestamp: Date.now(),
      });
      return;
    }

    const targetMode: 'start' | 'waypoint' | 'destination' =
      mapPickMode || (!start ? 'start' : 'destination');

    const tempPlace: Place = {
      name: `Memuatkan alamat (${lat.toFixed(4)}, ${lon.toFixed(4)})...`,
      shortName: `Titik Peta (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
      subtitle: `${lat.toFixed(4)}, ${lon.toFixed(4)}`,
      lat,
      lon,
    };

    if (targetMode === 'start') {
      setStart(tempPlace);
    } else if (targetMode === 'waypoint') {
      setWaypoint(tempPlace);
    } else {
      setDestination(tempPlace);
    }

    setError('');
    const resolvedPlace = await reverseGeocode(lat, lon);
    if (targetMode === 'start') {
      setStart(resolvedPlace);
    } else if (targetMode === 'waypoint') {
      setWaypoint(resolvedPlace);
    } else {
      setDestination(resolvedPlace);
    }
    setPickingFromSearch(false);
  }

  function handleStartNavigation() {
    if (!route) return;

    // Rekodkan destinasi sebenar ini ke dalam Sejarah Perjalanan & tambah +1 jumlah perjalanan sebenar bulan semasa
    // (Jarak perjalanan sebenar dikemas kini secara masa nyata mengikut pergerakan GPS sebenar pemandu)
    const targetDest = destination || waypoint;
    if (targetDest) {
      const nowTime = new Date().toLocaleTimeString('ms-MY', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
      const newHistoryEntry: TripHistoryItem = {
        id: `trip-${Date.now()}`,
        destinationName: targetDest.shortName || targetDest.name,
        destinationSubtitle: targetDest.subtitle || route.summaryName,
        fromName: start?.shortName || start?.name || 'Lokasi GPS Saya',
        lat: targetDest.lat,
        lon: targetDest.lon,
        distanceMeters: 0,
        visitedAt: `Hari ini, ${nowTime}`,
      };
      setTripHistory((prev) => {
        const updated = [newHistoryEntry, ...prev].slice(0, 5);
        try {
          window.localStorage.setItem(
            TRIP_HISTORY_STORAGE_KEY,
            JSON.stringify(updated)
          );
        } catch {
          // Abaikan ralat storan
        }
        return updated;
      });

      // Tambah +1 perjalanan sebenar pada rekod bulan semasa (jarak dikira berdasarkan pergerakan GPS sebenar)
      const { dayKey, monthKey, yearKey, monthLabel } = getCurrentDateKeys();
      handleUpdateUserStats((prev) => {
        const isSameMonth = prev.currentMonthKey === monthKey;
        const isSameYear = prev.currentYearKey === yearKey;
        const nextMonthlyDist = isSameMonth ? prev.monthlyDistanceMeters : 0;
        const nextYearlyDist = isSameYear ? prev.yearlyDistanceMeters : 0;

        const existingMonthIdx = prev.monthlyBreakdown.findIndex(
          (m) => m.monthKey === monthKey
        );
        const nextBreakdown =
          existingMonthIdx >= 0
            ? prev.monthlyBreakdown.map((m, idx) =>
                idx === existingMonthIdx
                  ? {
                      ...m,
                      tripsCount: m.tripsCount + 1,
                    }
                  : m
              )
            : [
                {
                  monthKey,
                  monthLabel,
                  distanceMeters: nextMonthlyDist,
                  tripsCount: 1,
                  usageMinutes: isSameMonth ? prev.monthlyUsageMinutes : 0,
                  incidentReports: isSameMonth ? prev.monthlyIncidentReports : 0,
                },
                ...prev.monthlyBreakdown,
              ].slice(0, 12);

        return {
          ...prev,
          currentDayKey: dayKey,
          currentMonthKey: monthKey,
          currentYearKey: yearKey,
          monthlyDistanceMeters: nextMonthlyDist,
          yearlyDistanceMeters: nextYearlyDist,
          monthlyBreakdown: nextBreakdown,
        };
      });
    }

    // Buka kunci audio & sintesis suara serta-merta apabila butang MULA NAVIGASI ditekan
    unlockNavigationVoice();
    spokenMilestonesRef.current.clear();

    // Minta kebenaran notifikasi sistem telefon pintar sebenar atau hantar terus melalui AndroidNotifier
    const startDestLabel =
      destination?.shortName ||
      destination?.name ||
      waypoint?.shortName ||
      waypoint?.name ||
      route.summaryName ||
      'Destinasi Anda';
    const startMins = Math.max(1, Math.ceil(route.duration / 60));
    const startKm = (route.distance / 1000).toFixed(1);

    if (hasAndroidNotifierBridge()) {
      showDerapShadeNotification(
        'Derap Navigasi Aktif',
        `Menuju ${startDestLabel} • ${startMins} min (${startKm} km)`,
        { tag: 'derap-nav-start' }
      );
      updateLiveDrawerNotification();
    } else if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'default') {
        Notification.requestPermission()
          .then((perm) => {
            if (perm === 'granted') {
              showDerapShadeNotification(
                'Derap Navigasi Aktif',
                `Menuju ${startDestLabel} • ${startMins} min (${startKm} km)`,
                { tag: 'derap-nav-start' }
              );
              updateLiveDrawerNotification();
            }
          })
          .catch(() => {});
      } else if (Notification.permission === 'granted') {
        showDerapShadeNotification(
          'Derap Navigasi Aktif',
          `Menuju ${startDestLabel} • ${startMins} min (${startKm} km)`,
          { tag: 'derap-nav-start' }
        );
        updateLiveDrawerNotification();
      }
    }

    const initialStepIdx =
      route.steps.length > 1 && route.steps[0].maneuverType === 'depart'
        ? 1
        : 0;
    setStepIndex(initialStepIdx);
    pushNavHistory('navigasi');
    setActiveLayer('map');
    setNavigating(true);
    setHasArrived(false);
    setArrivalCountdown(null);
    setIsFollowingGps(true);
    setIsOffRoute(false);
    setOffRouteDistanceMeters(null);
    wrongWayRerouteCountRef.current = 0;
    lastEvalMovementAnchorRef.current = null;

    const firstCoord = gps
      ? { lat: gps.lat, lon: gps.lon }
      : start
      ? { lat: start.lat, lon: start.lon }
      : { lat: route.coordinates[0][0], lon: route.coordinates[0][1] };

    if (!gps) {
      const nextPt =
        route.coordinates[1] || route.coordinates[0] || [firstCoord.lat, firstCoord.lon];
      setGps({
        lat: firstCoord.lat,
        lon: firstCoord.lon,
        speedKmh: 0,
        heading: calculateBearing(
          firstCoord.lat,
          firstCoord.lon,
          nextPt[0],
          nextPt[1]
        ),
        accuracy: 15,
        timestamp: Date.now(),
      });
    }

    const firstTurnStep = route.steps[initialStepIdx] || route.steps[0];
    if (firstTurnStep) {
      const distToFirstTurn = getDistanceMeters(
        firstCoord.lat,
        firstCoord.lon,
        firstTurnStep.location[0],
        firstTurnStep.location[1]
      );
      setDistanceToNextTurn(distToFirstTurn);
      lastSpokenStepRef.current = initialStepIdx;
      if (distToFirstTurn <= 300) {
        spokenMilestonesRef.current.add(
          distToFirstTurn <= 75 ? `${initialStepIdx}-now` : `${initialStepIdx}-300m`
        );
        speakInstruction(
          buildTurnByTurnVoicePrompt(
            firstTurnStep,
            distToFirstTurn,
            distToFirstTurn <= 75 ? 'now' : '200m',
            settings.voiceLanguage,
            settings.voicePromptLength || 'full'
          ),
          distToFirstTurn <= 75 ? 'now' : 'turn'
        );
      }
    }

    setExternalCenterCommand({
      lat: firstCoord.lat,
      lon: firstCoord.lon,
      zoom: 19,
      ts: Date.now(),
    });

    // Pastikan terdapat lapisan sejarah pelayar semasa navigasi aktif supaya butang Back tidak memaksa keluar (force quit)
    try {
      window.history.pushState({ view: 'navigating_active', timestamp: Date.now() }, '');
    } catch {
      // Abaikan
    }
  }

  const handleRecenterToDriver = useCallback(() => {
    setIsFollowingGps(true);
    const currentDriverCoord = latestGpsRef.current
      ? { lat: latestGpsRef.current.lat, lon: latestGpsRef.current.lon }
      : gps
      ? { lat: gps.lat, lon: gps.lon }
      : start
      ? { lat: start.lat, lon: start.lon }
      : route && route.coordinates.length > 0
      ? { lat: route.coordinates[0][0], lon: route.coordinates[0][1] }
      : {
          lat: DEFAULT_MALAYSIA_CENTER[0],
          lon: DEFAULT_MALAYSIA_CENTER[1],
        };

    if (!latestGpsRef.current && !gps) {
      const nextPt =
        route && route.coordinates.length > 1
          ? route.coordinates[1]
          : [currentDriverCoord.lat, currentDriverCoord.lon];
      setGps({
        lat: currentDriverCoord.lat,
        lon: currentDriverCoord.lon,
        speedKmh: 0,
        heading: calculateBearing(
          currentDriverCoord.lat,
          currentDriverCoord.lon,
          nextPt[0],
          nextPt[1]
        ),
        accuracy: 15,
        timestamp: Date.now(),
      });
    }

    setExternalCenterCommand({
      lat: currentDriverCoord.lat,
      lon: currentDriverCoord.lon,
      zoom: navigating ? 19 : 16,
      ts: Date.now(),
    });
  }, [gps, start, route, navigating]);

  function handleStopNavigation() {
    setNavigating(false);
    setIsSimulating(false);
    setIsMapAlternativesOpen(false);
    setIsOffRoute(false);
    setOffRouteDistanceMeters(null);
    wrongWayRerouteCountRef.current = 0;
    lastEvalMovementAnchorRef.current = null;
    setIsSpeakingVoice(false);
    setHasArrived(false);
    setArrivalCountdown(null);
    setShowArrivalStopPopup(false);
    setTrafficSuggestion(null);
    if (searchAlongRouteAbortRef.current) {
      searchAlongRouteAbortRef.current.abort();
      searchAlongRouteAbortRef.current = null;
    }
    previewDetourReqIdRef.current += 1;
    setIsAddStopCategoryBarOpen(false);
    setSearchAlongRouteCategory(null);
    setSearchAlongRouteLoading(false);
    setSearchAlongRoutePois([]);
    setSelectedPreviewStopPoi(null);
    setPreviewDetourCoordinates(null);
    setPreviewDetourStats(null);
    setIsLoadingPreviewDetour(false);
    if (offRouteTimerRef.current) {
      window.clearTimeout(offRouteTimerRef.current);
      offRouteTimerRef.current = null;
    }
    stopTurnByTurnSpeech();
    clearLiveDrawerNotification();
    if (isDeviceLandscape && typeof window !== 'undefined') {
      window.DerapAndroidAutoHost?.onNavigationEnded?.();
    }
  }

  // Jambatan Android Auto (androidx.car.app:app:1.4.0 & androidx.car.app:app-projected:1.4.0)
  // Hanya dilancarkan secara automatik apabila peranti dalam keadaan lanskap; tidak dilancarkan dalam mod potret.
  useEffect(() => {
    if (!isDeviceLandscape) return;
    const unregister = registerAndroidAutoClientBridge({
      onStartNavigation: () => {
        handleStartNavigation();
      },
      onStopNavigation: () => {
        handleStopNavigation();
      },
      onSelectDestination: (place) => {
        setDestination(place);
        setActiveLayer('map');
      },
    });
    return unregister;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDeviceLandscape, route, destination, waypoint]);

  useEffect(() => {
    publishAndroidAutoTelemetry({
      enabled: isDeviceLandscape,
      navigating,
      hasArrived,
      route,
      stepIndex,
      distanceToNextTurn,
      destination,
      waypoint,
      gps,
    });
  }, [
    isDeviceLandscape,
    navigating,
    hasArrived,
    route,
    stepIndex,
    distanceToNextTurn,
    destination,
    waypoint,
    gps,
  ]);

  function handleStopNavigationAndReturnHome() {
    handleStopNavigation();
    setActiveLayer('home');
  }

  // Tindakan keluar/henti yang menunggu pengesahan berganda "Keluar Derap?" semasa sedang navigasi
  const [pendingNavExitAction, setPendingNavExitAction] = useState<
    'stop-to-route' | 'stop-to-home' | 'exit-app' | null
  >(null);

  const requestNavExitConfirmation = useCallback(
    (action: 'stop-to-route' | 'stop-to-home' | 'exit-app') => {
      setPendingNavExitAction(action);
      setShowExitConfirmModal(true);
      try {
        window.history.pushState(
          { view: 'nav_exit_confirm', timestamp: Date.now() },
          ''
        );
      } catch {
        // Abaikan
      }
    },
    []
  );

  // Halang browser/tab daripada force quit / tutup serta-merta semasa pemandu sedang bernavigasi
  useEffect(() => {
    if (!navigating) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [navigating]);

  // Refs untuk sentiasa menyimpan keadaan terkini bagi Navigation Stack & acara popstate
  const activeLayerRef = useRef(activeLayer);
  activeLayerRef.current = activeLayer;

  const isPeralatanOpenRef = useRef(isPeralatanOpen);
  isPeralatanOpenRef.current = isPeralatanOpen;

  const isMapPickerPopoutOpenRef = useRef(isMapPickerPopoutOpen);
  isMapPickerPopoutOpenRef.current = isMapPickerPopoutOpen;

  const isSearchAlongRouteOverlayOpenRef = useRef(
    Boolean(
      isAddStopCategoryBarOpen ||
        searchAlongRoutePois.length > 0 ||
        selectedPreviewStopPoi
    )
  );
  isSearchAlongRouteOverlayOpenRef.current = Boolean(
    isAddStopCategoryBarOpen ||
      searchAlongRoutePois.length > 0 ||
      selectedPreviewStopPoi
  );

  const isMapAlternativesOpenRef = useRef(isMapAlternativesOpen);
  isMapAlternativesOpenRef.current = isMapAlternativesOpen;

  const isMapMenuTabOpenRef = useRef(isMapMenuTabOpen);
  isMapMenuTabOpenRef.current = isMapMenuTabOpen;

  navigatingRef.current = navigating;

  const routeRef = useRef(route);
  routeRef.current = route;

  const destinationRef = useRef(destination);
  destinationRef.current = destination;

  const showExitConfirmModalRef = useRef(showExitConfirmModal);
  showExitConfirmModalRef.current = showExitConfirmModal;

  // Fungsi menyimpan sejarah menu (Navigation Stack) menggunakan History API
  const pushNavHistory = useCallback((viewName: string) => {
    if (typeof window !== 'undefined' && window.history) {
      try {
        window.history.pushState({ view: viewName, timestamp: Date.now() }, '');
      } catch {
        // Abaikan
      }
    }
  }, []);

  // Pengendali langkah kembali ke paparan/menu sebelumnya satu demi satu (LIFO)
  const executeBackAction = useCallback(() => {
    // 1. Jika dialog pengesahan Keluar Derap (Exit App?) sedang terbuka, tutup dialog
    if (showExitConfirmModalRef.current) {
      setShowExitConfirmModal(false);
      return;
    }

    // 2. Tutup sebarang modal, panel, atau sub-menu yang sedang terbuka satu demi satu
    if (isSearchAlongRouteOverlayOpenRef.current) {
      if (searchAlongRouteAbortRef.current) {
        searchAlongRouteAbortRef.current.abort();
        searchAlongRouteAbortRef.current = null;
      }
      previewDetourReqIdRef.current += 1;
      setIsAddStopCategoryBarOpen(false);
      setSearchAlongRouteCategory(null);
      setSearchAlongRouteLoading(false);
      setSearchAlongRoutePois([]);
      setSelectedPreviewStopPoi(null);
      setPreviewDetourCoordinates(null);
      setPreviewDetourStats(null);
      setIsLoadingPreviewDetour(false);
      return;
    }

    if (isMapPickerPopoutOpenRef.current) {
      setIsMapPickerPopoutOpen(false);
      return;
    }

    if (isPeralatanOpenRef.current) {
      setIsPeralatanOpen(false);
      return;
    }

    if (isMapAlternativesOpenRef.current) {
      setIsMapAlternativesOpen(false);
      return;
    }

    if (isMapMenuTabOpenRef.current) {
      setIsMapMenuTabOpen(false);
      return;
    }

    // 3. Jika sedang dalam mod navigasi aktif: ELAKKAN force quit / keluar serta-merta.
    // Wajib keluarkan dialog pengesahan berganda "Keluar Derap?" terlebih dahulu!
    if (navigatingRef.current) {
      setPendingNavExitAction('stop-to-route');
      setShowExitConfirmModal(true);
      try {
        window.history.pushState({ view: 'navigating_active' }, '');
      } catch {
        // Abaikan
      }
      return;
    }

    // 5. Jika berada dalam paparan peta (ringkasan laluan atau peta asas)
    if (activeLayerRef.current === 'map') {
      if (routeRef.current || destinationRef.current) {
        setAlternativeRoutes([]);
        setDestination(null);
        setWaypoint(null);
        setSelectedRouteIndex(0);
      }
      setActiveLayer('home');
      return;
    }

    // 6. SYARAT KELUAR PAPARAN 'Keluar Derap?':
    setPendingNavExitAction('exit-app');
    setShowExitConfirmModal(true);

    try {
      window.history.pushState({ view: 'home_root' }, '');
    } catch {
      // Abaikan
    }
  }, []);

  const handleBackStep = useCallback(() => {
    if (typeof window !== 'undefined' && window.history && window.history.length > 1) {
      window.history.back();
    } else {
      executeBackAction();
    }
  }, [executeBackAction]);

  const handleCancelExitModal = useCallback(() => {
    setShowExitConfirmModal(false);
    setPendingNavExitAction(null);
  }, []);

  const handleConfirmExitApp = useCallback(() => {
    const action = pendingNavExitAction;
    setShowExitConfirmModal(false);
    setPendingNavExitAction(null);

    // Jika sedang memandu / navigasi aktif: keluar dari navigasi secara selamat tanpa force quit aplikasi
    if (
      navigatingRef.current ||
      action === 'stop-to-route' ||
      action === 'stop-to-home'
    ) {
      handleStopNavigation();
      if (action === 'stop-to-home') {
        setActiveLayer('home');
      }
      return;
    }

    setIsAppShutDown(true);
    setShutdownReason(
      'Anda telah keluar dari aplikasi Derap. Terima kasih kerana memandu bersama Derap.'
    );
    try {
      window.close();
    } catch {
      // Abaikan jika disekat pelayar
    }
  }, [pendingNavExitAction]);

  // Pasang pendengar acara 'popstate' untuk butang 'Back' pelayar/sistem Android
  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Sediakan asas History API pada pelancaran awal aplikasi
    try {
      window.history.replaceState({ view: 'home_base' }, '');
      window.history.pushState({ view: 'home_root' }, '');
    } catch {
      // Abaikan
    }

    const handlePopStateEvent = () => {
      executeBackAction();
    };

    window.addEventListener('popstate', handlePopStateEvent);

    return () => {
      window.removeEventListener('popstate', handlePopStateEvent);
    };
  }, [executeBackAction]);

  // Pengendalian gesture swipe left/right khas Android (Edge Swipe to Back)
  useEffect(() => {
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches && e.touches.length === 1) {
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        touchStartTime = Date.now();
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (e.changedTouches && e.changedTouches.length === 1) {
        const touchEndX = e.changedTouches[0].clientX;
        const touchEndY = e.changedTouches[0].clientY;
        const deltaX = touchEndX - touchStartX;
        const deltaY = Math.abs(touchEndY - touchStartY);
        const elapsed = Date.now() - touchStartTime;

        // Semak jika leretan bermula dari sisi tepi skrin kiri atau kanan (Android edge swipe gesture):
        // 1. Sisi kiri dileret ke kanan (swipe right from left edge)
        // 2. Sisi kanan dileret ke kiri (swipe left from right edge)
        const isLeftEdgeSwipeRight =
          touchStartX <= 55 && deltaX > 45 && deltaY < 65 && elapsed < 650;
        const isRightEdgeSwipeLeft =
          touchStartX >= window.innerWidth - 55 &&
          deltaX < -45 &&
          deltaY < 65 &&
          elapsed < 650;

        if (isLeftEdgeSwipeRight || isRightEdgeSwipeLeft) {
          handleBackStep();
        }
      }
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchend', handleTouchEnd);
    };
  }, [handleBackStep]);

  function handleAcceptTrafficSuggestion() {
    if (!trafficSuggestion) return;

    // Pastikan peta "Tindanan Trafik" diaktifkan dan laluan yang dipilih:
    // 1. Merupakan jalan tercepat & terpantas berdasarkan Tindanan Trafik
    // 2. Tanpa melalui jalan sesak bergaris merah (kecuali dalam <= 800 meter hendak tiba di destinasi)
    // 3. Tidak terlalu jauh
    // 4. Mematuhi peraturan lalulintas dan tidak memasuki jalan off-road
    if (!settings.osmandTrafficOverlay || !settings.showTrafficOverlay) {
      handleUpdateSettings({
        osmandTrafficOverlay: true,
        showTrafficOverlay: true,
      });
    }

    const baseCurrentRoute = route || trafficSuggestion.route;
    const chosenRoute = enforceTrafficOverlayRerouteRules(
      trafficSuggestion.route,
      baseCurrentRoute
    );

    const livePos = latestGpsRef.current || gps;
    if (livePos) {
      const updatedStart: Place = {
        id: 'live-your-location',
        name: 'Lokasi GPS Saya (Your location)',
        shortName: 'Lokasi GPS Saya',
        lat: livePos.lat,
        lon: livePos.lon,
      };
      latestStartRef.current = updatedStart;
      setStart(updatedStart);
    }

    setAlternativeRoutes((prev) => {
      const others = prev.filter((_, i) => i !== trafficSuggestion.routeIndex);
      return [chosenRoute, ...others].slice(0, 6);
    });
    setSelectedRouteIndex(0);
    const nextIdx =
      chosenRoute.steps.length > 1 &&
      chosenRoute.steps[0].maneuverType === 'depart'
        ? 1
        : 0;
    setStepIndex(nextIdx);
    setIsFollowingGps(true);
    setTrafficSuggestion(null);

    if (livePos) {
      setExternalCenterCommand({
        lat: livePos.lat,
        lon: livePos.lon,
        zoom: 19,
        ts: Date.now(),
      });
    }

    const firstTurn = chosenRoute.steps[nextIdx] || chosenRoute.steps[0];
    if (firstTurn && firstTurn.distance <= 300) {
      speakInstruction(
        buildTurnByTurnVoicePrompt(
          firstTurn,
          firstTurn.distance,
          'reroute',
          settings.voiceLanguage,
          settings.voicePromptLength || 'full'
        ),
        'reroute'
      );
    }
  }

  async function handleAddStopDuringNavigation(stopPlace: Place) {
    if (offRouteTimerRef.current) {
      window.clearTimeout(offRouteTimerRef.current);
      offRouteTimerRef.current = null;
    }

    // Pastikan destinasi akhir sedia ada dikekalkan, dan lokasi yang dipilih menjadi Hentian (Add Stop)
    const priorDest = latestDestinationRef.current || destination;
    const priorWaypoint = latestWaypointRef.current || waypoint;
    const finalDest = priorDest || priorWaypoint || stopPlace;

    if (!priorDest && priorWaypoint) {
      setDestination(priorWaypoint);
      latestDestinationRef.current = priorWaypoint;
    }

    const isStopSameAsFinalDest =
      Math.abs(finalDest.lat - stopPlace.lat) < 0.0001 &&
      Math.abs(finalDest.lon - stopPlace.lon) < 0.0001;

    const activeStopWaypoint = isStopSameAsFinalDest ? null : stopPlace;
    setWaypoint(stopPlace);
    latestWaypointRef.current = stopPlace;

    // Dapatkan kedudukan semasa pemandu yang paling tepat (GPS langsung / langkah semasa / titik mula)
    const currentStepLoc = route?.steps[stepIndex]?.location;
    const firstRouteCoord = route?.coordinates?.[0];
    const currentPos = latestGpsRef.current
      ? { lat: latestGpsRef.current.lat, lon: latestGpsRef.current.lon }
      : gps
      ? { lat: gps.lat, lon: gps.lon }
      : currentStepLoc
      ? { lat: currentStepLoc[0], lon: currentStepLoc[1] }
      : start
      ? { lat: start.lat, lon: start.lon }
      : firstRouteCoord
      ? { lat: firstRouteCoord[0], lon: firstRouteCoord[1] }
      : null;

    if (!currentPos) return;

    const liveStartPlace: Place = {
      id: `live-gps-add-stop-${Date.now()}`,
      name: 'Lokasi Pemanduan Semasa',
      shortName: 'Lokasi Semasa',
      subtitle: `${currentPos.lat.toFixed(5)}, ${currentPos.lon.toFixed(5)}`,
      lat: currentPos.lat,
      lon: currentPos.lon,
    };

    setHasArrived(false);
    setArrivalCountdown(null);
    setShowArrivalStopPopup(false);
    setTrafficSuggestion(null);
    setIsOffRoute(false);
    setOffRouteDistanceMeters(null);
    isRecalculatingRef.current = true;
    setIsRecalculatingRoute(true);

    try {
      const newRoutes = await calculateRoutes(
        liveStartPlace,
        finalDest,
        activeStopWaypoint,
        settings.avoidTolls,
        settings.vehicleType,
        settings.osmandTrafficOverlay,
        trafficRefreshCycle
      );

      if (newRoutes.length > 0) {
        const primaryNewRoute = newRoutes[0];
        const initialStepIdx =
          primaryNewRoute.steps.length > 1 &&
          primaryNewRoute.steps[0].maneuverType === 'depart' &&
          primaryNewRoute.steps[0].distance <= 35
            ? 1
            : 0;

        spokenMilestonesRef.current.clear();
        setStart(liveStartPlace);
        setAlternativeRoutes(newRoutes);
        setSelectedRouteIndex(0);
        setStepIndex(initialStepIdx);
        setIsFollowingGps(true);
        setIsOffRoute(false);
        setOffRouteDistanceMeters(null);

        // Kemas kini orientasi & posisi GPS pada permulaan laluan baharu supaya kereta & kamera terus menghadap arah ke Add Stop
        const startCoord = primaryNewRoute.coordinates[0] || [
          currentPos.lat,
          currentPos.lon,
        ];
        const nextCoord =
          primaryNewRoute.coordinates[1] ||
          primaryNewRoute.steps[initialStepIdx]?.location ||
          startCoord;
        const newHeading = calculateBearing(
          startCoord[0],
          startCoord[1],
          nextCoord[0],
          nextCoord[1]
        );

        setGps((prev) => ({
          lat: startCoord[0],
          lon: startCoord[1],
          speedKmh: prev?.speedKmh ?? (isSimulating ? 64 : 0),
          heading: newHeading,
          accuracy: prev?.accuracy ?? 12,
          timestamp: Date.now(),
        }));

        setExternalCenterCommand({
          lat: startCoord[0],
          lon: startCoord[1],
          zoom: 19,
          ts: Date.now(),
        });

        const nextTurnStep =
          primaryNewRoute.steps[initialStepIdx] || primaryNewRoute.steps[0];
        if (nextTurnStep) {
          const distMeters = getDistanceMeters(
            startCoord[0],
            startCoord[1],
            nextTurnStep.location[0],
            nextTurnStep.location[1]
          );
          setDistanceToNextTurn(distMeters);
          lastSpokenStepRef.current = initialStepIdx;

          const stopLabel = stopPlace.shortName || stopPlace.name;
          const promptLen = settings.voicePromptLength || 'full';
          const baseVoice = buildTurnByTurnVoicePrompt(
            nextTurnStep,
            distMeters,
            'reroute',
            settings.voiceLanguage,
            promptLen
          );
          const addStopPrefix =
            promptLen === 'short'
              ? settings.voiceLanguage === 'en'
                ? 'Stop added. '
                : 'Hentian ditambah. '
              : settings.voiceLanguage === 'en'
              ? `Recalculating route with a stop at ${stopLabel}. `
              : `Mengira semula laluan untuk singgah di ${stopLabel}. `;

          speakInstruction(`${addStopPrefix}${baseVoice}`, 'reroute');
        }
      }
    } catch {
      // Kekalkan laluan sedia ada jika rangkaian terganggu sementara
    } finally {
      isRecalculatingRef.current = false;
      setIsRecalculatingRoute(false);
    }
  }

  const clearSearchAlongRouteResults = useCallback(
    (recenterToDriving = true) => {
      if (searchAlongRouteAbortRef.current) {
        searchAlongRouteAbortRef.current.abort();
        searchAlongRouteAbortRef.current = null;
      }
      previewDetourReqIdRef.current += 1;
      setIsAddStopCategoryBarOpen(false);
      setSearchAlongRouteCategory(null);
      setSearchAlongRouteLoading(false);
      setSearchAlongRoutePois([]);
      setSelectedPreviewStopPoi(null);
      setPreviewDetourCoordinates(null);
      setPreviewDetourStats(null);
      setIsLoadingPreviewDetour(false);

      if (recenterToDriving) {
        setIsFollowingGps(true);
        const pos = latestGpsRef.current
          ? { lat: latestGpsRef.current.lat, lon: latestGpsRef.current.lon }
          : gps
          ? { lat: gps.lat, lon: gps.lon }
          : start
          ? { lat: start.lat, lon: start.lon }
          : route?.coordinates?.[0]
          ? { lat: route.coordinates[0][0], lon: route.coordinates[0][1] }
          : null;
        if (pos) {
          setExternalCenterCommand({
            lat: pos.lat,
            lon: pos.lon,
            zoom: 19,
            ts: Date.now(),
          });
        }
      }
    },
    [gps, start, route]
  );

  const handleSelectSearchAlongRouteCategory = useCallback(
    async (categoryId: SearchAlongRouteCategoryId) => {
      if (!navigating || !route) return;

      if (searchAlongRouteAbortRef.current) {
        searchAlongRouteAbortRef.current.abort();
      }
      const controller = new AbortController();
      searchAlongRouteAbortRef.current = controller;
      previewDetourReqIdRef.current += 1;

      setSearchAlongRouteCategory(categoryId);
      setSelectedPreviewStopPoi(null);
      setPreviewDetourCoordinates(null);
      setPreviewDetourStats(null);
      setIsLoadingPreviewDetour(false);
      setSearchAlongRouteLoading(true);

      const categoryQueryMap: Record<SearchAlongRouteCategoryId, string> = {
        gas: 'petrol station',
        ev_charging: 'charging station',
        toilet: 'public toilet',
        atm: 'atm bank',
        restaurant: 'restaurant',
        clinic: 'klinik hospital',
        mosque: 'masjid surau',
      };

      const driverLat =
        latestGpsRef.current?.lat ??
        gps?.lat ??
        start?.lat ??
        route.coordinates?.[0]?.[0] ??
        DEFAULT_MALAYSIA_CENTER[0];
      const driverLon =
        latestGpsRef.current?.lon ??
        gps?.lon ??
        start?.lon ??
        route.coordinates?.[0]?.[1] ??
        DEFAULT_MALAYSIA_CENTER[1];

      const anchors: { lat: number; lon: number }[] = [
        { lat: driverLat, lon: driverLon },
      ];
      if (route.distance > 6000 && route.coordinates.length > 8) {
        const aheadIdx = Math.min(
          route.coordinates.length - 1,
          Math.floor(route.coordinates.length * 0.38)
        );
        const aheadPt = route.coordinates[aheadIdx];
        if (
          aheadPt &&
          getDistanceMeters(driverLat, driverLon, aheadPt[0], aheadPt[1]) > 2500
        ) {
          anchors.push({ lat: aheadPt[0], lon: aheadPt[1] });
        }
      }

      try {
        const queryStr = categoryQueryMap[categoryId] || categoryId;
        const batches = await Promise.all(
          anchors.map((a) =>
            searchPoiByCategory(
              categoryId,
              queryStr,
              a.lat,
              a.lon,
              controller.signal
            )
              .then((r) => r.places)
              .catch(() => [] as Place[])
          )
        );
        if (controller.signal.aborted) return;

        const mergedRaw = batches.flat();
        const deduped: Place[] = [];
        for (const p of mergedRaw) {
          if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
          const tooClose = deduped.some(
            (existing) =>
              getDistanceMeters(existing.lat, existing.lon, p.lat, p.lon) < 120
          );
          if (!tooClose) {
            deduped.push(p);
          }
        }

        const routeCoords = route.coordinates || [];
        const scored: SearchAlongRoutePoi[] = deduped.map((place) => {
          const distFromUser = getDistanceMeters(
            driverLat,
            driverLon,
            place.lat,
            place.lon
          );
          const distFromRoute =
            routeCoords.length > 1
              ? getMinDistanceToRouteMeters(place.lat, place.lon, routeCoords)
              : distFromUser;
          const detourKm = (distFromRoute * 2) / 1000;
          const detourMinutes = Math.max(
            1,
            Math.round((detourKm / 38) * 60 + 1)
          );
          const ratingSeed =
            Math.abs(
              Math.round(place.lat * 10000) + Math.round(place.lon * 10000)
            ) % 9;
          const rating = Number((4.1 + ratingSeed / 10).toFixed(1));

          return {
            place,
            category: categoryId,
            rating,
            detourMinutes,
            distanceFromUserMeters: distFromUser,
          };
        });

        const alongCorridor = scored.filter(
          (item) =>
            routeCoords.length <= 1 ||
            getMinDistanceToRouteMeters(
              item.place.lat,
              item.place.lon,
              routeCoords
            ) <= 12_000
        );
        const pool = alongCorridor.length >= 3 ? alongCorridor : scored;

        pool.sort(
          (a, b) =>
            a.detourMinutes * 800 +
            a.distanceFromUserMeters -
            (b.detourMinutes * 800 + b.distanceFromUserMeters)
        );

        const topPois = pool.slice(0, 8);
        setSearchAlongRoutePois(topPois);
        setSearchAlongRouteFitVersion((v) => v + 1);
      } finally {
        if (!controller.signal.aborted) {
          setSearchAlongRouteLoading(false);
        }
      }
    },
    [navigating, route, gps, start]
  );

  const handleSelectPreviewStopPoi = useCallback(
    async (poi: SearchAlongRoutePoi) => {
      if (!route) return;
      const reqId = ++previewDetourReqIdRef.current;

      const driverLat =
        latestGpsRef.current?.lat ??
        gps?.lat ??
        start?.lat ??
        route.coordinates?.[0]?.[0] ??
        DEFAULT_MALAYSIA_CENTER[0];
      const driverLon =
        latestGpsRef.current?.lon ??
        gps?.lon ??
        start?.lon ??
        route.coordinates?.[0]?.[1] ??
        DEFAULT_MALAYSIA_CENTER[1];

      const effectiveDest =
        latestDestinationRef.current ||
        destination ||
        (route.coordinates.length > 1
          ? {
              id: 'preview-dest',
              name: 'Destinasi',
              shortName: 'Destinasi',
              lat: route.coordinates[route.coordinates.length - 1][0],
              lon: route.coordinates[route.coordinates.length - 1][1],
            }
          : poi.place);

      // Pratonton garisan segera sementara laluan penuh OSRM dikira
      const directPreviewCoords: [number, number][] = [
        [driverLat, driverLon],
        [poi.place.lat, poi.place.lon],
        [effectiveDest.lat, effectiveDest.lon],
      ];

      setSelectedPreviewStopPoi(poi);
      setPreviewDetourCoordinates(directPreviewCoords);
      setPreviewDetourStats({
        distanceMeters: poi.distanceFromUserMeters,
        detourMinutes: poi.detourMinutes,
      });
      setIsLoadingPreviewDetour(true);

      const liveStart: Place = {
        id: 'preview-driver-start',
        name: 'Lokasi Semasa',
        shortName: 'Lokasi Semasa',
        lat: driverLat,
        lon: driverLon,
      };

      try {
        const previewRoutes = await calculateRoutes(
          liveStart,
          effectiveDest,
          poi.place,
          settings.avoidTolls,
          settings.vehicleType,
          false,
          0
        );
        if (previewDetourReqIdRef.current !== reqId) return;

        if (previewRoutes.length > 0 && previewRoutes[0].coordinates.length > 1) {
          const previewRoute = previewRoutes[0];
          const remainingDurationSec = route.steps
            .slice(stepIndex)
            .reduce((acc, s) => acc + s.duration, 0);
          const extraSec = previewRoute.duration - remainingDurationSec;
          const computedDetourMinutes =
            extraSec > 30
              ? Math.max(1, Math.round(extraSec / 60))
              : poi.detourMinutes;

          setPreviewDetourCoordinates(previewRoute.coordinates);
          setPreviewDetourStats({
            distanceMeters: getDistanceMeters(
              driverLat,
              driverLon,
              poi.place.lat,
              poi.place.lon
            ),
            detourMinutes: computedDetourMinutes,
          });
          setSearchAlongRouteFitVersion((v) => v + 1);
        }
      } catch {
        // Kekalkan pratonton garis terus jika rangkaian sementara gagal
      } finally {
        if (previewDetourReqIdRef.current === reqId) {
          setIsLoadingPreviewDetour(false);
        }
      }
    },
    [route, gps, start, destination, settings.avoidTolls, settings.vehicleType, stepIndex]
  );

  const handleCancelPreviewStop = useCallback(() => {
    previewDetourReqIdRef.current += 1;
    setSelectedPreviewStopPoi(null);
    setPreviewDetourCoordinates(null);
    setPreviewDetourStats(null);
    setIsLoadingPreviewDetour(false);
    setSearchAlongRouteFitVersion((v) => v + 1);
  }, []);

  const handleConfirmPreviewAddStop = useCallback(async () => {
    const targetPoi = selectedPreviewStopPoi;
    if (!targetPoi) return;
    clearSearchAlongRouteResults(false);
    await handleAddStopDuringNavigation(targetPoi.place);
  }, [selectedPreviewStopPoi, clearSearchAlongRouteResults]);

  const isSearchAlongRouteActive = Boolean(
    navigating &&
      (searchAlongRouteCategory !== null ||
        searchAlongRoutePois.length > 0 ||
        selectedPreviewStopPoi !== null)
  );

  const activeCoordLabel = gps
    ? `GPS (${gps.lat.toFixed(4)}, ${gps.lon.toFixed(4)})`
    : start
    ? start.shortName || start.name
    : 'Melaka / Kuala Lumpur, Malaysia';

  const currentTargetLabel =
    destination?.shortName ||
    waypoint?.shortName ||
    'Ke Mana? (Cari Destinasi)';

  const isNightMode =
    settings.themeMode === 'night' ||
    (settings.themeMode === 'auto' && (currentHour >= 19 || currentHour < 7));

  if (isInitialLaunchBlackScreen && isOfflineNoInternet && !activeOfflineMapName) {
    return (
      <main
        role="alert"
        aria-live="assertive"
        className="fixed inset-0 z-[10000] flex flex-col items-center justify-center bg-black text-white p-6 select-none font-arial"
      >
        <div className="max-w-md w-full text-center space-y-5">
          <p className="text-xl font-extrabold text-amber-400">
            Hidupkan internet
          </p>
          <p className="text-lg sm:text-xl font-extrabold leading-relaxed text-white tracking-wide">
            Tiada data internet atau wifi. Hidupkan salah satu daripadanya
          </p>
          <button
            type="button"
            onClick={handleInternetModalOkay}
            className="inline-flex min-h-[46px] min-w-[140px] items-center justify-center rounded-xl bg-blue-600 hover:bg-blue-500 active:bg-blue-700 px-6 py-2.5 text-[16px] font-extrabold text-white shadow-lg transition-all cursor-pointer"
          >
            Okay
          </button>
        </div>
      </main>
    );
  }

  if (isAppShutDown) {
    return (
      <main className="fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-black text-white p-6 select-none font-arial">
        <div className="max-w-sm w-full rounded-2xl border border-slate-800 bg-slate-950 p-6 text-center shadow-2xl space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-600/20 border border-red-500/40 text-red-400 font-black text-xl">
            ✕
          </div>
          <h1 className="text-lg font-extrabold text-white">
            Aplikasi Ditutup
          </h1>
          <p className="text-sm font-medium text-slate-400">
            {shutdownReason ||
              'Derap telah ditutup kerana akses GPS ditolak. Sila hidupkan GPS peranti anda dan muat semula aplikasi untuk memandu.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setIsAppShutDown(false);
              window.location.reload();
            }}
            className="mt-3 w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm cursor-pointer shadow-md transition-all"
          >
            Buka Semula Derap
          </button>
        </div>
      </main>
    );
  }

  return (
    <main
      data-derap-theme={isNightMode ? 'night' : 'day'}
      className={`relative w-screen h-dvh overflow-hidden select-none transition-colors duration-300 ${
        isNightMode ? 'bg-slate-950' : 'bg-white'
      } ${navigating && !isNightMode ? 'brightness-105' : ''}`}
    >
      {/* LAYER PETA INTERAKTIF OPENSTREETMAP (Penuh skrin di belakang kad terapung moden) */}
      <div className="fixed inset-0 w-screen h-dvh z-10 overflow-hidden">
        <MapView
          isNightMode={isNightMode}
          start={start}
          waypoint={waypoint}
          destination={destination}
          route={route}
          alternativeRoutes={alternativeRoutes}
          selectedRouteIndex={selectedRouteIndex}
          onSelectAlternativeRoute={(idx) => {
            setSelectedRouteIndex(idx);
            setStepIndex(0);
          }}
          gps={gps}
          navigating={navigating}
          navMapViewMode={navMapViewMode}
          stepIndex={stepIndex}
          isFollowingGps={isFollowingGps}
          onUserDragMap={() => setIsFollowingGps(false)}
          onRecenterMap={handleRecenterToDriver}
          onMapClickPoint={handleMapClickPoint}
          enableHomePinPointTap={
            activeLayer === 'home' && !isHomeBottomSheetOpen && !navigating
          }
          onStrictPinPointTap={() => {
            setDestination(null);
            setAlternativeRoutes([]);
            setSelectedRouteIndex(0);
            setMapPickMode('destination');
            setPickingFromSearch(true);
            pushNavHistory('pilih_atas_peta');
            setActiveLayer('map');
          }}
          mapPickMode={activeLayer === 'map' ? mapPickMode : null}
          reports={emptyReports}
          settings={settings}
          externalCenterCommand={externalCenterCommand}
          zoomDeltaCommand={zoomDeltaCommand}
          batterySaverActive={isBatterySaverActive}
          routeWeatherWarnings={routeWeatherWarnings}
          isAutoLandscape={isAutoLandscape}
          searchAlongRoutePois={searchAlongRoutePois}
          isSearchAlongRouteActive={isSearchAlongRouteActive}
          searchAlongRouteFitVersion={searchAlongRouteFitVersion}
          selectedPreviewStopPoi={selectedPreviewStopPoi}
          previewDetourCoordinates={previewDetourCoordinates}
          onSelectSearchAlongRoutePoi={handleSelectPreviewStopPoi}
          mapPois={displayedMapPois}
          onSelectMapPoi={(place) => {
            if (navigating) {
              handleAddStopDuringNavigation(place);
            } else {
              handleUpdateSettings({ avoidTolls: false });
              setDestination(place);
              setPickingFromSearch(false);
              pushNavHistory('ringkasan_laluan');
              setActiveLayer('map');
              setExternalCenterCommand({
                lat: place.lat,
                lon: place.lon,
                zoom: 14,
                ts: Date.now(),
              });
            }
          }}
          isOfflineModeActive={Boolean(isOfflineNoInternet && activeOfflineMapName)}
        />
      </div>

      {/* LAYER 1: MENU UTAMA DERAP + BOTTOM SHEET CARIAN "KE MANA?" (TERUS ATAS PETA) */}
      {activeLayer === 'home' && (
        <DerapHomeMenu
          onClickLihatPeta={() => {
            pushNavHistory('peta_asas');
            setPickingFromSearch(false);
            setActiveLayer('map');
          }}
          onPickDestinationOnMap={() => {
            setMapPickMode('destination');
            setPickingFromSearch(true);
            pushNavHistory('pilih_atas_peta');
            setActiveLayer('map');
          }}
          onOpenPeralatan={() => {
            pushNavHistory('peralatan');
            setIsPeralatanOpen(true);
          }}
          onOpenMapPicker={() => {
            pushNavHistory('peta_pilihan');
            setIsMapPickerPopoutOpen(true);
          }}
          onSelectQuickDestination={(place) => {
            handleUpdateSettings({ avoidTolls: false });
            setDestination(place);
            setPickingFromSearch(false);
            pushNavHistory('ringkasan_laluan');
            setActiveLayer('map');
            setExternalCenterCommand({
              lat: place.lat,
              lon: place.lon,
              zoom: 14,
              ts: Date.now(),
            });
          }}
          onSelectWaypoint={(place) => {
            handleUpdateSettings({ avoidTolls: false });
            setWaypoint(place);
            if (place) {
              setExternalCenterCommand({
                lat: place.lat,
                lon: place.lon,
                zoom: 14,
                ts: Date.now(),
              });
            }
          }}
          onSelectStartPlace={(place) => {
            setStart(place);
            setExternalCenterCommand({
              lat: place.lat,
              lon: place.lon,
              zoom: 14,
              ts: Date.now(),
            });
          }}
          onResetStartToGps={() => {
            const gpsLat = gps?.lat ?? DEFAULT_MALAYSIA_CENTER[0];
            const gpsLon = gps?.lon ?? DEFAULT_MALAYSIA_CENTER[1];
            setStart({
              id: 'gps-live-start',
              name: 'Lokasi GPS Saya',
              shortName: 'Lokasi GPS Saya',
              subtitle: gps
                ? `${gps.lat.toFixed(5)}, ${gps.lon.toFixed(5)}`
                : 'GPS Semasa',
              lat: gpsLat,
              lon: gpsLon,
            });
            setExternalCenterCommand({
              lat: gpsLat,
              lon: gpsLon,
              zoom: 16,
              ts: Date.now(),
            });
          }}
          onResetRoute={() => {
            setWaypoint(null);
            setDestination(null);
            setAlternativeRoutes([]);
            setSelectedRouteIndex(0);
            setIsMapAlternativesOpen(false);
            setPickingFromSearch(false);
            setMapPickMode(null);
            setUserMapPois([]);
            const gpsLat = gps?.lat ?? DEFAULT_MALAYSIA_CENTER[0];
            const gpsLon = gps?.lon ?? DEFAULT_MALAYSIA_CENTER[1];
            setStart({
              id: 'gps-live-start',
              name: 'Lokasi GPS Saya',
              shortName: 'Lokasi GPS Saya',
              subtitle: gps
                ? `${gps.lat.toFixed(5)}, ${gps.lon.toFixed(5)}`
                : 'GPS Semasa',
              lat: gpsLat,
              lon: gpsLon,
            });
          }}
          onSheetOpenChange={setIsHomeBottomSheetOpen}
          onSwapStartAndDestination={() => {
            if (!destination) return;
            const prevStart = start;
            const prevDest = destination;
            setStart(prevDest);
            if (prevStart) {
              setDestination(prevStart);
            }
          }}
          activeStart={start}
          activeDestination={destination}
          activeWaypoint={waypoint}
          onPoiPinsChange={(pins) => {
            setUserMapPois(pins);
          }}
          autoFocusSearchNonce={autoFocusHomeSearchNonce}
          gps={gps}
          voiceEnabled={voiceEnabled}
          onToggleVoice={() => setVoiceEnabled((v) => !v)}
          onTestVoice={() => {
            const activePack =
              VOICE_PACKS.find(
                (p) =>
                  p.language === settings.voiceLanguage &&
                  p.gender === settings.voiceGender
              ) || VOICE_PACKS[0];
            speakTurnByTurn(
              getVoicePackSampleText(
                activePack,
                settings.voicePromptLength || 'full'
              ),
              {
                lang: settings.voiceLanguage,
                gender: settings.voiceGender,
                chimeType: 'turn',
              }
            );
          }}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          isAutoLandscape={isAutoLandscape}
        />
      )}

      {/* LAYER 2: PAPARAN PETA & PRATONTON LALUAN */}
      {activeLayer === 'map' && !navigating && (
        <>
          <header className="derap-theme-surface fixed top-3 left-3 right-3 z-30 flex items-start justify-between gap-2 pointer-events-none">
            {route ? (
              /* PIL TERAPUNG ATAS SEMASA PRATONTON LALUAN: "Jalan Lain" & "Ikut Tol / Bebas Tol" */
              <div
                className={`flex pointer-events-auto gap-2 ${
                  isAutoLandscape
                    ? 'flex-row items-center'
                    : 'flex-col items-start'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setIsMapAlternativesOpen((prev) => !prev)}
                  aria-expanded={isMapAlternativesOpen}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 py-2 text-sm font-extrabold shadow-[0_8px_22px_rgba(15,23,42,0.35)] border active:scale-95 transition-all cursor-pointer ${
                    isMapAlternativesOpen
                      ? 'bg-[#00a6fb] text-white border-sky-300'
                      : 'bg-[#111a27]/95 backdrop-blur-md text-[#38bdf8] border-white/10 hover:bg-[#1a2638]'
                  }`}
                >
                  <GitFork size={16} className="shrink-0" />
                  <span>Jalan Lain</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleUpdateSettings({ avoidTolls: !settings.avoidTolls })
                  }
                  aria-pressed={settings.avoidTolls}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 py-2 text-sm font-extrabold shadow-[0_8px_22px_rgba(15,23,42,0.2)] border active:scale-95 transition-all cursor-pointer ${
                    settings.avoidTolls
                      ? 'bg-[#111a27]/95 text-white border-sky-400/60'
                      : 'derap-invert-white-to-black bg-white/98 text-[#0077b6] border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <span>{settings.avoidTolls ? 'Bebas Tol' : 'Ikut Tol'}</span>
                  <ChevronDown size={15} className="shrink-0" />
                </button>
              </div>
            ) : (
              /* PIL JENAMA DERAP + MENU + CARI LOKASI SEMASA LIHAT PETA BEBAS */
              <div className="flex items-center gap-2 pointer-events-auto">
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setIsMapMenuTabOpen((prev) => {
                        const next = !prev;
                        if (next) pushNavHistory('tab_menu');
                        return next;
                      })
                    }
                    aria-expanded={isMapMenuTabOpen}
                    className="flex min-h-[44px] items-center gap-2 rounded-full bg-[#111a27]/95 backdrop-blur-md text-white pl-2 pr-3.5 py-1.5 text-sm font-extrabold shadow-[0_8px_22px_rgba(15,23,42,0.38)] border border-white/10 hover:bg-[#1a2638] active:scale-95 transition-all cursor-pointer"
                  >
                    <span className="derap-theme-preserve w-8 h-8 rounded-xl bg-white p-0.5 flex items-center justify-center overflow-hidden shrink-0">
                      <img
                        src="/assets/aistudio/IMG_20261123_114630_42aedfce.png"
                        alt="Logo Derap"
                        className="w-full h-full object-contain"
                      />
                    </span>
                    <span>Derap</span>
                    <ChevronDown
                      size={15}
                      className={`transition-transform duration-150 ${
                        isMapMenuTabOpen ? 'rotate-180 text-[#38bdf8]' : 'text-slate-300'
                      }`}
                    />
                  </button>

                  {isMapMenuTabOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-30"
                        onClick={() => setIsMapMenuTabOpen(false)}
                        aria-hidden="true"
                      />
                      <div
                        role="menu"
                        aria-label="Pilihan Menu Peta"
                        className="absolute left-0 top-full mt-2 w-56 rounded-2xl bg-[#111a27]/98 backdrop-blur-md text-white shadow-2xl border border-white/10 p-1.5 z-40 space-y-1 animate-in fade-in zoom-in-95 duration-150"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setIsMapMenuTabOpen(false);
                            setPickingFromSearch(false);
                            setActiveLayer('home');
                            setAutoFocusHomeSearchNonce((n) => n + 1);
                          }}
                          className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#00a6fb]/20 hover:bg-[#00a6fb] text-white text-sm font-extrabold transition-colors cursor-pointer text-left"
                        >
                          <Search size={16} className="text-[#38bdf8] shrink-0" />
                          <span>Ke mana?</span>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setWaypoint(null);
                            setDestination(null);
                            setAlternativeRoutes([]);
                            setSelectedRouteIndex(0);
                            setIsMapAlternativesOpen(false);
                            setIsMapMenuTabOpen(false);
                          }}
                          className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl hover:bg-red-600/90 text-red-300 hover:text-white text-sm font-extrabold transition-colors cursor-pointer text-left"
                        >
                          <Trash2 size={16} className="shrink-0" />
                          <span>Set Semula Jalan</span>
                        </button>

                        <div className="border-t border-white/10 pt-1">
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setIsMapMenuTabOpen(false);
                              handleBackStep();
                            }}
                            className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl hover:bg-white/10 text-slate-300 hover:text-white text-sm font-bold transition-colors cursor-pointer text-left"
                          >
                            <Home size={15} className="shrink-0" />
                            <span>Menu Utama</span>
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setIsMapMenuTabOpen(false);
                    setPickingFromSearch(false);
                    setActiveLayer('home');
                    setAutoFocusHomeSearchNonce((n) => n + 1);
                  }}
                  title="Cari Lokasi"
                  aria-label="Cari Lokasi"
                  className="derap-invert-white-to-black flex h-[44px] px-4 shrink-0 items-center justify-center gap-2 rounded-full bg-white/98 backdrop-blur-md text-slate-900 shadow-lg border border-slate-200 hover:bg-slate-50 active:scale-95 transition-all cursor-pointer font-extrabold text-sm"
                >
                  <Search size={17} className="text-[#00a6fb] shrink-0" />
                  <span>Ke mana?</span>
                </button>
              </div>
            )}

            {/* Kanan Atas: Butang Batal (jika pilih di peta) + Butang Bulat Lapisan Peta */}
            <div className="flex items-center gap-2 pointer-events-auto shrink-0">
              {pickingFromSearch && (
                <button
                  type="button"
                  onClick={() => {
                    setPickingFromSearch(false);
                    setActiveLayer('home');
                  }}
                  className="flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#00a6fb] text-white px-4 py-2 text-sm font-extrabold shadow-lg hover:bg-sky-500 active:scale-95 transition-all shrink-0 cursor-pointer"
                >
                  <Check size={16} />
                  <span>Kembali</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  pushNavHistory('peta_pilihan');
                  setIsMapPickerPopoutOpen(true);
                }}
                title="Pilih Peta"
                aria-label="Pilih Peta"
                className="flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full bg-[#111a27]/95 backdrop-blur-md text-[#38bdf8] shadow-[0_8px_22px_rgba(15,23,42,0.42)] border border-white/10 hover:bg-[#1a2638] active:scale-95 transition-all shrink-0 cursor-pointer"
              >
                <MapIcon size={20} strokeWidth={2.2} />
              </button>
            </div>
          </header>

          {/* Panduan Sentuh Peta apabila pengguna menekan butang "Peta" dalam bottom sheet */}
          {pickingFromSearch && !route && (
            <div className="fixed top-[68px] left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-full bg-[#0f1722]/95 text-white text-xs sm:text-sm font-bold shadow-xl border border-[#00a6fb]/50 pointer-events-none">
              Sentuh mana-mana titik di atas peta untuk pilih destinasi
            </div>
          )}

          {route ? (
            <RouteSummary
              route={route}
              alternativeRoutes={alternativeRoutes}
              selectedRouteIndex={selectedRouteIndex}
              onSelectRoute={(idx) => {
                setSelectedRouteIndex(idx);
                setStepIndex(0);
              }}
              avoidTolls={settings.avoidTolls}
              onToggleAvoidTolls={() =>
                handleUpdateSettings({ avoidTolls: !settings.avoidTolls })
              }
              osmandTrafficOverlay={settings.osmandTrafficOverlay}
              onStartNavigation={handleStartNavigation}
              onBack={() => {
                setIsMapAlternativesOpen(false);
                setWaypoint(null);
                setDestination(null);
                setAlternativeRoutes([]);
                setSelectedRouteIndex(0);
                setActiveLayer('home');
              }}
              loadingRoute={loadingRoute}
              showAlternatives={isMapAlternativesOpen}
              onCloseAlternatives={() => setIsMapAlternativesOpen(false)}
              vehicleType={settings.vehicleType}
              onSelectVehicleType={(nextMode) => {
                const nextIcon =
                  nextMode === 'sedan'
                    ? 'car'
                    : nextMode === 'bus'
                    ? 'bus'
                    : nextMode === 'motorcycle'
                    ? 'motorcycle'
                    : nextMode === 'walk'
                    ? 'walk'
                    : 'bicycle';
                handleUpdateSettings({
                  vehicleType: nextMode,
                  vehicleIcon: nextIcon,
                });
              }}
              isReviewMode={!isYourLocationPlace(start)}
              onFinishReview={() => {
                setIsMapAlternativesOpen(false);
                setPickingFromSearch(false);
                setActiveLayer('home');
              }}
              isAutoLandscape={isAutoLandscape}
              gps={gps}
            />
          ) : loadingRoute ? (
            <section
              aria-label="Mengira Laluan Perjalanan"
              className={
                isAutoLandscape
                  ? 'fixed bottom-3 left-3 w-[calc(33.333vw-18px)] min-w-[290px] max-w-[365px] z-30 rounded-[26px] bg-white/98 backdrop-blur-md shadow-2xl border border-slate-200 p-4 space-y-3'
                  : 'fixed bottom-3 left-3 right-3 md:left-4 md:right-auto md:bottom-4 z-30 md:w-[440px] rounded-[26px] bg-white/98 backdrop-blur-md shadow-2xl border border-slate-200 p-4 space-y-3'
              }
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-sky-50 text-[#00a6fb] flex items-center justify-center shrink-0">
                  <Search size={20} className="animate-pulse" />
                </div>
                <div className="min-w-0">
                  <p className="text-base font-extrabold text-slate-900">
                    Menyediakan Laluan Terbaik...
                  </p>
                  <p className="text-xs text-slate-500 truncate">
                    Mengira jarak perjalanan &amp; status trafik masa sebenar
                  </p>
                </div>
              </div>
              {!isYourLocationPlace(start) && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMapAlternativesOpen(false);
                    setPickingFromSearch(false);
                    setActiveLayer('home');
                  }}
                  className="w-full min-h-[44px] rounded-full bg-[#00a6fb] hover:bg-sky-500 text-white font-extrabold text-sm tracking-wide flex items-center justify-center gap-2 shadow-md active:scale-[0.99] transition-all cursor-pointer"
                >
                  <Check size={17} className="stroke-[2.8]" />
                  <span>Tamat Semakan</span>
                </button>
              )}
            </section>
          ) : null}
        </>
      )}

      {/* MOD NAVIGASI AKTIF (Turn-by-Turn HUD, Auto-Recalculate 2s & Cockpit) */}
      {activeLayer === 'map' && navigating && route && (
        <NavigationPanel
          isAutoLandscape={isAutoLandscape}
          route={route}
          alternativeRoutes={alternativeRoutes}
          selectedRouteIndex={selectedRouteIndex}
          onSelectAlternativeRoute={(idx) => {
            setSelectedRouteIndex(idx);
            setStepIndex(0);
          }}
          destinationName={
            destination?.shortName ||
            destination?.name ||
            waypoint?.shortName ||
            waypoint?.name
          }
          onOpenAddStop={() => setIsAddStopCategoryBarOpen(true)}
          stepIndex={stepIndex}
          distanceToNextTurn={distanceToNextTurn}
          onChangeStep={(nextIdx) => {
            unlockNavigationVoice();
            const clamped = Math.max(
              0,
              Math.min(route.steps.length - 1, nextIdx)
            );
            setStepIndex(clamped);
            lastSpokenStepRef.current = clamped;
            spokenMilestonesRef.current.clear();
            const targetStep = route.steps[clamped];
            if (targetStep) {
              if (
                clamped === route.steps.length - 1 ||
                targetStep.maneuverType === 'arrive'
              ) {
                setDistanceToNextTurn(0);
                setHasArrived(true);
              } else {
                setHasArrived(false);
                setShowArrivalStopPopup(false);
                setDistanceToNextTurn(targetStep.distance);
              }
              setIsFollowingGps(false);
              speakInstruction(
                buildTurnByTurnVoicePrompt(
                  targetStep,
                  targetStep.distance,
                  'step',
                  settings.voiceLanguage,
                  settings.voicePromptLength || 'full'
                ),
                'turn'
              );
              setExternalCenterCommand({
                lat: targetStep.location[0],
                lon: targetStep.location[1],
                zoom: 17,
                ts: Date.now(),
              });
            }
          }}
          onStopNavigation={() => requestNavExitConfirmation('stop-to-route')}
          onStopNavigationToMenu={() => requestNavExitConfirmation('stop-to-home')}
          onLocateMe={handleRecenterToDriver}
          onManualRecalculate={() => {
            const currentPos = gps || start;
            if (currentPos) {
              recalculateRouteFromLiveGps(currentPos.lat, currentPos.lon);
            }
          }}
          isOffRoute={isOffRoute}
          isRecalculatingRoute={isRecalculatingRoute}
          offRouteDistanceMeters={offRouteDistanceMeters}
          offRouteReasonLabel={offRouteReasonLabel}
          rerouteIntervalSeconds={rerouteIntervalSeconds}
          gps={gps}
          voiceEnabled={voiceEnabled}
          onToggleVoice={() => {
            unlockNavigationVoice();
            const nextState = !voiceEnabled;
            setVoiceEnabled(nextState);
            if (!nextState) {
              stopTurnByTurnSpeech();
              setIsSpeakingVoice(false);
            } else {
              const currentStep = route.steps[stepIndex] || route.steps[0];
              if (currentStep) {
                const dist =
                  distanceToNextTurn !== null
                    ? distanceToNextTurn
                    : currentStep.distance;
                speakTurnByTurn(
                  buildTurnByTurnVoicePrompt(
                    currentStep,
                    dist,
                    'step',
                    settings.voiceLanguage,
                    settings.voicePromptLength || 'full'
                  ),
                  {
                    lang: settings.voiceLanguage,
                    gender: settings.voiceGender,
                    chimeType: 'turn',
                    onStart: () => setIsSpeakingVoice(true),
                    onEnd: () => setIsSpeakingVoice(false),
                  }
                );
              }
            }
          }}
          onSpeakCurrentStep={() => {
            unlockNavigationVoice();
            const currentStep = route.steps[stepIndex] || route.steps[0];
            if (currentStep) {
              const dist =
                distanceToNextTurn !== null
                  ? distanceToNextTurn
                  : currentStep.distance;
              speakTurnByTurn(
                buildTurnByTurnVoicePrompt(
                  currentStep,
                  dist,
                  'step',
                  settings.voiceLanguage,
                  settings.voicePromptLength || 'full'
                ),
                {
                  lang: settings.voiceLanguage,
                  gender: settings.voiceGender,
                  chimeType: 'turn',
                  onStart: () => setIsSpeakingVoice(true),
                  onEnd: () => setIsSpeakingVoice(false),
                }
              );
            }
          }}
          isSpeakingVoice={isSpeakingVoice}
          isSimulating={isSimulating}
          onToggleSimulation={() => {
            unlockNavigationVoice();
            setIsFollowingGps(true);
            setIsSimulating((s) => !s);
          }}
          isNightMode={isNightMode}
          onToggleNightMode={() =>
            handleUpdateSettings({
              themeMode: isNightMode ? 'day' : 'night',
            })
          }
          isAlwaysOnActive={isAlwaysOnActive}
          navMapViewMode={navMapViewMode}
          onChangeNavMapViewMode={setNavMapViewMode}
          arrivalCountdown={arrivalCountdown}
          showArrivalStopPopup={showArrivalStopPopup}
          osmandTrafficOverlay={settings.osmandTrafficOverlay}
          trafficSuggestion={trafficSuggestion}
          onAcceptTrafficSuggestion={handleAcceptTrafficSuggestion}
          onIgnoreTrafficSuggestion={() => setTrafficSuggestion(null)}
          onRefreshOsmandTrafficNow={() => triggerOsmandTrafficRefresh()}
          onAddStopDuringNavigation={handleAddStopDuringNavigation}
          activeWaypoint={waypoint}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          batterySaverActive={isBatterySaverActive}
          routeWeatherWarnings={routeWeatherWarnings}
          onFocusWeatherWarning={(lat, lon) => {
            setIsFollowingGps(false);
            setExternalCenterCommand({
              lat,
              lon,
              zoom: 16,
              ts: Date.now(),
            });
          }}
          onDismissWeatherWarnings={() => setRouteWeatherWarnings([])}
          onMinimizeToMiniWindow={() => setIsAppBackgrounded(true)}
          avoidTolls={settings.avoidTolls}
          onToggleAvoidTolls={() => {
            const nextAvoid = !settings.avoidTolls;
            handleUpdateSettings({ avoidTolls: nextAvoid });
            const currentPos = gps || start;
            if (currentPos) {
              window.setTimeout(() => {
                recalculateRouteFromLiveGps(currentPos.lat, currentPos.lon);
              }, 80);
            }
          }}
          onOpenMapPicker={() => {
            setIsAppBackgrounded(false);
            if (typeof document !== 'undefined' && document.pictureInPictureElement) {
              document.exitPictureInPicture().catch(() => {});
            }
            pushNavHistory('peta_pilihan');
            setIsMapPickerPopoutOpen(true);
          }}
        />
      )}

      {/* BAR PILIHAN KATEGORI 'SEARCH ALONG ROUTE / ADD STOP' (HANYA SEMASA MOD NAVIGASI AKTIF) */}
      {activeLayer === 'map' &&
        navigating &&
        route &&
        isAddStopCategoryBarOpen && (
          <div
            aria-label="Pilih Kategori Hentian Sepanjang Laluan"
            data-allow-horizontal-scroll="true"
            onPointerDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
            onTouchEnd={(e) => e.stopPropagation()}
            className={`font-arial fixed z-40 transition-all ${
              isAutoLandscape
                ? 'top-3 left-[calc(33.333vw+12px)] right-3'
                : 'top-[104px] sm:top-[114px] left-3 right-3 md:left-1/2 md:-translate-x-1/2 md:w-[680px]'
            }`}
          >
            <div className="rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200 shadow-2xl p-2.5 space-y-2 text-slate-950 overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[14px] sm:text-[16px] font-extrabold text-slate-950 truncate">
                    Tambah Hentian Sepanjang Laluan
                  </span>
                  {searchAlongRouteLoading && (
                    <Loader2
                      size={16}
                      className="animate-spin text-emerald-700 shrink-0"
                    />
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setIsAddStopCategoryBarOpen(false)}
                  aria-label="Tutup Kategori Add Stop"
                  className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <X size={15} />
                </button>
              </div>

              <div
                data-allow-horizontal-scroll="true"
                onTouchStart={(e) => e.stopPropagation()}
                onTouchMove={(e) => e.stopPropagation()}
                onTouchEnd={(e) => e.stopPropagation()}
                onWheel={(e) => {
                  e.stopPropagation();
                  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                    e.currentTarget.scrollLeft += e.deltaY;
                  }
                }}
                className="w-full min-w-0 flex flex-nowrap items-stretch gap-2 overflow-x-auto overflow-y-hidden touch-pan-x overscroll-x-contain [-webkit-overflow-scrolling:touch] snap-x snap-proximity pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {[
                  {
                    id: 'gas' as SearchAlongRouteCategoryId,
                    label: 'Petrol',
                    icon: Fuel,
                    badgeClass: 'bg-amber-500 text-slate-950',
                  },
                  {
                    id: 'ev_charging' as SearchAlongRouteCategoryId,
                    label: 'EV',
                    icon: Zap,
                    badgeClass: 'bg-emerald-500 text-slate-950',
                  },
                  {
                    id: 'toilet' as SearchAlongRouteCategoryId,
                    label: 'Tandas',
                    icon: Bath,
                    badgeClass: 'bg-sky-500 text-slate-950',
                  },
                  {
                    id: 'atm' as SearchAlongRouteCategoryId,
                    label: 'ATM',
                    icon: Landmark,
                    badgeClass: 'bg-indigo-600 text-white',
                  },
                  {
                    id: 'restaurant' as SearchAlongRouteCategoryId,
                    label: 'Restoran',
                    icon: Utensils,
                    badgeClass: 'bg-rose-600 text-white',
                  },
                  {
                    id: 'clinic' as SearchAlongRouteCategoryId,
                    label: 'Klinik',
                    icon: HeartPulse,
                    badgeClass: 'bg-red-600 text-white',
                  },
                  {
                    id: 'mosque' as SearchAlongRouteCategoryId,
                    label: 'Masjid',
                    icon: Building2,
                    badgeClass: 'bg-teal-600 text-white',
                  },
                ].map((cat) => {
                  const Icon = cat.icon;
                  const isActive = searchAlongRouteCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => handleSelectSearchAlongRouteCategory(cat.id)}
                      className={`shrink-0 snap-start min-w-[78px] sm:min-w-[86px] min-h-[54px] px-2.5 py-2 rounded-xl border-2 flex flex-col items-center justify-center gap-1 transition-all cursor-pointer active:scale-95 ${
                        isActive
                          ? 'border-emerald-600 bg-emerald-50 shadow-xs'
                          : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                      }`}
                    >
                      <span
                        className={`w-7 h-7 rounded-lg flex items-center justify-center ${cat.badgeClass}`}
                      >
                        <Icon size={16} />
                      </span>
                      <span className="text-[12px] sm:text-[13px] font-extrabold text-slate-950 leading-tight text-center whitespace-nowrap">
                        {cat.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

      {/* BUTANG KAWALAN TERAPUNG KAPSUL PUTIH DI BAWAH (RE-CENTRE & X CLEAR RESULTS) SEMASA LAPISAN CARIAN HENTIAN AKTIF */}
      {activeLayer === 'map' &&
        navigating &&
        route &&
        isSearchAlongRouteActive &&
        !selectedPreviewStopPoi && (
          <div
            aria-label="Kawalan Lapisan Carian Hentian"
            className={`font-arial fixed z-40 bottom-[88px] sm:bottom-[94px] flex items-center justify-center gap-3 px-4 pointer-events-none ${
              isAutoLandscape ? 'left-1/3 right-0' : 'left-0 right-0'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                const pos = latestGpsRef.current
                  ? {
                      lat: latestGpsRef.current.lat,
                      lon: latestGpsRef.current.lon,
                    }
                  : gps
                  ? { lat: gps.lat, lon: gps.lon }
                  : start
                  ? { lat: start.lat, lon: start.lon }
                  : route.coordinates?.[0]
                  ? { lat: route.coordinates[0][0], lon: route.coordinates[0][1] }
                  : null;
                if (pos) {
                  setExternalCenterCommand({
                    lat: pos.lat,
                    lon: pos.lon,
                    zoom: 18,
                    ts: Date.now(),
                  });
                }
              }}
              className="pointer-events-auto rounded-full bg-white hover:bg-slate-100 shadow-lg px-4 py-2 min-h-[44px] border border-slate-200 text-slate-950 font-extrabold text-xs sm:text-sm flex items-center gap-2 active:scale-95 transition-all cursor-pointer"
            >
              <Navigation size={15} className="text-blue-600 shrink-0" />
              <span>Re-centre</span>
            </button>

            <button
              type="button"
              onClick={() => clearSearchAlongRouteResults(true)}
              className="pointer-events-auto rounded-full bg-white hover:bg-slate-100 shadow-lg px-4 py-2 min-h-[44px] border border-slate-200 text-slate-950 font-extrabold text-xs sm:text-sm flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
            >
              <X size={15} className="text-red-600 shrink-0" />
              <span>Clear results</span>
            </button>
          </div>
        )}

      {/* BOTTOM SHEET PENGESAHAN RINGKAS PRATONTON HENTIAN ('BATAL' & 'TAMBAH HENTIAN') */}
      {activeLayer === 'map' &&
        navigating &&
        route &&
        selectedPreviewStopPoi && (
          <div
            role="dialog"
            aria-label="Pengesahan Tambah Hentian"
            className={`font-arial fixed bottom-0 z-[55] bg-white text-slate-950 border-t-2 border-slate-300 shadow-[0_-14px_40px_rgba(15,23,42,0.32)] rounded-t-3xl p-4 sm:p-5 animate-in fade-in slide-in-from-bottom-4 duration-150 ${
              isAutoLandscape
                ? 'left-1/3 right-0'
                : 'left-0 right-0 md:left-1/2 md:-translate-x-1/2 md:w-[560px]'
            }`}
          >
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="text-base sm:text-lg font-extrabold text-slate-950 leading-snug">
                    {selectedPreviewStopPoi.place.name ||
                      selectedPreviewStopPoi.place.shortName}
                  </h3>
                  {selectedPreviewStopPoi.place.subtitle && (
                    <p className="text-xs font-semibold text-slate-600 truncate">
                      {selectedPreviewStopPoi.place.subtitle}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs font-extrabold">
                    <span className="inline-flex items-center gap-1 text-slate-900">
                      <span>{selectedPreviewStopPoi.rating.toFixed(1)}</span>
                      <Star
                        size={13}
                        className="text-orange-500 fill-orange-500"
                      />
                    </span>
                    <span className="text-slate-400">•</span>
                    <span className="text-slate-900 font-mono">
                      {formatDistance(
                        previewDetourStats?.distanceMeters ??
                          selectedPreviewStopPoi.distanceFromUserMeters
                      )}
                    </span>
                    <span className="text-slate-400">•</span>
                    <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 font-extrabold">
                      +
                      {previewDetourStats?.detourMinutes ??
                        selectedPreviewStopPoi.detourMinutes}{' '}
                      min
                    </span>
                    {isLoadingPreviewDetour && (
                      <Loader2
                        size={14}
                        className="animate-spin text-blue-600"
                      />
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleCancelPreviewStop}
                  className="min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-950 text-sm font-extrabold transition-colors cursor-pointer active:scale-95"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmPreviewAddStop}
                  className="min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold shadow-md transition-colors cursor-pointer active:scale-95"
                >
                  Tambah Hentian
                </button>
              </div>
            </div>
          </div>
        )}

      {/* KAWALAN TERAPUNG KANAN PADA PETA (Peta Pilihan Anda semasa navigasi, Mod Siang/Malam, Zum +/- & GPS Recenter) */}
      {(activeLayer === 'home' || activeLayer === 'map' || isAutoLandscape) && (
          <LocationButton
            onLocateMe={() => {
              setIsFollowingGps(true);
              locateMe(false, false);
            }}
            onZoomIn={() => setZoomDeltaCommand({ delta: 1, ts: Date.now() })}
            onZoomOut={() => setZoomDeltaCommand({ delta: -1, ts: Date.now() })}
            onOpenMapPicker={() => {
              setIsAppBackgrounded(false);
              if (typeof document !== 'undefined' && document.pictureInPictureElement) {
                document.exitPictureInPicture().catch(() => {});
              }
              pushNavHistory('peta_pilihan');
              setIsMapPickerPopoutOpen(true);
            }}
            onRecenterMap={handleRecenterToDriver}
            hasGps={Boolean(gps || start)}
            isFollowingGps={isFollowingGps}
            navigating={navigating}
            isNightMode={isNightMode}
            onToggleNightMode={() =>
              handleUpdateSettings({
                themeMode: isNightMode ? 'day' : 'night',
              })
            }
            bottomOffsetClass={
              isAutoLandscape
                ? 'bottom-5'
                : navigating
                ? 'bottom-28'
                : activeLayer === 'home'
                ? 'bottom-[370px] sm:bottom-[380px]'
                : route
                ? 'bottom-[260px] sm:bottom-[270px]'
                : 'bottom-6'
            }
          />
        )}

      {/* POP-OUT MENU PILIH PETA (Ditutup terus tanpa memicu history back atau melancarkan PiP/Cast) */}
      <PetaPilihanAndaPopoutModal
        isOpen={isMapPickerPopoutOpen}
        onClose={() => setIsMapPickerPopoutOpen(false)}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
      />

      {/* MODAL MENU PERALATAN LENGKAP */}
      <PeralatanModal
        isOpen={isPeralatanOpen}
        onClose={handleBackStep}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        voiceEnabled={voiceEnabled}
        onToggleVoice={() => setVoiceEnabled((v) => !v)}
        gps={gps}
        startPlace={start}
        onLocateMe={() => locateMe(false)}
        localReportsCount={emptyReports.length}
        onClearLocalReports={() => {}}
        rewardPoints={rewardPoints}
        batteryLevelPct={batteryLevelPct}
        isBatteryCharging={isBatteryCharging}
        isBatterySaverActive={isBatterySaverActive}
        tripHistory={tripHistory}
        userStats={userStats}
        onUpdateUserStats={handleUpdateUserStats}
      />

      {/* PENUNJUK MOD OFFLINE AUTOMATIK APABILA DATA / WIFI TERPUTUS & PETA OFFLINE WUJUD */}
      {isOfflineNoInternet && activeOfflineMapName && !isOfflineScreenFrozen && (
        <div className="font-arial fixed top-16 left-1/2 -translate-x-1/2 z-[9980] max-w-[92vw] rounded-xl bg-emerald-950/95 border border-emerald-400/60 px-3.5 py-1.5 text-center text-white shadow-xl backdrop-blur-md pointer-events-none">
          <p className="text-xs sm:text-sm font-extrabold text-emerald-300 truncate">
            Mod Offline Automatik Aktif: {activeOfflineMapName}
          </p>
          <p className="text-[11px] font-semibold text-slate-200">
            Menggunakan peta offline tersimpan (Berjalan lancar tanpa internet)
          </p>
        </div>
      )}

      {/* FREEZE SCREEN SEMENTARA SELEPAS 10 SAAT TIADA DATA DAN WIFI (HANYA JIKA TIADA PETA OFFLINE) */}
      {isOfflineNoInternet && isOfflineScreenFrozen && !activeOfflineMapName && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="font-arial fixed inset-0 z-[9988] flex flex-col items-center justify-center bg-black/85 backdrop-blur-md p-6 text-white select-none pointer-events-auto"
        >
          <div className="w-full max-w-md rounded-2xl border-2 border-amber-400/80 bg-slate-950 p-6 text-center shadow-2xl space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-500/20 border border-amber-400 text-amber-300 font-black text-xl animate-pulse">
              !
            </div>
            <h2 className="text-lg sm:text-xl font-extrabold text-white">
              Skrin Dibekukan Sementara (Luar Talian &gt; 10 Saat)
            </h2>
            <p className="text-sm font-semibold text-slate-300 leading-relaxed">
              Tiada data internet atau Wi-Fi dikesan melebihi 10 saat dan tiada peta offline dimuat turun. Skrin akan kembali aktif secara automatik sebaik sahaja menerima data atau Wi-Fi.
            </p>
          </div>
        </div>
      )}

      {/* KOTAK NOTIFIKASI "Hidupkan internet" (Hanya Jika Tiada Peta Offline Dimuat Turun) */}
      {showInternetReminderModal && !activeOfflineMapName && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="internet-disabled-dialog-title"
          className="font-arial fixed inset-0 z-[9992] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-sm rounded-2xl border-2 border-amber-400 bg-slate-900 p-5 text-white shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <p
              id="internet-disabled-dialog-title"
              className="text-center text-[19px] font-extrabold leading-snug text-white"
            >
              Hidupkan internet
            </p>
            <p className="text-center text-xs font-semibold text-slate-300">
              {activeOfflineMapName
                ? `Sambungan terputus. Menggunakan Peta Offline (${activeOfflineMapName}) sementara menunggu internet.`
                : 'Data atau Wi-Fi terputus. Sila hidupkan data mudah alih atau Wi-Fi untuk navigasi.'}
            </p>
            <div className="pt-1">
              <button
                type="button"
                onClick={handleInternetModalOkay}
                className="w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-500 active:bg-blue-700 text-white font-extrabold text-[16px] shadow-md transition-all cursor-pointer"
              >
                Okay
              </button>
            </div>
          </div>
        </div>
      )}

      {/* KOTAK NOTIFIKASI "Hidupkan GPS" (Ulang Peringatan Setiap 5 Saat Selepas Menekan "Okay") */}
      {showGpsDisabledModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="gps-disabled-dialog-title"
          className="font-arial fixed inset-0 z-[9994] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-sm rounded-2xl border-2 border-amber-400 bg-slate-900 p-5 text-white shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <p
              id="gps-disabled-dialog-title"
              className="text-center text-[19px] font-extrabold leading-snug text-white"
            >
              Hidupkan GPS
            </p>
            <p className="text-center text-xs font-semibold text-slate-300">
              Tolong hidupkan GPS untuk memandu
            </p>
            <div className="pt-1">
              <button
                type="button"
                onClick={handleGpsModalOkay}
                className="w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-500 active:bg-blue-700 text-white font-extrabold text-[16px] shadow-md transition-all cursor-pointer"
              >
                Okay
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FUNGSI 'PICTURE-IN-PICTURE (PIP) / FLOATING MINI-WINDOW' (ALWAYS ON FRONT)
          1. Sembunyikan Semasa Peta Penuh: Jangan paparkan tetingkap mini ini apabila pengguna sedang berada di skrin navigasi utama yang penuh.
          2. Tetingkap Mini Terapung (Draggable Mini-Map): Apabila pengguna membuka menu lain atau mengecilkan skrin navigasi, tukarkan paparan kepada satu kotak skrin kecil terapung (z-index: 9999, saiz sekitar 160px x 220px, bucu bulat rounded-2xl, berbingkai kontras tinggi) di penjuru skrin yang memaparkan anak panah arah semasa, jarak ke simpang (contoh: '460 m'), dan kelajuan semasa. Boleh diseret (drag and drop) ke mana-mana penjuru menggunakan sentuhan jari (touchmove).
          3. Sokongan Web Picture-in-Picture: Aliran <canvas> ke <video> tersembunyi yang mengaktifkan requestPictureInPicture() secara automatik apabila keluar dari aplikasi / tekan Home (visibilitychange -> hidden). */}
      <FloatingNavMiniWindow
        navigating={navigating}
        route={route}
        stepIndex={stepIndex}
        distanceToNextTurn={distanceToNextTurn}
        gps={gps}
        isFullMapScreen={
          Boolean(
            navigating &&
              activeLayer === 'map' &&
              !isAppBackgrounded &&
              !isPeralatanOpen
          )
        }
        suppressOverlay={isMapPickerPopoutOpen}
        onMaximize={() => {
          setIsAppBackgrounded(false);
          setIsPeralatanOpen(false);
          setIsMapPickerPopoutOpen(false);
          setPickingFromSearch(false);
          setActiveLayer('map');
        }}
        onStopNavigation={() => requestNavExitConfirmation('stop-to-home')}
      />

      {/* WELCOME SCREEN PUTIH 3 SAAT DENGAN LOGO BAHARU DERAP */}
      {showWelcomeScreen && (
        <div
          role="status"
          aria-label="Skrin Alu-aluan Derap"
          className={`fixed inset-0 z-[10060] bg-white flex flex-col items-center justify-center px-6 select-none transition-opacity duration-350 ${
            welcomeFadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          <div className="flex flex-col items-center gap-4 animate-in fade-in zoom-in-95 duration-500">
            <img
              src="/assets/aistudio/IMG_20261123_114630_42aedfce.png"
              alt="Logo Derap"
              className="w-40 h-40 sm:w-48 sm:h-48 object-contain drop-shadow-sm"
            />
            <div className="text-center space-y-1">
              <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900">
                Derap
              </h1>
              <p className="text-xs sm:text-sm font-semibold text-slate-500">
                Navigasi Pintar Malaysia
              </p>
            </div>
            <div className="mt-2 w-40 h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div className="h-full bg-[#00a6fb] rounded-full animate-pulse w-full" />
            </div>
          </div>
        </div>
      )}

      {/* DIALOG PENGESAHAN BERGANDA 'KELUAR DERAP?' (WAJIB SEMASA NAVIGASI AKTIF & SWIPE BACK MENU UTAMA) */}
      {showExitConfirmModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="exit-app-dialog-title"
          className="font-arial fixed inset-0 z-[10050] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150"
        >
          <div className="w-full max-w-sm rounded-3xl bg-slate-900 border border-slate-700/80 p-5 sm:p-6 text-white shadow-2xl space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400 shrink-0">
                <LogOut size={24} className="stroke-[2.5]" />
              </div>
              <div className="min-w-0">
                <h2
                  id="exit-app-dialog-title"
                  className="text-lg font-black text-white leading-tight"
                >
                  Keluar Derap?
                </h2>
                <p className="text-xs font-semibold text-slate-400">
                  {navigating ||
                  pendingNavExitAction === 'stop-to-route' ||
                  pendingNavExitAction === 'stop-to-home'
                    ? 'Pengesahan Keluar Navigasi'
                    : 'Exit App?'}
                </p>
              </div>
            </div>

            <p className="text-sm text-slate-300 font-medium leading-relaxed">
              {navigating ||
              pendingNavExitAction === 'stop-to-route' ||
              pendingNavExitAction === 'stop-to-home' ? (
                <>
                  Navigasi sedang aktif. Adakah anda pasti mahu keluar daripada navigasi?
                  <br />
                  <span className="text-xs text-slate-400 font-normal">
                    (Tekan Batal untuk kekal memandu dengan panduan Derap)
                  </span>
                </>
              ) : (
                <>
                  Adakah anda pasti mahu keluar dari Derap?
                  <br />
                  <span className="text-xs text-slate-400 font-normal">
                    (Are you sure you want to close Derap?)
                  </span>
                </>
              )}
            </p>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleCancelExitModal}
                className="flex-1 min-h-[46px] rounded-2xl bg-slate-800 hover:bg-slate-700 active:bg-slate-600 text-white font-extrabold text-sm text-center transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmExitApp}
                className="flex-1 min-h-[46px] rounded-2xl bg-red-600 hover:bg-red-500 active:bg-red-700 text-white font-extrabold text-sm text-center shadow-lg shadow-red-900/40 transition-colors cursor-pointer"
              >
                {navigating ||
                pendingNavExitAction === 'stop-to-route' ||
                pendingNavExitAction === 'stop-to-home'
                  ? 'Ya, Keluar'
                  : 'Keluar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

