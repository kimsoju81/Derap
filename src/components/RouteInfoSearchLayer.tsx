import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpLeft,
  BedDouble,
  Briefcase,
  Building2,
  Camera,
  Check,
  Compass,
  CreditCard,
  Equal,
  Fuel,
  Heart,
  HeartPulse,
  History,
  Home,
  Landmark,
  Loader2,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  MoreHorizontal,
  MoreVertical,
  Pencil,
  Search,
  ShoppingBag,
  ShoppingCart,
  Store,
  Trash2,
  Utensils,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  GpsPosition,
  Place,
  RouteData,
  StartNavTransportMode,
  VehicleType,
} from '../types/navigation';
import {
  GLOBAL_TRAVEL_PRESET_PLACES,
  MALAYSIA_PRESET_PLACES,
  RadiusTierLabel,
  detectCountryCodeFromCoords,
  detectExplicitForeignCountryInQuery,
  getInstantChooseDestinationMatches,
  getInstantSearchMatches,
  getMaxDestinationRadiusMetersByVehicle,
  getNearbyCategoryFallbacks,
  getVehicleRadiusTierLabel,
  matchesPlaceKeyword,
  reverseGeocode,
  searchChooseDestinationText,
  searchPlaces,
  searchPoiByCategory,
  fetchCategoryPOI,
} from '../services/geocoding';
import {
  formatDistance,
  formatDuration,
  getDistanceMeters,
  isYourLocationPlace,
} from '../services/routing';

type SavedPlaceKey = 'home' | 'work' | 'family';
type SavedPlacesMap = Record<SavedPlaceKey, Place | null>;

const SAVED_PLACES_STORAGE_KEY = 'derap_saved_places_v1';
const SEARCH_HISTORY_STORAGE_KEY = 'derap_search_history_v1';

const SAVED_PLACE_SLOTS: {
  key: SavedPlaceKey;
  label: string;
  icon: typeof Home;
  activeBg: string;
  iconBg: string;
}[] = [
  {
    key: 'home',
    label: 'Home',
    icon: Home,
    activeBg: 'border-emerald-700 bg-emerald-50/90 text-emerald-950',
    iconBg: 'bg-emerald-600 text-white',
  },
  {
    key: 'work',
    label: 'Office',
    icon: Briefcase,
    activeBg: 'border-blue-700 bg-blue-50/90 text-blue-950',
    iconBg: 'bg-blue-600 text-white',
  },
  {
    key: 'family',
    label: 'Family',
    icon: Heart,
    activeBg: 'border-rose-700 bg-rose-50/90 text-rose-950',
    iconBg: 'bg-rose-600 text-white',
  },
];

interface RouteInfoSearchLayerProps {
  start: Place | null;
  waypoint: Place | null;
  destination: Place | null;
  onSelectStart: (place: Place | null) => void;
  onSelectWaypoint: (place: Place | null) => void;
  onSelectDestination: (place: Place | null) => void;
  route: RouteData | null;
  loadingRoute: boolean;
  error: string;
  onBackToMenu: () => void;
  onDoneToMap: () => void;
  onChooseOnMap: (targetField: 'start' | 'waypoint' | 'destination') => void;
  gps: GpsPosition | null;
  onUseCurrentLocationAsStart: () => void;
  onSwapStartAndDestination: () => void;
  onClearAllRoute: () => void;
  vehicleType?: VehicleType;
  onSelectVehicleType?: (mode: StartNavTransportMode) => void;
  isFloating?: boolean;
  isAutoLandscape?: boolean;
}

type QuickPoiId =
  | 'home'
  | 'office'
  | 'restaurant'
  | 'gas'
  | 'atm'
  | 'more'
  | 'ev_charging'
  | 'bank'
  | 'groceries'
  | 'shopping'
  | 'attraction'
  | 'hotel'
  | 'mosque'
  | 'hospital_clinic'
  | 'workshop';

/**
 * Menu Carian Pantas:
 * Home (boleh set secara manual dan save), Office (boleh set secara manual dan save),
 * Restaurant, Gas, ATM dan "Lagi" (dot 3).
 */
const QUICK_SEARCH_ROW_ICONS: {
  id: 'home' | 'office' | 'restaurant' | 'gas' | 'atm' | 'more';
  label: string;
  ariaLabel: string;
  query: string;
  icon: typeof Fuel;
  activeBg: string;
  iconColor: string;
  savedKey?: SavedPlaceKey;
}[] = [
  {
    id: 'home',
    label: 'Home',
    ariaLabel: 'Home',
    query: 'Home',
    icon: Home,
    activeBg: 'bg-emerald-600 text-white border-emerald-700',
    iconColor: 'text-emerald-700',
    savedKey: 'home',
  },
  {
    id: 'office',
    label: 'Office',
    ariaLabel: 'Office',
    query: 'Office',
    icon: Briefcase,
    activeBg: 'bg-blue-600 text-white border-blue-700',
    iconColor: 'text-blue-700',
    savedKey: 'work',
  },
  {
    id: 'restaurant',
    label: 'Restaurant',
    ariaLabel: 'Restaurant',
    query: 'Restoran',
    icon: Utensils,
    activeBg: 'bg-orange-600 text-white border-orange-700',
    iconColor: 'text-orange-600',
  },
  {
    id: 'gas',
    label: 'Gas',
    ariaLabel: 'Gas',
    query: 'Petronas',
    icon: Fuel,
    activeBg: 'bg-emerald-600 text-white border-emerald-700',
    iconColor: 'text-emerald-700',
  },
  {
    id: 'atm',
    label: 'ATM',
    ariaLabel: 'ATM',
    query: 'ATM',
    icon: CreditCard,
    activeBg: 'bg-indigo-600 text-white border-indigo-700',
    iconColor: 'text-indigo-700',
  },
  {
    id: 'more',
    label: 'Lagi',
    ariaLabel: 'Lagi Kategori',
    query: '',
    icon: MoreHorizontal,
    activeBg: 'bg-slate-800 text-white border-slate-900',
    iconColor: 'text-slate-700',
  },
];

/**
 * Kategori di dalam menu "Lagi" (dot 3):
 * 1. Stesen Pengecaj EV
 * 2. Bank
 * 3. Groceries
 * 4. Shopping
 * 5. Attractions
 * 6. Hotel
 * 7. Masjid
 * 8. Motorcar Services
 */
const LAGI_CATEGORIES: {
  id: QuickPoiId;
  title: string;
  subtitle: string;
  searchTerm: string;
  fallbackKey: string;
  icon: typeof ShoppingBag;
  badgeColor: string;
}[] = [
  {
    id: 'ev_charging',
    title: 'Stesen Pengecaj EV',
    subtitle:
      'Sekurangnya 10 stesen dalam radius 40 km (Stesen EV, Stesen Minyak, Mall, Universiti, Private, Hotel, Parkir Awam, R&R & Pejabat Kerajaan)',
    searchTerm: 'Charging Station',
    fallbackKey: 'ev_charging',
    icon: Zap,
    badgeColor: 'bg-emerald-100 text-emerald-700 border-emerald-200',
  },
  {
    id: 'bank',
    title: 'Bank',
    subtitle: 'Cawangan bank utama & perkhidmatan kewangan berdekatan',
    searchTerm: 'Bank',
    fallbackKey: 'bank',
    icon: Landmark,
    badgeColor: 'bg-blue-100 text-blue-700 border-blue-200',
  },
  {
    id: 'groceries',
    title: 'Groceries',
    subtitle: 'Pasar raya, kedai runcit & barangan keperluan harian',
    searchTerm: 'Supermarket',
    fallbackKey: 'groceries',
    icon: ShoppingCart,
    badgeColor: 'bg-teal-100 text-teal-700 border-teal-200',
  },
  {
    id: 'shopping',
    title: 'Shopping',
    subtitle: 'Kompleks beli-belah, mall & pusat perniagaan',
    searchTerm: 'Mall',
    fallbackKey: 'shopping',
    icon: ShoppingBag,
    badgeColor: 'bg-pink-100 text-pink-700 border-pink-200',
  },
  {
    id: 'attraction',
    title: 'Attractions',
    subtitle:
      '15 tarikan dalam radius 15 km (Bersejarah, Taman Rekreasi, Hiburan Keluarga, Tema Air, Bunga, Zoo, Muzium, Stadium, Bowling, Arked & Kolam Renang)',
    searchTerm: 'Attraction',
    fallbackKey: 'attraction',
    icon: Compass,
    badgeColor: 'bg-purple-100 text-purple-700 border-purple-200',
  },
  {
    id: 'hotel',
    title: 'Hotel',
    subtitle:
      '25 jenis hotel dalam radius 8 km / 15 km (Susunan keutamaan Hotel 5★, 4★, 3★ & Selain Itu)',
    searchTerm: 'Hotel',
    fallbackKey: 'hotel',
    icon: BedDouble,
    badgeColor: 'bg-indigo-100 text-indigo-700 border-indigo-200',
  },
  {
    id: 'mosque',
    title: 'Masjid',
    subtitle:
      '2 Masjid & 11 Surau dalam radius 4 km · Jika tiada, 4 Masjid & 11 Surau dalam radius 10 km / 40 km',
    searchTerm: 'Masjid',
    fallbackKey: 'mosque',
    icon: Building2,
    badgeColor: 'bg-emerald-100 text-emerald-700 border-emerald-200',
  },
  {
    id: 'hospital_clinic',
    title: 'Klinik & Hospital',
    subtitle:
      '3 Hospital & 20 Klinik dalam radius 4 km · Jika tiada, 4 Hospital & 30 Klinik dalam radius 10 km / 40 km',
    searchTerm: 'Klinik Hospital',
    fallbackKey: 'hospital_clinic',
    icon: HeartPulse,
    badgeColor: 'bg-rose-100 text-rose-700 border-rose-200',
  },
  {
    id: 'workshop',
    title: 'Motorcar Services',
    subtitle: 'Bengkel kereta, servis kenderaan, tayar, bateri & aircond',
    searchTerm: 'Bengkel',
    fallbackKey: 'workshop',
    icon: Wrench,
    badgeColor: 'bg-amber-100 text-amber-800 border-amber-200',
  },
];

