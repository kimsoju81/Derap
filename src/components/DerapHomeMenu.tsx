import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  BedDouble,
  Briefcase,
  Building2,
  Check,
  ChevronDown,
  Compass,
  CreditCard,
  Download,
  Fuel,
  Globe,
  HeartPulse,
  Home,
  Landmark,
  Loader2,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Menu,
  Pencil,
  Phone,
  PhoneCall,
  Play,
  Plus,
  Search,
  ShoppingBag,
  ShoppingCart,
  User,
  Utensils,
  Volume2,
  VolumeX,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  DerapSettings,
  GpsPosition,
  Place,
  VoiceGenderType,
  VoiceLanguageType,
  VoicePromptLengthType,
} from '../types/navigation';
import {
  downloadVoicePack,
  getVoicePackSampleText,
  speakTurnByTurn,
  VOICE_PACKS,
  VoicePackInfo,
} from '../utils/voiceGuidance';
import {
  fetchCategoryPOI,
  getInstantSearchMatches,
  MALAYSIA_PRESET_PLACES,
  searchPlaces,
} from '../services/geocoding';
import {
  formatDistance,
  getDistanceMeters,
  isYourLocationPlace,
} from '../services/routing';
import { MapPoiPin } from './MapView';
import { Speedometer } from './Speedometer';

const DERAP_LOGO_URL = '/assets/aistudio/IMG_20261123_114630_42aedfce.png';
const SAVED_PLACES_STORAGE_KEY = 'derap_saved_places_v1';
const SEARCH_HISTORY_STORAGE_KEY = 'derap_search_history_v1';

interface SavedPlacesMap {
  home?: Place | null;
  work?: Place | null;
  family?: Place | null;
}

interface DerapHomeMenuProps {
  onClickLihatPeta: () => void;
  onPickDestinationOnMap?: () => void;
  onOpenPeralatan: () => void;
  onOpenMapPicker?: () => void;
  onSelectQuickDestination?: (place: Place) => void;
  onSelectStartPlace?: (place: Place) => void;
  onResetStartToGps?: () => void;
  onResetRoute?: () => void;
  onSheetOpenChange?: (isOpen: boolean) => void;
  onSwapStartAndDestination?: () => void;
  onSelectWaypoint?: (place: Place | null) => void;
  activeStart?: Place | null;
  activeDestination?: Place | null;
  activeWaypoint?: Place | null;
  onPoiPinsChange?: (pins: MapPoiPin[], categoryId: string | null) => void;
  autoFocusSearchNonce?: number;
  openAddStopNonce?: number;
  gps?: GpsPosition | null;
  voiceEnabled: boolean;
  onToggleVoice: () => void;
  onTestVoice: () => void;
  settings: DerapSettings;
  onUpdateSettings: (partial: Partial<DerapSettings>) => void;
  isAutoLandscape?: boolean;
  onToggleAutoLandscape?: () => void;
}

const EMERGENCY_CONTACTS = [
  {
    name: 'Talian Kecemasan Malaysia (MERS 999)',
    role: 'Polis, Ambulans, Bomba & Penyelamat',
    phone: '999',
  },
  {
    name: 'PLUSLine (Lebuhraya Utara-Selatan)',
    role: 'Bantuan PLUSRonda & Trafik 24 Jam',
    phone: '1800-88-0000',
  },
  {
    name: 'Lembaga Lebuhraya Malaysia (LLM)',
    role: 'Pusat Pengurusan Trafik Lebuhraya',
    phone: '1800-88-7752',
  },
  {
    name: 'LPT-Line (Lebuhraya Pantai Timur)',
    role: 'Bantuan Peronda LPT 1 & LPT 2',
    phone: '1700-81-8700',
  },
  {
    name: 'Jabatan Pengangkutan Jalan (JPJ)',
    role: 'Aduan & Maklumat Jalan Raya',
    phone: '03-8000-8000',
  },
];

type QuickDockId =
  | 'home'
  | 'work'
  | 'warung'
  | 'petrol'
  | 'atm'
  | 'ev'
  | 'bank'
  | 'kedai'
  | 'belibelah'
  | 'merayau'
  | 'hotel'
  | 'masjid'
  | 'bengkel'
  | 'klinik';

// Susunan penuh menu swipe POI seperti rujukan gambar:
// Rumah, Kerja, Warung, Petrol, ATM, EV, Bank, Kedai, Beli-belah, Merayau, Hotel, Masjid, Bengkel, Klinik
const QUICK_DOCK_CATEGORIES: {
  id: QuickDockId;
  label: string;
  labelEn: string;
  poiCategoryId?: string;
  poiQuery?: string;
  icon: typeof Home;
}[] = [
  { id: 'home', label: 'Rumah', labelEn: 'Home', icon: Home },
  { id: 'work', label: 'Kerja', labelEn: 'Work', icon: Briefcase },
  {
    id: 'warung',
    label: 'Warung',
    labelEn: 'Food',
    poiCategoryId: 'restaurant',
    poiQuery: 'restoran',
    icon: Utensils,
  },
  {
    id: 'petrol',
    label: 'Petrol',
    labelEn: 'Petrol',
    poiCategoryId: 'gas',
    poiQuery: 'stesen minyak',
    icon: Fuel,
  },
  {
    id: 'atm',
    label: 'ATM',
    labelEn: 'ATM',
    poiCategoryId: 'atm',
    poiQuery: 'atm',
    icon: CreditCard,
  },
  {
    id: 'ev',
    label: 'EV',
    labelEn: 'EV',
    poiCategoryId: 'ev_charging',
    poiQuery: 'pengecas ev',
    icon: Zap,
  },
  {
    id: 'bank',
    label: 'Bank',
    labelEn: 'Bank',
    poiCategoryId: 'bank',
    poiQuery: 'bank',
    icon: Landmark,
  },
  {
    id: 'kedai',
    label: 'Kedai',
    labelEn: 'Store',
    poiCategoryId: 'groceries',
    poiQuery: 'kedai runcit',
    icon: ShoppingCart,
  },
  {
    id: 'belibelah',
    label: 'Beli-belah',
    labelEn: 'Shopping',
    poiCategoryId: 'shopping',
    poiQuery: 'pusat beli-belah',
    icon: ShoppingBag,
  },
  {
    id: 'merayau',
    label: 'Merayau',
    labelEn: 'Explore',
    poiCategoryId: 'attraction',
    poiQuery: 'tarikan pelancong',
    icon: Compass,
  },
  {
    id: 'hotel',
    label: 'Hotel',
    labelEn: 'Hotel',
    poiCategoryId: 'hotel',
    poiQuery: 'hotel',
    icon: BedDouble,
  },
  {
    id: 'masjid',
    label: 'Masjid',
    labelEn: 'Mosque',
    poiCategoryId: 'mosque',
    poiQuery: 'masjid',
    icon: Building2,
  },
  {
    id: 'bengkel',
    label: 'Bengkel',
    labelEn: 'Workshop',
    poiCategoryId: 'workshop',
    poiQuery: 'bengkel kereta',
    icon: Wrench,
  },
  {
    id: 'klinik',
    label: 'Klinik',
    labelEn: 'Clinic',
    poiCategoryId: 'hospital_clinic',
    poiQuery: 'klinik',
    icon: HeartPulse,
  },
];