export function RouteInfoSearchLayer({
  start,
  waypoint,
  destination,
  onSelectStart,
  onSelectWaypoint,
  onSelectDestination,
  route,
  loadingRoute,
  error,
  onBackToMenu,
  onDoneToMap,
  onChooseOnMap,
  gps,
  onUseCurrentLocationAsStart,
  onSwapStartAndDestination,
  onClearAllRoute,
  vehicleType = 'sedan',
  onSelectVehicleType,
  isFloating = false,
  isAutoLandscape = false,
}: RouteInfoSearchLayerProps) {
  const [activeField, setActiveField] = useState<'start' | 'waypoint' | 'destination'>(
    'destination'
  );
  const [startText, setStartText] = useState('');
  const [waypointText, setWaypointText] = useState('');
  const [destText, setDestText] = useState('');

  // ============================================================================
  // ENJIN 1 (TERASING SEPENUHNYA): STATE KHUSUS BAR "CHOOSE DESTINATION" (KOTAK POP-UP TERAPUNG)
  // ============================================================================
  const [floatingDropdownField, setFloatingDropdownField] = useState<
    'start' | 'waypoint' | 'destination' | null
  >(null);
  const [chooseDestPopupResults, setChooseDestPopupResults] = useState<Place[]>([]);
  const [chooseDestRadiusTier, setChooseDestRadiusTier] =
    useState<RadiusTierLabel | null>(null);
  const [chooseDestSearching, setChooseDestSearching] = useState(false);
  const [chooseDestStageText, setChooseDestStageText] = useState('');
  const [chooseDestError, setChooseDestError] = useState('');

  const [menuOpen, setMenuOpen] = useState(false);
  const [showAddStop, setShowAddStop] = useState<boolean>(() => Boolean(waypoint));
  const [showDestXMenu, setShowDestXMenu] = useState(false);

  // ============================================================================
  // ENJIN 2 (TERASING SEPENUHNYA): STATE KHUSUS IKON KATEGORI POI (SENARAI BAWAH)
  // ============================================================================
  const [selectedPoiId, setSelectedPoiId] = useState<QuickPoiId | null>(null);
  const [activeCategoryLabel, setActiveCategoryLabel] = useState<string>('');
  const [categoryPoiPlaces, setCategoryPoiPlaces] = useState<Place[]>([]);
  const [poiRadiusTier, setPoiRadiusTier] = useState<RadiusTierLabel | null>(null);
  const [loadingCategoryPoi, setLoadingCategoryPoi] = useState<boolean>(false);
  const [poiStageText, setPoiStageText] = useState<string>('');
  const [poiError, setPoiError] = useState<string>('');
  const [isMoreModalOpen, setIsMoreModalOpen] = useState(false);
  const [expandedMoreCatId, setExpandedMoreCatId] = useState<
    'ev_station' | 'shopping' | 'food' | 'thingsToDo' | 'services' | 'workshop'
  >('ev_station');
  const poiAbortControllerRef = useRef<AbortController | null>(null);
  const poiListSectionRef = useRef<HTMLDivElement | null>(null);

  // Keadaan untuk butang kekal Home, Work & Family (disimpan secara kekal dalam localStorage tetapi boleh diubah/editable)
  const [savedPlaces, setSavedPlaces] = useState<SavedPlacesMap>(() => {
    try {
      const raw = localStorage.getItem(SAVED_PLACES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          home: parsed?.home || null,
          work: parsed?.work || null,
          family: parsed?.family || null,
        };
      }
    } catch {
      // Abaikan ralat bacaan localStorage
    }
    return { home: null, work: null, family: null };
  });

  const [editingSavedKey, setEditingSavedKey] = useState<SavedPlaceKey | null>(null);
  const [savedSearchQuery, setSavedSearchQuery] = useState('');
  const [savedCustomLabel, setSavedCustomLabel] = useState('');
  const [savedSearchResults, setSavedSearchResults] = useState<Place[]>([]);
  const [savedSearching, setSavedSearching] = useState(false);

  // Sejarah Carian (Maksimum 30 carian, tidak expired, FIFO: padam yang paling lama apabila penuh)
  const [searchHistory, setSearchHistory] = useState<Place[]>(() => {
    try {
      const raw = localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.slice(0, 30);
      }
    } catch {}
    return [];
  });
  const [showHistoryModal, setShowHistoryModal] = useState(false);

  const saveToSearchHistory = useCallback((place: Place) => {
    if (!place || isYourLocationPlace(place)) return;
    setSearchHistory((prev) => {
      const filtered = prev.filter(
        (p) =>
          p.id !== place.id &&
          !(
            Math.abs(p.lat - place.lat) < 0.0003 &&
            Math.abs(p.lon - place.lon) < 0.0003
          )
      );
      // Letakkan rekod baharu di awal senarai, hadkan sehingga 30 carian sahaja (FIFO)
      const next = [place, ...filtered].slice(0, 30);
      try {
        localStorage.setItem(SEARCH_HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const removeSingleSearchHistory = useCallback((place: Place) => {
    setSearchHistory((prev) => {
      const next = prev.filter(
        (p) =>
          p.id !== place.id &&
          !(
            Math.abs(p.lat - place.lat) < 0.0003 &&
            Math.abs(p.lon - place.lon) < 0.0003
          )
      );
      try {
        localStorage.setItem(SEARCH_HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const clearAllSearchHistory = useCallback(() => {
    setSearchHistory([]);
    try {
      localStorage.removeItem(SEARCH_HISTORY_STORAGE_KEY);
    } catch {}
  }, []);

  // Sama ada "Your location" ditetapkan sebagai lokasi mula
  const isYourLocationActive = isYourLocationPlace(start);

  // Koordinat GPS sebenar pengguna (untuk pengesanan negara GPS & butang Current Location)
  const gpsLat =
    gps?.lat ?? (isYourLocationActive && start ? start.lat : 2.1896);
  const gpsLon =
    gps?.lon ?? (isYourLocationActive && start ? start.lon : 102.2501);

  // Apabila pemandu baru membuka aplikasi dan terus menekan "Tempat Dituju" (< 5 saat),
  // paksa pengesanan GPS berketepatan tinggi secara masa nyata supaya carian & destinasi terus menggunakan lokasi sebenar pemandu
  useEffect(() => {
    if (!isYourLocationActive) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;

    let cancelled = false;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (cancelled) return;
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        const acc = Math.round(pos.coords.accuracy || 12);
        onSelectStart({
          id: 'live-your-location',
          name: 'Lokasi GPS Saya (Your location)',
          shortName: 'Lokasi GPS Saya',
          subtitle: `${lat.toFixed(5)}, ${lon.toFixed(5)} (±${acc}m)`,
          lat,
          lon,
        });
      },
      () => {},
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 2200,
      }
    );

    return () => {
      cancelled = true;
    };
  }, [isYourLocationActive]);

  // Apabila "Your location" TIDAK ditetapkan (atau ketika mencari lokasi mula baharu selain Your location),
  // radius carian dibuka TANPA HAD untuk kedua-dua lokasi mula dan Choose destination.
  const isUnlimitedReviewSearch =
    !isYourLocationActive || activeField === 'start';

  // Titik rujukan mentah
  const rawReferenceLat = isYourLocationActive
    ? gpsLat
    : start?.lat ?? destination?.lat ?? gpsLat;
  const rawReferenceLon = isYourLocationActive
    ? gpsLon
    : start?.lon ?? destination?.lon ?? gpsLon;

  // Hadkan Pengiraan Jarak POI:
  // Jangan kira semula jarak Haversine untuk senarai POI pada setiap saat GPS berubah.
  // Hanya kemas kini koordinat rujukan jarak POI apabila pengguna membuka senarai carian
  // atau selepas pengguna bergerak sejauh > 50 meter.
  const [poiDistanceAnchor, setPoiDistanceAnchor] = useState<{
    lat: number;
    lon: number;
  }>({
    lat: rawReferenceLat,
    lon: rawReferenceLon,
  });

  useEffect(() => {
    setPoiDistanceAnchor((prev) => {
      const movedMeters = getDistanceMeters(
        prev.lat,
        prev.lon,
        rawReferenceLat,
        rawReferenceLon
      );
      if (movedMeters > 50) {
        return { lat: rawReferenceLat, lon: rawReferenceLon };
      }
      return prev;
    });
  }, [rawReferenceLat, rawReferenceLon]);

  const referenceLat = poiDistanceAnchor.lat;
  const referenceLon = poiDistanceAnchor.lon;

  const maxVehicleRadiusMeters =
    getMaxDestinationRadiusMetersByVehicle(vehicleType);
  const vehicleRadiusTierLabel = getVehicleRadiusTierLabel(vehicleType);
  const gpsCountry = useMemo(
    () => detectCountryCodeFromCoords(referenceLat, referenceLon),
    [referenceLat, referenceLon]
  );

  // Simpan perubahan Home / Work / Family ke localStorage secara kekal
  function persistSavedPlaces(next: SavedPlacesMap) {
    setSavedPlaces(next);
    try {
      localStorage.setItem(SAVED_PLACES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Abaikan jika storan penuh
    }
  }

  function openEditSavedPlaceModal(key: SavedPlaceKey) {
    const existing = savedPlaces[key];
    setEditingSavedKey(key);
    setSavedCustomLabel(existing?.shortName || existing?.name || '');
    setSavedSearchQuery('');
    setSavedSearchResults([]);
  }

  function handleSavePlaceForSlot(key: SavedPlaceKey, place: Place) {
    const trimmedCustom = savedCustomLabel.trim();
    const finalPlace: Place = {
      ...place,
      shortName: trimmedCustom || place.shortName || place.name,
      subtitle:
        trimmedCustom && place.shortName && trimmedCustom !== place.shortName
          ? `${place.shortName}${place.subtitle ? `, ${place.subtitle}` : ''}`
          : place.subtitle || place.name,
    };
    const next: SavedPlacesMap = {
      ...savedPlaces,
      [key]: finalPlace,
    };
    persistSavedPlaces(next);
    setEditingSavedKey(null);
    setSavedSearchQuery('');
    setSavedSearchResults([]);
  }

  function handleDeleteSavedPlace(key: SavedPlaceKey) {
    const next: SavedPlacesMap = {
      ...savedPlaces,
      [key]: null,
    };
    persistSavedPlaces(next);
    setEditingSavedKey(null);
    setSavedSearchQuery('');
    setSavedSearchResults([]);
  }

  async function handleSaveCurrentGpsToSlot(key: SavedPlaceKey) {
    setSavedSearching(true);
    try {
      const rev = await reverseGeocode(referenceLat, referenceLon);
      handleSavePlaceForSlot(key, rev);
    } catch {
      handleSavePlaceForSlot(key, {
        id: `saved-gps-${key}`,
        name: `Lokasi GPS (${referenceLat.toFixed(4)}, ${referenceLon.toFixed(4)})`,
        shortName: `Lokasi GPS Saya`,
        subtitle: `${referenceLat.toFixed(4)}, ${referenceLon.toFixed(4)}`,
        lat: referenceLat,
        lon: referenceLon,
      });
    } finally {
      setSavedSearching(false);
    }
  }

  // Carian tempat di dalam modal tetapan Home / Work / Family
  useEffect(() => {
    if (!editingSavedKey) return;
    const q = savedSearchQuery.trim();
    if (q.length < 1) {
      setSavedSearchResults([]);
      setSavedSearching(false);
      return;
    }

    const controller = new AbortController();
    setSavedSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await searchPlaces(
          q,
          controller.signal,
          referenceLat,
          referenceLon
        );
        if (controller.signal.aborted) return;
        setSavedSearchResults(res.places);
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === 'AbortError')
        ) {
          return;
        }
        setSavedSearchResults([]);
      } finally {
        if (!controller.signal.aborted) {
          setSavedSearching(false);
        }
      }
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [editingSavedKey, savedSearchQuery, referenceLat, referenceLon]);

  // Segerakkan nilai tempat ke dalam kotak teks apabila berubah
  useEffect(() => {
    if (start) {
      setStartText(
        start.shortName === 'Lokasi GPS Saya'
          ? 'Your location'
          : start.shortName || start.name
      );
    } else {
      setStartText('');
    }
  }, [start]);

  useEffect(() => {
    if (waypoint) {
      setWaypointText(waypoint.shortName || waypoint.name);
      setShowAddStop(true);
    } else {
      setWaypointText('');
    }
  }, [waypoint]);

  useEffect(() => {
    if (destination) {
      setDestText(destination.shortName || destination.name);
    } else {
      setDestText('');
    }
  }, [destination]);

  const activeQuery =
    activeField === 'start'
      ? startText
      : activeField === 'waypoint'
      ? waypointText
      : destText;

  // Simpan parameter dinamik ke dalam ref supaya pengemaskinian mikro GPS tidak membatalkan / mengulangi carian berulang kali (elak blinking)
  const searchParamsRef = useRef({
    referenceLat,
    referenceLon,
    gpsLat,
    gpsLon,
    vehicleType,
    isUnlimitedReviewSearch,
    activeField,
  });

  useEffect(() => {
    searchParamsRef.current = {
      referenceLat,
      referenceLon,
      gpsLat,
      gpsLon,
      vehicleType,
      isUnlimitedReviewSearch,
      activeField,
    };
  }, [
    referenceLat,
    referenceLon,
    gpsLat,
    gpsLon,
    vehicleType,
    isUnlimitedReviewSearch,
    activeField,
  ]);

  const lastExecutedQueryRef = useRef('');
  const [completedSearchQuery, setCompletedSearchQuery] = useState('');

  // ============================================================================
  // FUNGSI & KESAN ENJIN 1: CARIAN TEKS "CHOOSE DESTINATION" (KOTAK POP-UP TERAPUNG)
  // - Had jarak: 2,000 km (Kereta), 5,000 km (Motosikal), 11,000 km (Basikal & Jalan Kaki)
  // - Keutamaan hasil carian tetap di negara lokasi GPS
  // - Hanya cari lokasi luar negara sekiranya keyword tepat & disertakan nama negara
  // - Tidak pernah menyentuh state Enjin 2 (Ikon Kategori POI)
  // ============================================================================
  useEffect(() => {
    const trimmed = activeQuery.trim();

    const currentSelected =
      activeField === 'start'
        ? start
        : activeField === 'waypoint'
        ? waypoint
        : destination;

    const isCurrentSelectedTitle =
      Boolean(currentSelected) &&
      (trimmed === currentSelected?.shortName || trimmed === currentSelected?.name);

    if (
      !trimmed ||
      trimmed.toLowerCase() === 'your location' ||
      isCurrentSelectedTitle
    ) {
      setChooseDestPopupResults([]);
      setChooseDestRadiusTier(null);
      setChooseDestSearching(false);
      setChooseDestStageText('');
      setCompletedSearchQuery('');
      lastExecutedQueryRef.current = '';
      return;
    }

    const {
      referenceLat: refLat,
      referenceLon: refLon,
      gpsLat: gLat,
      gpsLon: gLon,
      vehicleType: vType,
      isUnlimitedReviewSearch: isUnlim,
      activeField: aField,
    } = searchParamsRef.current;

    setChooseDestRadiusTier(
      !isUnlim ? getVehicleRadiusTierLabel(vType) : 'Radius Tanpa Had (Global)'
    );

    if (trimmed.length < 2) {
      setChooseDestPopupResults([]);
      setChooseDestSearching(false);
      setChooseDestStageText('');
      setCompletedSearchQuery('');
      lastExecutedQueryRef.current = '';
      return;
    }

    const controller = new AbortController();
    setChooseDestSearching(true);
    setChooseDestError('');
    setChooseDestStageText('Mencari lokasi destinasi...');

    const timer = window.setTimeout(async () => {
      try {
        const res = await searchChooseDestinationText(
          trimmed,
          controller.signal,
          refLat,
          refLon,
          (stageMsg) => {
            if (!controller.signal.aborted) {
              setChooseDestStageText(stageMsg);
            }
          },
          {
            isYourLocationSet: !isUnlim,
            vehicleType: vType,
            activeField: aField,
            gpsLat: gLat,
            gpsLon: gLon,
          }
        );
        if (controller.signal.aborted) return;
        lastExecutedQueryRef.current = trimmed;
        setChooseDestPopupResults(res.places);
        setChooseDestRadiusTier(res.radiusTier);
        setCompletedSearchQuery(trimmed);
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === 'AbortError')
        ) {
          return;
        }
        setChooseDestPopupResults([]);
        setCompletedSearchQuery(trimmed);
      } finally {
        if (!controller.signal.aborted) {
          setChooseDestSearching(false);
          setChooseDestStageText('');
        }
      }
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activeQuery, activeField]);

  // ============================================================================
  // FUNGSI ENJIN 2: CARIAN IKON KATEGORI POI (RESTAURANT, GAS, ATM, LAGI -> SENARAI BAWAH)
  // - Berasaskan jenis kemudahan (amenity tags) dalam radius 10 km (dan syarat khas setiap kategori)
  // - Memaparkan hasil pada senarai bawah sahaja
  // - Tidak pernah menyentuh atau merosakkan state Enjin 1 (Choose destination)
  // ============================================================================
  async function handleClickPoiIcon(
    item: (typeof QUICK_SEARCH_ROW_ICONS)[number]
  ) {
    if (item.savedKey) {
      const existingSaved = savedPlaces[item.savedKey];
      if (existingSaved) {
        handlePickPlaceFromPoiList(existingSaved);
      } else {
        openEditSavedPlaceModal(item.savedKey);
      }
      return;
    }

    if (item.id === 'more') {
      setIsMoreModalOpen(true);
      return;
    }

    if (selectedPoiId === item.id) {
      poiAbortControllerRef.current?.abort();
      setSelectedPoiId(null);
      setActiveCategoryLabel('');
      setCategoryPoiPlaces([]);
      setPoiRadiusTier(null);
      setLoadingCategoryPoi(false);
      setPoiStageText('');
      setPoiError('');
      return;
    }

    poiAbortControllerRef.current?.abort();
    const controller = new AbortController();
    poiAbortControllerRef.current = controller;

    setFloatingDropdownField(null);
    setSelectedPoiId(item.id);
    setActiveCategoryLabel(item.ariaLabel);
    setCategoryPoiPlaces([]);
    setPoiRadiusTier('Radius 10 km²');
    setLoadingCategoryPoi(true);
    setPoiError('');
    setPoiStageText(`Mencari data ${item.ariaLabel} dalam radius 10 km²...`);

    if (isAutoLandscape) {
      window.setTimeout(() => {
        poiListSectionRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }, 80);
    }

    try {
      const res = await searchPoiByCategory(
        item.id,
        item.query,
        referenceLat,
        referenceLon,
        controller.signal,
        (msg) => setPoiStageText(msg)
      );
      if (controller.signal.aborted) return;
      setCategoryPoiPlaces(res.places);
      setPoiRadiusTier(res.radiusTier);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setCategoryPoiPlaces([]);
    } finally {
      if (!controller.signal.aborted) {
        setLoadingCategoryPoi(false);
        setPoiStageText('');
      }
    }
  }

  // Fungsi Enjin 2 apabila kategori di dalam modal "Lagi" dipilih
  async function handleSelectMoreSubcategory(
    label: string,
    searchTerm: string,
    fallbackKey: string,
    categoryId?: QuickPoiId
  ) {
    poiAbortControllerRef.current?.abort();
    const controller = new AbortController();
    poiAbortControllerRef.current = controller;

    setIsMoreModalOpen(false);
    setFloatingDropdownField(null);
    setSelectedPoiId(categoryId || 'more');
    setActiveCategoryLabel(label);
    setCategoryPoiPlaces([]);
    setPoiRadiusTier(
      fallbackKey === 'ev_charging' ? 'Radius 40 km²' : 'Radius 10 km²'
    );
    setLoadingCategoryPoi(true);
    setPoiError('');
    setPoiStageText(`Mencari data ${label}...`);

    if (isAutoLandscape) {
      window.setTimeout(() => {
        poiListSectionRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }, 80);
    }

    try {
      const res = await searchPoiByCategory(
        fallbackKey,
        searchTerm,
        referenceLat,
        referenceLon,
        controller.signal,
        (msg) => setPoiStageText(msg)
      );
      if (controller.signal.aborted) return;
      setCategoryPoiPlaces(res.places);
      setPoiRadiusTier(res.radiusTier);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setCategoryPoiPlaces([]);
    } finally {
      if (!controller.signal.aborted) {
        setLoadingCategoryPoi(false);
        setPoiStageText('');
      }
    }
  }

  // Pilihan tempat daripada Kotak Pop-up Terapung (Enjin 1: Choose destination / Start / Add stop)
  function handlePickPlaceFromPopup(place: Place) {
    saveToSearchHistory(place);
    if (activeField === 'start') {
      onSelectStart(place);
      setStartText(place.shortName || place.name);
      if (!destination) setActiveField('destination');
    } else if (activeField === 'waypoint') {
      onSelectWaypoint(place);
      setWaypointText(place.shortName || place.name);
      if (!destination) setActiveField('destination');
    } else {
      onSelectDestination(place);
      setDestText(place.shortName || place.name);
      if (isYourLocationPlace(start)) {
        onDoneToMap();
      }
    }
    setFloatingDropdownField(null);
    setChooseDestPopupResults([]);
    setChooseDestRadiusTier(null);
  }

  // Pilihan tempat daripada Senarai Bawah (Enjin 2: Ikon Kategori POI atau Senarai Lalai)
  function handlePickPlaceFromPoiList(place: Place) {
    saveToSearchHistory(place);
    if (activeField === 'start') {
      onSelectStart(place);
      setStartText(place.shortName || place.name);
      if (!destination) setActiveField('destination');
    } else if (activeField === 'waypoint') {
      onSelectWaypoint(place);
      setWaypointText(place.shortName || place.name);
      if (!destination) setActiveField('destination');
    } else {
      onSelectDestination(place);
      setDestText(place.shortName || place.name);
      if (isYourLocationPlace(start)) {
        onDoneToMap();
      }
    }
    setFloatingDropdownField(null);
  }

  function handlePickPlace(place: Place) {
    handlePickPlaceFromPoiList(place);
  }

  function handlePressDone() {
    const trimmedStart = startText.trim();
    const trimmedDest = destText.trim();
    const allPresetPool = isUnlimitedReviewSearch
      ? [...MALAYSIA_PRESET_PLACES, ...GLOBAL_TRAVEL_PRESET_PLACES]
      : MALAYSIA_PRESET_PLACES;

    if (
      trimmedStart &&
      trimmedStart.toLowerCase() !== 'your location' &&
      (!start || isYourLocationPlace(start))
    ) {
      const q = trimmedStart.toLowerCase();
      const matchedStart =
        (activeField === 'start' &&
          (chooseDestPopupResults[0] || floatingDropdownResults[0])) ||
        [...MALAYSIA_PRESET_PLACES, ...GLOBAL_TRAVEL_PRESET_PLACES].find(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            (p.shortName && p.shortName.toLowerCase().includes(q)) ||
            (p.subtitle && p.subtitle.toLowerCase().includes(q))
        ) ||
        chooseDestPopupResults[0] ||
        floatingDropdownResults[0];
      if (matchedStart) {
        onSelectStart(matchedStart);
      } else {
        onSelectStart(null);
      }
    } else if (!trimmedStart && isYourLocationPlace(start)) {
      onSelectStart(null);
    }

    if (trimmedDest && !destination) {
      const q = trimmedDest.toLowerCase();
      const matchedDest =
        (activeField === 'destination' &&
          (chooseDestPopupResults[0] || floatingDropdownResults[0])) ||
        allPresetPool.find(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            (p.shortName && p.shortName.toLowerCase().includes(q)) ||
            (p.subtitle && p.subtitle.toLowerCase().includes(q))
        ) ||
        chooseDestPopupResults[0] ||
        floatingDropdownResults[0];
      if (matchedDest) {
        onSelectDestination(matchedDest);
      }
    }

    setFloatingDropdownField(null);
    onDoneToMap();
  }

  // Fungsi khas untuk butang "Current Location" (di dalam dropdown bar carian Your Location)
  function handleClickCurrentLocationButton() {
    const livePlace: Place = {
      id: 'current-gps-location',
      name: 'Lokasi GPS Saya (Current Location)',
      shortName: 'Lokasi GPS Saya',
      subtitle: `${gpsLat.toFixed(4)}, ${gpsLon.toFixed(4)}`,
      lat: gpsLat,
      lon: gpsLon,
    };

    onSelectStart(livePlace);
    setStartText('Your location');
    onUseCurrentLocationAsStart();
    setFloatingDropdownField(null);
    if (!destination) {
      setActiveField('destination');
    }
  }

  // Untuk senarai lalai (apabila belum menaip atau memilih kategori):
  // - Jika Your location TIDAK ditetapkan: buka radius tanpa had (termasuk destinasi global & Malaysia)
  // - Jika Your location ditetapkan: keutamaan negara GPS dalam had kenderaan (2000km kereta / 5000km motosikal / 11000km basikal & jalan kaki)
  const defaultProgressivePreset = useMemo(() => {
    if (!isYourLocationActive) {
      const combinedGlobal = [
        ...MALAYSIA_PRESET_PLACES,
        ...GLOBAL_TRAVEL_PRESET_PLACES,
      ];
      return {
        places: combinedGlobal,
        tier: 'Radius Tanpa Had (Global)' as RadiusTierLabel,
      };
    }

    const withDist = MALAYSIA_PRESET_PLACES.map((p) => ({
      place: p,
      dist: getDistanceMeters(referenceLat, referenceLon, p.lat, p.lon),
    }))
      .filter((i) => i.dist <= maxVehicleRadiusMeters)
      .sort((a, b) => a.dist - b.dist);

    return {
      places: withDist.map((i) => i.place),
      tier: vehicleRadiusTierLabel,
    };
  }, [
    isYourLocationActive,
    referenceLat,
    referenceLon,
    maxVehicleRadiusMeters,
    vehicleRadiusTierLabel,
  ]);

  // ============================================================================
  // ENJIN 1: HASIL KOTAK POP-UP TERAPUNG (CHOOSE DESTINATION / START / ADD STOP)
  // ============================================================================
  const floatingDropdownResults = useMemo(() => {
    const q = activeQuery.trim();
    const isDefaultQuery = !q || q.toLowerCase() === 'your location';

    if (isDefaultQuery) {
      if (isUnlimitedReviewSearch) {
        return [...MALAYSIA_PRESET_PLACES, ...GLOBAL_TRAVEL_PRESET_PLACES].slice(0, 10);
      }
      return MALAYSIA_PRESET_PLACES.slice(0, 10);
    }

    return chooseDestPopupResults.slice(0, 30);
  }, [activeQuery, chooseDestPopupResults, isUnlimitedReviewSearch]);

  // ============================================================================
  // ENJIN 2: SENARAI BAWAH KHUSUS IKON KATEGORI POI (RESTAURANT, GAS, ATM, LAGI)
  // - Hanya memaparkan hasil kategori POI (amenity tags) atau senarai lalai
  // - Jarak Haversine dikira secara memoized hanya apabila senarai dibuka atau pengguna bergerak > 50m
  // ============================================================================
  const displayedBottomPoiList = selectedPoiId
    ? categoryPoiPlaces
    : defaultProgressivePreset.places;

  const displayedBottomPoiListWithDistance = useMemo(
    () =>
      displayedBottomPoiList.map((place) => {
        const distMeters =
          place.distanceMeters ??
          getDistanceMeters(referenceLat, referenceLon, place.lat, place.lon);
        return {
          place,
          distLabel: formatDistance(distMeters),
        };
      }),
    [displayedBottomPoiList, referenceLat, referenceLon]
  );

  const floatingDropdownResultsWithDistance = useMemo(
    () =>
      floatingDropdownResults.map((place) => {
        const distMeters =
          place.distanceMeters ??
          getDistanceMeters(referenceLat, referenceLon, place.lat, place.lon);
        return {
          place,
          distLabel: formatDistance(distMeters),
        };
      }),
    [floatingDropdownResults, referenceLat, referenceLon]
  );

  const activeTierBadge = isUnlimitedReviewSearch
    ? 'Radius Tanpa Had (Global)'
    : chooseDestRadiusTier || defaultProgressivePreset.tier;

  // Komponen Kotak Pop-up Terapung (Floating Dropdown) khusus untuk Enjin 1 (Choose destination, Add stop, Your location)
  function renderFloatingDropdown(field: 'start' | 'waypoint' | 'destination') {
    const trimmed = activeQuery.trim();
    const currentSelected =
      field === 'start'
        ? start
        : field === 'waypoint'
        ? waypoint
        : destination;
    const isCurrentSelectedTitle =
      Boolean(currentSelected) &&
      (trimmed === currentSelected?.shortName || trimmed === currentSelected?.name);

    const hasSearchQuery =
      trimmed.length >= 2 &&
      trimmed.toLowerCase() !== 'your location' &&
      !isCurrentSelectedTitle;

    const isStillSearchingOrPending =
      chooseDestSearching || completedSearchQuery !== trimmed;

    const isShowing =
      floatingDropdownField === field &&
      (field === 'start' || hasSearchQuery);

    if (!isShowing) return null;

    return (
      <div className="absolute left-0 right-0 top-full mt-1.5 z-50 rounded-2xl bg-white border-2 border-slate-800 shadow-[0_18px_45px_rgba(15,23,42,0.35)] overflow-hidden">
        {/* Butang "Current Location" khusus di dalam dropdown Your Location (field === 'start') */}
        {field === 'start' && (
          <div className="p-2.5 bg-[#f4f2ed] border-b border-slate-300 flex items-center justify-between gap-2">
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                handleClickCurrentLocationButton();
              }}
              onClick={handleClickCurrentLocationButton}
              className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border-[1.6px] border-slate-700 bg-white hover:bg-emerald-50 hover:border-emerald-700 text-slate-900 hover:text-emerald-950 font-bold text-xs sm:text-sm shadow-xs active:scale-[0.99] transition-all cursor-pointer"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-full bg-emerald-100 border border-emerald-600 flex items-center justify-center shrink-0">
                  <LocateFixed size={16} className="text-emerald-700" />
                </span>
                <span className="text-left min-w-0">
                  <span className="block font-extrabold text-sm text-slate-900">
                    Current Location
                  </span>
                  <span className="block text-[11px] font-medium text-slate-500 truncate">
                    Reset semula ke Lokasi GPS Semasa untuk navigasi sebenar
                  </span>
                </span>
              </span>
              <span className="px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[10px] font-extrabold uppercase tracking-wider shrink-0">
                Guna GPS
              </span>
            </button>
          </div>
        )}

        {/* Hasil Carian Teks Nama Tempat (Kotak Pop-up Terapung Enjin 1) */}
        {hasSearchQuery && (
          <div className="max-h-[38dvh] overflow-y-auto divide-y divide-slate-200 bg-white">
            {isStillSearchingOrPending && (
              <div className="px-3.5 py-2 bg-amber-50/90 border-b border-amber-200 text-[11px] text-slate-700 flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 truncate">
                  <Loader2 size={13} className="animate-spin text-blue-600 shrink-0" />
                  <span className="truncate">
                    {chooseDestStageText || `Mencari "${trimmed}"...`}
                  </span>
                </span>
                <span className="text-[10px] font-bold text-emerald-800 shrink-0">
                  {activeTierBadge}
                </span>
              </div>
            )}

            {!isStillSearchingOrPending && floatingDropdownResultsWithDistance.length === 0 ? (
              <div className="px-4 py-3 text-xs font-semibold text-slate-600">
                Tiada lokasi ditemui untuk carian ini
              </div>
            ) : (
              floatingDropdownResultsWithDistance.map(({ place, distLabel }, idx) => {
                return (
                  <button
                    key={`float-${place.id || idx}-${place.lat}-${place.lon}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handlePickPlaceFromPopup(place);
                    }}
                    onClick={() => handlePickPlaceFromPopup(place)}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-blue-50/80 active:bg-blue-100 flex items-center gap-3 transition-colors cursor-pointer"
                  >
                    <div className="w-9 h-9 rounded-full bg-slate-100 border border-slate-400 flex flex-col items-center justify-center shrink-0">
                      <MapPin size={15} className="text-blue-700" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {place.shortName || place.name}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {place.subtitle || place.name}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-[11px] font-mono font-bold text-emerald-700 block">
                        {distLabel}
                      </span>
                      <ArrowUpLeft size={15} className="text-slate-500 ml-auto mt-0.5" />
                    </div>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      onClick={isFloating ? onBackToMenu : undefined}
      className={
        isFloating
          ? 'font-arial fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-xs p-3 sm:p-5 text-slate-900 select-none overflow-hidden'
          : isAutoLandscape
          ? 'fixed top-0 bottom-0 left-0 w-1/3 min-w-[300px] z-40 flex flex-col bg-[#faf8f4] text-slate-900 border-r-2 border-slate-300 shadow-[10px_0_32px_rgba(15,23,42,0.35)] select-none overflow-hidden'
          : 'fixed inset-0 z-40 flex flex-col bg-[#faf8f4] text-slate-900 select-none overflow-hidden'
      }
    >
      <div
        onClick={(e) => {
          if (isFloating) e.stopPropagation();
        }}
        className={
          isFloating
            ? 'w-full max-w-xl h-[86dvh] rounded-3xl flex flex-col bg-[#faf8f4] shadow-2xl border-2 border-slate-300 overflow-hidden animate-in fade-in zoom-in-95 duration-150'
            : isAutoLandscape
            ? 'w-full h-full flex flex-col bg-[#faf8f4] overflow-y-auto overscroll-y-contain touch-pan-y [-webkit-overflow-scrolling:touch]'
            : 'w-full max-w-xl mx-auto h-full flex flex-col bg-[#faf8f4] shadow-2xl border-x border-slate-200/80'
        }
      >
        {/* 1. BAR ATAS: "Tempat Dituju" */}
        <header className="relative flex items-center justify-between px-4 py-3 bg-[#faf8f4] border-b border-slate-200 shrink-0 z-40">
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={onBackToMenu}
              aria-label="Kembali"
              className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-slate-200/60 text-[#4a7ba6] transition-colors"
            >
              <ArrowLeft size={24} className="stroke-[2.2]" />
            </button>
            <h1 className="text-xl font-bold tracking-tight text-slate-800">
              Tempat Dituju
            </h1>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label="Menu pilihan laluan"
              className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-slate-200/60 text-[#4a7ba6] transition-colors"
            >
              <MoreVertical size={22} />
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-1 w-52 rounded-2xl bg-white shadow-xl border border-slate-200 py-1.5 z-50 text-sm">
                <button
                  type="button"
                  onClick={() => {
                    onUseCurrentLocationAsStart();
                    setMenuOpen(false);
                  }}
                  className="w-full text-left px-4 py-2.5 hover:bg-slate-100 text-slate-800 font-medium"
                >
                  Guna Lokasi GPS Semasa
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSwapStartAndDestination();
                    setMenuOpen(false);
                  }}
                  className="w-full text-left px-4 py-2.5 hover:bg-slate-100 text-slate-800 font-medium"
                >
                  Songsangkan Mula & Destinasi
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearAllRoute();
                    setShowAddStop(false);
                    setMenuOpen(false);
                  }}
                  className="w-full text-left px-4 py-2.5 hover:bg-red-50 text-red-600 font-medium"
                >
                  Kosongkan Semua
                </button>
              </div>
            )}
          </div>
        </header>

        {/* 2. JALUR LATAR PETA + KAD INPUT 3-BARIS (DENGAN FLOATING DROPDOWN DI ATAS KEYBOARD) */}
        <div
          className="relative z-30 px-3.5 py-2.5 border-b border-slate-300 shrink-0"
          style={{
            backgroundImage:
              'linear-gradient(135deg, #e8f2d8 0%, #f7f3e3 45%, #cbe7f5 100%)',
          }}
        >
          {/* Corak Garisan Jalan Halus di Belakang Kad */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden opacity-45">
            <svg viewBox="0 0 500 220" className="w-full h-full preserve-3d">
              <path d="M-20,40 L520,180" stroke="#f4c56d" strokeWidth="8" fill="none" />
              <path d="M80,-10 L260,230" stroke="#ffffff" strokeWidth="6" fill="none" />
              <path d="M320,-10 L440,230" stroke="#e5989b" strokeWidth="7" fill="none" />
              <text
                x="355"
                y="212"
                fill="#475569"
                fontSize="15"
                fontWeight="600"
              >
                Malacca
              </text>
              <circle cx="344" cy="207" r="4.5" fill="#ef4444" stroke="#334155" strokeWidth="1.5" />
            </svg>
          </div>

          {/* Kad Putih Berbingkai Gelap (overflow-visible supaya Floating Dropdown terapung bebas) */}
          <div className="relative z-20 rounded-2xl bg-[#fcfbf9] border-[1.8px] border-slate-700 shadow-md overflow-visible">
            <div className="px-3.5 pt-2.5 pb-2">
              {/* BARIS 1: Your location / Lokasi Mula */}
              <div className="relative flex items-center gap-3 min-h-[42px]">
                <button
                  type="button"
                  onClick={onBackToMenu}
                  aria-label="Kembali"
                  className="text-slate-700 hover:text-slate-950 p-1 shrink-0"
                >
                  <ArrowLeft size={20} />
                </button>

                <button
                  type="button"
                  onClick={onUseCurrentLocationAsStart}
                  title="Guna Lokasi GPS Anda"
                  className="w-4 h-4 rounded-full bg-[#5b8bd0] border-[1.5px] border-slate-700 shrink-0"
                />

                <div className="flex-1 flex items-center border-b border-slate-300 pb-1">
                  <input
                    type="text"
                    value={startText}
                    onClick={() => {
                      setActiveField('start');
                      setFloatingDropdownField('start');
                    }}
                    onFocus={() => {
                      setActiveField('start');
                      setFloatingDropdownField('start');
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      setActiveField('start');
                      setFloatingDropdownField('start');
                      setStartText(val);
                      if (
                        val.trim().toLowerCase() !== 'your location' &&
                        isYourLocationPlace(start)
                      ) {
                        onSelectStart(null);
                      }
                    }}
                    placeholder="Your location"
                    className="w-full bg-transparent text-base font-medium text-slate-800 placeholder:text-slate-500 focus:outline-none"
                  />

                  <button
                    type="button"
                    onClick={onSwapStartAndDestination}
                    title="Susun semula"
                    className="px-2 text-slate-600 hover:text-slate-900"
                  >
                    <Equal size={20} />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setStartText('');
                      onSelectStart(null);
                      setActiveField('start');
                      setFloatingDropdownField('start');
                    }}
                    aria-label="Kosongkan lokasi mula"
                    className="p-1 text-slate-700 hover:text-slate-950"
                  >
                    <X size={19} />
                  </button>
                </div>

                {/* Floating Dropdown untuk Start */}
                {renderFloatingDropdown('start')}
              </div>

              {/* BARIS 2: Input Perhentian "Sehenti" (Hanya dipaparkan apabila dipilih daripada menu X di sisi Choose Destination) */}
              {showAddStop && (
                <>
                  <div className="pl-10 -my-1 flex flex-col gap-1">
                    <span className="w-1 h-1 rounded-full bg-slate-500" />
                    <span className="w-1 h-1 rounded-full bg-slate-500" />
                    <span className="w-1 h-1 rounded-full bg-slate-500" />
                  </div>

                  <div className="relative flex items-center gap-3 min-h-[42px] pl-8">
                    <div className="w-5 h-5 rounded-full border-[1.8px] border-slate-700 flex items-center justify-center text-xs font-bold text-slate-800 shrink-0">
                      A
                    </div>

                    <div className="flex-1 flex items-center border-b border-slate-300 pb-1">
                      <input
                        type="text"
                        value={waypointText}
                        autoFocus={activeField === 'waypoint'}
                        onClick={() => {
                          if (activeField !== 'waypoint') setChooseDestPopupResults([]);
                          setActiveField('waypoint');
                          setFloatingDropdownField('waypoint');
                        }}
                        onFocus={() => {
                          if (activeField !== 'waypoint') setChooseDestPopupResults([]);
                          setActiveField('waypoint');
                          setFloatingDropdownField('waypoint');
                        }}
                        onChange={(e) => {
                          setActiveField('waypoint');
                          setFloatingDropdownField('waypoint');
                          setWaypointText(e.target.value);
                        }}
                        placeholder="Add stop (e.g. Ayer Keroh)"
                        className="w-full bg-transparent text-base font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none"
                      />

                      <button
                        type="button"
                        onClick={() => {
                          const temp = waypoint;
                          onSelectWaypoint(destination);
                          onSelectDestination(temp);
                        }}
                        title="Tukar turutan perhentian"
                        className="px-2 text-slate-600 hover:text-slate-900"
                      >
                        <Equal size={20} />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setWaypointText('');
                          onSelectWaypoint(null);
                          setShowAddStop(false);
                          setActiveField('destination');
                          setFloatingDropdownField(null);
                        }}
                        aria-label="Tutup dan kosongkan perhentian A"
                        className="p-1 text-slate-700 hover:text-slate-950"
                      >
                        <X size={19} />
                      </button>
                    </div>

                    {/* Floating Dropdown untuk Add Stop (Waypoint) */}
                    {renderFloatingDropdown('waypoint')}
                  </div>
                </>
              )}

              {/* Titik Menegak Sebelum Choose Destination */}
              <div className="pl-10 -my-1 flex flex-col gap-1">
                <span className="w-1 h-1 rounded-full bg-slate-500" />
                <span className="w-1 h-1 rounded-full bg-slate-500" />
                <span className="w-1 h-1 rounded-full bg-slate-500" />
              </div>

              {/* BARIS 3: Choose destination (Dengan tanda X di sisi yang membuka dropdown ringkas "Hapus" & "Sehenti") */}
              <div className="relative flex items-center gap-3 min-h-[46px] pl-8 pt-1">
                <div className="w-5 h-5 flex items-center justify-center text-[#d96b59] shrink-0">
                  <MapPin size={20} className="fill-[#e07a68] text-slate-800" />
                </div>

                <div
                  className={`relative flex-1 flex items-center px-2.5 py-1.5 transition-all ${
                    showDestXMenu ? 'z-[150]' : 'z-30'
                  } ${
                    activeField === 'destination'
                      ? 'border border-slate-600 bg-white'
                      : 'border border-transparent'
                  }`}
                >
                  {activeField === 'destination' && (
                    <>
                      <span className="pointer-events-none absolute -top-1.5 -left-1.5 w-2.5 h-2.5 bg-[#e07a68] border border-slate-800 rounded-[2px]" />
                      <span className="pointer-events-none absolute -bottom-1.5 -left-1.5 w-2.5 h-2.5 bg-[#e07a68] border border-slate-800 rounded-[2px]" />
                      <span className="pointer-events-none absolute -top-1.5 -right-1.5 w-2.5 h-2.5 bg-[#e07a68] border border-slate-800 rounded-[2px]" />
                      <span className="pointer-events-none absolute -bottom-1.5 -right-1.5 w-2.5 h-2.5 bg-[#e07a68] border border-slate-800 rounded-[2px]" />
                    </>
                  )}

                  <input
                    type="text"
                    value={destText}
                    onClick={() => {
                      if (activeField !== 'destination') setChooseDestPopupResults([]);
                      setActiveField('destination');
                      setFloatingDropdownField('destination');
                      setShowDestXMenu(false);
                    }}
                    onFocus={() => {
                      if (activeField !== 'destination') setChooseDestPopupResults([]);
                      setActiveField('destination');
                      setFloatingDropdownField('destination');
                      setShowDestXMenu(false);
                    }}
                    onChange={(e) => {
                      setActiveField('destination');
                      setFloatingDropdownField('destination');
                      setDestText(e.target.value);
                      setShowDestXMenu(false);
                    }}
                    placeholder="Choose destination"
                    className="w-full bg-transparent text-base font-medium text-slate-800 placeholder:text-slate-500 focus:outline-none"
                  />

                  <button
                    type="button"
                    onClick={onSwapStartAndDestination}
                    title="Susun semula destinasi"
                    className="px-1.5 text-slate-600 hover:text-slate-900"
                  >
                    <Equal size={20} />
                  </button>

                  {/* Tanda X di sisi Choose Destination: Apabila ditekan, keluar dropdown ringkas "Hapus" & "Sehenti" PALING DI ATAS (z-[200]) */}
                  <div className="relative z-[160]">
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowDestXMenu((prev) => !prev);
                      }}
                      aria-label="Pilihan Hapus atau Sehenti"
                      title="Hapus atau tambah Sehenti"
                      className="p-1 text-slate-700 hover:text-slate-950 rounded-md hover:bg-slate-200/60 transition-colors cursor-pointer"
                    >
                      <X size={19} />
                    </button>

                    {showDestXMenu && (
                      <>
                        <div
                          className="fixed inset-0 z-[190]"
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowDestXMenu(false);
                          }}
                          aria-hidden="true"
                        />
                        <div
                          role="menu"
                          aria-label="Menu Hapus dan Sehenti"
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-0 top-full mt-1.5 w-40 rounded-xl bg-white shadow-[0_16px_40px_rgba(15,23,42,0.45)] border-2 border-slate-800 py-1 z-[200] text-xs font-extrabold overflow-hidden animate-in fade-in zoom-in-95 duration-100"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setDestText('');
                              onSelectDestination(null);
                              setChooseDestPopupResults([]);
                              setActiveField('destination');
                              setFloatingDropdownField('destination');
                              setShowDestXMenu(false);
                            }}
                            onClick={() => {
                              setDestText('');
                              onSelectDestination(null);
                              setChooseDestPopupResults([]);
                              setActiveField('destination');
                              setFloatingDropdownField('destination');
                              setShowDestXMenu(false);
                            }}
                            className="w-full text-left px-3.5 py-2.5 hover:bg-red-50 active:bg-red-100 text-red-600 flex items-center gap-2 transition-colors cursor-pointer"
                          >
                            <Trash2 size={14} className="shrink-0" />
                            <span>Hapus</span>
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setShowAddStop(true);
                              setActiveField('waypoint');
                              setFloatingDropdownField('waypoint');
                              setShowDestXMenu(false);
                            }}
                            onClick={() => {
                              setShowAddStop(true);
                              setActiveField('waypoint');
                              setFloatingDropdownField('waypoint');
                              setShowDestXMenu(false);
                            }}
                            className="w-full text-left px-3.5 py-2.5 hover:bg-slate-100 active:bg-slate-200 text-slate-800 border-t border-slate-200 flex items-center gap-2 transition-colors cursor-pointer"
                          >
                            <span className="w-3.5 h-3.5 rounded-full bg-amber-400 text-slate-950 flex items-center justify-center text-[11px] font-black leading-none shrink-0">
                              +
                            </span>
                            <span>Sehenti</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Floating Dropdown untuk Choose Destination */}
                {renderFloatingDropdown('destination')}
              </div>
            </div>

            {/* BARIS BAWAH KAD: "Total trip: 17 min (14 km)" & "Done" */}
            <div className="border-t border-slate-400 px-4 py-2 bg-[#fcfbf9] rounded-b-2xl flex items-center justify-between">
              <div className="text-sm sm:text-base font-medium text-slate-800">
                {loadingRoute ? (
                  <span className="flex items-center gap-2 text-slate-600">
                    <Loader2 size={16} className="animate-spin text-blue-600" />
                    Mengira laluan...
                  </span>
                ) : route ? (
                  <span>
                    Total trip:{' '}
                    <strong className="font-semibold">
                      {formatDuration(route.duration)} ({formatDistance(route.distance)})
                    </strong>
                  </span>
                ) : start && (destination || waypoint) ? (
                  <span>Sedia untuk mengira laluan</span>
                ) : (
                  <span className="text-slate-500">
                    Pilih destinasi di bawah atau taip carian
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handlePressDone}
                className="px-3 py-1 rounded-lg text-base font-semibold text-slate-700 hover:text-slate-950 hover:bg-slate-200/60 transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>

        {/* 3. MENU CARIAN PANTAS: Home (Set Manual & Save), Office (Set Manual & Save), Restaurant, Gas, ATM & Lagi (Dot 3) */}
        <div
          aria-label="Menu Carian Pantas"
          className="px-3.5 py-2.5 bg-[#f3f0ea] border-b border-slate-300 shrink-0"
        >
          <div className="grid grid-cols-6 gap-1.5 items-start justify-items-center">
            {QUICK_SEARCH_ROW_ICONS.map((item) => {
              const Icon = item.icon;
              const savedPlace = item.savedKey ? savedPlaces[item.savedKey] : null;
              const isSelected =
                selectedPoiId === item.id ||
                (item.id === 'more' &&
                  selectedPoiId !== null &&
                  !['restaurant', 'gas', 'atm'].includes(selectedPoiId));

              return (
                <div
                  key={item.id}
                  className="relative flex flex-col items-center gap-1 w-full"
                >
                  <button
                    type="button"
                    onClick={() => handleClickPoiIcon(item)}
                    aria-label={item.ariaLabel}
                    title={
                      item.savedKey
                        ? savedPlace
                          ? `${item.label}: ${savedPlace.shortName || savedPlace.name}`
                          : `Tetapkan & Simpan ${item.label}`
                        : item.ariaLabel
                    }
                    className="flex flex-col items-center gap-1 group w-full cursor-pointer"
                  >
                    <div
                      className={`relative w-10 h-10 sm:w-11 sm:h-11 rounded-full border-[1.6px] flex items-center justify-center shadow-xs transition-all group-active:scale-90 ${
                        isSelected
                          ? item.activeBg
                          : item.savedKey && savedPlace
                          ? 'bg-emerald-50 border-emerald-600 text-emerald-800'
                          : `bg-white group-hover:bg-slate-100 border-slate-500 ${item.iconColor}`
                      }`}
                    >
                      <Icon size={18} className="stroke-[2.2]" />
                    </div>
                    <span
                      className={`text-[10px] sm:text-[11px] leading-tight text-center font-bold line-clamp-1 ${
                        isSelected ? 'text-slate-950 font-extrabold' : 'text-slate-700'
                      }`}
                    >
                      {item.label}
                    </span>
                    {item.savedKey && (
                      <span className="text-[9px] leading-none text-slate-500 font-semibold truncate max-w-[54px]">
                        {savedPlace
                          ? savedPlace.shortName || savedPlace.name
                          : 'Set / Save'}
                      </span>
                    )}
                  </button>

                  {/* Butang kecil Edit/Set Manual untuk Home & Office */}
                  {item.savedKey && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditSavedPlaceModal(item.savedKey!);
                      }}
                      title={`Set secara manual & simpan ${item.label}`}
                      aria-label={`Set ${item.label}`}
                      className="absolute -top-1 right-1 sm:right-2 w-5 h-5 rounded-full bg-slate-900 hover:bg-emerald-700 text-white flex items-center justify-center shadow-xs cursor-pointer"
                    >
                      <Pencil size={10} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Maklumat Mod Radius Semasa: Tanpa Had (Tanpa Your Location) vs Had Kenderaan & Keutamaan Negara GPS */}
          <div className="mt-2 pt-1.5 border-t border-slate-200/80 flex items-center justify-between text-[11px] text-slate-600 px-1">
            <span className="truncate">
              {selectedPoiId && activeCategoryLabel ? (
                <>
                  POI: <strong className="text-slate-900">{activeCategoryLabel}</strong> ({displayedBottomPoiList.length} senarai) ·{' '}
                </>
              ) : !isYourLocationActive ? (
                <>Mod Semakan Laluan (Tanpa Your Location) · </>
              ) : (
                <>Keutamaan {gpsCountry.nameMs} · </>
              )}
              <span
                className={`font-semibold ${
                  !isYourLocationActive ? 'text-amber-700' : 'text-emerald-800'
                }`}
              >
                {selectedPoiId ? (poiRadiusTier || 'Radius 10 km²') : activeTierBadge}
              </span>
            </span>

            {selectedPoiId && (
              <button
                type="button"
                onClick={() => {
                  poiAbortControllerRef.current?.abort();
                  setSelectedPoiId(null);
                  setActiveCategoryLabel('');
                  setCategoryPoiPlaces([]);
                  setPoiRadiusTier(null);
                  setLoadingCategoryPoi(false);
                  setPoiStageText('');
                  setPoiError('');
                }}
                className="text-blue-700 hover:underline font-bold flex items-center gap-1 shrink-0 ml-2 cursor-pointer"
              >
                <X size={13} />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Mesej Ralat Jika Ada */}
        {(error || poiError || chooseDestError) && (
          <div className="px-4 py-2 bg-red-50 border-b border-red-200 text-xs text-red-700">
            {error || poiError || chooseDestError}
          </div>
        )}

        {/* 4. SENARAI BAWAH KHUSUS IKON KATEGORI POI (ENJIN 2 - TERASING SEPENUHNYA DARIPADA BAR CHOOSE DESTINATION) */}
        <div
          ref={poiListSectionRef}
          className={
            isAutoLandscape
              ? 'divide-y divide-slate-300 bg-[#faf8f4] shrink-0'
              : 'flex-1 overflow-y-auto divide-y divide-slate-300 bg-[#faf8f4]'
          }
          onClick={() => setFloatingDropdownField(null)}
        >
          {/* Baris petunjuk sedang memuatkan carian kategori POI (Enjin 2) */}
          {loadingCategoryPoi && (
            <div className="px-4 py-3 flex items-center gap-3 text-xs sm:text-sm text-slate-700 bg-amber-50/80 border-b border-amber-200">
              <Loader2 size={17} className="animate-spin text-blue-600 shrink-0" />
              <span className="font-medium">
                {poiStageText || `Mencari data sebenar ${activeCategoryLabel} dalam radius 10 km²...`}
              </span>
            </div>
          )}

          {/* Mesej jika carian kategori POI tiada hasil */}
          {selectedPoiId && !loadingCategoryPoi && displayedBottomPoiList.length === 0 && (
            <div className="px-6 py-12 text-center text-slate-500">
              <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-slate-200 flex items-center justify-center text-slate-600">
                <Search size={22} />
              </div>
              <p className="text-base font-bold text-slate-800">
                Tiada lokasi ditemui untuk carian ini
              </p>
              <p className="text-xs text-slate-500 mt-1.5 max-w-xs mx-auto">
                Tiada data OpenStreetMap sebenar ditemui untuk kategori {activeCategoryLabel} dalam kawasan ini.
              </p>
            </div>
          )}

          {/* Senarai Lokasi Bawah (Khusus Ikon Kategori POI & Senarai Lalai) */}
          {displayedBottomPoiListWithDistance.map(({ place, distLabel }, index) => {
            return (
              <button
                key={place.id || `${place.lat}-${place.lon}-${index}`}
                type="button"
                onClick={() => handlePickPlaceFromPoiList(place)}
                className="w-full text-left px-4 py-3.5 hover:bg-slate-200/50 flex items-center gap-4 transition-colors"
              >
                {/* Lajur Kiri: Bulatan Pin + Jarak km di Bawah */}
                <div className="flex flex-col items-center justify-center w-14 shrink-0">
                  <div className="w-11 h-11 rounded-full bg-[#d8dce0] border-[1.5px] border-slate-600 flex items-center justify-center text-slate-800">
                    <MapPin size={20} />
                  </div>
                  <span className="mt-1 text-xs font-medium text-slate-600 font-mono tabular-nums">
                    {distLabel}
                  </span>
                </div>

                {/* Lajur Tengah: Nama Tempat & Sub-Alamat */}
                <div className="flex-1 min-w-0">
                  <p className="text-base sm:text-lg font-semibold text-slate-900 truncate">
                    {place.shortName || place.name}
                  </p>
                  <p className="text-sm sm:text-base text-slate-600 truncate mt-0.5">
                    {place.subtitle || place.name}
                  </p>
                </div>

                {/* Lajur Kanan: Anak Panah Serong (↖) */}
                <ArrowUpLeft size={22} className="text-slate-700 shrink-0" />
              </button>
            );
          })}
        </div>

        {/* 5. BAR BAWAH TETAP: "Choose on map" & "History" (Maksimum 30 carian, tidak expired, FIFO) */}
        <footer className="px-4 sm:px-5 py-3 bg-[#faf8f4] border-t border-slate-300 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onChooseOnMap(activeField)}
            className="flex items-center gap-2.5 sm:gap-3.5 text-slate-800 hover:text-slate-950 font-medium text-base sm:text-lg cursor-pointer transition-colors"
          >
            <MapIcon size={22} className="text-slate-700 shrink-0" />
            <span>Choose on map</span>
          </button>

          <button
            type="button"
            onClick={() => setShowHistoryModal(true)}
            className="flex items-center gap-2 px-3 sm:px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 active:bg-slate-200 text-slate-800 font-semibold text-sm sm:text-base shadow-xs cursor-pointer transition-all active:scale-95"
            title="Sejarah Carian (Maksimum 30 Carian)"
            aria-label="Buka Sejarah Carian"
          >
            <History size={18} className="text-slate-700 shrink-0" />
            <span>History</span>
            {searchHistory.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-slate-200 text-slate-800 text-xs font-bold font-mono">
                {searchHistory.length}
              </span>
            )}
          </button>
        </footer>
      </div>

      {/* MODAL TETAPKAN / UBAH LOKASI KEKAL (HOME, WORK, FAMILY) */}
      {editingSavedKey && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => setEditingSavedKey(null)}
        >
          <div
            className="w-full max-w-lg max-h-[88dvh] rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Modal Home / Work / Family */}
            <div className="flex items-center justify-between px-5 py-4 bg-slate-900 text-white shrink-0">
              <div>
                <h2 className="text-base font-extrabold tracking-tight flex items-center gap-2">
                  <span>
                    Tetapkan Lokasi{' '}
                    {SAVED_PLACE_SLOTS.find((s) => s.key === editingSavedKey)?.label}
                  </span>
                </h2>
                <p className="text-xs text-slate-300 mt-0.5">
                  Disimpan secara kekal & boleh diubah pada bila-bila masa
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingSavedKey(null)}
                aria-label="Tutup modal"
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-3.5">
              {/* Lokasi Semasa Yang Disimpan (Jika Ada) */}
              {savedPlaces[editingSavedKey] && (
                <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                      Lokasi Tersimpan Semasa
                    </p>
                    <p className="text-sm font-extrabold text-slate-900 truncate mt-0.5">
                      {savedPlaces[editingSavedKey]?.shortName ||
                        savedPlaces[editingSavedKey]?.name}
                    </p>
                    <p className="text-xs text-slate-600 truncate">
                      {savedPlaces[editingSavedKey]?.subtitle ||
                        savedPlaces[editingSavedKey]?.name}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const chosen = savedPlaces[editingSavedKey];
                        if (chosen) {
                          onSelectDestination(chosen);
                          setDestText(chosen.shortName || chosen.name);
                          setEditingSavedKey(null);
                          onDoneToMap();
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1"
                    >
                      <Check size={13} />
                      <span>Tuju</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSavedPlace(editingSavedKey)}
                      title="Padam lokasi tersimpan"
                      className="p-2 rounded-xl bg-red-100 hover:bg-red-200 text-red-700 transition-colors"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              )}

              {/* Label / Nama Ringkas Pilihan */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nama Ringkas Pilihan (Opsyenal)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={savedCustomLabel}
                    onChange={(e) => setSavedCustomLabel(e.target.value)}
                    placeholder={`Contoh: ${
                      editingSavedKey === 'home'
                        ? 'Rumah Saya'
                        : editingSavedKey === 'work'
                        ? 'Pejabat / Tempat Kerja'
                        : 'Rumah Keluarga'
                    }`}
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 focus:outline-none focus:border-slate-800"
                  />
                  {savedPlaces[editingSavedKey] && savedCustomLabel.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        const existing = savedPlaces[editingSavedKey];
                        if (existing) {
                          handleSavePlaceForSlot(editingSavedKey, existing);
                        }
                      }}
                      className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold shrink-0"
                    >
                      Simpan Nama
                    </button>
                  )}
                </div>
              </div>

              {/* Pilihan Pantas: Guna Lokasi GPS Semasa atau Destinasi Semasa */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleSaveCurrentGpsToSlot(editingSavedKey)}
                  className="p-2.5 rounded-xl border border-emerald-600 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-950 text-xs font-extrabold flex items-center justify-center gap-2 transition-colors"
                >
                  <LocateFixed size={15} className="text-emerald-700 shrink-0" />
                  <span>Simpan Lokasi GPS Semasa</span>
                </button>

                {destination && (
                  <button
                    type="button"
                    onClick={() =>
                      handleSavePlaceForSlot(editingSavedKey, destination)
                    }
                    className="p-2.5 rounded-xl border border-blue-600 bg-blue-50/70 hover:bg-blue-100 text-blue-950 text-xs font-extrabold flex items-center justify-center gap-2 transition-colors truncate"
                  >
                    <MapPin size={15} className="text-blue-700 shrink-0" />
                    <span className="truncate">
                      Simpan: {destination.shortName || destination.name}
                    </span>
                  </button>
                )}
              </div>

              {/* Kotak Carian Alamat / Lokasi Baharu */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Cari & Pilih Lokasi untuk Disimpan Kekal
                </label>
                <div className="relative flex items-center">
                  <Search
                    size={16}
                    className="absolute left-3 text-slate-400 pointer-events-none"
                  />
                  <input
                    type="text"
                    value={savedSearchQuery}
                    onChange={(e) => setSavedSearchQuery(e.target.value)}
                    placeholder="Taip nama taman, jalan, bandar atau tempat..."
                    autoFocus
                    className="w-full pl-9 pr-9 py-2.5 rounded-xl border-2 border-slate-800 text-sm font-semibold text-slate-900 focus:outline-none"
                  />
                  {savedSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setSavedSearchQuery('')}
                      className="absolute right-2.5 p-1 text-slate-500 hover:text-slate-900"
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>
              </div>

              {/* Senarai Keputusan Carian untuk Disimpan sebagai Home / Work / Family */}
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-slate-50/60">
                {savedSearching && (
                  <div className="px-3.5 py-3 flex items-center gap-2 text-xs text-slate-600">
                    <Loader2 size={15} className="animate-spin text-blue-600" />
                    <span>Mencari lokasi...</span>
                  </div>
                )}

                {savedSearchQuery.trim().length > 0 &&
                !savedSearching &&
                savedSearchResults.length === 0 ? (
                  <div className="px-4 py-3 text-xs font-semibold text-slate-600">
                    Tiada lokasi ditemui untuk carian ini
                  </div>
                ) : (
                  (savedSearchQuery.trim().length > 0
                    ? savedSearchResults
                    : MALAYSIA_PRESET_PLACES
                  ).map((place, idx) => {
                    const dist = getDistanceMeters(
                      referenceLat,
                      referenceLon,
                      place.lat,
                      place.lon
                    );
                    return (
                      <button
                        key={`save-opt-${place.id || idx}`}
                        type="button"
                        onClick={() =>
                          handleSavePlaceForSlot(editingSavedKey, place)
                        }
                        className="w-full text-left px-3.5 py-2.5 hover:bg-blue-50 flex items-center justify-between gap-3 transition-colors"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                            {place.shortName || place.name}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {place.subtitle || place.name}
                          </p>
                        </div>
                        <div className="text-right shrink-0 flex items-center gap-2">
                          <span className="text-[11px] font-mono font-bold text-emerald-700">
                            {formatDistance(dist)}
                          </span>
                          <span className="px-2 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-extrabold">
                            Simpan
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL "LAGI" (DOT 3) — 7 KATEGORI: Bank, Groceries, Shopping, Attractions, Hotel, Masjid & Motorcar Services */}
      {isMoreModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => setIsMoreModalOpen(false)}
        >
          <div
            className="w-full max-w-lg max-h-[86dvh] rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Modal Lagi */}
            <div className="flex items-center justify-between px-5 py-4 bg-slate-900 text-white shrink-0">
              <div>
                <h2 className="text-base font-extrabold tracking-tight">
                  Kategori Carian Pantas (Lagi)
                </h2>
                <p className="text-xs text-slate-300 mt-0.5">
                  Carian POI terdekat dalam radius 10 km² (min 15 senarai) atau 30 km²
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsMoreModalOpen(false)}
                aria-label="Tutup kategori Lagi"
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
              >
                <X size={18} />
              </button>
            </div>

            {/* Senarai 7 Kategori di dalam "Lagi": Bank, Groceries, Shopping, Attractions, Hotel, Masjid, Motorcar Services */}
            <div className="p-4 overflow-y-auto space-y-2.5">
              {LAGI_CATEGORIES.map((cat) => {
                const Icon = cat.icon;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() =>
                      handleSelectMoreSubcategory(
                        cat.title,
                        cat.searchTerm,
                        cat.fallbackKey,
                        cat.id
                      )
                    }
                    className="w-full p-3.5 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-800 text-left flex items-center justify-between gap-3 transition-all cursor-pointer active:scale-[0.99]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${cat.badgeColor}`}
                      >
                        <Icon size={21} />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-extrabold text-slate-900">
                          {cat.title}
                        </h3>
                        <p className="text-xs text-slate-500 truncate mt-0.5">
                          {cat.subtitle}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-bold text-blue-700 shrink-0 flex items-center gap-1">
                      <span>Cari</span>
                      <ArrowUpLeft size={15} />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* MODAL SEJARAH CARIAN (HISTORY) - SEHINGGA 30 REKOD, TIDAK EXPIRED, FIFO */}
      {showHistoryModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="history-dialog-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => setShowHistoryModal(false)}
        >
          <div
            className="w-full max-w-lg max-h-[85dvh] rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl border border-slate-200 flex flex-col overflow-hidden animate-in fade-in slide-in-from-bottom-4 sm:zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Modal Sejarah */}
            <div className="flex items-center justify-between px-5 py-4 bg-slate-900 text-white shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-blue-500/20 text-blue-400 flex items-center justify-center shrink-0">
                  <History size={20} />
                </div>
                <div>
                  <h2
                    id="history-dialog-title"
                    className="text-base sm:text-lg font-black tracking-tight flex items-center gap-2"
                  >
                    <span>Sejarah Carian</span>
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                      {searchHistory.length}/30
                    </span>
                  </h2>
                  <p className="text-[11px] text-slate-300 truncate">
                    Menyimpan 30 carian terbaharu · Tidak luput masa
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                aria-label="Tutup Sejarah"
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Penerangan & Tindakan Kosongkan */}
            <div className="px-5 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-3 text-xs text-slate-600">
              <span>
                {searchHistory.length >= 30
                  ? 'Kapasiti maksimum 30 carian dicapai (Rekod tertua digantikan secara automatik).'
                  : 'Menyimpan sehingga 30 carian. Ketuk mana-mana destinasi untuk memilih.'}
              </span>

              {searchHistory.length > 0 && (
                <button
                  type="button"
                  onClick={clearAllSearchHistory}
                  className="text-red-600 hover:text-red-700 font-bold shrink-0 flex items-center gap-1 cursor-pointer hover:underline"
                >
                  <Trash2 size={13} />
                  <span>Padam Semua</span>
                </button>
              )}
            </div>

            {/* Senarai Sejarah Carian */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-200 p-2">
              {searchHistory.length === 0 ? (
                <div className="py-14 text-center text-slate-500 px-6">
                  <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-slate-100 flex items-center justify-center text-slate-400">
                    <History size={24} />
                  </div>
                  <p className="text-base font-bold text-slate-800">
                    Tiada Sejarah Carian
                  </p>
                  <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                    Destinasi dan lokasi yang anda cari atau pilih akan direkodkan di sini secara automatik sehingga 30 tempat terbaharu.
                  </p>
                </div>
              ) : (
                searchHistory.map((place, idx) => (
                  <div
                    key={`${place.id || `${place.lat}-${place.lon}`}-${idx}`}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl hover:bg-slate-100 transition-colors group cursor-pointer"
                    onClick={() => {
                      handlePickPlace(place);
                      setShowHistoryModal(false);
                    }}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-full bg-slate-200/80 group-hover:bg-blue-100 text-slate-700 group-hover:text-blue-700 flex items-center justify-center shrink-0 transition-colors">
                        <MapPin size={18} />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="text-sm sm:text-base font-bold text-slate-900 truncate">
                            {place.shortName || place.name}
                          </p>
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-slate-200 text-slate-600 shrink-0">
                            #{idx + 1}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 truncate mt-0.5">
                          {place.subtitle || place.name}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeSingleSearchHistory(place);
                        }}
                        title="Padam rekod ini"
                        aria-label="Padam rekod"
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