export function DerapHomeMenu({
  onClickLihatPeta,
  onPickDestinationOnMap,
  onOpenPeralatan,
  onOpenMapPicker,
  onSelectQuickDestination,
  onSelectStartPlace,
  onResetStartToGps,
  onResetRoute,
  onSheetOpenChange,
  onSwapStartAndDestination,
  onSelectWaypoint,
  activeStart = null,
  activeDestination = null,
  activeWaypoint = null,
  onPoiPinsChange,
  autoFocusSearchNonce = 0,
  openAddStopNonce = 0,
  gps = null,
  voiceEnabled,
  onToggleVoice,
  onTestVoice,
  settings,
  onUpdateSettings,
  isAutoLandscape = false,
}: DerapHomeMenuProps) {
  const [activeModal, setActiveModal] = useState<'telefon' | 'bunyi' | null>(
    null
  );
  const [isBrandDropdownOpen, setIsBrandDropdownOpen] = useState(false);
  const [isSheetExpanded, setIsSheetExpanded] = useState(false);
  const [isAddStopSheetOpen, setIsAddStopSheetOpen] = useState(false);
  const [activeMultiField, setActiveMultiField] = useState<
    'start' | 'destination' | 'waypoint'
  >('destination');
  const [startQuery, setStartQuery] = useState('');
  const [waypointQuery, setWaypointQuery] = useState('');

  const [downloadingPackId, setDownloadingPackId] = useState<string | null>(
    null
  );
  const [downloadProgress, setDownloadProgress] = useState<number>(0);

  // Carian terus di dalam Bottom Sheet "Ke mana?" & Bottom Sheet Tambah Hentian
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const startInputRef = useRef<HTMLInputElement | null>(null);
  const waypointInputRef = useRef<HTMLInputElement | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Place[]>([]);
  const [isSearchingPlaces, setIsSearchingPlaces] = useState(false);
  const [searchStageText, setSearchStageText] = useState<string | null>(null);
  const [editTarget, setEditTarget] = useState<'home' | 'work' | 'waypoint' | null>(
    null
  );

  // Tempat tersimpan & sejarah carian dari localStorage
  const [savedPlaces, setSavedPlaces] = useState<SavedPlacesMap>({});
  const [recentHistory, setRecentHistory] = useState<Place[]>([]);

  // Keadaan hasil POI pantas di dalam bottom sheet gelap
  const [activeDockPoi, setActiveDockPoi] = useState<{
    id: QuickDockId;
    label: string;
    categoryId: string;
  } | null>(null);
  const [poiResults, setPoiResults] = useState<Place[]>([]);
  const [loadingPoi, setLoadingPoi] = useState(false);

  const isEn = settings.appLanguage === 'en';
  const selectedLang: VoiceLanguageType = settings.voiceLanguage || 'ms';
  const selectedGender: VoiceGenderType = settings.voiceGender || 'female';
  const selectedPromptLength: VoicePromptLengthType =
    settings.voicePromptLength || 'full';
  const downloadedPacks: string[] = settings.downloadedVoicePacks || [
    'ms-female',
  ];

  const filteredPacks = VOICE_PACKS.filter(
    (p) => p.language === selectedLang
  );

  const refLat = gps?.lat ?? 2.2225;
  const refLon = gps?.lon ?? 102.2555;

  // Cadangan tempat berhampiran (ditunjukkan di bawah Rumah & Kerja seperti dalam rujukan)
  const nearbySuggestions = useMemo(() => {
    const combined: Place[] = [...recentHistory];
    for (const preset of MALAYSIA_PRESET_PLACES) {
      const exists = combined.some(
        (p) =>
          p.id === preset.id ||
          getDistanceMeters(p.lat, p.lon, preset.lat, preset.lon) < 120
      );
      if (!exists) {
        combined.push(preset);
      }
    }
    return combined
      .map((p) => ({
        ...p,
        distanceMeters: getDistanceMeters(refLat, refLon, p.lat, p.lon),
      }))
      .sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0))
      .slice(0, 6);
  }, [recentHistory, refLat, refLon]);

  // Teks carian aktif bergantung kepada mod single bar atau bottom sheet Tambah Hentian
  const activeQueryText = isAddStopSheetOpen
    ? activeMultiField === 'start'
      ? startQuery
      : activeMultiField === 'waypoint'
      ? waypointQuery
      : searchQuery
    : searchQuery;

  // Laporkan status panel "Ke mana?" (dibuka vs belum dibuka) kepada App untuk aktifkan pin-point manual atas peta
  const isHomeSheetOpen =
    isSheetExpanded ||
    isAddStopSheetOpen ||
    Boolean(activeDockPoi) ||
    activeQueryText.trim().length > 0 ||
    Boolean(activeModal) ||
    isBrandDropdownOpen;

  useEffect(() => {
    onSheetOpenChange?.(isHomeSheetOpen);
    return () => {
      onSheetOpenChange?.(false);
    };
  }, [isHomeSheetOpen, onSheetOpenChange]);

  useEffect(() => {
    try {
      const savedRaw = localStorage.getItem(SAVED_PLACES_STORAGE_KEY);
      if (savedRaw) {
        const parsed = JSON.parse(savedRaw) as SavedPlacesMap;
        if (parsed && typeof parsed === 'object') {
          setSavedPlaces(parsed);
        }
      }
      const histRaw = localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY);
      if (histRaw) {
        const parsedHist = JSON.parse(histRaw);
        if (Array.isArray(parsedHist)) {
          setRecentHistory(parsedHist.slice(0, 6));
        }
      }
    } catch {
      // Abaikan ralat localStorage
    }
  }, []);

  useEffect(() => {
    if (autoFocusSearchNonce > 0) {
      setIsSheetExpanded(true);
      window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 60);
    }
  }, [autoFocusSearchNonce]);

  useEffect(() => {
    if (openAddStopNonce > 0) {
      setIsAddStopSheetOpen(true);
      setIsSheetExpanded(true);
      setActiveMultiField('waypoint');
      window.setTimeout(() => {
        waypointInputRef.current?.focus();
      }, 60);
    }
  }, [openAddStopNonce]);

  // Carian segera + Nominatim/Offline secara langsung apabila pengguna menaip
  useEffect(() => {
    const trimmed = activeQueryText.trim();
    if (!trimmed) {
      setSearchResults([]);
      setIsSearchingPlaces(false);
      setSearchStageText(null);
      return;
    }

    setActiveDockPoi(null);
    setIsSheetExpanded(true);

    const instant = getInstantSearchMatches(trimmed, refLat, refLon, {
      isYourLocationSet: Boolean(gps),
      vehicleType: settings.vehicleType,
      gpsLat: refLat,
      gpsLon: refLon,
    });
    if (instant.length > 0) {
      setSearchResults(instant.slice(0, 12));
    }

    const controller = new AbortController();
    setIsSearchingPlaces(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await searchPlaces(
          trimmed,
          controller.signal,
          refLat,
          refLon,
          (stage) => setSearchStageText(stage),
          {
            isYourLocationSet: Boolean(gps),
            vehicleType: settings.vehicleType,
            gpsLat: refLat,
            gpsLon: refLon,
          }
        );
        if (!controller.signal.aborted) {
          setSearchResults((res.places || []).slice(0, 14));
        }
      } catch {
        if (!controller.signal.aborted && instant.length === 0) {
          setSearchResults([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearchingPlaces(false);
        }
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activeQueryText, refLat, refLon, gps, settings.vehicleType]);

  function savePlaceToHistory(place: Place) {
    setRecentHistory((prev) => {
      const next = [
        place,
        ...prev.filter(
          (item) =>
            item.id !== place.id &&
            !(
              Math.abs(item.lat - place.lat) < 0.0002 &&
              Math.abs(item.lon - place.lon) < 0.0002
            )
        ),
      ].slice(0, 8);
      try {
        localStorage.setItem(SEARCH_HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Abaikan
      }
      return next;
    });
  }

  function handlePickPlaceResult(place: Place) {
    if (editTarget === 'home' || editTarget === 'work') {
      const nextSaved: SavedPlacesMap = {
        ...savedPlaces,
        [editTarget]: place,
      };
      setSavedPlaces(nextSaved);
      try {
        localStorage.setItem(
          SAVED_PLACES_STORAGE_KEY,
          JSON.stringify(nextSaved)
        );
      } catch {
        // Abaikan
      }
      setEditTarget(null);
      setSearchQuery('');
      setSearchResults([]);
      return;
    }

    // Jika sedang dalam Bottom Sheet Tambah Hentian
    if (isAddStopSheetOpen) {
      if (activeMultiField === 'start') {
        onSelectStartPlace?.(place);
        setStartQuery('');
        setSearchResults([]);
        setActiveMultiField('destination');
        window.setTimeout(() => searchInputRef.current?.focus(), 40);
        return;
      }
      if (activeMultiField === 'waypoint') {
        onSelectWaypoint?.(place);
        setWaypointQuery('');
        setSearchResults([]);
        if (activeDestination) {
          savePlaceToHistory(place);
          setIsAddStopSheetOpen(false);
          onSelectQuickDestination?.(activeDestination);
        } else {
          setActiveMultiField('destination');
          window.setTimeout(() => searchInputRef.current?.focus(), 40);
        }
        return;
      }
      // activeMultiField === 'destination'
      savePlaceToHistory(place);
      setSearchQuery('');
      setSearchResults([]);
      setIsAddStopSheetOpen(false);
      onSelectQuickDestination?.(place);
      return;
    }

    if (editTarget === 'waypoint') {
      onSelectWaypoint?.(place);
      setEditTarget(null);
      setSearchQuery('');
      setSearchResults([]);
      return;
    }

    savePlaceToHistory(place);
    setSearchQuery('');
    setSearchResults([]);
    onSelectQuickDestination?.(place);
  }

  function startInlineEdit(target: 'home' | 'work' | 'waypoint') {
    setEditTarget(target);
    setActiveDockPoi(null);
    onPoiPinsChange?.([], null);
    setSearchQuery('');
    setSearchResults([]);
    setIsSheetExpanded(true);
    window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 40);
  }

  function openAddStopBottomSheet() {
    setEditTarget(null);
    setIsAddStopSheetOpen(true);
    setIsSheetExpanded(true);
    setActiveMultiField('waypoint');
    setSearchResults([]);
    window.setTimeout(() => {
      waypointInputRef.current?.focus();
    }, 50);
  }

  function closeAddStopBottomSheet() {
    setIsAddStopSheetOpen(false);
    setStartQuery('');
    setWaypointQuery('');
    setSearchQuery('');
    setSearchResults([]);
    setActiveMultiField('destination');
  }

  const currentSpeedKmh =
    gps?.speedKmh !== null && gps?.speedKmh !== undefined && gps.speedKmh >= 0
      ? Math.round(gps.speedKmh)
      : 0;

  async function handleSelectDockCategory(
    cat: (typeof QUICK_DOCK_CATEGORIES)[number]
  ) {
    if (cat.id === 'home') {
      setActiveDockPoi(null);
      onPoiPinsChange?.([], null);
      if (savedPlaces.home && onSelectQuickDestination) {
        handlePickPlaceResult(savedPlaces.home);
      } else {
        startInlineEdit('home');
      }
      return;
    }

    if (cat.id === 'work') {
      setActiveDockPoi(null);
      onPoiPinsChange?.([], null);
      if (savedPlaces.work && onSelectQuickDestination) {
        handlePickPlaceResult(savedPlaces.work);
      } else {
        startInlineEdit('work');
      }
      return;
    }

    if (activeDockPoi?.id === cat.id) {
      setActiveDockPoi(null);
      setPoiResults([]);
      onPoiPinsChange?.([], null);
      return;
    }

    const catKey = cat.poiCategoryId || 'restaurant';
    setSearchQuery('');
    setStartQuery('');
    setWaypointQuery('');
    setSearchResults([]);
    setEditTarget(null);
    setActiveDockPoi({
      id: cat.id,
      label: isEn ? cat.labelEn : cat.label,
      categoryId: catKey,
    });
    setLoadingPoi(true);
    setPoiResults([]);
    setIsSheetExpanded(true);

    try {
      const results = await fetchCategoryPOI(catKey, refLat, refLon);
      const visibleResults = results.slice(0, 30);
      setPoiResults(visibleResults);
      // Paparkan SEMUA ikon POI (termasuk logo jenama stesen minyak) terus di atas peta!
      onPoiPinsChange?.(
        visibleResults.map((place) => ({
          place,
          categoryId: catKey,
        })),
        catKey
      );
    } catch {
      setPoiResults([]);
      onPoiPinsChange?.([], null);
    } finally {
      setLoadingPoi(false);
    }
  }

  async function handleDownloadAndActivatePack(pack: VoicePackInfo) {
    if (downloadingPackId) return;
    setDownloadingPackId(pack.id);
    setDownloadProgress(10);

    try {
      await downloadVoicePack(pack, (pct) => {
        setDownloadProgress(pct);
      });

      const updatedPacks = Array.from(new Set([...downloadedPacks, pack.id]));
      onUpdateSettings({
        voiceLanguage: pack.language,
        voiceGender: pack.gender,
        downloadedVoicePacks: updatedPacks,
      });
      if (!voiceEnabled) {
        onToggleVoice();
      }
    } finally {
      setDownloadingPackId(null);
      setDownloadProgress(0);
    }
  }

  function handleSelectDownloadedPack(pack: VoicePackInfo) {
    onUpdateSettings({
      voiceLanguage: pack.language,
      voiceGender: pack.gender,
    });
    if (!voiceEnabled) {
      onToggleVoice();
    }
    speakTurnByTurn(getVoicePackSampleText(pack, selectedPromptLength), {
      lang: pack.language,
      gender: pack.gender,
      chimeType: 'turn',
    });
  }

  return (
    <div className="fixed inset-0 z-40 pointer-events-none select-none">
      {/* 1. BAR TERAPUNG ATAS: KIRI = [☰ | Logo Baharu Derap | Derap ⌄] | KANAN = [Butang Lapisan Peta] */}
      <header className="derap-theme-surface fixed top-3 left-3 right-3 z-40 flex items-center justify-between gap-2 pointer-events-none">
        {/* Pil Jenama Derap Gelap */}
        <div className="relative pointer-events-auto">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#111a27]/95 backdrop-blur-md text-white pl-2 pr-3 py-1.5 shadow-[0_8px_24px_rgba(15,23,42,0.42)] border border-white/10">
            <button
              type="button"
              onClick={onOpenPeralatan}
              title={isEn ? 'Derap Settings' : 'Tetapan Derap'}
              aria-label={isEn ? 'Open Derap Settings' : 'Buka Tetapan Derap'}
              className="w-9 h-9 rounded-full hover:bg-white/10 active:scale-95 flex items-center justify-center text-slate-200 transition-all cursor-pointer"
            >
              <Menu size={20} strokeWidth={2.3} />
            </button>

            <button
              type="button"
              onClick={() => setIsBrandDropdownOpen((prev) => !prev)}
              aria-expanded={isBrandDropdownOpen}
              className="flex items-center gap-2 pr-1 cursor-pointer active:scale-[0.98] transition-transform"
            >
              <div className="derap-theme-preserve w-9 h-9 rounded-xl bg-white p-0.5 shadow-sm flex items-center justify-center overflow-hidden shrink-0">
                <img
                  src={DERAP_LOGO_URL}
                  alt="Logo Derap"
                  className="w-full h-full object-contain"
                />
              </div>
              <span className="text-[17px] font-extrabold tracking-tight text-white">
                Derap
              </span>
              <ChevronDown
                size={16}
                className={`text-slate-300 transition-transform duration-150 ${
                  isBrandDropdownOpen ? 'rotate-180 text-[#38bdf8]' : ''
                }`}
              />
            </button>
          </div>

          {/* Menu Dropdown Pantas Derap (Bunyi, Telefon Kecemasan, Tetapan, Peta Penuh) */}
          {isBrandDropdownOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setIsBrandDropdownOpen(false)}
                aria-hidden="true"
              />
              <div
                role="menu"
                aria-label="Menu Pantas Derap"
                className="absolute left-0 top-full mt-2 w-60 rounded-2xl bg-[#111a27]/98 backdrop-blur-md text-white shadow-2xl border border-white/10 p-1.5 z-40 space-y-1 animate-in fade-in zoom-in-95 duration-150"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsBrandDropdownOpen(false);
                    setActiveModal('bunyi');
                  }}
                  className="w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl hover:bg-white/10 text-left transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 text-sm font-bold">
                    {voiceEnabled ? (
                      <Volume2 size={17} className="text-[#38bdf8]" />
                    ) : (
                      <VolumeX size={17} className="text-amber-400" />
                    )}
                    <span>{isEn ? 'Voice & Sound' : 'Bunyi & Suara'}</span>
                  </span>
                  <span
                    className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                      voiceEnabled
                        ? 'bg-[#00a6fb]/20 text-[#38bdf8]'
                        : 'bg-slate-700 text-slate-300'
                    }`}
                  >
                    {voiceEnabled ? 'ON' : 'OFF'}
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsBrandDropdownOpen(false);
                    setActiveModal('telefon');
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl hover:bg-white/10 text-sm font-bold text-left transition-colors cursor-pointer"
                >
                  <Phone size={17} className="text-emerald-400 shrink-0" />
                  <span>
                    {isEn ? 'Emergency Hotline' : 'Talian Kecemasan'}
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsBrandDropdownOpen(false);
                    onOpenPeralatan();
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl hover:bg-white/10 text-sm font-bold text-left transition-colors cursor-pointer"
                >
                  <Wrench size={17} className="text-amber-300 shrink-0" />
                  <span>{isEn ? 'Derap Settings' : 'Tetapan Derap'}</span>
                </button>

                <div className="border-t border-white/10 pt-1">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsBrandDropdownOpen(false);
                      onClickLihatPeta();
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl hover:bg-white/10 text-xs font-bold text-slate-300 hover:text-white text-left transition-colors cursor-pointer"
                  >
                    <MapIcon size={15} className="text-[#38bdf8] shrink-0" />
                    <span>{isEn ? 'Full Map View' : 'Paparan Peta Penuh'}</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Butang Lapisan Peta Terapung (Penjuru Atas Kanan) */}
        {onOpenMapPicker && (
          <button
            type="button"
            onClick={onOpenMapPicker}
            title="Pilih Peta"
            aria-label="Pilih Peta"
            className="pointer-events-auto flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full bg-[#111a27]/95 backdrop-blur-md text-[#38bdf8] border border-white/10 shadow-[0_8px_22px_rgba(15,23,42,0.42)] hover:bg-[#1a2638] active:scale-95 transition-all cursor-pointer shrink-0"
          >
            <MapIcon size={20} strokeWidth={2.2} />
          </button>
        )}
      </header>

      {/* 2. PANEL UTAMA GELAP DI BAWAH (POTRET) / KAD TERAPUNG KIRI 1/3 (LANDSKAP ANDROID AUTO) */}
      <section
        aria-label="Panel Carian & Teroka Derap"
        className={`derap-theme-surface pointer-events-auto z-40 bg-[#0d141f] text-white border-white/10 shadow-[0_-12px_36px_rgba(0,0,0,0.52)] transition-all duration-200 ${
          isAutoLandscape
            ? 'fixed bottom-3 left-3 w-[calc(33.333vw-18px)] min-w-[290px] max-w-[365px] rounded-[26px] border'
            : 'fixed bottom-0 left-0 right-0 md:left-4 md:right-auto md:bottom-4 md:w-[440px] rounded-t-[28px] md:rounded-[28px] border-t md:border'
        }`}
      >
        {/* Speedometer + HAD 90 Terapung (disembunyikan jika Add Stop bottom sheet penuh dibuka dalam potret supaya tidak bertindih) */}
        {!isAddStopSheetOpen && (
          <div
            className={
              isAutoLandscape
                ? 'absolute bottom-1 left-[calc(100%+12px)] z-30'
                : 'absolute bottom-[calc(100%+12px)] left-3.5 z-30'
            }
          >
            <Speedometer
              speedKmh={currentSpeedKmh}
              speedLimitKmh={90}
              compact={isAutoLandscape}
            />
          </div>
        )}

        {/* Drag Handle */}
        <button
          type="button"
          onClick={() => {
            if (isAddStopSheetOpen) {
              closeAddStopBottomSheet();
            } else {
              setIsSheetExpanded((prev) => !prev);
            }
          }}
          aria-label="Buka atau tutup senarai lokasi"
          className="w-full pt-2.5 pb-2 flex items-center justify-center cursor-pointer"
        >
          <span className="w-11 h-1 rounded-full bg-slate-600" />
        </button>

        {/* MOD A: BOTTOM SHEET ADD STOP (TERBUKA APABILA BUTTON + DITEKAN — SEPERTI DALAM GAMBAR RUJUKAN) */}
        {isAddStopSheetOpen ? (
          <div className="px-4 pb-3 space-y-2.5">
            {/* Baris 1: Lokasi GPS Saya · GPS (reset) + Butang Peta (reset ke Lokasi GPS Saya) + Butang Bulat Biru X */}
            <div className="flex items-center gap-2">
              <div
                onClick={() => {
                  setActiveMultiField('start');
                  window.setTimeout(() => startInputRef.current?.focus(), 20);
                }}
                className={`flex-1 min-w-0 h-12 rounded-full bg-[#151e2c] px-4 flex items-center gap-2.5 transition-all cursor-text ${
                  activeMultiField === 'start'
                    ? 'border-2 border-[#0ea5e9]'
                    : 'border border-white/12'
                }`}
              >
                <LocateFixed size={18} className="text-[#0ea5e9] shrink-0" />
                <input
                  ref={startInputRef}
                  type="text"
                  value={startQuery}
                  onFocus={() => setActiveMultiField('start')}
                  onChange={(e) => setStartQuery(e.target.value)}
                  placeholder={
                    activeStart && !isYourLocationPlace(activeStart)
                      ? activeStart.shortName || activeStart.name
                      : isEn
                      ? 'My GPS Location'
                      : 'Lokasi GPS Saya'
                  }
                  aria-label="Lokasi GPS Saya"
                  className="w-full min-w-0 bg-transparent text-[15px] font-medium text-white placeholder:text-slate-200 focus:outline-none select-text"
                />
                {startQuery && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setStartQuery('');
                      setSearchResults([]);
                      onResetStartToGps?.();
                    }}
                    aria-label="Padam dan set semula ke Lokasi GPS Saya"
                    className="text-slate-400 hover:text-white shrink-0 cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setStartQuery('');
                    setSearchResults([]);
                    onResetStartToGps?.();
                  }}
                  title="Set semula ke Lokasi GPS Saya"
                  aria-label="Set semula ke Lokasi GPS Saya"
                  className="text-xs font-extrabold text-[#0ea5e9] hover:text-sky-300 tracking-wide shrink-0 cursor-pointer"
                >
                  GPS
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setStartQuery('');
                  setSearchResults([]);
                  onResetStartToGps?.();
                }}
                title="Set semula ke Lokasi GPS Saya"
                aria-label="Set semula ke Lokasi GPS Saya"
                className="w-12 h-12 rounded-full bg-[#17202e] hover:bg-[#223044] border border-white/12 text-[#0ea5e9] flex items-center justify-center shrink-0 active:scale-95 transition-all cursor-pointer"
              >
                <MapPin size={19} />
              </button>

              <button
                type="button"
                onClick={closeAddStopBottomSheet}
                title="Tutup Tambah Hentian"
                aria-label="Tutup Tambah Hentian"
                className="w-12 h-12 rounded-full bg-[#00a6fb] hover:bg-[#0ea5e9] text-white flex items-center justify-center shrink-0 shadow-[0_6px_18px_rgba(0,166,251,0.42)] active:scale-95 transition-all cursor-pointer"
              >
                <X size={20} strokeWidth={2.6} />
              </button>
            </div>

            {/* Baris 2: Input "Ke mana?" (Bingkai Biru Aktif) + Butang Tukar Arah ↑↓ */}
            <div className="flex items-center gap-2">
              <div
                onClick={() => {
                  setActiveMultiField('destination');
                  window.setTimeout(() => searchInputRef.current?.focus(), 20);
                }}
                className={`flex-1 min-w-0 h-13 rounded-full bg-[#151e2c] px-4 flex items-center gap-2.5 transition-all cursor-text ${
                  activeMultiField === 'destination'
                    ? 'border-2 border-[#0ea5e9]'
                    : 'border border-white/12'
                }`}
              >
                <Search size={19} className="text-slate-300 shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onFocus={() => setActiveMultiField('destination')}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    activeDestination
                      ? activeDestination.shortName || activeDestination.name
                      : isEn
                      ? 'Where to?'
                      : 'Ke mana?'
                  }
                  aria-label="Cari destinasi Ke mana?"
                  className="w-full min-w-0 bg-transparent text-[16px] font-semibold text-white placeholder:text-slate-400 focus:outline-none select-text"
                />
                {isSearchingPlaces && activeMultiField === 'destination' ? (
                  <Loader2
                    size={16}
                    className="animate-spin text-[#0ea5e9] shrink-0"
                  />
                ) : searchQuery.length > 0 ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSearchQuery('');
                      setSearchResults([]);
                    }}
                    aria-label="Padam carian destinasi"
                    className="w-6 h-6 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                ) : null}
              </div>

              <button
                type="button"
                onClick={() => onSwapStartAndDestination?.()}
                title="Tukar lokasi mula dan destinasi"
                aria-label="Tukar lokasi mula dan destinasi"
                className="w-12 h-12 rounded-full bg-[#17202e] hover:bg-[#223044] border border-white/12 text-[#0ea5e9] flex items-center justify-center shrink-0 active:scale-95 transition-all cursor-pointer"
              >
                <ArrowUpDown size={19} />
              </button>
            </div>

            {/* Baris 3: Input Penuh "Tambah hentian" dengan Ikon Pin Amber */}
            <div
              onClick={() => {
                setActiveMultiField('waypoint');
                window.setTimeout(() => waypointInputRef.current?.focus(), 20);
              }}
              className={`w-full h-12 rounded-full bg-[#151e2c] px-4 flex items-center gap-2.5 transition-all cursor-text ${
                activeMultiField === 'waypoint'
                  ? 'border-2 border-amber-400/90'
                  : 'border border-white/12'
              }`}
            >
              <MapPin size={18} className="text-amber-400 shrink-0" />
              <input
                ref={waypointInputRef}
                type="text"
                value={waypointQuery}
                onFocus={() => setActiveMultiField('waypoint')}
                onChange={(e) => setWaypointQuery(e.target.value)}
                placeholder={
                  activeWaypoint
                    ? `Hentian: ${activeWaypoint.shortName || activeWaypoint.name}`
                    : isEn
                    ? 'Add stop'
                    : 'Tambah hentian'
                }
                aria-label="Tambah hentian"
                className="w-full min-w-0 bg-transparent text-[15px] font-medium text-white placeholder:text-slate-400 focus:outline-none select-text"
              />
              {isSearchingPlaces && activeMultiField === 'waypoint' ? (
                <Loader2
                  size={16}
                  className="animate-spin text-amber-400 shrink-0"
                />
              ) : waypointQuery || activeWaypoint ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setWaypointQuery('');
                    onSelectWaypoint?.(null);
                  }}
                  aria-label="Buang hentian"
                  className="w-6 h-6 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <X size={13} />
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <>
            {/* Banner Mod Sunting Rumah / Kerja / Hentian Singgah */}
            {(editTarget || activeWaypoint) && (
              <div className="px-3.5 pb-2 flex items-center justify-between gap-2">
                {editTarget ? (
                  <div className="flex-1 flex items-center justify-between gap-2 rounded-xl bg-[#00a6fb]/15 border border-[#00a6fb]/40 px-3 py-1.5 text-xs font-bold text-[#38bdf8]">
                    <span className="truncate">
                      {editTarget === 'home'
                        ? 'Taip alamat untuk tetapkan Rumah'
                        : editTarget === 'work'
                        ? 'Taip alamat untuk tetapkan Kerja'
                        : 'Taip lokasi untuk Tambah Hentian (Singgah)'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditTarget(null);
                        setSearchQuery('');
                        setSearchResults([]);
                      }}
                      aria-label="Batal mod sunting"
                      className="text-slate-300 hover:text-white shrink-0 cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ) : activeWaypoint ? (
                  <div className="flex-1 flex items-center justify-between gap-2 rounded-xl bg-amber-500/15 border border-amber-400/35 px-3 py-1.5 text-xs font-bold text-amber-200">
                    <span className="truncate flex items-center gap-1.5">
                      <MapPin size={13} className="shrink-0 text-amber-300" />
                      Singgah: {activeWaypoint.shortName || activeWaypoint.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectWaypoint?.(null)}
                      aria-label="Buang hentian singgah"
                      className="text-amber-200 hover:text-white shrink-0 cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ) : null}
              </div>
            )}

            {/* Bar Carian Langsung "Ke mana?" + Butang Peta + Butang + (Tambah Hentian) */}
            <div className="px-3.5 pb-2.5 flex items-center gap-2">
              <div className="flex-1 min-w-0 h-11 rounded-full bg-[#142033] focus-within:bg-[#1a2940] border-[1.5px] border-[#00a6fb]/90 px-3.5 flex items-center gap-2 transition-all shadow-inner">
                <Search size={17} className="text-[#38bdf8] shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onFocus={() => setIsSheetExpanded(true)}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    editTarget === 'home'
                      ? 'Cari alamat Rumah...'
                      : editTarget === 'work'
                      ? 'Cari alamat Kerja...'
                      : editTarget === 'waypoint'
                      ? 'Cari hentian singgah...'
                      : isEn
                      ? 'Where to?'
                      : 'Ke mana?'
                  }
                  aria-label="Cari destinasi Ke mana?"
                  className="w-full min-w-0 bg-transparent text-[14px] sm:text-[15px] font-semibold text-white placeholder:text-slate-400 focus:outline-none select-text"
                />
                {isSearchingPlaces ? (
                  <Loader2
                    size={16}
                    className="animate-spin text-[#38bdf8] shrink-0"
                  />
                ) : searchQuery.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchResults([]);
                    }}
                    aria-label="Padam carian"
                    className="w-6 h-6 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                ) : null}
              </div>

              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStartQuery('');
                  setWaypointQuery('');
                  setSearchResults([]);
                  setEditTarget(null);
                  setActiveDockPoi(null);
                  setPoiResults([]);
                  onPoiPinsChange?.([], null);
                  onResetRoute?.();
                }}
                title={isEn ? 'Reset Route' : 'Set Semula Jalan'}
                aria-label={isEn ? 'Reset Route' : 'Set Semula Jalan'}
                className="derap-reset-route-x-btn derap-keep-white-text h-11 w-11 rounded-full bg-[#182436] hover:bg-[#22324a] border border-white/10 text-white flex items-center justify-center shrink-0 active:scale-95 transition-all cursor-pointer"
              >
                <X size={19} strokeWidth={2.5} />
              </button>

              <button
                type="button"
                onClick={openAddStopBottomSheet}
                title={isEn ? 'Add Stop (Waypoint)' : 'Tambah Hentian (Add Stop)'}
                aria-label={isEn ? 'Add Stop' : 'Tambah Hentian'}
                className="h-11 w-11 rounded-full border bg-[#182436] hover:bg-[#22324a] border-white/10 text-white flex items-center justify-center shrink-0 active:scale-95 transition-all cursor-pointer"
              >
                <Plus size={19} strokeWidth={2.4} />
              </button>
            </div>
          </>
        )}

        {/* Senarai Hasil Carian Langsung, Hasil POI Kategori, Lokasi Tersimpan (Rumah/Kerja) & Cadangan Berhampiran */}
        <div
          className={`border-t border-white/10 overflow-y-auto overscroll-contain transition-all ${
            isAddStopSheetOpen
              ? isAutoLandscape
                ? 'max-h-[34dvh]'
                : 'max-h-[38dvh]'
              : activeQueryText.trim().length > 0 || activeDockPoi
              ? isAutoLandscape
                ? 'max-h-[38dvh]'
                : 'max-h-[36dvh]'
              : isSheetExpanded
              ? isAutoLandscape
                ? 'max-h-[34dvh]'
                : 'max-h-[34dvh]'
              : isAutoLandscape
              ? 'max-h-[76px]'
              : 'max-h-[192px]'
          }`}
        >
          {activeQueryText.trim().length > 0 ? (
            <div className="px-3.5 py-2 space-y-1">
              {searchStageText && isSearchingPlaces && (
                <p className="text-[11px] font-semibold text-slate-400 px-1 pb-1">
                  {searchStageText}
                </p>
              )}

              {isSearchingPlaces && searchResults.length === 0 ? (
                <div className="py-5 flex items-center justify-center gap-2 text-xs text-slate-300 font-semibold">
                  <Loader2 size={16} className="animate-spin text-[#00a6fb]" />
                  <span>Mencari &ldquo;{activeQueryText.trim()}&rdquo;...</span>
                </div>
              ) : searchResults.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-400">
                  Tiada lokasi ditemui. Cuba nama jalan, bandar atau tekan butang &ldquo;Peta&rdquo;.
                </p>
              ) : (
                <div className="divide-y divide-white/8">
                  {searchResults.map((place, idx) => {
                    const distMeters =
                      typeof place.distanceMeters === 'number'
                        ? place.distanceMeters
                        : getDistanceMeters(refLat, refLon, place.lat, place.lon);
                    return (
                      <button
                        key={place.id || `${place.lat}-${place.lon}-${idx}`}
                        type="button"
                        onClick={() => handlePickPlaceResult(place)}
                        className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-white/5 rounded-xl px-1.5 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-9 h-9 rounded-full bg-[#172538] text-[#38bdf8] flex items-center justify-center shrink-0">
                            <MapPin size={16} />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-white truncate">
                              {place.shortName || place.name}
                            </p>
                            <p className="text-[11px] text-slate-400 truncate">
                              {place.subtitle || place.name}
                            </p>
                          </div>
                        </div>
                        <span className="text-xs font-extrabold text-[#38bdf8] tabular-nums shrink-0">
                          {formatDistance(distMeters)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : activeDockPoi ? (
            <div className="px-3.5 py-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2 pb-1">
                <span className="text-[11px] sm:text-xs font-bold text-slate-300 truncate">
                  Hasil POI: {activeDockPoi.label} ({poiResults.length} dipaparkan di peta)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveDockPoi(null);
                    setPoiResults([]);
                    onPoiPinsChange?.([], null);
                  }}
                  className="text-xs font-extrabold text-[#38bdf8] hover:text-sky-300 cursor-pointer shrink-0"
                >
                  Padam
                </button>
              </div>

              {loadingPoi ? (
                <div className="py-5 flex items-center justify-center gap-2 text-xs text-slate-400 font-semibold">
                  <Loader2 size={16} className="animate-spin text-[#00a6fb]" />
                  <span>Mencari {activeDockPoi.label} berhampiran...</span>
                </div>
              ) : poiResults.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-400">
                  Tiada hasil ditemui berhampiran. Taip dalam bar &ldquo;Ke mana?&rdquo; untuk carian penuh.
                </p>
              ) : (
                <div className="divide-y divide-white/8">
                  {poiResults.map((poi, idx) => {
                    const distMeters = getDistanceMeters(
                      refLat,
                      refLon,
                      poi.lat,
                      poi.lon
                    );
                    return (
                      <button
                        key={poi.id || `${poi.lat}-${poi.lon}-${idx}`}
                        type="button"
                        onClick={() => handlePickPlaceResult(poi)}
                        className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-white/5 rounded-xl px-1.5 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-9 h-9 rounded-full bg-[#172538] text-[#38bdf8] flex items-center justify-center shrink-0">
                            <MapPin size={16} />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-white truncate">
                              {poi.shortName || poi.name}
                            </p>
                            <p className="text-[11px] text-slate-400 truncate">
                              {poi.subtitle || poi.name}
                            </p>
                          </div>
                        </div>
                        <span className="text-xs font-extrabold text-[#38bdf8] tabular-nums shrink-0">
                          {formatDistance(distMeters)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="divide-y divide-white/8 px-3.5">
              {/* Baris Rumah */}
              <div className="py-2.5 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (savedPlaces.home) {
                      handlePickPlaceResult(savedPlaces.home);
                    } else {
                      startInlineEdit('home');
                    }
                  }}
                  className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer group"
                >
                  <span className="w-10 h-10 rounded-full bg-[#172538] text-[#38bdf8] flex items-center justify-center shrink-0 group-hover:bg-[#1e314b] transition-colors">
                    <Home size={18} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[15px] font-bold text-white leading-tight">
                      {isEn ? 'Home' : 'Rumah'}
                    </p>
                    <p className="text-xs text-slate-400 truncate mt-0.5">
                      {savedPlaces.home?.shortName ||
                        savedPlaces.home?.name ||
                        (isEn
                          ? 'Tap to set home address'
                          : 'Ketuk untuk tetapkan alamat rumah')}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => startInlineEdit('home')}
                  aria-label="Sunting alamat rumah"
                  className="w-8 h-8 rounded-full hover:bg-white/10 text-slate-300 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Pencil size={15} />
                </button>
              </div>

              {/* Baris Kerja */}
              <div className="py-2.5 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (savedPlaces.work) {
                      handlePickPlaceResult(savedPlaces.work);
                    } else {
                      startInlineEdit('work');
                    }
                  }}
                  className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer group"
                >
                  <span className="w-10 h-10 rounded-full bg-[#172538] text-[#38bdf8] flex items-center justify-center shrink-0 group-hover:bg-[#1e314b] transition-colors">
                    <Briefcase size={18} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[15px] font-bold text-white leading-tight">
                      {isEn ? 'Work' : 'Kerja'}
                    </p>
                    <p className="text-xs text-slate-400 truncate mt-0.5">
                      {savedPlaces.work?.shortName ||
                        savedPlaces.work?.name ||
                        (isEn
                          ? 'Tap to set work address'
                          : 'Ketuk untuk tetapkan alamat kerja')}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => startInlineEdit('work')}
                  aria-label="Sunting alamat kerja"
                  className="w-8 h-8 rounded-full hover:bg-white/10 text-slate-300 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Pencil size={15} />
                </button>
              </div>

              {/* Baris Cadangan Berhampiran & Sejarah Carian Terkini (dengan jarak di kanan) */}
              {nearbySuggestions.map((item, idx) => (
                <button
                  key={item.id || `${item.lat}-${item.lon}-${idx}`}
                  type="button"
                  onClick={() => handlePickPlaceResult(item)}
                  className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-white/5 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span className="w-10 h-10 rounded-full bg-[#172538] text-[#38bdf8] flex items-center justify-center shrink-0">
                      <MapPin size={17} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-bold text-white truncate leading-tight">
                        {item.shortName || item.name}
                      </p>
                      <p className="text-xs text-slate-400 truncate mt-0.5">
                        {item.subtitle ||
                          (isEn ? 'From My GPS Location' : 'Dari Lokasi GPS Saya')}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs sm:text-sm font-bold text-[#0ea5e9] tabular-nums shrink-0">
                    {formatDistance(item.distanceMeters ?? 0)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Dock Menu Swipe POI Mendatar Penuh (Susunan Tepat: Rumah, Kerja, Warung, Petrol, ATM, EV, Bank, Kedai, Beli-belah, Merayau, Hotel, Masjid, Bengkel, Klinik) */}
        <div className="px-3 pb-3.5 pt-2.5 border-t border-white/10">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            {QUICK_DOCK_CATEGORIES.map((cat) => {
              const Icon = cat.icon;
              const isActive = activeDockPoi?.id === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleSelectDockCategory(cat)}
                  className={`flex flex-col items-center justify-center gap-1.5 min-w-[74px] sm:min-w-[78px] h-[62px] px-2 rounded-2xl border transition-all active:scale-95 shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[#00a6fb] border-[#38bdf8] text-white shadow-lg shadow-sky-500/30'
                      : 'bg-[#16202e] hover:bg-[#1e2c3f] border-white/10 text-slate-100'
                  }`}
                >
                  <Icon
                    size={19}
                    strokeWidth={2.1}
                    className={isActive ? 'text-white' : 'text-[#0ea5e9]'}
                  />
                  <span className="text-[11px] font-bold leading-none whitespace-nowrap">
                    {isEn ? cat.labelEn : cat.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* MODAL 1: TELEFON KECEMASAN */}
      {activeModal === 'telefon' && (
        <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-[#e9f5fe] border-b border-sky-100 text-slate-900">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-white text-[#00a6fb] flex items-center justify-center shadow-xs">
                  <PhoneCall size={18} />
                </div>
                <h2 className="text-base font-extrabold">
                  Talian Kecemasan &amp; Bantuan Lebuhraya
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                aria-label="Tutup talian kecemasan"
                className="w-9 h-9 rounded-full bg-white hover:bg-slate-100 text-slate-700 flex items-center justify-center shadow-xs cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-4 space-y-2.5 max-h-[70dvh] overflow-y-auto">
              {EMERGENCY_CONTACTS.map((item) => (
                <a
                  key={item.phone}
                  href={`tel:${item.phone.replace(/-/g, '')}`}
                  className="flex items-center justify-between p-3.5 rounded-2xl border border-slate-200 hover:border-[#00a6fb] hover:bg-sky-50/50 transition-colors"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {item.name}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">{item.role}</p>
                  </div>
                  <span className="px-3 py-1.5 rounded-full bg-[#00a6fb] text-white font-mono text-xs font-bold shrink-0 ml-3">
                    {item.phone}
                  </span>
                </a>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: BUNYI & SUARA TURN-BY-TURN */}
      {activeModal === 'bunyi' && (
        <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-3 sm:p-4">
          <div className="w-full max-w-md rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[88dvh]">
            <div className="flex items-center justify-between px-5 py-3.5 bg-[#e9f5fe] border-b border-sky-100 text-slate-900 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-white text-[#00a6fb] flex items-center justify-center shadow-xs">
                  <Volume2 size={19} />
                </div>
                <h2 className="text-base sm:text-lg font-extrabold leading-tight">
                  Bunyi &amp; Suara Turn-by-Turn
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                aria-label="Tutup menu bunyi"
                className="w-9 h-9 rounded-full bg-white hover:bg-slate-100 text-slate-700 flex items-center justify-center shadow-xs cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-3.5 overflow-y-auto">
              <div className="flex items-center justify-between p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                <p className="text-sm sm:text-base font-bold text-slate-900">
                  Suara Arahan Belokan
                </p>
                <button
                  type="button"
                  onClick={onToggleVoice}
                  className={`px-4 py-2 rounded-full text-xs sm:text-sm font-extrabold transition-colors shrink-0 ml-3 cursor-pointer ${
                    voiceEnabled
                      ? 'bg-[#00a6fb] text-white shadow-xs'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {voiceEnabled ? 'AKTIF' : 'BISU'}
                </button>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                    Mod Arahan Suara
                  </span>
                  <span className="text-xs font-bold text-[#0077b6] bg-sky-100 px-2.5 py-0.5 rounded-full">
                    {selectedPromptLength === 'short'
                      ? 'Arahan Pendek'
                      : 'Arahan Penuh'}
                  </span>
                </div>

                <div
                  role="tablist"
                  aria-label="Tab Mod Arahan Suara"
                  className="grid grid-cols-2 gap-2 p-1 rounded-full bg-slate-200/70"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={selectedPromptLength === 'full'}
                    onClick={() =>
                      onUpdateSettings({ voicePromptLength: 'full' })
                    }
                    className={`min-h-[40px] px-3 py-1.5 rounded-full text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      selectedPromptLength === 'full'
                        ? 'bg-[#00a6fb] text-white shadow-sm'
                        : 'text-slate-700 hover:bg-white/70'
                    }`}
                  >
                    {selectedPromptLength === 'full' && <Check size={15} />}
                    <span>Arahan Penuh</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={selectedPromptLength === 'short'}
                    onClick={() =>
                      onUpdateSettings({ voicePromptLength: 'short' })
                    }
                    className={`min-h-[40px] px-3 py-1.5 rounded-full text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      selectedPromptLength === 'short'
                        ? 'bg-[#00a6fb] text-white shadow-sm'
                        : 'text-slate-700 hover:bg-white/70'
                    }`}
                  >
                    {selectedPromptLength === 'short' && <Check size={15} />}
                    <span>Arahan Pendek</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-600">
                  <Globe size={15} className="text-[#00a6fb]" />
                  <span>Pilihan Bahasa Suara</span>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {[
                    { code: 'ms' as VoiceLanguageType, label: 'Melayu' },
                    { code: 'en' as VoiceLanguageType, label: 'Inggeris' },
                    { code: 'zh' as VoiceLanguageType, label: 'Mandarin' },
                  ].map((langOpt) => {
                    const isLangSelected = selectedLang === langOpt.code;
                    return (
                      <button
                        key={langOpt.code}
                        type="button"
                        onClick={() =>
                          onUpdateSettings({ voiceLanguage: langOpt.code })
                        }
                        className={`py-2.5 px-2 rounded-2xl border-2 text-center transition-all cursor-pointer ${
                          isLangSelected
                            ? 'border-[#00a6fb] bg-sky-50 text-[#0077b6]'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <span className="text-sm font-extrabold block">
                          {langOpt.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                    Suara Lelaki &amp; Perempuan
                  </span>
                  <span className="text-xs font-semibold text-[#0077b6]">
                    {downloadedPacks.length} Pek Sedia
                  </span>
                </div>

                {filteredPacks.map((pack) => {
                  const isDownloaded = downloadedPacks.includes(pack.id);
                  const isActiveVoice =
                    selectedLang === pack.language &&
                    selectedGender === pack.gender;
                  const isDownloadingThis = downloadingPackId === pack.id;

                  return (
                    <div
                      key={pack.id}
                      className={`p-3.5 rounded-2xl border-2 transition-all space-y-2.5 ${
                        isActiveVoice
                          ? 'border-[#00a6fb] bg-sky-50/40'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 font-bold ${
                              pack.gender === 'male'
                                ? 'bg-sky-100 text-sky-700'
                                : 'bg-rose-100 text-rose-700'
                            }`}
                          >
                            <User size={18} />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-sm font-extrabold text-slate-900">
                                {pack.genderLabel}
                              </span>
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                                {pack.sizeMb}
                              </span>
                              {isActiveVoice && (
                                <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-[#00a6fb] text-white">
                                  Digunakan
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isDownloaded ? (
                            <button
                              type="button"
                              onClick={() => handleSelectDownloadedPack(pack)}
                              className={`px-3 py-1.5 rounded-full text-xs font-extrabold transition-colors cursor-pointer ${
                                isActiveVoice
                                  ? 'bg-[#00a6fb] text-white'
                                  : 'bg-slate-900 hover:bg-slate-800 text-white'
                              }`}
                            >
                              {isActiveVoice ? 'Aktif' : 'Pilih'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={Boolean(downloadingPackId)}
                              onClick={() => handleDownloadAndActivatePack(pack)}
                              className="px-3 py-1.5 rounded-full bg-[#00a6fb] hover:bg-sky-500 text-white text-xs font-extrabold flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                            >
                              {isDownloadingThis ? (
                                <>
                                  <Loader2 size={13} className="animate-spin" />
                                  <span>{downloadProgress}%</span>
                                </>
                              ) : (
                                <>
                                  <Download size={13} />
                                  <span>Muat Turun</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={onTestVoice}
                className="w-full min-h-[44px] rounded-full bg-[#00a6fb] hover:bg-sky-500 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-md shadow-sky-500/25 cursor-pointer"
              >
                <Play size={16} className="fill-current" />
                <span>Uji Suara Turn-by-Turn Sekarang</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
