import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  BarChart3,
  BatteryCharging,
  BatteryLow,
  Calendar,
  Car,
  Check,
  Clock,
  CloudRain,
  CloudSun,
  Compass,
  Copy,
  Download,
  Droplets,
  Eye,
  FileText,
  Fuel,
  Globe,
  HardDrive,
  Info,
  Layers,
  Loader2,
  LocateFixed,
  Lock,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  Moon,
  Navigation,
  RefreshCw,
  Share2,
  Shield,
  Sun,
  Thermometer,
  Trash2,
  User as UserIcon,
  Volume2,
  Waves,
  Wind,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  auth,
  db,
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
  googleProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
  onAuthStateChanged,
  handleFirestoreError,
  OperationType,
  User,
} from '../firebase';
import {
  CoordinateFormatType,
  DerapSettings,
  DerapUserStatistics,
  GpsPosition,
  MapLayerType,
  Place,
  TripHistoryItem,
  VehicleIconType,
  VehicleType,
} from '../types/navigation';
import { getAllCoordinateFormats } from '../utils/coordinates';
import {
  describeWmoWeatherCode,
  getMoonPhaseInfo,
  getNearestCoastalTideInfo,
  LiveWeatherData,
} from '../utils/weatherMoonTide';
import {
  resolve3DVehicleKind,
  Vehicle3DSvgPreview,
} from './Vehicle3DMarker';
import {
  getActiveMapDataVersion,
  prefetchDistrictOfflinePlaces,
  syncLatestMapDataNov2026,
} from '../services/geocoding';
import { PWAInstallButton } from './PWAInstallButton';

export type PeralatanSectionId =
  | 'profile'
  | 'mapType'
  | 'sekitarAnda'
  | 'tetapanPeta'
  | 'offlineMap'
  | 'locationSharing'
  | 'about';

// Kira sudut azimut Kiblat (Kaabah, Makkah: 21.422487° U, 39.826206° T) dari koordinat GPS semasa
function calculateQiblaBearing(lat: number, lon: number): number {
  const kaabaLatRad = (21.422487 * Math.PI) / 180;
  const kaabaLonRad = (39.826206 * Math.PI) / 180;
  const userLatRad = (lat * Math.PI) / 180;
  const userLonRad = (lon * Math.PI) / 180;
  const dLon = kaabaLonRad - userLonRad;
  const y = Math.sin(dLon);
  const x =
    Math.cos(userLatRad) * Math.tan(kaabaLatRad) -
    Math.sin(userLatRad) * Math.cos(dLon);
  const bearingDeg = (Math.atan2(y, x) * 180) / Math.PI;
  return (bearingDeg + 360) % 360;
}

interface PeralatanModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: DerapSettings;
  onUpdateSettings: (partial: Partial<DerapSettings>) => void;
  voiceEnabled: boolean;
  onToggleVoice: () => void;
  gps: GpsPosition | null;
  startPlace: Place | null;
  onLocateMe: () => void;
  localReportsCount: number;
  onClearLocalReports: () => void;
  rewardPoints?: number;
  batteryLevelPct?: number | null;
  isBatteryCharging?: boolean;
  isBatterySaverActive?: boolean;
  tripHistory?: TripHistoryItem[];
  userStats?: DerapUserStatistics;
  onUpdateUserStats?: (
    updater:
      | Partial<DerapUserStatistics>
      | ((prev: DerapUserStatistics) => DerapUserStatistics)
  ) => void;
}

interface PrayerTimings {
  Imsak: string;
  Fajr: string;
  Sunrise: string;
  Dhuhr: string;
  Asr: string;
  Maghrib: string;
  Isha: string;
}

interface OfflineStateItem {
  id: string;
  negeri: string;
  daerah: string;
  sizeMb: number;
  lat: number;
  lon: number;
}

interface SavedOfflineState extends OfflineStateItem {
  savedAt: string;
}

const OFFLINE_MAPS_STORAGE_KEY = 'derap_offline_maps_v1';
const MAX_OFFLINE_STATES = 3;

const OFFLINE_MALAYSIA_STATES: OfflineStateItem[] = [
  { id: 'state-melaka', negeri: 'Melaka', daerah: 'Melaka', sizeMb: 42, lat: 2.1896, lon: 102.2501 },
  { id: 'state-selangor', negeri: 'Selangor', daerah: 'Selangor', sizeMb: 68, lat: 3.0738, lon: 101.5183 },
  { id: 'state-kl', negeri: 'W.P. Kuala Lumpur', daerah: 'W.P. Kuala Lumpur', sizeMb: 48, lat: 3.1390, lon: 101.6869 },
  { id: 'state-putrajaya', negeri: 'W.P. Putrajaya', daerah: 'W.P. Putrajaya', sizeMb: 24, lat: 2.9264, lon: 101.6964 },
  { id: 'state-johor', negeri: 'Johor', daerah: 'Johor', sizeMb: 65, lat: 1.4927, lon: 103.7414 },
  { id: 'state-n9', negeri: 'Negeri Sembilan', daerah: 'Negeri Sembilan', sizeMb: 46, lat: 2.7258, lon: 101.9424 },
  { id: 'state-perak', negeri: 'Perak', daerah: 'Perak', sizeMb: 62, lat: 4.5975, lon: 101.0901 },
  { id: 'state-penang', negeri: 'Pulau Pinang', daerah: 'Pulau Pinang', sizeMb: 45, lat: 5.4141, lon: 100.3288 },
  { id: 'state-kedah', negeri: 'Kedah', daerah: 'Kedah', sizeMb: 54, lat: 6.1248, lon: 100.3678 },
  { id: 'state-perlis', negeri: 'Perlis', daerah: 'Perlis', sizeMb: 26, lat: 6.4414, lon: 100.1986 },
  { id: 'state-pahang', negeri: 'Pahang', daerah: 'Pahang', sizeMb: 64, lat: 3.8077, lon: 103.3260 },
  { id: 'state-terengganu', negeri: 'Terengganu', daerah: 'Terengganu', sizeMb: 52, lat: 5.3296, lon: 103.1370 },
  { id: 'state-kelantan', negeri: 'Kelantan', daerah: 'Kelantan', sizeMb: 55, lat: 6.1254, lon: 102.2381 },
  { id: 'state-sabah', negeri: 'Sabah', daerah: 'Sabah', sizeMb: 72, lat: 5.9804, lon: 116.0735 },
  { id: 'state-sarawak', negeri: 'Sarawak', daerah: 'Sarawak', sizeMb: 76, lat: 1.5533, lon: 110.3592 },
  { id: 'state-labuan', negeri: 'W.P. Labuan', daerah: 'W.P. Labuan', sizeMb: 20, lat: 5.2831, lon: 115.2308 },
];

// Harga Bahan Api Terkini mengikut lokasi GPS Live & Mata Wang Semasa
function getLiveLocationFuelPrices(lat: number, lon: number) {
  // 1. Singapura
  if (lat >= 1.15 && lat <= 1.47 && lon >= 103.6 && lon <= 104.08) {
    return {
      regionName: 'Singapura (Lokasi Live)',
      currencyCode: 'SGD',
      currencySymbol: 'S$',
      updatedLabel: 'Kemaskini Harga Semasa Singapura',
      fuels: [
        { id: 'RON95' as const, title: 'Petrol Octane 95 (RON95)', priceText: 'S$ 2.88 / liter', note: 'Harga pam semasa Singapura' },
        { id: 'RON97' as const, title: 'Petrol Octane 98 (RON97/98)', priceText: 'S$ 3.38 / liter', note: 'Gred prestasi tinggi' },
        { id: 'Diesel' as const, title: 'Diesel Euro 5', priceText: 'S$ 2.65 / liter', note: 'Diesel komersial & persendirian' },
        { id: 'EV' as const, title: 'Pengecasan EV (DC Fast)', priceText: 'S$ 0.65 / kWh', note: 'Kadar purata stesen EV Singapura' },
      ],
    };
  }

  // 2. Brunei Darussalam
  if (lat >= 4.0 && lat <= 5.05 && lon >= 114.0 && lon <= 115.35) {
    return {
      regionName: 'Brunei Darussalam (Lokasi Live)',
      currencyCode: 'BND',
      currencySymbol: 'B$',
      updatedLabel: 'Kemaskini Harga Semasa Brunei',
      fuels: [
        { id: 'RON95' as const, title: 'Petrol Regular (RON95)', priceText: 'B$ 0.38 / liter', note: 'Harga subsidi Brunei' },
        { id: 'RON97' as const, title: 'Petrol Premium (RON97)', priceText: 'B$ 0.53 / liter', note: 'Gred hijau premium' },
        { id: 'Diesel' as const, title: 'Diesel Euro 5', priceText: 'B$ 0.31 / liter', note: 'Harga pam rasmi Brunei' },
        { id: 'EV' as const, title: 'Pengecasan EV', priceText: 'B$ 0.20 / kWh', note: 'Tarif pengecasan elektrik' },
      ],
    };
  }

  // 3. Thailand
  if (lat > 5.65 && lat <= 20.5 && lon >= 97.3 && lon <= 105.6) {
    return {
      regionName: 'Thailand (Lokasi Live)',
      currencyCode: 'THB',
      currencySymbol: '฿',
      updatedLabel: 'Kemaskini Harga Semasa Thailand',
      fuels: [
        { id: 'RON95' as const, title: 'Gasohol 95 (RON95)', priceText: '฿ 36.50 / liter', note: 'Harga semasa stesen PTT / Bangchak' },
        { id: 'RON97' as const, title: 'Benzene / Super 97', priceText: '฿ 44.20 / liter', note: 'Petrol tulen tanpa etanol' },
        { id: 'Diesel' as const, title: 'High Speed Diesel B7', priceText: '฿ 32.90 / liter', note: 'Harga kawalan Diesel Thailand' },
        { id: 'EV' as const, title: 'EV Supercharger / PEA Volta', priceText: '฿ 7.50 / kWh', note: 'Kadar puncak pengecasan pantas' },
      ],
    };
  }

  // 4. Indonesia
  if (lat < 1.15 || (lat < 5.5 && lon < 100.1)) {
    return {
      regionName: 'Indonesia (Lokasi Live)',
      currencyCode: 'IDR',
      currencySymbol: 'Rp',
      updatedLabel: 'Kemaskini Harga Semasa Pertamina',
      fuels: [
        { id: 'RON95' as const, title: 'Pertamax / RON92-95', priceText: 'Rp 12,950 / liter', note: 'Harga semasa Pertamina Indonesia' },
        { id: 'RON97' as const, title: 'Pertamax Turbo (RON98)', priceText: 'Rp 14,400 / liter', note: 'Oktana tinggi Euro 4' },
        { id: 'Diesel' as const, title: 'Pertamina Dex / Dexlite', priceText: 'Rp 13,550 / liter', note: 'Diesel kualiti tinggi' },
        { id: 'EV' as const, title: 'SPKLU PLN (EV Fast Charge)', priceText: 'Rp 2,475 / kWh', note: 'Tarif rasmi SPKLU Indonesia' },
      ],
    };
  }

  // 5. Malaysia — Sabah, Sarawak & Labuan (Borneo)
  if (lat >= 0.8 && lat <= 7.5 && lon >= 109.5 && lon <= 119.5) {
    return {
      regionName: 'Malaysia — Sabah, Sarawak & Labuan (Lokasi Live)',
      currencyCode: 'MYR',
      currencySymbol: 'RM',
      updatedLabel: 'Harga Rasmi KPDN / MOF Malaysia Semasa',
      fuels: [
        { id: 'RON95' as const, title: 'Petrol RON95', priceText: 'RM 2.05 / liter', note: 'Harga kawalan subsidi Malaysia' },
        { id: 'RON97' as const, title: 'Petrol RON97', priceText: 'RM 3.25 / liter', note: 'Harga apungan mingguan semasa' },
        { id: 'Diesel' as const, title: 'Diesel Euro 5 (Sabah/Sarawak/Labuan)', priceText: 'RM 2.15 / liter', note: 'Harga kekal subsidi Borneo' },
        { id: 'EV' as const, title: 'Pengecasan EV (AC / DC)', priceText: 'RM 1.10 / kWh', note: 'Kadar purata pengecas EV awam' },
      ],
    };
  }

  // 6. Malaysia — Semenanjung Malaysia (Default / Lokasi Live di Malaysia)
  if (lat >= 1.2 && lat <= 6.8 && lon >= 99.5 && lon < 109.5) {
    return {
      regionName: 'Semenanjung Malaysia (Lokasi Live)',
      currencyCode: 'MYR',
      currencySymbol: 'RM',
      updatedLabel: 'Harga Rasmi KPDN / MOF Malaysia Semasa',
      fuels: [
        { id: 'RON95' as const, title: 'Petrol RON95', priceText: 'RM 2.05 / liter', note: 'Harga kawalan subsidi semasa' },
        { id: 'RON97' as const, title: 'Petrol RON97', priceText: 'RM 3.25 / liter', note: 'Harga apungan mingguan semasa' },
        { id: 'Diesel' as const, title: 'Diesel Euro 5 (Semenanjung)', priceText: 'RM 2.95 / liter', note: 'Harga apungan semasa Semenanjung' },
        { id: 'EV' as const, title: 'Pengecasan EV (DC Fast)', priceText: 'RM 1.20 / kWh', note: 'Kadar purata stesen pengecas EV' },
      ],
    };
  }

  // 7. Lokasi Antarabangsa Lain
  return {
    regionName: 'Zon Antarabangsa (Lokasi Live)',
    currencyCode: 'USD',
    currencySymbol: 'US$',
    updatedLabel: 'Harga Purata Pasaran Semasa Lokasi Anda',
    fuels: [
      { id: 'RON95' as const, title: 'Petrol Regular (RON95)', priceText: 'US$ 1.15 / liter', note: 'Harga semasa lokasi langsung' },
      { id: 'RON97' as const, title: 'Petrol Premium (RON97)', priceText: 'US$ 1.38 / liter', note: 'Gred oktana tinggi' },
      { id: 'Diesel' as const, title: 'Diesel Euro 5', priceText: 'US$ 1.22 / liter', note: 'Harga pam semasa' },
      { id: 'EV' as const, title: 'EV Fast Charging', priceText: 'US$ 0.38 / kWh', note: 'Kadar purata pengecasan EV' },
    ],
  };
}

const SECTIONS: {
  id: PeralatanSectionId;
  label: string;
  labelEn: string;
  shortDesc: string;
  shortDescEn: string;
  icon: typeof UserIcon;
}[] = [
  {
    id: 'profile',
    label: 'Profil Pengguna',
    labelEn: 'User Profile',
    shortDesc: 'Profil, Bahasa, Sejarah & Statistik',
    shortDescEn: 'Profile, Language, History & Statistics',
    icon: UserIcon,
  },
  {
    id: 'mapType',
    label: 'Peta',
    labelEn: 'Peta',
    shortDesc: 'Pilih Peta',
    shortDescEn: 'Pilih Peta',
    icon: Layers,
  },
  {
    id: 'tetapanPeta',
    label: 'Tetapan Peta',
    labelEn: 'Map Settings',
    shortDesc: 'Paparan Aplikasi & Navigasi',
    shortDescEn: 'App Display & Navigation',
    icon: Navigation,
  },
  {
    id: 'offlineMap',
    label: 'Peta Offline',
    labelEn: 'Offline Map',
    shortDesc: 'Peta luar talian mengikut negeri (maks 3 negeri)',
    shortDescEn: 'Offline maps by state (max 3 states)',
    icon: HardDrive,
  },
  {
    id: 'locationSharing',
    label: 'Kongsi Lokasi',
    labelEn: 'Kongsi Lokasi',
    shortDesc: 'Perkongsian lokasi & format koordinat GPS',
    shortDescEn: 'Location sharing & GPS coordinate formats',
    icon: Share2,
  },
  {
    id: 'about',
    label: 'Tentang Kami',
    labelEn: 'Tentang Kami',
    shortDesc: 'Maklumat Derap, sumber peta & sumbangan',
    shortDescEn: 'About Derap, map credits & sponsorship',
    icon: FileText,
  },
];

interface PetaPilihanAndaViewProps {
  settings: DerapSettings;
  onUpdateSettings: (partial: Partial<DerapSettings>) => void;
  onClose: () => void;
  onAfterAction?: () => void;
  compact?: boolean;
}

function renderMapTileArtwork(mapType: MapLayerType) {
  switch (mapType) {
    case 'ofm-3d':
      return (
        <svg viewBox="0 0 68 68" preserveAspectRatio="xMidYMid slice" className="w-full h-full">
          <defs>
            <linearGradient id="derap3dBg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#e0f2fe" />
              <stop offset="100%" stopColor="#bae6fd" />
            </linearGradient>
          </defs>
          <rect width="68" height="68" fill="url(#derap3dBg)" />
          <path d="M-4 54 L72 34" stroke="#ffffff" strokeWidth="6" />
          <path d="M12 68 L44 0" stroke="#ffffff" strokeWidth="4" opacity="0.85" />
          {/* Menara 3D Belakang */}
          <polygon points="44,12 56,18 44,24 32,18" fill="#ffffff" stroke="#1e293b" strokeWidth="1.6" strokeLinejoin="round" />
          <polygon points="32,18 44,24 44,44 32,38" fill="#cbd5e1" stroke="#1e293b" strokeWidth="1.6" strokeLinejoin="round" />
          <polygon points="44,24 56,18 56,38 44,44" fill="#38bdf8" stroke="#1e293b" strokeWidth="1.6" strokeLinejoin="round" />
          {/* Menara 3D Utama Hadapan */}
          <polygon points="28,22 44,30 28,38 12,30" fill="#ffffff" stroke="#0f172a" strokeWidth="1.9" strokeLinejoin="round" />
          <polygon points="12,30 28,38 28,57 12,49" fill="#e2e8f0" stroke="#0f172a" strokeWidth="1.9" strokeLinejoin="round" />
          <polygon points="28,38 44,30 44,49 28,57" fill="#10b981" stroke="#0f172a" strokeWidth="1.9" strokeLinejoin="round" />
          <polygon points="28,46 44,38 44,49 28,57" fill="#059669" opacity="0.55" />
        </svg>
      );
    case 'ofm-fiord':
      return (
        <svg viewBox="0 0 68 68" className="w-full h-full">
          <defs>
            <linearGradient id="derapFiordSea" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#0f243e" />
              <stop offset="100%" stopColor="#1e3a5f" />
            </linearGradient>
          </defs>
          <rect width="68" height="68" fill="url(#derapFiordSea)" />
          <path d="M26,0 L68,0 L68,44 C52,40 38,26 26,0 Z" fill="#1e4d6b" />
          <path d="M0,42 C18,36 32,44 48,68 L0,68 Z" fill="#234e70" />
          <path d="M10,68 C22,50 38,38 68,20" fill="none" stroke="#38bdf8" strokeWidth="3.8" strokeLinecap="round" />
          <path d="M0,26 C22,28 36,38 52,68" fill="none" stroke="#2dd4bf" strokeWidth="2.4" strokeLinecap="round" opacity="0.9" />
          <circle cx="34" cy="40" r="3.4" fill="#7dd3fc" stroke="#0f172a" strokeWidth="1.3" />
        </svg>
      );
    case 'ofm-bright':
      return (
        <svg viewBox="0 0 68 68" className="w-full h-full">
          <rect width="68" height="68" fill="#f8fafc" />
          <path d="M0,0 L34,0 C28,18 16,28 0,34 Z" fill="#86efac" />
          <path d="M40,68 C42,46 52,32 68,26 L68,68 Z" fill="#7dd3fc" />
          <rect x="40" y="10" width="18" height="12" rx="3" fill="#e2e8f0" />
          <path d="M-4,52 Q28,42 72,14" fill="none" stroke="#ffffff" strokeWidth="8.5" strokeLinecap="round" />
          <path d="M-4,52 Q28,42 72,14" fill="none" stroke="#fbbf24" strokeWidth="4.6" strokeLinecap="round" />
          <path d="M18,-4 L42,72" fill="none" stroke="#ffffff" strokeWidth="4.5" />
          <path d="M18,-4 L42,72" fill="none" stroke="#cbd5e1" strokeWidth="1.2" />
        </svg>
      );
    case 'transport':
      return (
        <svg viewBox="0 0 68 68" preserveAspectRatio="xMidYMid slice" className="w-full h-full">
          <rect width="68" height="68" fill="#ffffff" />
          {/* Sungai / tasik baby blue */}
          <path d="M42,0 C40,18 48,30 68,36 L68,0 Z" fill="#9bd7ff" />
          <path d="M0,48 C16,44 26,52 34,68 L0,68 Z" fill="#89cff0" opacity="0.85" />
          {/* Jalan silver dengan garis tepi */}
          <path d="M-4,24 L72,16" stroke="#9aa5b4" strokeWidth="7" />
          <path d="M-4,24 L72,16" stroke="#cbd5e1" strokeWidth="5" />
          <path d="M-4,48 L72,40" stroke="#b8c2ce" strokeWidth="6" />
          <path d="M-4,48 L72,40" stroke="#dde4ec" strokeWidth="4.2" />
          <path d="M22,-4 L30,72" stroke="#9aa5b4" strokeWidth="7" />
          <path d="M22,-4 L30,72" stroke="#cbd5e1" strokeWidth="5" />
          {/* Laluan Pintar Peta Grab */}
          <path
            d="M10,56 C22,44 26,34 38,28 C48,24 52,16 58,10"
            fill="none"
            stroke="#00a6fb"
            strokeWidth="4.4"
            strokeLinecap="round"
          />
          <circle cx="34" cy="32" r="7" fill="#00a6fb" stroke="#ffffff" strokeWidth="2.2" />
          <circle cx="34" cy="32" r="2.6" fill="#ffffff" />
        </svg>
      );
    case 'standard':
      return (
        <svg viewBox="0 0 68 68" className="w-full h-full">
          <rect width="68" height="68" fill="#f3f1ea" />
          <rect x="6" y="6" width="20" height="16" rx="3" fill="#bbf7d0" />
          <line x1="-4" y1="26" x2="72" y2="16" stroke="#ffffff" strokeWidth="6" />
          <line x1="20" y1="-4" x2="36" y2="72" stroke="#ffffff" strokeWidth="6.5" />
          <line x1="-4" y1="54" x2="72" y2="38" stroke="#fb923c" strokeWidth="4.2" />
          <line x1="50" y1="-4" x2="44" y2="72" stroke="#ffffff" strokeWidth="4.5" />
          <circle cx="31" cy="46" r="6.5" fill="#fde047" stroke="#ffffff" strokeWidth="2.2" />
          <circle cx="31" cy="46" r="2.2" fill="#f3f1ea" />
        </svg>
      );
    case 'satellite':
      return (
        <svg viewBox="0 0 68 68" preserveAspectRatio="xMidYMid slice" className="w-full h-full">
          <defs>
            <linearGradient id="derapSatSea" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#082f49" />
              <stop offset="100%" stopColor="#0f172a" />
            </linearGradient>
          </defs>
          <rect width="68" height="68" fill="url(#derapSatSea)" />
          <path d="M0,0 L46,0 C40,18 24,30 0,36 Z" fill="#166534" />
          <path d="M0,0 L34,0 C28,12 16,22 0,26 Z" fill="#22c55e" opacity="0.35" />
          <path d="M68,26 C50,34 42,48 38,68 L68,68 Z" fill="#15803d" />
          <path d="M0,52 C14,50 22,58 26,68 L0,68 Z" fill="#14532d" />
          <g transform="translate(34,34) rotate(-40)">
            <rect x="-22" y="-6" width="14" height="12" rx="2" fill="#38bdf8" stroke="#f8fafc" strokeWidth="1.2" />
            <rect x="8" y="-6" width="14" height="12" rx="2" fill="#38bdf8" stroke="#f8fafc" strokeWidth="1.2" />
            <rect x="-6" y="-6" width="12" height="12" rx="2.5" fill="#e2e8f0" stroke="#334155" strokeWidth="1.4" />
            <circle cx="0" cy="0" r="2.2" fill="#0ea5e9" />
          </g>
        </svg>
      );
    case 'topo':
      return (
        <svg viewBox="0 0 68 68" preserveAspectRatio="xMidYMid slice" className="w-full h-full">
          <defs>
            <linearGradient id="derapTopoBg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fafaf9" />
              <stop offset="100%" stopColor="#ecfdf5" />
            </linearGradient>
          </defs>
          <rect width="68" height="68" fill="url(#derapTopoBg)" />
          <ellipse cx="38" cy="36" rx="9" ry="12" transform="rotate(-15 38 36)" fill="#d1fae5" fillOpacity="0.6" stroke="#10b981" strokeWidth="1.6" />
          <ellipse cx="37" cy="36" rx="17" ry="21" transform="rotate(-15 37 36)" fill="none" stroke="#64748b" strokeWidth="1.4" />
          <ellipse cx="36" cy="36" rx="26" ry="30" transform="rotate(-15 36 36)" fill="none" stroke="#94a3b8" strokeWidth="1.4" />
          <ellipse cx="35" cy="36" rx="35" ry="39" transform="rotate(-15 35 36)" fill="none" stroke="#cbd5e1" strokeWidth="1.3" />
          <polygon points="38,29 43,39 33,39" fill="#059669" stroke="#ffffff" strokeWidth="1.2" strokeLinejoin="round" />
        </svg>
      );
    case 'positron':
    default:
      return (
        <svg viewBox="0 0 68 68" className="w-full h-full">
          <rect width="68" height="68" fill="#f8fafc" />
          <path d="M0,48 C22,40 44,54 68,44 L68,68 L0,68 Z" fill="#e2e8f0" />
          <rect x="10" y="10" width="14" height="12" rx="2" fill="#e2e8f0" />
          <rect x="44" y="12" width="16" height="10" rx="2" fill="#e2e8f0" />
          <line x1="-4" y1="28" x2="72" y2="18" stroke="#ffffff" strokeWidth="6" />
          <line x1="-4" y1="28" x2="72" y2="18" stroke="#94a3b8" strokeWidth="1.2" />
          <line x1="26" y1="-4" x2="40" y2="72" stroke="#ffffff" strokeWidth="5.5" />
          <line x1="26" y1="-4" x2="40" y2="72" stroke="#cbd5e1" strokeWidth="1.1" />
          <line x1="50" y1="-4" x2="12" y2="72" stroke="#ffffff" strokeWidth="4" />
        </svg>
      );
  }
}

const MAP_TILE_LABELS: Record<MapLayerType, string> = {
  'ofm-3d': 'Peta 3D',
  'ofm-fiord': 'Peta Piawai (OSM)',
  'ofm-bright': 'Peta Piawai (OSM)',
  transport: 'Peta Piawai (OSM)',
  standard: 'Peta Piawai (OSM)',
  satellite: 'Peta Satelit',
  topo: 'Peta Topografi',
  positron: 'Peta Positron',
};

const ALL_MAP_SLOTS: MapLayerType[] = [
  'satellite',
  'positron',
  'ofm-3d',
  'topo',
];

function getDayNightScheduledMapType(now: Date = new Date()): MapLayerType {
  const hour = now.getHours();
  return hour >= 7 && hour < 19 ? 'topo' : 'satellite';
}

export function PetaPilihanAndaView({
  settings,
  onUpdateSettings,
  onClose,
  onAfterAction,
  compact = false,
}: PetaPilihanAndaViewProps) {
  const isTrafficActive = Boolean(
    settings.osmandTrafficOverlay || settings.showTrafficOverlay
  );
  const isAutoDayNightActive = settings.autoDayNightMap === true;
  const [isSyncingMap, setIsSyncingMap] = useState(false);
  const [syncStatusText, setSyncStatusText] = useState<string | null>(null);
  const [activeDataVersion, setActiveDataVersion] = useState<string>(() =>
    getActiveMapDataVersion()
  );

  useEffect(() => {
    const handleSyncRefresh = (ev: Event) => {
      const customEv = ev as CustomEvent<{ version?: string }>;
      setActiveDataVersion(customEv.detail?.version || getActiveMapDataVersion());
    };
    window.addEventListener('derap:map-sync-refresh', handleSyncRefresh);
    return () => {
      window.removeEventListener('derap:map-sync-refresh', handleSyncRefresh);
    };
  }, []);

  const rawMapType = settings.mapType;
  const activeMapType: MapLayerType =
    rawMapType &&
    (ALL_MAP_SLOTS.includes(rawMapType as MapLayerType) ||
      rawMapType === 'standard')
      ? (rawMapType as MapLayerType)
      : 'positron';

  const currentHour = new Date().getHours();
  const isDaySchedule = currentHour >= 7 && currentHour < 19;

  async function handleSyncLatestMapData() {
    if (isSyncingMap) return;
    setIsSyncingMap(true);
    try {
      const res = await syncLatestMapDataNov2026();
      setActiveDataVersion(res.version);
      setSyncStatusText(res.statusMessage);
      onAfterAction?.();
    } finally {
      setIsSyncingMap(false);
    }
  }

  function handleSelectMapType(targetType: MapLayerType) {
    onUpdateSettings({
      mapType: targetType,
      autoDayNightMap: false,
    });
    onAfterAction?.();
  }

  function handleToggleDayNight() {
    const nextEnabled = !isAutoDayNightActive;
    if (nextEnabled) {
      onUpdateSettings({
        autoDayNightMap: true,
        mapType: getDayNightScheduledMapType(),
      });
    } else {
      onUpdateSettings({
        autoDayNightMap: false,
      });
    }
    onAfterAction?.();
  }

  return (
    <div
      className={`w-full ${
        compact
          ? 'max-w-md py-2 px-2.5'
          : 'max-w-xl py-1 px-0.5 sm:px-1.5'
      } mx-auto bg-white rounded-2xl flex flex-col items-center text-center select-none`}
    >
      {/* BARIS HEADER MODEN + KAD PETA AKTIF PADAT (TIDAK MUDAH TERSOROK DALAM LANDSKAP & POTRET) */}
      <div
        className={`w-full flex items-center justify-between gap-2 ${
          compact ? 'mb-2 pr-1' : 'mb-3 pr-10'
        }`}
      >
        <div className="text-left min-w-0">
          <h3
            className={`${
              compact
                ? 'text-xs sm:text-sm font-extrabold'
                : 'text-lg sm:text-xl font-extrabold'
            } text-slate-950 tracking-tight leading-tight`}
          >
            Pilih Peta
          </h3>
          {isAutoDayNightActive && (
            <p
              className={`${
                compact ? 'text-[9px]' : 'text-[11px] sm:text-xs'
              } font-medium text-slate-500 leading-tight mt-0.5`}
            >
              {isDaySchedule
                ? 'Mod Auto Day/Night (07:00–19:00 · Peta Topografi)'
                : 'Mod Auto Day/Night (19:00–07:00 · Peta Satelit)'}
            </p>
          )}
        </div>
      </div>

      {/* KAD PETA AKTIF MODEN (SKY BLUE ACCENT) */}
      <div
        className={`w-full ${
          compact ? 'mb-2 px-2.5 py-1.5 rounded-xl' : 'mb-3 px-3.5 py-2.5 rounded-2xl'
        } border-2 border-[#00a6fb] bg-gradient-to-r from-sky-50/90 via-white to-slate-50 flex items-center justify-between gap-3 shadow-xs`}
      >
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div
            className={`relative shrink-0 ${
              compact ? 'w-9 h-9 rounded-lg' : 'w-12 h-12 sm:w-14 sm:h-14 rounded-xl'
            } shadow-xs border border-sky-200 bg-white`}
          >
            <div
              className={`derap-settings-artwork w-full h-full ${
                compact ? 'rounded-lg' : 'rounded-xl'
              } overflow-hidden`}
            >
              {renderMapTileArtwork(activeMapType)}
            </div>
            <span
              className={`absolute -top-1 -right-1 ${
                compact ? 'w-4 h-4 rounded-full' : 'w-5 h-5 rounded-full'
              } bg-[#00a6fb] text-white flex items-center justify-center shadow-xs`}
            >
              <Check size={compact ? 9 : 12} className="stroke-[3]" />
            </span>
          </div>
          <div className="text-left min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span
                className={`${
                  compact ? 'text-[9px] px-1.5 py-0.5' : 'text-[10px] px-2 py-0.5'
                } rounded-full bg-[#00a6fb] text-white font-bold uppercase tracking-wider leading-none`}
              >
                Aktif
              </span>
              <span
                className={`${
                  compact ? 'text-[9px]' : 'text-[11px]'
                } font-semibold text-slate-500`}
              >
                Sedang Digunakan
              </span>
            </div>
            <p
              className={`${
                compact ? 'text-xs mt-0.5' : 'text-base sm:text-lg mt-0.5'
              } font-extrabold text-slate-950 tracking-tight truncate`}
            >
              {MAP_TILE_LABELS[activeMapType]}
            </p>
          </div>
        </div>

        <div className="hidden sm:flex flex-col items-end shrink-0 text-right">
          <span className="text-[10px] font-bold uppercase tracking-wider text-sky-800 bg-sky-100/90 border border-sky-200 px-2 py-0.5 rounded-full">
            {isTrafficActive ? 'Trafik ON' : 'Trafik OFF'}
          </span>
          <span className="text-[10px] font-semibold text-slate-500 mt-1">
            {isAutoDayNightActive ? 'Day/Night ON' : 'Day/Night OFF'}
          </span>
        </div>
      </div>

      {/* KOLAJ 2×2 BAGI 4 PILIHAN PETA */}
      <div
        className={`w-full grid grid-cols-2 ${
          compact ? 'gap-2 mb-2' : 'gap-2.5 sm:gap-3 mb-3'
        }`}
      >
        {ALL_MAP_SLOTS.map((slotType) => {
          const isSelected = activeMapType === slotType;
          return (
            <button
              key={slotType}
              type="button"
              onClick={() => handleSelectMapType(slotType)}
              aria-pressed={isSelected}
              className={`group relative flex flex-col items-center justify-between ${
                compact ? 'p-1.5 rounded-xl gap-1.5' : 'p-2 rounded-2xl gap-2'
              } border-2 transition-all cursor-pointer active:scale-[0.98] ${
                isSelected
                  ? 'bg-sky-50/85 border-[#00a6fb] shadow-sm'
                  : 'bg-slate-50/80 hover:bg-slate-100/90 border-slate-200/85'
              }`}
            >
              <div
                className={`relative w-full ${
                  compact
                    ? 'h-14 rounded-lg'
                    : 'h-20 sm:h-24 rounded-xl'
                } shrink-0 overflow-visible`}
              >
                <div
                  className={`derap-settings-artwork w-full h-full ${
                    compact ? 'rounded-lg' : 'rounded-xl'
                  } overflow-hidden shadow-xs border ${
                    isSelected
                      ? 'border-[#00a6fb] ring-2 ring-[#00a6fb]/25'
                      : 'border-slate-200/90 group-hover:shadow-md'
                  } transition-all [&_svg]:w-full [&_svg]:h-full [&_svg]:object-cover`}
                >
                  {renderMapTileArtwork(slotType)}
                </div>
                {isSelected && (
                  <span
                    className={`absolute -top-1.5 -right-1.5 ${
                      compact ? 'w-4 h-4 rounded-full' : 'w-5 h-5 rounded-full'
                    } bg-[#00a6fb] text-white flex items-center justify-center shadow-xs`}
                  >
                    <Check size={compact ? 9 : 11} className="stroke-[3]" />
                  </span>
                )}
              </div>
              <span
                className={`${
                  compact
                    ? 'text-[10.5px] font-extrabold'
                    : 'text-xs sm:text-[13px] font-extrabold'
                } ${
                  isSelected ? 'text-[#0077b6]' : 'text-slate-800'
                } leading-tight text-center`}
              >
                {MAP_TILE_LABELS[slotType]}
              </span>
            </button>
          );
        })}
      </div>

      {/* BARIS KAWALAN DI BAWAH PETA: TINDANAN TRAFIK AKTIF, KEMASKINI PETA & DAY/NIGHT */}
      <div
        className={`w-full grid grid-cols-3 ${
          compact ? 'gap-1.5 mb-2' : 'gap-2 mb-3'
        }`}
      >
        {/* 1. Button Tindanan Trafik Aktif (ON secara default) */}
        <button
          type="button"
          onClick={() => {
            const nextActive = !isTrafficActive;
            onUpdateSettings({
              osmandTrafficOverlay: nextActive,
              showTrafficOverlay: nextActive,
            });
            onAfterAction?.();
          }}
          aria-pressed={isTrafficActive}
          className={`flex flex-col items-center justify-between ${
            compact ? 'p-1.5 rounded-xl min-h-[58px]' : 'p-2.5 rounded-2xl min-h-[72px]'
          } border transition-all cursor-pointer active:scale-95 ${
            isTrafficActive
              ? 'bg-sky-50/80 border-[#00a6fb] text-slate-900 shadow-xs'
              : 'bg-slate-100 border-slate-200 text-slate-600'
          }`}
        >
          <div className="w-full flex items-center justify-between gap-1">
            <Activity
              size={compact ? 12 : 15}
              className={isTrafficActive ? 'text-[#00a6fb]' : 'text-slate-400'}
            />
            <span
              className={`${
                compact ? 'text-[8px] px-1.5 py-0.5' : 'text-[9.5px] px-2 py-0.5'
              } rounded-full font-extrabold uppercase tracking-wide ${
                isTrafficActive
                  ? 'bg-[#00a6fb] text-white'
                  : 'bg-slate-300 text-slate-700'
              }`}
            >
              {isTrafficActive ? 'ON' : 'OFF'}
            </span>
          </div>
          <span
            className={`${
              compact ? 'text-[9px]' : 'text-[11px] sm:text-xs'
            } font-extrabold leading-tight text-left w-full mt-1`}
          >
            Tindanan Trafik Aktif
          </span>
        </button>

        {/* 2. Button Kemaskini Peta */}
        <button
          type="button"
          onClick={handleSyncLatestMapData}
          disabled={isSyncingMap}
          className={`flex flex-col items-center justify-between ${
            compact ? 'p-1.5 rounded-xl min-h-[58px]' : 'p-2.5 rounded-2xl min-h-[72px]'
          } bg-white hover:bg-slate-50 border border-slate-300 text-slate-900 shadow-2xs transition-all cursor-pointer active:scale-95 disabled:opacity-60`}
        >
          <div className="w-full flex items-center justify-between gap-1">
            <RefreshCw
              size={compact ? 12 : 15}
              className={`text-[#00a6fb] ${isSyncingMap ? 'animate-spin' : ''}`}
            />
            <span
              className={`${
                compact ? 'text-[8px] px-1.5 py-0.5' : 'text-[9.5px] px-2 py-0.5'
              } rounded-full font-bold bg-sky-100 text-[#0077b6]`}
            >
              Sync
            </span>
          </div>
          <span
            className={`${
              compact ? 'text-[9px]' : 'text-[11px] sm:text-xs'
            } font-extrabold leading-tight text-left w-full mt-1`}
          >
            {isSyncingMap ? 'Menyelaras...' : 'Kemaskini Peta'}
          </span>
        </button>

        {/* 3. Button Day/Night (ON secara default: 7am-7pm Positron, 7pm-7am Fiord) */}
        <button
          type="button"
          onClick={handleToggleDayNight}
          aria-pressed={isAutoDayNightActive}
          className={`flex flex-col items-center justify-between ${
            compact ? 'p-1.5 rounded-xl min-h-[58px]' : 'p-2.5 rounded-2xl min-h-[72px]'
          } border transition-all cursor-pointer active:scale-95 ${
            isAutoDayNightActive
              ? 'bg-gradient-to-br from-amber-50 via-white to-sky-50 border-[#00a6fb] text-slate-900 shadow-xs'
              : 'bg-slate-100 border-slate-200 text-slate-600'
          }`}
        >
          <div className="w-full flex items-center justify-between gap-1">
            <div className="flex items-center gap-0.5">
              <Sun
                size={compact ? 11 : 13}
                className={isAutoDayNightActive ? 'text-amber-500' : 'text-slate-400'}
              />
              <Moon
                size={compact ? 11 : 13}
                className={isAutoDayNightActive ? 'text-[#00a6fb]' : 'text-slate-400'}
              />
            </div>
            <span
              className={`${
                compact ? 'text-[8px] px-1.5 py-0.5' : 'text-[9.5px] px-2 py-0.5'
              } rounded-full font-extrabold uppercase tracking-wide ${
                isAutoDayNightActive
                  ? 'bg-[#00a6fb] text-white'
                  : 'bg-slate-300 text-slate-700'
              }`}
            >
              {isAutoDayNightActive ? 'ON' : 'OFF'}
            </span>
          </div>
          <div className="w-full text-left mt-1">
            <span
              className={`${
                compact ? 'text-[9px]' : 'text-[11px] sm:text-xs'
              } font-extrabold leading-tight block`}
            >
              Day/Night
            </span>
            <span
              className={`${
                compact ? 'text-[7.5px]' : 'text-[9px]'
              } font-semibold text-slate-500 leading-none block mt-0.5 truncate`}
            >
              {isDaySchedule ? '7am–7pm Topo' : '7pm–7am Satelit'}
            </span>
          </div>
        </button>
      </div>

      {syncStatusText && (
        <p
          className={`w-full ${
            compact ? 'text-[9px] mb-1.5' : 'text-[11.5px] mb-2.5'
          } font-bold text-slate-900 bg-sky-50 border border-sky-300 rounded-xl px-2.5 py-1.5 text-center`}
        >
          {syncStatusText}
        </p>
      )}

      {/* BARIS BAWAH: BUTANG OK / SELESAI BIRU LANGIT + PENUNJUK KESEGARAN DATA */}
      <div className="w-full flex flex-col items-center gap-2">
        <button
          type="button"
          onClick={onClose}
          className={`${
            compact
              ? 'w-full py-2 text-xs font-extrabold'
              : 'w-full py-3 text-[15px] font-extrabold'
          } rounded-full bg-[#00a6fb] hover:bg-sky-500 active:scale-[0.98] text-white shadow-md shadow-sky-500/25 transition-all cursor-pointer`}
        >
          OK
        </button>

        <div
          style={{ fontFamily: 'Arial, sans-serif' }}
          className={`w-full text-center ${
            compact ? 'pt-1' : 'pt-1.5'
          } border-t border-slate-200/80`}
        >
          <p
            className={`${
              compact ? 'text-[8.5px]' : 'text-[10.5px]'
            } font-semibold text-slate-700 leading-tight`}
          >
            Sumber Data Aktif: {MAP_TILE_LABELS[activeMapType]} · Positron / Peta 3D / Satelit / Topo
          </p>
          <p
            className={`${
              compact ? 'text-[8px]' : 'text-[10px]'
            } font-normal text-slate-500 leading-tight mt-0.5`}
          >
            Suapan Peta &amp; POI Terkini: November 2026 (v{activeDataVersion})
          </p>
        </div>
      </div>
    </div>
  );
}

interface PetaPilihanAndaPopoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: DerapSettings;
  onUpdateSettings: (partial: Partial<DerapSettings>) => void;
}

export function PetaPilihanAndaPopoutModal({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
}: PetaPilihanAndaPopoutModalProps) {
  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      style={{
        paddingTop: 'max(0.5rem, env(safe-area-inset-top))',
        paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))',
        paddingLeft: 'max(0.5rem, env(safe-area-inset-left))',
        paddingRight: 'max(0.5rem, env(safe-area-inset-right))',
      }}
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-2 sm:p-4 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md sm:max-w-lg landscape:max-w-2xl rounded-[24px] sm:rounded-[30px] bg-white shadow-2xl border border-slate-200 max-h-[calc(100dvh-1rem)] sm:max-h-[90dvh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup Pilih Peta"
          className="absolute top-3 right-3 sm:top-4 sm:right-4 z-20 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 hover:text-slate-950 flex items-center justify-center shadow-2xs transition-colors cursor-pointer"
        >
          <X size={18} />
        </button>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-5">
          <PetaPilihanAndaView
            settings={settings}
            onUpdateSettings={onUpdateSettings}
            onClose={onClose}
          />
        </div>
      </div>
    </div>
  );
}

export function PeralatanModal({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  voiceEnabled,
  onToggleVoice,
  gps,
  startPlace,
  onLocateMe,
  localReportsCount,
  onClearLocalReports,
  rewardPoints = 0,
  batteryLevelPct = null,
  isBatteryCharging = false,
  isBatterySaverActive = false,
  tripHistory = [],
  userStats,
  onUpdateUserStats,
}: PeralatanModalProps) {
  const [activeTab, setActiveTab] = useState<PeralatanSectionId>('profile');
  const [profileSubTab, setProfileSubTab] = useState<'info' | 'history' | 'stats'>('info');
  const [sekitarSubTab, setSekitarSubTab] = useState<'weather' | 'prayerTimes' | 'kiblat'>('weather');
  const [tetapanPetaSubTab, setTetapanPetaSubTab] = useState<'appDisplay' | 'navigation' | 'vehicle'>('appDisplay');
  const [privacySubTab, setPrivacySubTab] = useState<'offlineMap' | 'locationSharing'>('offlineMap');
  const [compassHeading, setCompassHeading] = useState<number>(0);
  const [hasHardwareCompass, setHasHardwareCompass] = useState<boolean>(false);
  const [isCalibratingCompass, setIsCalibratingCompass] = useState<boolean>(false);
  const [statsSavedMsg, setStatsSavedMsg] = useState<string>('');
  const isEn = settings.appLanguage === 'en';

  const recentDestinations = tripHistory.slice(0, 5);
  const totalRecordedDistanceMeters = recentDestinations.reduce(
    (sum, item) => sum + (item.distanceMeters || 0),
    0
  );
  const totalRecordedDistanceKm = (totalRecordedDistanceMeters / 1000).toFixed(1);

  // Statistik Perjalanan Bulanan/Tahunan & Mata Ganjaran Sebenar (Minit Penggunaan + Laporan Insiden: Harian, Bulanan, Keseluruhan)
  const monthlyDistanceMeters = userStats?.monthlyDistanceMeters ?? 0;
  const yearlyDistanceMeters = userStats?.yearlyDistanceMeters ?? 0;
  const monthlyDistanceKm = (monthlyDistanceMeters / 1000).toFixed(1);
  const yearlyDistanceKm = (yearlyDistanceMeters / 1000).toFixed(1);

  const dailyUsageMinutes = userStats?.dailyUsageMinutes ?? 0;
  const monthlyUsageMinutes = userStats?.monthlyUsageMinutes ?? 0;
  const overallUsageMinutes = userStats?.overallUsageMinutes ?? 0;

  const dailyIncidentReports = userStats?.dailyIncidentReports ?? 0;
  const monthlyIncidentReports = userStats?.monthlyIncidentReports ?? 0;
  const overallIncidentReports = userStats?.overallIncidentReports ?? 0;

  // Jumlah Mata Ganjaran = Jumlah Minit Penggunaan (1 minit = 1 mata) + Jumlah Laporan Insiden (1 laporan = 1 mata)
  const dailyRewardPoints = dailyUsageMinutes + dailyIncidentReports;
  const monthlyRewardPoints = monthlyUsageMinutes + monthlyIncidentReports;
  const overallRewardPoints =
    userStats !== undefined
      ? overallUsageMinutes + overallIncidentReports
      : rewardPoints;
  const monthlyBreakdownList = userStats?.monthlyBreakdown ?? [];

  // Keadaan Auth & Profil
  const [firebaseUser, setFirebaseUser] = useState<User | null>(auth.currentUser);
  const [profileName, setProfileName] = useState<string>(() => {
    return localStorage.getItem('derap_profile_name') || 'Pemandu Derap';
  });
  const [profileEmail, setProfileEmail] = useState<string>(() => {
    return localStorage.getItem('derap_profile_email') || '';
  });
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authLoading, setAuthLoading] = useState(false);
  const [authMessage, setAuthMessage] = useState('');
  const [authError, setAuthError] = useState('');

  // Keadaan Waktu Solat Live
  const [prayerTimings, setPrayerTimings] = useState<PrayerTimings | null>(null);
  const [hijriDateStr, setHijriDateStr] = useState('');
  const [loadingPrayer, setLoadingPrayer] = useState(false);
  const [prayerError, setPrayerError] = useState('');

  // Keadaan Cuaca, Ramalan, Bulan & Tide Times Live
  const [weatherData, setWeatherData] = useState<LiveWeatherData | null>(null);
  const [loadingWeather, setLoadingWeather] = useState(false);
  const [weatherError, setWeatherError] = useState('');

  // Keadaan Location Sharing & Bank Copy
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCoordId, setCopiedCoordId] = useState<CoordinateFormatType | null>(
    null
  );
  const [copiedBankAcc, setCopiedBankAcc] = useState(false);

  // Keadaan Offline Maps (Mengikut Negeri, Maksimum 3 Negeri)
  const [downloadingStateId, setDownloadingStateId] = useState<string | null>(
    null
  );
  const [downloadStatePct, setDownloadStatePct] = useState<number>(0);
  const [offlineLimitError, setOfflineLimitError] = useState<string>('');
  const [savedOfflineStates, setSavedOfflineStates] = useState<
    SavedOfflineState[]
  >(() => {
    try {
      const raw = localStorage.getItem(OFFLINE_MAPS_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      const validIds = new Set(OFFLINE_MALAYSIA_STATES.map((s) => s.id));
      return parsed
        .filter((item: SavedOfflineState) => item && validIds.has(item.id))
        .slice(0, MAX_OFFLINE_STATES);
    } catch {
      return [];
    }
  });

  const totalOfflineUsedMb = savedOfflineStates.reduce(
    (sum, item) => sum + item.sizeMb,
    0
  );

  async function handleDownloadOfflineState(stateItem: OfflineStateItem) {
    setOfflineLimitError('');
    if (savedOfflineStates.some((s) => s.id === stateItem.id)) return;

    if (savedOfflineStates.length >= MAX_OFFLINE_STATES) {
      setOfflineLimitError(
        `Had maksimum ${MAX_OFFLINE_STATES} negeri dicapai! Sila padam salah satu negeri yang tersimpan terlebih dahulu.`
      );
      return;
    }

    setDownloadingStateId(stateItem.id);
    setDownloadStatePct(8);

    try {
      // Bina grid jubin peta berbilang tahap zoom (10, 11, 12, 13) untuk liputan negeri luar talian sebenar
      const latRad = (stateItem.lat * Math.PI) / 180;
      const getTileXY = (z: number) => {
        const n = Math.pow(2, z);
        const x = Math.floor(((stateItem.lon + 180) / 360) * n);
        const y = Math.floor(
          ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
        );
        return { x, y, n };
      };

      const tileUrls: string[] = [];
      const zoomGridSpecs: Array<{ zoom: number; radius: number; styles: string[] }> = [
        { zoom: 10, radius: 1, styles: ['standard'] },
        { zoom: 11, radius: 1, styles: ['standard'] },
        { zoom: 12, radius: 1, styles: ['standard', 'topo'] },
        { zoom: 13, radius: 1, styles: ['standard'] },
      ];

      for (const spec of zoomGridSpecs) {
        const { x, y, n } = getTileXY(spec.zoom);
        for (const style of spec.styles) {
          for (let dx = -spec.radius; dx <= spec.radius; dx++) {
            for (let dy = -spec.radius; dy <= spec.radius; dy++) {
              const tx = (x + dx + n) % n;
              const ty = Math.max(0, Math.min(n - 1, y + dy));
              tileUrls.push(`/api/tiles/${style}/${spec.zoom}/${tx}/${ty}.png`);
            }
          }
        }
      }

      const cache =
        typeof window !== 'undefined' && 'caches' in window
          ? await window.caches.open('derap-offline-tiles-v1').catch(() => null)
          : null;

      // Muat turun jubin secara berkumpulan (4 serentak) supaya pantas tanpa membebankan CPU
      const batchSize = 4;
      let completedCount = 0;
      for (let i = 0; i < tileUrls.length; i += batchSize) {
        const batch = tileUrls.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async (url) => {
            try {
              const resp = await fetch(url);
              if (cache && resp.ok) {
                await cache.put(url, resp.clone());
              }
            } catch {
              // Abaikan ralat satu jubin
            } finally {
              completedCount += 1;
            }
          })
        );
        setDownloadStatePct(
          Math.min(92, Math.max(12, Math.round((completedCount / tileUrls.length) * 90)))
        );
      }

      // Pra-simpan POI & alamat negeri untuk carian destinasi semasa luar talian
      await prefetchDistrictOfflinePlaces(
        stateItem.negeri,
        stateItem.negeri,
        stateItem.lat,
        stateItem.lon
      ).catch(() => {});
      setDownloadStatePct(100);

      const newEntry: SavedOfflineState = {
        ...stateItem,
        savedAt: new Date().toLocaleDateString('ms-MY'),
      };

      const nextList = [...savedOfflineStates, newEntry];
      setSavedOfflineStates(nextList);
      try {
        localStorage.setItem(OFFLINE_MAPS_STORAGE_KEY, JSON.stringify(nextList));
        window.dispatchEvent(new CustomEvent('derap:offline-maps-updated'));
      } catch {
        // Abaikan
      }
    } finally {
      setDownloadingStateId(null);
      setDownloadStatePct(0);
    }
  }

  function handleRemoveOfflineState(id: string) {
    setOfflineLimitError('');
    const nextList = savedOfflineStates.filter((s) => s.id !== id);
    setSavedOfflineStates(nextList);
    try {
      localStorage.setItem(OFFLINE_MAPS_STORAGE_KEY, JSON.stringify(nextList));
      if (nextList.length === 0 && typeof window !== 'undefined' && 'caches' in window) {
        window.caches.delete('derap-offline-tiles-v1').catch(() => {});
      }
      window.dispatchEvent(new CustomEvent('derap:offline-maps-updated'));
    } catch {
      // Abaikan
    }
  }

  // Pantau status log masuk Firebase Auth & muatkan profil dari Firestore
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        const nameVal = user.displayName || profileName || 'Pengguna Derap';
        const emailVal = user.email || profileEmail || 'pengguna@derap.my';
        setProfileName(nameVal);
        setProfileEmail(emailVal);

        const path = `users/${user.uid}`;
        try {
          const snap = await getDoc(doc(db, 'users', user.uid));
          if (snap.exists()) {
            const data = snap.data();
            if (data.displayName) setProfileName(String(data.displayName));
            if (data.email) setProfileEmail(String(data.email));
            if (
              data.vehicleType ||
              data.vehicleIcon ||
              data.mapType ||
              data.vehiclePlate
            ) {
              const migratedCloudMapType =
                data.mapType === 'satellite' ||
                data.mapType === 'topo' ||
                data.mapType === 'positron' ||
                data.mapType === 'ofm-3d'
                  ? data.mapType
                  : 'positron';
              onUpdateSettings({
                vehicleType: (data.vehicleType as VehicleType) || settings.vehicleType,
                vehicleIcon:
                  (data.vehicleIcon as VehicleIconType) || settings.vehicleIcon || 'default',
                mapType:
                  settings.autoDayNightMap === false &&
                  migratedCloudMapType &&
                  MAP_TILE_LABELS[migratedCloudMapType as MapLayerType]
                    ? (migratedCloudMapType as MapLayerType)
                    : settings.mapType,
                vehiclePlate:
                  typeof data.vehiclePlate === 'string'
                    ? data.vehiclePlate
                    : settings.vehiclePlate,
              });
            }
            const isLegacyFakeStats =
              data.monthlyDistanceMeters === 360400 &&
              data.yearlyDistanceMeters === 2845600;
            if (
              !isLegacyFakeStats &&
              onUpdateUserStats &&
              (typeof data.monthlyDistanceMeters === 'number' ||
                typeof data.yearlyDistanceMeters === 'number' ||
                typeof data.overallUsageMinutes === 'number' ||
                typeof data.overallIncidentReports === 'number')
            ) {
              onUpdateUserStats((prev) => ({
                ...prev,
                monthlyDistanceMeters:
                  typeof data.monthlyDistanceMeters === 'number'
                    ? Math.max(prev.monthlyDistanceMeters, data.monthlyDistanceMeters)
                    : prev.monthlyDistanceMeters,
                yearlyDistanceMeters:
                  typeof data.yearlyDistanceMeters === 'number'
                    ? Math.max(prev.yearlyDistanceMeters, data.yearlyDistanceMeters)
                    : prev.yearlyDistanceMeters,
                dailyUsageMinutes:
                  typeof data.dailyUsageMinutes === 'number'
                    ? Math.max(prev.dailyUsageMinutes, data.dailyUsageMinutes)
                    : prev.dailyUsageMinutes,
                monthlyUsageMinutes:
                  typeof data.monthlyUsageMinutes === 'number'
                    ? Math.max(prev.monthlyUsageMinutes, data.monthlyUsageMinutes)
                    : prev.monthlyUsageMinutes,
                overallUsageMinutes:
                  typeof data.overallUsageMinutes === 'number'
                    ? Math.max(prev.overallUsageMinutes, data.overallUsageMinutes)
                    : prev.overallUsageMinutes,
                dailyIncidentReports:
                  typeof data.dailyIncidentReports === 'number'
                    ? Math.max(prev.dailyIncidentReports, data.dailyIncidentReports)
                    : prev.dailyIncidentReports,
                monthlyIncidentReports:
                  typeof data.monthlyIncidentReports === 'number'
                    ? Math.max(prev.monthlyIncidentReports, data.monthlyIncidentReports)
                    : prev.monthlyIncidentReports,
                overallIncidentReports:
                  typeof data.overallIncidentReports === 'number'
                    ? Math.max(prev.overallIncidentReports, data.overallIncidentReports)
                    : prev.overallIncidentReports,
              }));
            }
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, path);
        }
      }
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Koordinat langsung untuk Sekitar Anda (Cuaca, Waktu Solat, Kiblat) & Location Sharing
  const liveLat = gps?.lat ?? startPlace?.lat ?? 2.1896;
  const liveLon = gps?.lon ?? startPlace?.lon ?? 102.2501;
  const qiblaBearingDeg = calculateQiblaBearing(liveLat, liveLon);

  // Simpan rujukan koordinat terkini supaya kemas kini GPS berterusan di latar belakang TIDAK memaksa tab Cuaca & Waktu Solat Live refresh berulang kali
  const latestCoordsRef = useRef<{ lat: number; lon: number }>({
    lat: liveLat,
    lon: liveLon,
  });
  useEffect(() => {
    latestCoordsRef.current = { lat: liveLat, lon: liveLon };
  }, [liveLat, liveLon]);

  // Koordinat yang telah dikunci sebaik sahaja maklumat tepat Cuaca / Waktu Solat diperoleh (berhenti refresh sehingga tab dibuka semula)
  const [lockedWeatherCoords, setLockedWeatherCoords] = useState<{
    lat: number;
    lon: number;
  }>({ lat: liveLat, lon: liveLon });
  const [lockedPrayerCoords, setLockedPrayerCoords] = useState<{
    lat: number;
    lon: number;
  }>({ lat: liveLat, lon: liveLon });
  const [manualWeatherRefreshTick, setManualWeatherRefreshTick] = useState(0);
  const [manualPrayerRefreshTick, setManualPrayerRefreshTick] = useState(0);

  // Sokongan kompas masa nyata (DeviceOrientation + GPS Heading) untuk tab Kiblat
  useEffect(() => {
    if (!isOpen || activeTab !== 'sekitarAnda' || sekitarSubTab !== 'kiblat') {
      return;
    }

    function handleOrientation(event: DeviceOrientationEvent) {
      const anyEvent = event as DeviceOrientationEvent & {
        webkitCompassHeading?: number;
      };
      if (
        typeof anyEvent.webkitCompassHeading === 'number' &&
        !Number.isNaN(anyEvent.webkitCompassHeading)
      ) {
        setHasHardwareCompass(true);
        setCompassHeading((anyEvent.webkitCompassHeading + 360) % 360);
      } else if (typeof event.alpha === 'number' && !Number.isNaN(event.alpha)) {
        setHasHardwareCompass(true);
        setCompassHeading((360 - event.alpha) % 360);
      }
    }

    window.addEventListener(
      'deviceorientationabsolute' as any,
      handleOrientation as EventListener,
      true
    );
    window.addEventListener('deviceorientation', handleOrientation, true);

    return () => {
      window.removeEventListener(
        'deviceorientationabsolute' as any,
        handleOrientation as EventListener,
        true
      );
      window.removeEventListener('deviceorientation', handleOrientation, true);
    };
  }, [isOpen, activeTab, sekitarSubTab]);

  // Kemas kini arah kompas mengikut GPS heading jika peranti tidak mempunyai magnetometer aktif
  useEffect(() => {
    if (
      !hasHardwareCompass &&
      typeof gps?.heading === 'number' &&
      !Number.isNaN(gps.heading)
    ) {
      setCompassHeading((gps.heading + 360) % 360);
    }
  }, [gps?.heading, hasHardwareCompass]);

  // Fungsi Kalibrasi Kompas Kiblat dengan Sokongan GPS
  async function handleCalibrateKiblatWithGps() {
    setIsCalibratingCompass(true);
    onLocateMe();

    try {
      const anyDeviceOrientation = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (typeof anyDeviceOrientation.requestPermission === 'function') {
        const permission = await anyDeviceOrientation.requestPermission();
        if (permission === 'granted') {
          setHasHardwareCompass(true);
        }
      }
    } catch {
      // Abaikan jika pelayar tidak memerlukan kebenaran eksplisit
    }

    window.setTimeout(() => {
      if (!hasHardwareCompass) {
        // Jajarkan kompas mengikut bearing GPS semasa atau Utara Sebenar supaya penunjuk arah kiblat tepat
        setCompassHeading(
          typeof gps?.heading === 'number' && !Number.isNaN(gps.heading)
            ? (gps.heading + 360) % 360
            : 0
        );
      }
      setIsCalibratingCompass(false);
    }, 650);
  }

  // Muatkan Waktu Solat JAKIM (Aladhan API Method 17) HANYA apabila tab Waktu Solat Live dibuka.
  // Pengecualian refresh berulang: setelah maklumat tepat diperoleh, hentikan refresh. Refresh berikutnya hanya apabila tab ini dibuka sekali lagi.
  useEffect(() => {
    const isPrayerTabOpen =
      isOpen &&
      activeTab === 'sekitarAnda' &&
      sekitarSubTab === 'prayerTimes';
    if (!isPrayerTabOpen) return;

    let cancelled = false;
    const { lat: targetLat, lon: targetLon } = latestCoordsRef.current;
    setLockedPrayerCoords({ lat: targetLat, lon: targetLon });

    async function fetchPrayerTimesOnce() {
      setLoadingPrayer(true);
      setPrayerError('');
      try {
        const timestamp = Math.floor(Date.now() / 1000);
        const url = `https://api.aladhan.com/v1/timings/${timestamp}?latitude=${targetLat}&longitude=${targetLon}&method=17`;
        const res = await fetch(url);
        if (!res.ok) {
          throw new Error('Tidak dapat menghubungi pelayan waktu solat.');
        }
        const json = await res.json();
        if (!cancelled && json?.data?.timings) {
          const t = json.data.timings;
          setPrayerTimings({
            Imsak: t.Imsak,
            Fajr: t.Fajr,
            Sunrise: t.Sunrise,
            Dhuhr: t.Dhuhr,
            Asr: t.Asr,
            Maghrib: t.Maghrib,
            Isha: t.Isha,
          });
          const hijri = json.data?.date?.hijri;
          if (hijri) {
            setHijriDateStr(
              `${hijri.day} ${hijri.month?.en || ''} ${hijri.year}H`
            );
          }
        }
      } catch (err) {
        if (!cancelled) {
          setPrayerError(
            err instanceof Error
              ? err.message
              : 'Gagal memuatkan waktu solat semasa.'
          );
        }
      } finally {
        if (!cancelled) setLoadingPrayer(false);
      }
    }

    fetchPrayerTimesOnce();
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeTab, sekitarSubTab, manualPrayerRefreshTick]);

  // Muatkan Data Cuaca Semasa, Suhu, Ramalan 5 Hari & Ombak Pantai (Open-Meteo API) HANYA apabila tab Cuaca dibuka.
  // Pengecualian refresh berulang: setelah maklumat tepat diperoleh, hentikan refresh. Refresh berikutnya hanya apabila tab ini dibuka sekali lagi.
  useEffect(() => {
    const isWeatherTabOpen =
      isOpen && activeTab === 'sekitarAnda' && sekitarSubTab === 'weather';
    if (!isWeatherTabOpen) return;

    let cancelled = false;
    const { lat: targetLat, lon: targetLon } = latestCoordsRef.current;
    setLockedWeatherCoords({ lat: targetLat, lon: targetLon });

    async function fetchWeatherAndMarineOnce() {
      setLoadingWeather(true);
      setWeatherError('');
      try {
        const nearestTide = getNearestCoastalTideInfo(targetLat, targetLon);
        const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${targetLat}&longitude=${targetLon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FKuala_Lumpur&forecast_days=6`;
        const marineUrl = `https://marine-api.open-meteo.com/v1/marine?latitude=${nearestTide.lat}&longitude=${nearestTide.lon}&current=wave_height,wave_period&timezone=Asia%2FKuala_Lumpur`;

        const [weatherRes, marineRes] = await Promise.all([
          fetch(weatherUrl),
          fetch(marineUrl).catch(() => null),
        ]);

        if (!weatherRes.ok) {
          throw new Error('Tidak dapat menghubungi pelayan cuaca langsung.');
        }

        const weatherJson = await weatherRes.json();
        const marineJson =
          marineRes && marineRes.ok ? await marineRes.json() : null;

        if (!cancelled && weatherJson?.current) {
          const cur = weatherJson.current;
          const curDesc = describeWmoWeatherCode(Number(cur.weather_code ?? 1));

          const dailyTimes: string[] = weatherJson.daily?.time || [];
          const dailyCodes: number[] = weatherJson.daily?.weather_code || [];
          const dailyMax: number[] = weatherJson.daily?.temperature_2m_max || [];
          const dailyMin: number[] = weatherJson.daily?.temperature_2m_min || [];
          const dailyRainProb: number[] =
            weatherJson.daily?.precipitation_probability_max || [];

          const dayNamesMs = [
            'Ahad',
            'Isnin',
            'Selasa',
            'Rabu',
            'Khamis',
            'Jumaat',
            'Sabtu',
          ];

          const forecastList = dailyTimes.slice(0, 5).map((dateStr, idx) => {
            const dObj = new Date(`${dateStr}T00:00:00`);
            const dayName =
              idx === 0
                ? 'Hari Ini'
                : idx === 1
                ? 'Esok'
                : dayNamesMs[dObj.getDay()] || dateStr;
            const dDesc = describeWmoWeatherCode(Number(dailyCodes[idx] ?? 1));
            return {
              date: dateStr,
              dayLabel: dayName,
              weatherCode: Number(dailyCodes[idx] ?? 1),
              weatherLabel: dDesc.label,
              weatherCategory: dDesc.category,
              tempMaxC: Math.round(Number(dailyMax[idx] ?? 32)),
              tempMinC: Math.round(Number(dailyMin[idx] ?? 24)),
              rainProbPct: Math.round(Number(dailyRainProb[idx] ?? 20)),
            };
          });

          setWeatherData({
            currentTempC: Number(Number(cur.temperature_2m ?? 30).toFixed(1)),
            feelsLikeC: Number(
              Number(cur.apparent_temperature ?? 33).toFixed(1)
            ),
            humidityPct: Math.round(Number(cur.relative_humidity_2m ?? 75)),
            windSpeedKmh: Number(Number(cur.wind_speed_10m ?? 8).toFixed(1)),
            precipitationMm: Number(Number(cur.precipitation ?? 0).toFixed(1)),
            weatherCode: Number(cur.weather_code ?? 1),
            weatherLabel: curDesc.label,
            weatherCategory: curDesc.category,
            dailyForecast: forecastList,
            waveHeightM:
              marineJson?.current?.wave_height !== undefined
                ? Number(marineJson.current.wave_height)
                : null,
            wavePeriodS:
              marineJson?.current?.wave_period !== undefined
                ? Number(marineJson.current.wave_period)
                : null,
          });
        }
      } catch (err) {
        if (!cancelled) {
          setWeatherError(
            err instanceof Error
              ? err.message
              : 'Gagal memuatkan data cuaca semasa.'
          );
        }
      } finally {
        if (!cancelled) setLoadingWeather(false);
      }
    }

    fetchWeatherAndMarineOnce();
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeTab, sekitarSubTab, manualWeatherRefreshTick]);

  if (!isOpen) return null;

  // Bina payload dokumen profil & statistik pengguna yang sah mengikut schema Firestore
  function buildUserProfilePayload(uid: string, cleanName: string, cleanEmail: string) {
    return {
      uid,
      displayName: cleanName,
      email: cleanEmail,
      vehicleType: settings.vehicleType,
      vehicleIcon: settings.vehicleIcon || 'default',
      vehiclePlate: settings.vehiclePlate.slice(0, 20),
      mapType: settings.mapType,
      monthlyDistanceMeters: Math.max(0, Math.round(monthlyDistanceMeters)),
      yearlyDistanceMeters: Math.max(0, Math.round(yearlyDistanceMeters)),
      dailyUsageMinutes: Math.max(0, Math.round(dailyUsageMinutes)),
      monthlyUsageMinutes: Math.max(0, Math.round(monthlyUsageMinutes)),
      overallUsageMinutes: Math.max(0, Math.round(overallUsageMinutes)),
      dailyIncidentReports: Math.max(0, Math.round(dailyIncidentReports)),
      monthlyIncidentReports: Math.max(0, Math.round(monthlyIncidentReports)),
      overallIncidentReports: Math.max(0, Math.round(overallIncidentReports)),
      rewardPoints: Math.max(0, Math.round(overallRewardPoints)),
      updatedAt: serverTimestamp(),
    };
  }

  // Simpan profil & statistik ke localStorage & Firestore (jika log masuk)
  async function handleSaveProfile() {
    setAuthError('');
    setAuthMessage('');
    const cleanName = profileName.trim().slice(0, 100) || 'Pemandu Derap';
    const cleanEmail =
      (firebaseUser?.email || profileEmail || 'pemandu@derap.my')
        .trim()
        .slice(0, 150);

    localStorage.setItem('derap_profile_name', cleanName);
    localStorage.setItem('derap_profile_email', cleanEmail);

    if (firebaseUser) {
      setAuthLoading(true);
      const path = `users/${firebaseUser.uid}`;
      try {
        await setDoc(
          doc(db, 'users', firebaseUser.uid),
          buildUserProfilePayload(firebaseUser.uid, cleanName, cleanEmail),
          { merge: false }
        );
        setAuthMessage('Profil, tetapan & statistik berjaya disimpan ke awan Firebase.');
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      } finally {
        setAuthLoading(false);
      }
    } else {
      setAuthMessage('Profil & statistik disimpan secara tempatan pada peranti ini.');
    }
  }

  // Simpan statistik terus dari tab Statistik
  async function handleSaveStatsSnapshot() {
    setStatsSavedMsg('');
    if (userStats && onUpdateUserStats) {
      onUpdateUserStats({ ...userStats });
    }
    if (firebaseUser) {
      setAuthLoading(true);
      const cleanName = profileName.trim().slice(0, 100) || 'Pemandu Derap';
      const cleanEmail =
        (firebaseUser.email || profileEmail || 'pemandu@derap.my')
          .trim()
          .slice(0, 150);
      const path = `users/${firebaseUser.uid}`;
      try {
        await setDoc(
          doc(db, 'users', firebaseUser.uid),
          buildUserProfilePayload(firebaseUser.uid, cleanName, cleanEmail),
          { merge: false }
        );
        setStatsSavedMsg(
          'Statistik jarak perjalanan & mata ganjaran berjaya disimpan ke profil awan Firebase!'
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      } finally {
        setAuthLoading(false);
      }
    } else {
      setStatsSavedMsg(
        'Statistik jarak perjalanan & mata ganjaran berjaya disimpan dalam profil peranti!'
      );
    }
    window.setTimeout(() => setStatsSavedMsg(''), 3500);
  }

  // Log Masuk dengan Google
  async function handleGoogleLogin() {
    setAuthError('');
    setAuthMessage('');
    setAuthLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const u = cred.user;
      const cleanName = (u.displayName || profileName || 'Pemandu Derap').slice(
        0,
        100
      );
      const cleanEmail = (u.email || 'pemandu@derap.my').slice(0, 150);
      setProfileName(cleanName);
      setProfileEmail(cleanEmail);

      const path = `users/${u.uid}`;
      try {
        await setDoc(
          doc(db, 'users', u.uid),
          buildUserProfilePayload(u.uid, cleanName, cleanEmail),
          { merge: false }
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
      setAuthMessage('Berjaya log masuk dengan akaun Google!');
    } catch (err: any) {
      setAuthError(
        err?.message || 'Log masuk Google dibatalkan atau gagal. Sila cuba lagi.'
      );
    } finally {
      setAuthLoading(false);
    }
  }

  // Log Masuk / Daftar dengan Emel & Kata Laluan
  async function handleEmailPasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthMessage('');

    const trimmedEmail = emailInput.trim();
    if (!trimmedEmail || passwordInput.length < 6) {
      setAuthError(
        'Sila masukkan alamat emel yang sah dan kata laluan sekurang-kurangnya 6 aksara.'
      );
      return;
    }

    setAuthLoading(true);
    try {
      let userCred;
      if (authMode === 'register') {
        userCred = await createUserWithEmailAndPassword(
          auth,
          trimmedEmail,
          passwordInput
        );
        if (profileName.trim()) {
          await updateProfile(userCred.user, {
            displayName: profileName.trim().slice(0, 100),
          });
        }
      } else {
        userCred = await signInWithEmailAndPassword(
          auth,
          trimmedEmail,
          passwordInput
        );
      }

      const u = userCred.user;
      const cleanName = (u.displayName || profileName || 'Pemandu Derap').slice(
        0,
        100
      );
      const cleanEmail = (u.email || trimmedEmail).slice(0, 150);
      setProfileName(cleanName);
      setProfileEmail(cleanEmail);
      setPasswordInput('');

      const path = `users/${u.uid}`;
      try {
        await setDoc(
          doc(db, 'users', u.uid),
          buildUserProfilePayload(u.uid, cleanName, cleanEmail),
          { merge: false }
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }

      setAuthMessage(
        authMode === 'register'
          ? 'Akaun emel berjaya didaftarkan & log masuk!'
          : 'Berjaya log masuk dengan emel & kata laluan!'
      );
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/operation-not-allowed') {
        // Simpan profil secara tempatan & tunjukkan panduan mengaktifkan Email/Password di Konsol Firebase
        setProfileEmail(trimmedEmail);
        localStorage.setItem('derap_profile_email', trimmedEmail);
        setAuthError(
          'Penyedia Log Masuk Emel/Kata Laluan perlu diaktifkan terlebih dahulu dalam Konsol Firebase projek anda (Authentication → Sign-in method → Email/Password). Sementara itu, profil emel anda telah disimpan secara tempatan atau anda boleh gunakan Log Masuk Google.'
        );
      } else if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        setAuthError('Emel atau kata laluan tidak tepat.');
      } else if (code === 'auth/email-already-in-use') {
        setAuthError('Emel ini sudah berdaftar. Sila pilih mod "Log Masuk".');
      } else {
        setAuthError(err?.message || 'Gagal log masuk dengan emel.');
      }
    } finally {
      setAuthLoading(false);
    }
  }

  // Kira waktu solat seterusnya
  function getNextPrayerInfo(timings: PrayerTimings): {
    name: string;
    time: string;
  } {
    const now = new Date();
    const currentMins = now.getHours() * 60 + now.getMinutes();
    const order: { label: string; raw: string }[] = [
      { label: 'Subuh', raw: timings.Fajr },
      { label: 'Syuruk', raw: timings.Sunrise },
      { label: 'Zohor', raw: timings.Dhuhr },
      { label: 'Asar', raw: timings.Asr },
      { label: 'Maghrib', raw: timings.Maghrib },
      { label: 'Isyak', raw: timings.Isha },
    ];

    for (const item of order) {
      const clean = item.raw.split(' ')[0];
      const [hh, mm] = clean.split(':').map(Number);
      if (hh * 60 + mm > currentMins) {
        return { name: item.label, time: clean };
      }
    }
    return { name: 'Subuh (Esok)', time: timings.Fajr.split(' ')[0] };
  }

  const shareUrl = `https://www.openstreetmap.org/?mlat=${liveLat.toFixed(
    5
  )}&mlon=${liveLon.toFixed(5)}#map=16/${liveLat.toFixed(5)}/${liveLon.toFixed(5)}`;

  const coordinateOptions = getAllCoordinateFormats(liveLat, liveLon);
  const currentCoordFormat: CoordinateFormatType =
    settings.coordinateFormat || 'latlong';
  const activeCoordOption =
    coordinateOptions.find((c) => c.id === currentCoordFormat) ||
    coordinateOptions[1];

  async function handleCopyCoordinateValue(
    id: CoordinateFormatType,
    value: string
  ) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedCoordId(id);
      window.setTimeout(() => setCopiedCoordId(null), 2200);
    } catch {
      // Abaikan
    }
  }

  async function handleShareLocation(customFormatId?: CoordinateFormatType) {
    const chosenOption =
      coordinateOptions.find(
        (c) => c.id === (customFormatId || currentCoordFormat)
      ) || activeCoordOption;

    const shareText = `Lokasi Langsung Saya di Derap (${profileName})\nFormat ${chosenOption.label}: ${chosenOption.value}\nPeta OSM: ${shareUrl}`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: `Lokasi Derap (${chosenOption.label})`,
          text: shareText,
          url: shareUrl,
        });
        return;
      } catch {
        // Jatuh balik ke salinan papan keratan
      }
    }

    try {
      await navigator.clipboard.writeText(shareText);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // Abaikan
    }
  }

  return (
    <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/60 backdrop-blur-xs p-2 sm:p-4 select-none">
      <div className="derap-settings-modal w-full max-w-4xl h-[calc(100dvh-1rem)] sm:h-[86dvh] rounded-3xl bg-white shadow-2xl border border-black/15 flex flex-col overflow-hidden text-black">
        {/* HEADER TETAPAN DERAP (PUTIH, TEKS HITAM & AKSEN BIRU) */}
        <header className="flex items-center justify-between px-5 py-3.5 bg-white border-b border-black/12 text-black shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-white shadow-xs border border-[#00a6fb]/40 flex items-center justify-center text-[#00a6fb]">
              <Wrench size={20} />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-black">
                {isEn ? 'Derap Settings' : 'Tetapan Derap'}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup tetapan Derap"
            className="w-10 h-10 rounded-full bg-white hover:bg-slate-100 shadow-xs border border-slate-200/80 flex items-center justify-center text-slate-700 transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </header>

        {/* BADAN UTAMA: SIDEBAR / TAB KIRI + KANDUNGAN KANAN */}
        <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
          {/* Navigasi Sub-Menu (Horizontal pill strip pada telefon, Vertical pada desktop) */}
          <nav
            aria-label="Senarai Menu Tetapan Derap"
            className="flex md:flex-col gap-1.5 px-3 py-2.5 sm:p-3 bg-white border-b md:border-b-0 md:border-r border-slate-200 overflow-x-auto md:overflow-y-auto md:w-64 shrink-0"
          >
            {SECTIONS.map((sec) => {
              const Icon = sec.icon;
              const isActive = activeTab === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveTab(sec.id)}
                  className={`flex items-center gap-2.5 px-4 py-2 rounded-full md:rounded-2xl text-left transition-all shrink-0 md:w-full cursor-pointer ${
                    isActive
                      ? 'bg-[#00a6fb] text-white shadow-sm shadow-sky-500/25'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Icon
                    size={18}
                    className={isActive ? 'text-white shrink-0' : 'text-slate-500 shrink-0'}
                  />
                  <div className="min-w-0">
                    <span className="text-sm font-bold block whitespace-nowrap md:whitespace-normal">
                      {isEn ? sec.labelEn : sec.label}
                    </span>
                  </div>
                </button>
              );
            })}
          </nav>

          {/* Ruang Kandungan Sub-Menu */}
          <div className="flex-1 p-4 sm:p-6 overflow-y-auto bg-white">
            {/* 1. PROFIL PENGGUNA (Nama, Emel, Pilihan Bahasa, Sejarah Perjalanan, Log In Google & Emel) */}
            {activeTab === 'profile' && (
              <div className="space-y-4 max-w-xl">
                <div>
                  <h3 className="text-xl font-extrabold text-slate-900">
                    {isEn ? 'Derap User Profile' : 'Profil Pengguna Derap'}
                  </h3>
                </div>

                {/* Tab Dalaman Profil Pengguna: Maklumat Profil, Sejarah Perjalanan & Statistik */}
                <div
                  role="tablist"
                  aria-label="Tab Profil Pengguna"
                  className="grid grid-cols-3 gap-1.5 p-1.5 rounded-2xl bg-slate-100 border border-slate-200"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={profileSubTab === 'info'}
                    onClick={() => setProfileSubTab('info')}
                    className={`min-h-[42px] px-2.5 py-2 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      profileSubTab === 'info'
                        ? 'bg-[#14253d] text-white shadow-xs'
                        : 'text-slate-700 hover:bg-white/70'
                    }`}
                  >
                    <UserIcon
                      size={16}
                      className={
                        profileSubTab === 'info'
                          ? 'text-amber-300 shrink-0'
                          : 'text-slate-500 shrink-0'
                      }
                    />
                    <span className="truncate">
                      {isEn ? 'Profile Details' : 'Maklumat Profil'}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={profileSubTab === 'history'}
                    onClick={() => setProfileSubTab('history')}
                    className={`min-h-[42px] px-2.5 py-2 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      profileSubTab === 'history'
                        ? 'bg-[#14253d] text-white shadow-xs'
                        : 'text-slate-700 hover:bg-white/70'
                    }`}
                  >
                    <Navigation
                      size={16}
                      className={
                        profileSubTab === 'history'
                          ? 'text-emerald-400 shrink-0'
                          : 'text-slate-500 shrink-0'
                      }
                    />
                    <span className="truncate">
                      {isEn ? 'Trip History' : 'Sejarah Perjalanan'}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={profileSubTab === 'stats'}
                    onClick={() => setProfileSubTab('stats')}
                    className={`min-h-[42px] px-2.5 py-2 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      profileSubTab === 'stats'
                        ? 'bg-[#14253d] text-white shadow-xs'
                        : 'text-slate-700 hover:bg-white/70'
                    }`}
                  >
                    <BarChart3
                      size={16}
                      className={
                        profileSubTab === 'stats'
                          ? 'text-amber-300 shrink-0'
                          : 'text-slate-500 shrink-0'
                      }
                    />
                    <span className="truncate">
                      {isEn ? 'Statistics' : 'Statistik'}
                    </span>
                  </button>
                </div>

                {/* SUB-TAB 3: STATISTIK (Jarak Perjalanan Bulanan & Tahunan + Mata Ganjaran Berdasarkan Minit Penggunaan & Laporan Insiden Harian, Bulanan & Keseluruhan) */}
                {profileSubTab === 'stats' && (
                  <div className="space-y-4">
                    {/* BAHAGIAN 1: STATISTIK JARAK PERJALANAN BULANAN & TAHUNAN */}
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <h4 className="text-sm font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-2">
                          <Calendar size={17} className="text-emerald-600 shrink-0" />
                          <span>
                            {isEn
                              ? 'Monthly & Yearly Travel Distance Statistics'
                              : 'Statistik Jarak Perjalanan Bulanan & Tahunan'}
                          </span>
                        </h4>
                        <span className="text-xs font-bold px-2.5 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-200">
                          Tahun {userStats?.currentYearKey || new Date().getFullYear()}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {/* Kad Jarak Perjalanan Bulanan */}
                        <div className="p-4 rounded-2xl bg-gradient-to-br from-[#14253d] to-slate-900 text-white border border-slate-800 shadow-sm flex flex-col justify-between">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                              Jarak Perjalanan Bulanan
                            </span>
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-white/10 text-slate-200">
                              Bulan Ini ({monthlyBreakdownList[0]?.monthLabel || 'Semasa'})
                            </span>
                          </div>
                          <div className="mt-2">
                            <span className="text-3xl font-black font-mono tabular-nums text-white block">
                              {monthlyDistanceKm} km
                            </span>
                            <span className="text-xs text-slate-300 font-semibold block mt-0.5">
                              {Math.round(monthlyDistanceMeters).toLocaleString('ms-MY')} meter direkodkan bulan ini
                            </span>
                          </div>
                        </div>

                        {/* Kad Jarak Perjalanan Tahunan */}
                        <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-800 to-teal-950 text-white border border-emerald-700 shadow-sm flex flex-col justify-between">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
                              Jarak Perjalanan Tahunan
                            </span>
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-white/15 text-emerald-100">
                              Tahun {userStats?.currentYearKey || new Date().getFullYear()}
                            </span>
                          </div>
                          <div className="mt-2">
                            <span className="text-3xl font-black font-mono tabular-nums text-white block">
                              {yearlyDistanceKm} km
                            </span>
                            <span className="text-xs text-emerald-200 font-semibold block mt-0.5">
                              {Math.round(yearlyDistanceMeters).toLocaleString('ms-MY')} meter terkumpul sepanjang tahun
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Senarai Pecahan Jarak Perjalanan Mengikut Bulan */}
                      {monthlyBreakdownList.length > 0 && (
                        <div className="pt-2 border-t border-slate-200/80 space-y-2">
                          <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600 block">
                            Rekod Jarak Bulanan Disimpan
                          </span>
                          <div className="space-y-2">
                            {monthlyBreakdownList.slice(0, 5).map((mItem, idx) => {
                              const maxDist = Math.max(
                                1000,
                                ...monthlyBreakdownList.map((m) => m.distanceMeters)
                              );
                              const barPct =
                                mItem.distanceMeters <= 0
                                  ? 0
                                  : Math.min(
                                      100,
                                      Math.max(
                                        4,
                                        Math.round((mItem.distanceMeters / maxDist) * 100)
                                      )
                                    );
                              return (
                                <div
                                  key={mItem.monthKey || `month-${idx}`}
                                  className="p-2.5 rounded-xl bg-white border border-slate-200 space-y-1.5"
                                >
                                  <div className="flex items-center justify-between text-xs font-bold">
                                    <span className="text-slate-900 font-extrabold">
                                      {mItem.monthLabel}
                                      {idx === 0 && (
                                        <span className="ml-1.5 px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 text-[10px] font-black">
                                          Bulan Semasa
                                        </span>
                                      )}
                                    </span>
                                    <span className="font-mono font-black text-emerald-700">
                                      {(mItem.distanceMeters / 1000).toFixed(1)} km · {mItem.tripsCount} perjalanan
                                    </span>
                                  </div>
                                  <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                                    <div
                                      className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                                      style={{ width: `${barPct}%` }}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* BAHAGIAN 2: JUMLAH MATA GANJARAN TERKUMPUL (BERDASARKAN MINIT PENGGUNAAN & LAPORAN INSIDEN: HARIAN, BULANAN & KESELURUHAN) */}
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <h4 className="text-sm font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-2">
                          <Award size={18} className="text-amber-500 shrink-0" />
                          <span>Jumlah Mata Ganjaran Terkumpul</span>
                        </h4>
                        <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-lg bg-amber-100 text-amber-900 border border-amber-300">
                          1 Minit = 1 Mata · 1 Laporan = 1 Mata
                        </span>
                      </div>

                      {/* Banner Utama Jumlah Mata Ganjaran Terkumpul Keseluruhan */}
                      <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-400 via-amber-300 to-yellow-300 text-slate-950 border-2 border-amber-500 shadow-sm flex items-center justify-between gap-3 flex-wrap">
                        <div>
                          <span className="text-xs font-black uppercase tracking-wider text-amber-950/80 block">
                            Jumlah Mata Ganjaran Terkumpul (Keseluruhan)
                          </span>
                          <span className="text-3xl font-black font-mono tabular-nums text-slate-950 block mt-0.5">
                            {overallRewardPoints} Mata
                          </span>
                          <span className="text-xs font-bold text-slate-800 block mt-0.5">
                            {overallUsageMinutes} minit penggunaan + {overallIncidentReports} laporan insiden
                          </span>
                        </div>

                        <div className="px-3.5 py-2 rounded-xl bg-slate-950 text-amber-300 text-right shrink-0">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300 block">
                            Mata Hari Ini
                          </span>
                          <span className="text-lg font-black font-mono tabular-nums">
                            +{dailyRewardPoints} mata
                          </span>
                        </div>
                      </div>

                      {/* Jadual / Kad Pecahan Harian, Bulanan & Keseluruhan (Minit Penggunaan + Laporan Insiden = Jumlah Mata) */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {/* 1. HARIAN (HARI INI) */}
                        <div className="p-3.5 rounded-2xl bg-white border-2 border-blue-200 flex flex-col justify-between space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-black uppercase tracking-wider text-blue-800">
                              Harian (Hari Ini)
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-blue-100 text-blue-900 font-mono text-xs font-black">
                              {dailyRewardPoints} mata
                            </span>
                          </div>

                          <div className="space-y-1.5 text-xs">
                            <div className="flex items-center justify-between p-2 rounded-xl bg-slate-50 border border-slate-200/80">
                              <span className="font-bold text-slate-700 flex items-center gap-1.5">
                                <Clock size={13} className="text-blue-600 shrink-0" />
                                Minit Penggunaan
                              </span>
                              <span className="font-mono font-black text-slate-900">
                                {dailyUsageMinutes} min ({dailyUsageMinutes} mata)
                              </span>
                            </div>

                            <div className="flex items-center justify-between p-2 rounded-xl bg-slate-50 border border-slate-200/80">
                              <span className="font-bold text-slate-700 flex items-center gap-1.5">
                                <AlertTriangle size={13} className="text-amber-600 shrink-0" />
                                Laporan Insiden
                              </span>
                              <span className="font-mono font-black text-slate-900">
                                {dailyIncidentReports} ({dailyIncidentReports} mata)
                              </span>
                            </div>
                          </div>

                          <div className="pt-1.5 border-t border-slate-200 flex items-center justify-between text-xs font-extrabold text-blue-900">
                            <span>Jumlah Harian</span>
                            <span className="font-mono">{dailyRewardPoints} Mata</span>
                          </div>
                        </div>

                        {/* 2. BULANAN (BULAN INI) */}
                        <div className="p-3.5 rounded-2xl bg-white border-2 border-emerald-200 flex flex-col justify-between space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-black uppercase tracking-wider text-emerald-800">
                              Bulanan (Bulan Ini)
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 font-mono text-xs font-black">
                              {monthlyRewardPoints} mata
                            </span>
                          </div>

                          <div className="space-y-1.5 text-xs">
                            <div className="flex items-center justify-between p-2 rounded-xl bg-slate-50 border border-slate-200/80">
                              <span className="font-bold text-slate-700 flex items-center gap-1.5">
                                <Clock size={13} className="text-emerald-600 shrink-0" />
                                Minit Penggunaan
                              </span>
                              <span className="font-mono font-black text-slate-900">
                                {monthlyUsageMinutes} min ({monthlyUsageMinutes} mata)
                              </span>
                            </div>

                            <div className="flex items-center justify-between p-2 rounded-xl bg-slate-50 border border-slate-200/80">
                              <span className="font-bold text-slate-700 flex items-center gap-1.5">
                                <AlertTriangle size={13} className="text-amber-600 shrink-0" />
                                Laporan Insiden
                              </span>
                              <span className="font-mono font-black text-slate-900">
                                {monthlyIncidentReports} ({monthlyIncidentReports} mata)
                              </span>
                            </div>
                          </div>

                          <div className="pt-1.5 border-t border-slate-200 flex items-center justify-between text-xs font-extrabold text-emerald-900">
                            <span>Jumlah Bulanan</span>
                            <span className="font-mono">{monthlyRewardPoints} Mata</span>
                          </div>
                        </div>

                        {/* 3. KESELURUHAN (TERKUMPUL) */}
                        <div className="p-3.5 rounded-2xl bg-white border-2 border-amber-300 flex flex-col justify-between space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-black uppercase tracking-wider text-amber-900">
                              Keseluruhan
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-amber-200 text-amber-950 font-mono text-xs font-black">
                              {overallRewardPoints} mata
                            </span>
                          </div>

                          <div className="space-y-1.5 text-xs">
                            <div className="flex items-center justify-between p-2 rounded-xl bg-slate-50 border border-slate-200/80">
                              <span className="font-bold text-slate-700 flex items-center gap-1.5">
                                <Clock size={13} className="text-amber-600 shrink-0" />
                                Minit Penggunaan
                              </span>
                              <span className="font-mono font-black text-slate-900">
                                {overallUsageMinutes} min ({overallUsageMinutes} mata)
                              </span>
                            </div>

                            <div className="flex items-center justify-between p-2 rounded-xl bg-slate-50 border border-slate-200/80">
                              <span className="font-bold text-slate-700 flex items-center gap-1.5">
                                <AlertTriangle size={13} className="text-amber-600 shrink-0" />
                                Laporan Insiden
                              </span>
                              <span className="font-mono font-black text-slate-900">
                                {overallIncidentReports} ({overallIncidentReports} mata)
                              </span>
                            </div>
                          </div>

                          <div className="pt-1.5 border-t border-slate-200 flex items-center justify-between text-xs font-extrabold text-amber-950">
                            <span>Jumlah Terkumpul</span>
                            <span className="font-mono">{overallRewardPoints} Mata</span>
                          </div>
                        </div>
                      </div>

                      {/* Butang Tindakan Pantas: Simpan Statistik */}
                      <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                        <button
                          type="button"
                          onClick={handleSaveStatsSnapshot}
                          disabled={authLoading}
                          className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl bg-[#14253d] hover:bg-slate-800 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
                        >
                          {authLoading ? (
                            <Loader2 size={16} className="animate-spin text-amber-300" />
                          ) : (
                            <Check size={16} className="text-emerald-400" />
                          )}
                          <span>Simpan Statistik Profil</span>
                        </button>
                      </div>

                      {statsSavedMsg && (
                        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-800 font-bold">
                          {statsSavedMsg}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* SUB-TAB 2: SEJARAH PERJALANAN (5 Destinasi Terakhir & Jumlah Jarak Direkodkan) */}
                {profileSubTab === 'history' && (
                  <div className="space-y-4">
                    {/* Ringkasan Jumlah Jarak Perjalanan Direkodkan */}
                    <div className="p-4 rounded-2xl bg-gradient-to-br from-[#14253d] to-slate-900 text-white border border-slate-800 shadow-md flex items-center justify-between gap-3 flex-wrap">
                      <div>
                        <span className="text-[13px] font-bold uppercase tracking-wider text-emerald-300 block">
                          Jumlah Jarak Direkodkan
                        </span>
                        <span className="text-3xl font-black font-mono tabular-nums text-white block mt-0.5">
                          {totalRecordedDistanceKm} km
                        </span>
                      </div>

                      <div className="px-3.5 py-2 rounded-xl bg-white/10 border border-white/15 text-right shrink-0">
                        <span className="text-xs font-bold uppercase tracking-wider text-amber-300 block">
                          Rekod Terkini
                        </span>
                        <span className="text-base font-black font-mono tabular-nums text-white">
                          {recentDestinations.length} / 5 Destinasi
                        </span>
                      </div>
                    </div>

                    {/* Senarai 5 Destinasi Terakhir Yang Dilawati */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-extrabold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                          <MapPin size={16} className="text-emerald-600" />
                          <span>5 Destinasi Terakhir</span>
                        </h4>
                        <span className="text-[13px] font-bold text-slate-500">
                          Auto-rekod
                        </span>
                      </div>

                      {recentDestinations.map((item, idx) => {
                        const distKm =
                          item.distanceMeters >= 1000
                            ? `${(item.distanceMeters / 1000).toFixed(1)} km`
                            : `${Math.round(item.distanceMeters)} m`;
                        return (
                          <div
                            key={item.id || `hist-item-${idx}`}
                            className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 hover:border-slate-300 transition-colors"
                          >
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <div className="w-8 h-8 rounded-xl bg-[#14253d] text-amber-300 font-mono font-black text-sm flex items-center justify-center shrink-0 mt-0.5">
                                #{idx + 1}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                                  {item.destinationName}
                                </p>
                                <div className="flex items-center gap-2 text-xs text-slate-500 font-semibold mt-0.5 flex-wrap">
                                  <span className="inline-flex items-center gap-1">
                                    <Clock size={12} className="text-slate-400" />
                                    {item.visitedAt}
                                  </span>
                                  {item.fromName && (
                                    <span className="truncate">
                                      · Dari {item.fromName}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="shrink-0 text-right">
                              <span className="inline-block px-2.5 py-1 rounded-xl bg-emerald-100 text-emerald-900 border border-emerald-200 font-mono tabular-nums text-sm font-black">
                                {distKm}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {profileSubTab === 'info' && (
                  <>
                    {/* Pilihan Bahasa Aplikasi: Bahasa Malaysia (Default) & English */}
                    <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-extrabold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                          <Globe size={16} className="text-blue-600" />
                          <span>
                            {isEn
                              ? 'Pilihan Bahasa / App Language'
                              : 'Pilihan Bahasa Aplikasi'}
                          </span>
                        </span>
                        <span className="text-[13px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-md border border-emerald-200">
                          {isEn ? 'English' : 'BM (Default)'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => onUpdateSettings({ appLanguage: 'ms' })}
                          className={`p-3 rounded-xl border-2 text-left transition-all flex items-center justify-between gap-2 ${
                            (settings.appLanguage || 'ms') === 'ms'
                              ? 'border-emerald-600 bg-emerald-50/70 text-emerald-950 shadow-2xs'
                              : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-700'
                          }`}
                        >
                          <span className="text-sm sm:text-base font-extrabold block">
                            Bahasa Malaysia
                          </span>
                          {(settings.appLanguage || 'ms') === 'ms' && (
                            <Check size={18} className="text-emerald-600 shrink-0" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => onUpdateSettings({ appLanguage: 'en' })}
                          className={`p-3 rounded-xl border-2 text-left transition-all flex items-center justify-between gap-2 ${
                            settings.appLanguage === 'en'
                              ? 'border-blue-600 bg-blue-50/70 text-blue-950 shadow-2xs'
                              : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-700'
                          }`}
                        >
                          <span className="text-sm sm:text-base font-extrabold block">
                            English
                          </span>
                          {settings.appLanguage === 'en' && (
                            <Check size={18} className="text-blue-600 shrink-0" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Status Akaun Semasa & Mata Ganjaran Laporan */}
                    <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-12 h-12 rounded-2xl bg-[#14253d] text-amber-300 flex items-center justify-center font-extrabold text-xl shrink-0">
                          {(profileName || 'D').charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-base font-bold text-slate-900 truncate">
                              {profileName || 'Pemandu Derap'}
                            </p>
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-400 text-slate-950 border border-amber-500 text-sm font-extrabold font-mono tabular-nums shadow-2xs">
                              {rewardPoints} mata
                            </span>
                          </div>
                          <p className="text-sm text-slate-500 truncate mt-0.5">
                            {firebaseUser?.email || profileEmail || 'Mod Profil Tempatan'}
                          </p>
                        </div>
                      </div>

                      {firebaseUser && (
                        <button
                          type="button"
                          onClick={async () => {
                            await signOut(auth);
                            setAuthMessage('Anda telah log keluar.');
                          }}
                          className="px-3.5 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-sm font-bold flex items-center gap-1.5 shrink-0"
                        >
                          <LogOut size={16} />
                          <span>Log Keluar</span>
                        </button>
                      )}
                    </div>

                    {/* Kemas Kini Nama & Emel */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-sm font-bold text-slate-700 mb-1">
                          {isEn ? 'Full Name / Nickname' : 'Nama Penuh / Nama Panggilan'}
                        </label>
                        <input
                          type="text"
                          value={profileName}
                          onChange={(e) => setProfileName(e.target.value)}
                          placeholder="Contoh: Ahmad Albab"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-base focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-slate-700 mb-1">
                          {isEn ? 'Email Address' : 'Alamat Emel'}
                        </label>
                        <input
                          type="email"
                          value={profileEmail}
                          onChange={(e) => setProfileEmail(e.target.value)}
                          placeholder="nama@emel.com"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-base focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleSaveProfile}
                      disabled={authLoading}
                      className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold flex items-center gap-2 transition-colors"
                    >
                      <Check size={16} />
                      <span>
                        {isEn ? 'Save Profile Information' : 'Simpan Maklumat Profil'}
                      </span>
                    </button>

                    {/* Mesej Maklum Balas Auth */}
                    {authMessage && (
                      <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 font-medium">
                        {authMessage}
                      </div>
                    )}
                    {authError && (
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900 leading-relaxed">
                        {authError}
                      </div>
                    )}

                    {/* Pilihan Log Masuk Google & Log Masuk Emel/Kata Laluan */}
                    {!firebaseUser && (
                      <div className="pt-3 border-t border-slate-200 space-y-3">
                        <h4 className="text-base font-bold text-slate-900">
                          Log Masuk Akaun Awan Derap
                        </h4>

                        {/* Butang Log Masuk Google */}
                        <button
                          type="button"
                          onClick={handleGoogleLogin}
                          disabled={authLoading}
                          className="w-full min-h-[46px] rounded-xl bg-[#14253d] hover:bg-[#1e3557] text-white text-base font-bold flex items-center justify-center gap-2.5 shadow-sm transition-colors"
                        >
                          {authLoading ? (
                            <Loader2 size={18} className="animate-spin" />
                          ) : (
                            <Globe size={18} className="text-amber-300" />
                          )}
                          <span>Log Masuk dengan Google</span>
                        </button>

                        {/* Borang Log Masuk / Daftar Emel & Kata Laluan */}
                        <form
                          onSubmit={handleEmailPasswordSubmit}
                          className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                              <Mail size={16} className="text-blue-600" />
                              Log Masuk Emel
                            </span>
                            <div className="flex items-center gap-1 bg-slate-200/80 p-0.5 rounded-lg text-[13px] font-bold">
                              <button
                                type="button"
                                onClick={() => setAuthMode('login')}
                                className={`px-2.5 py-1 rounded-md ${
                                  authMode === 'login'
                                    ? 'bg-white text-slate-900 shadow-2xs'
                                    : 'text-slate-600'
                                }`}
                              >
                                Log Masuk
                              </button>
                              <button
                                type="button"
                                onClick={() => setAuthMode('register')}
                                className={`px-2.5 py-1 rounded-md ${
                                  authMode === 'register'
                                    ? 'bg-white text-slate-900 shadow-2xs'
                                    : 'text-slate-600'
                                }`}
                              >
                                Daftar Baharu
                              </button>
                            </div>
                          </div>

                          <div className="space-y-2.5">
                            <div className="relative">
                              <Mail
                                size={16}
                                className="absolute left-3.5 top-3 text-slate-400"
                              />
                              <input
                                type="email"
                                required
                                value={emailInput}
                                onChange={(e) => setEmailInput(e.target.value)}
                                placeholder="Alamat emel anda"
                                className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-slate-300 bg-white text-base focus:border-blue-600 focus:outline-none"
                              />
                            </div>

                            <div className="relative">
                              <Lock
                                size={16}
                                className="absolute left-3.5 top-3 text-slate-400"
                              />
                              <input
                                type="password"
                                required
                                minLength={6}
                                value={passwordInput}
                                onChange={(e) => setPasswordInput(e.target.value)}
                                placeholder="Kata laluan (min. 6 aksara)"
                                className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-slate-300 bg-white text-base focus:border-blue-600 focus:outline-none"
                              />
                            </div>
                          </div>

                          <button
                            type="submit"
                            disabled={authLoading}
                            className="w-full min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                          >
                            <LogIn size={16} />
                            <span>
                              {authMode === 'register'
                                ? 'Daftar & Log Masuk Emel'
                                : 'Log Masuk dengan Emel'}
                            </span>
                          </button>
                        </form>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* 2. PETA (Gaya Visual Minimalis & Berasaskan Ikon 'Peta Pilihan Anda') */}
            {activeTab === 'mapType' && (
              <div className="bg-white rounded-2xl py-2">
                <PetaPilihanAndaView
                  settings={settings}
                  onUpdateSettings={onUpdateSettings}
                  onClose={onClose}
                />
              </div>
            )}

            {/* 4. TETAPAN PETA (Semua teks ditebalkan / Bold) */}
            {activeTab === 'tetapanPeta' && (
              <div className="max-w-xl mx-auto font-bold">
                <div className="p-4 sm:p-5 rounded-3xl bg-white border border-black/10 shadow-xs space-y-4 font-bold">
                  {/* 1. Papar Speedometer */}
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[16px] sm:text-[17px] font-bold text-black">
                      Papar Speedometer
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({
                          showSpeedometerOnMap: !settings.showSpeedometerOnMap,
                        })
                      }
                      className={`px-5 py-1.5 rounded-full text-sm font-bold transition-all cursor-pointer shrink-0 ${
                        settings.showSpeedometerOnMap
                          ? 'bg-[#00a6fb] text-white'
                          : 'derap-minimal-pill-off bg-[#d6dadf] text-black'
                      }`}
                    >
                      {settings.showSpeedometerOnMap ? 'AKTIF' : 'MATI'}
                    </button>
                  </div>

                  {/* 2. Suara Navigasi */}
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[16px] sm:text-[17px] font-bold text-black">
                      Suara Navigasi
                    </span>
                    <button
                      type="button"
                      onClick={onToggleVoice}
                      className={`px-5 py-1.5 rounded-full text-sm font-bold transition-all cursor-pointer shrink-0 ${
                        voiceEnabled
                          ? 'bg-[#00a6fb] text-white'
                          : 'derap-minimal-pill-off bg-[#d6dadf] text-black'
                      }`}
                    >
                      {voiceEnabled ? 'AKTIF' : 'MATI'}
                    </button>
                  </div>

                  {/* 3. Gaya Suara */}
                  <div className="space-y-2">
                    <span className="block text-[16px] sm:text-[17px] font-bold text-black">
                      Gaya Suara
                    </span>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateSettings({ voicePromptLength: 'full' })
                        }
                        className={`py-2.5 px-3 rounded-2xl text-[15px] font-bold border transition-all cursor-pointer ${
                          (settings.voicePromptLength || 'full') === 'full'
                            ? 'bg-[#00a6fb] border-[#00a6fb] text-white'
                            : 'bg-white border-black/15 text-black'
                        }`}
                      >
                        Arahan Penuh
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateSettings({ voicePromptLength: 'short' })
                        }
                        className={`py-2.5 px-3 rounded-2xl text-[15px] font-bold border transition-all cursor-pointer ${
                          settings.voicePromptLength === 'short'
                            ? 'bg-[#00a6fb] border-[#00a6fb] text-white'
                            : 'bg-white border-black/15 text-black'
                        }`}
                      >
                        Arahan Pendek
                      </button>
                    </div>
                  </div>

                  {/* 4. Tema Peta */}
                  <div className="space-y-2">
                    <span className="block text-[16px] sm:text-[17px] font-bold text-black">
                      Tema Peta
                    </span>
                    <div className="grid grid-cols-3 gap-2.5">
                      {(
                        [
                          { id: 'day', label: 'Mod Siang' },
                          { id: 'night', label: 'Mod Malam' },
                          { id: 'auto', label: 'Automatik' },
                        ] as const
                      ).map((m) => {
                        const active = settings.themeMode === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() =>
                              onUpdateSettings({ themeMode: m.id })
                            }
                            className={`py-2.5 px-2 rounded-2xl text-[14px] sm:text-[15px] font-bold border transition-all cursor-pointer leading-tight ${
                              active
                                ? 'bg-[#00a6fb] border-[#00a6fb] text-white'
                                : 'bg-white border-black/15 text-black'
                            }`}
                          >
                            {m.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 5. Penjimat Bateri */}
                  <div className="space-y-2">
                    <span className="block text-[16px] sm:text-[17px] font-bold text-black">
                      Penjimat Bateri
                    </span>
                    <div className="grid grid-cols-3 gap-2.5">
                      {(
                        [
                          { id: 'off' as const, label: 'Mati' },
                          { id: 'auto' as const, label: 'Auto (≤20%)' },
                          { id: 'on' as const, label: 'Sentiasa Aktif' },
                        ]
                      ).map((opt) => {
                        const currentMode = settings.batterySaverMode || 'auto';
                        const isSelected = currentMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              onUpdateSettings({ batterySaverMode: opt.id })
                            }
                            className={`py-2.5 px-2 rounded-2xl text-[14px] sm:text-[15px] font-bold border transition-all cursor-pointer leading-tight ${
                              isSelected
                                ? 'bg-[#00a6fb] border-[#00a6fb] text-white'
                                : 'bg-white border-black/15 text-black'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 6. Kekuatan Signal */}
                  <div className="space-y-2">
                    <span className="block text-[16px] sm:text-[17px] font-bold text-black">
                      Kekuatan Signal
                    </span>
                    <div className="grid grid-cols-3 gap-2.5">
                      {(['saver', 'normal', 'strong'] as const).map(
                        (sigMode) => {
                          const active =
                            (settings.gpsSignalStrength || 'normal') ===
                            sigMode;
                          const label =
                            sigMode === 'saver'
                              ? 'Saver'
                              : sigMode === 'normal'
                              ? 'Normal'
                              : 'Strong';
                          return (
                            <button
                              key={sigMode}
                              type="button"
                              onClick={() =>
                                onUpdateSettings({
                                  gpsSignalStrength: sigMode,
                                })
                              }
                              className={`py-2.5 px-2 rounded-2xl text-[14px] sm:text-[15px] font-bold border transition-all cursor-pointer ${
                                active
                                  ? 'bg-[#00a6fb] border-[#00a6fb] text-white'
                                  : 'bg-white border-black/15 text-black'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        }
                      )}
                    </div>
                  </div>

                  {/* 7. Auto Re-route */}
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[16px] sm:text-[17px] font-bold text-black">
                      Auto Re-route
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({ autoReroute: !settings.autoReroute })
                      }
                      className={`px-5 py-1.5 rounded-full text-sm font-bold transition-all cursor-pointer shrink-0 ${
                        settings.autoReroute
                          ? 'bg-[#00a6fb] text-white'
                          : 'derap-minimal-pill-off bg-[#d6dadf] text-black'
                      }`}
                    >
                      {settings.autoReroute ? 'AKTIF' : 'MATI'}
                    </button>
                  </div>

                  {/* 8. Android Auto / CarPlay */}
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[16px] sm:text-[17px] font-bold text-black">
                      Android Auto / CarPlay
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!settings.carPlayAndroidAutoEnabled) return;
                        try {
                          const AudioContextClass =
                            window.AudioContext ||
                            (
                              window as unknown as {
                                webkitAudioContext: typeof AudioContext;
                              }
                            ).webkitAudioContext;
                          if (AudioContextClass) {
                            const ctx = new AudioContextClass();
                            if (ctx.state === 'suspended') {
                              await ctx.resume();
                            }
                          }
                        } catch {
                          // Abaikan
                        }
                      }}
                      className={`px-4 py-1.5 rounded-full text-sm font-bold transition-all cursor-pointer shrink-0 ${
                        settings.carPlayAndroidAutoEnabled
                          ? 'bg-[#00a6fb] text-white'
                          : 'derap-minimal-pill-off bg-[#d6dadf] text-black'
                      }`}
                    >
                      {settings.carPlayAndroidAutoEnabled
                        ? 'AKTIF'
                        : 'MATI (Potret)'}
                    </button>
                  </div>

                  {/* 9. Jarak Anjakan Belokan */}
                  <div className="space-y-2">
                    <span className="block text-[16px] sm:text-[17px] font-bold text-black">
                      Jarak Anjakan Belokan
                    </span>
                    <div className="grid grid-cols-3 gap-2.5">
                      {([35, 50, 100] as const).map((dist) => (
                        <button
                          key={dist}
                          type="button"
                          onClick={() =>
                            onUpdateSettings({ turnAlertDistance: dist })
                          }
                          className={`py-2.5 px-2 rounded-2xl text-[14px] sm:text-[15px] font-bold border transition-all cursor-pointer ${
                            settings.turnAlertDistance === dist
                              ? 'bg-[#00a6fb] border-[#00a6fb] text-white'
                              : 'bg-white border-black/15 text-black'
                          }`}
                        >
                          {dist} meter
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 5. PETA OFFLINE (Pilih Negeri — Maksimum 3 Negeri) */}
            {activeTab === 'offlineMap' && (
              <div className="space-y-4 max-w-xl">
                <div className="space-y-4">
                    {/* KAD & MENU PILIHAN PETA OFFLINE (Mengikut Negeri, Maksimum 3 Negeri) */}
                    <div className="p-4 rounded-2xl bg-gradient-to-br from-slate-900 to-[#14253d] text-white border border-slate-800 space-y-3 shadow-md">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
                            <HardDrive size={20} />
                          </div>
                          <h4 className="text-base font-extrabold text-white">
                            Peta Offline (Pilih Negeri)
                          </h4>
                        </div>
                        <span className="text-xs font-extrabold px-2.5 py-1 rounded-md bg-amber-400 text-slate-950 shrink-0">
                          Maks {MAX_OFFLINE_STATES} Negeri
                        </span>
                      </div>

                      <p className="text-xs font-semibold text-emerald-200/95 bg-emerald-500/15 border border-emerald-400/30 rounded-xl px-3 py-2 leading-relaxed">
                        Mod Offline akan aktif secara automatik (tanpa perlu tekan sebarang butang) sebaik sahaja sambungan internet terputus sekiranya peta negeri telah dimuat turun di sini. Anda boleh memilih sehingga {MAX_OFFLINE_STATES} buah negeri.
                      </p>

                      {/* Bar Kuota Negeri Offline Maps (X / 3 Negeri) */}
                      <div className="p-3 rounded-xl bg-white/10 border border-white/15 space-y-1.5">
                        <div className="flex items-center justify-between text-sm font-bold">
                          <span className="text-slate-200">Kuota Negeri Disimpan:</span>
                          <span
                            className={`font-mono font-extrabold ${
                              savedOfflineStates.length >= MAX_OFFLINE_STATES
                                ? 'text-amber-300'
                                : 'text-emerald-300'
                            }`}
                          >
                            {savedOfflineStates.length} / {MAX_OFFLINE_STATES} Negeri
                          </span>
                        </div>
                        <div className="w-full h-2.5 rounded-full bg-black/25 overflow-hidden">
                          <div
                            className="h-full transition-all duration-300 bg-[#00a6fb]"
                            style={{
                              width: `${Math.min(
                                100,
                                Math.round(
                                  (savedOfflineStates.length / MAX_OFFLINE_STATES) * 100
                                )
                              )}%`,
                            }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[13px] text-slate-300">
                          <span>Anggaran storan: {totalOfflineUsedMb} MB</span>
                          <span>
                            Baki slot: {Math.max(0, MAX_OFFLINE_STATES - savedOfflineStates.length)} negeri
                          </span>
                        </div>
                      </div>

                      {/* Panel Pemilih Negeri di dalam Tab Peta Offline */}
                      <div className="pt-2 border-t border-white/15 space-y-3 text-slate-900">
                        {offlineLimitError && (
                          <div className="p-3 rounded-xl bg-red-500/20 border border-red-400 text-sm text-red-100 font-bold">
                            {offlineLimitError}
                          </div>
                        )}

                        {/* Senarai Negeri Malaysia */}
                        <div className="space-y-2">
                          <span className="block text-[13px] font-bold text-slate-200">
                            Pilih Negeri (Maksimum {MAX_OFFLINE_STATES} Negeri):
                          </span>

                          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                            {OFFLINE_MALAYSIA_STATES.map((stateItem) => {
                              const isSaved = savedOfflineStates.some(
                                (s) => s.id === stateItem.id
                              );
                              const isDownloading =
                                downloadingStateId === stateItem.id;
                              const isMaxReached =
                                !isSaved &&
                                savedOfflineStates.length >= MAX_OFFLINE_STATES;

                              return (
                                <div
                                  key={stateItem.id}
                                  className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-3"
                                >
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="text-sm sm:text-base font-extrabold text-slate-900">
                                        {stateItem.negeri}
                                      </span>
                                      <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-300">
                                        {stateItem.sizeMb} MB
                                      </span>
                                    </div>
                                  </div>

                                  {isDownloading ? (
                                    <div className="flex items-center gap-1.5 text-sm font-bold text-blue-700 shrink-0">
                                      <Loader2 size={16} className="animate-spin" />
                                      <span>{downloadStatePct}%</span>
                                    </div>
                                  ) : isSaved ? (
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <span className="px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-[13px] font-extrabold flex items-center gap-1">
                                        <Check size={14} />
                                        <span>Tersimpan</span>
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleRemoveOfflineState(stateItem.id)
                                        }
                                        title="Padam peta negeri ini"
                                        className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 transition-colors cursor-pointer"
                                      >
                                        <Trash2 size={15} />
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={
                                        Boolean(downloadingStateId) ||
                                        isMaxReached
                                      }
                                      onClick={() =>
                                        handleDownloadOfflineState(stateItem)
                                      }
                                      className={`px-3 py-1.5 rounded-xl text-sm font-extrabold flex items-center gap-1.5 shrink-0 transition-colors ${
                                        isMaxReached
                                          ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                                          : 'bg-blue-600 hover:bg-blue-500 text-white cursor-pointer'
                                      }`}
                                    >
                                      <Download size={14} />
                                      <span>
                                        {isMaxReached
                                          ? 'Had 3 Negeri'
                                          : 'Simpan'}
                                      </span>
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Senarai Negeri Yang Telah Disimpan */}
                        {savedOfflineStates.length > 0 && (
                          <div className="p-3 rounded-xl bg-slate-800/90 border border-white/15 space-y-2 text-white">
                            <div className="flex items-center justify-between">
                              <span className="text-[13px] font-extrabold text-emerald-300">
                                Negeri Tersimpan ({savedOfflineStates.length}/{MAX_OFFLINE_STATES}):
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setSavedOfflineStates([]);
                                  setOfflineLimitError('');
                                  try {
                                    localStorage.removeItem(
                                      OFFLINE_MAPS_STORAGE_KEY
                                    );
                                    localStorage.removeItem('derap_offline_places_v1');
                                    if (typeof window !== 'undefined' && 'caches' in window) {
                                      window.caches.delete('derap-offline-tiles-v1').catch(() => {});
                                    }
                                    window.dispatchEvent(
                                      new CustomEvent('derap:offline-maps-updated')
                                    );
                                  } catch {
                                    // Abaikan
                                  }
                                }}
                                className="text-[13px] font-bold text-red-300 hover:underline cursor-pointer"
                              >
                                Padam Semua ({totalOfflineUsedMb} MB)
                              </button>
                            </div>

                            <div className="flex flex-wrap gap-1.5">
                              {savedOfflineStates.map((item) => (
                                <span
                                  key={item.id}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 border border-white/15 text-[13px] font-semibold"
                                >
                                  <span>
                                    {item.negeri} ({item.sizeMb} MB)
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleRemoveOfflineState(item.id)
                                    }
                                    className="text-red-300 hover:text-white cursor-pointer"
                                  >
                                    <X size={14} />
                                  </button>
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-4">
                      <p className="text-base font-bold text-slate-900">
                        Catatan Laporan Peta Tempatan ({localReportsCount})
                      </p>
                      <button
                        type="button"
                        onClick={onClearLocalReports}
                        disabled={localReportsCount === 0}
                        className="px-3.5 py-2 rounded-xl bg-red-50 hover:bg-red-100 disabled:opacity-40 text-red-700 text-sm font-bold flex items-center gap-1.5 shrink-0"
                      >
                        <Trash2 size={16} />
                        <span>Padam Semua</span>
                      </button>
                    </div>
                  </div>
              </div>
            )}

            {/* 6. KONGSI LOKASI */}
            {activeTab === 'locationSharing' && (
              <div className="space-y-4 max-w-xl">
                <div className="space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <h4 className="text-base font-extrabold text-slate-900">
                        Kongsi Lokasi
                      </h4>
                      <button
                        type="button"
                        onClick={onLocateMe}
                        className="px-3.5 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-sm font-bold flex items-center gap-1.5 shrink-0"
                      >
                        <LocateFixed size={16} />
                        <span>Kemas Kini GPS</span>
                      </button>
                    </div>

                    {/* Status Perkongsian Lokasi */}
                    <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-4">
                      <p className="text-base font-bold text-slate-900">
                        Status Perkongsian Lokasi
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateSettings({
                            locationSharingActive: !settings.locationSharingActive,
                          })
                        }
                        className={`px-4 py-2 rounded-xl text-sm font-bold transition-colors shrink-0 ${
                          settings.locationSharingActive
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {settings.locationSharingActive ? 'AKTIF' : 'MATI'}
                      </button>
                    </div>

                    {/* Pilihan Format Kongsi Koordinat: DMS, Lat,Long, DD, MGRS (6 Digit) & MGRS (8 Digit) */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <label className="block text-sm font-extrabold uppercase tracking-wider text-slate-700">
                          Format Koordinat
                        </label>
                        <span className="text-[13px] font-bold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-md border border-blue-200">
                          Aktif: {activeCoordOption.label}
                        </span>
                      </div>

                      {/* Butang Tab Pantas 5 Format */}
                      <div className="flex flex-wrap gap-1.5">
                        {coordinateOptions.map((opt) => {
                          const isSelected = currentCoordFormat === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                onUpdateSettings({ coordinateFormat: opt.id })
                              }
                              className={`px-3 py-1.5 rounded-xl text-sm font-extrabold border transition-all ${
                                isSelected
                                  ? 'bg-[#14253d] text-white border-[#14253d] shadow-xs'
                                  : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200/80'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>

                      {/* Senarai Kad Koordinat Langsung (DMS, Lat,Long, DD, MGRS 6 Digit, MGRS 8 Digit) */}
                      <div className="space-y-2 pt-1">
                        {coordinateOptions.map((opt) => {
                          const isSelected = currentCoordFormat === opt.id;
                          const isCopied = copiedCoordId === opt.id;
                          return (
                            <div
                              key={opt.id}
                              onClick={() =>
                                onUpdateSettings({ coordinateFormat: opt.id })
                              }
                              className={`p-3 rounded-2xl border-2 transition-all cursor-pointer ${
                                isSelected
                                  ? 'border-blue-600 bg-blue-50/40 shadow-2xs'
                                  : 'border-slate-200 bg-slate-50/70 hover:border-slate-300'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="text-sm font-extrabold text-slate-900">
                                    {opt.label}
                                  </span>
                                  {isSelected && (
                                    <span className="text-xs font-bold bg-blue-600 text-white px-2 py-0.5 rounded-md">
                                      Dipilih
                                    </span>
                                  )}
                                </div>

                                <div
                                  className="flex items-center gap-1.5 shrink-0"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleCopyCoordinateValue(opt.id, opt.value)
                                    }
                                    className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-[13px] font-bold flex items-center gap-1 transition-colors"
                                  >
                                    {isCopied ? (
                                      <>
                                        <Check
                                          size={14}
                                          className="text-emerald-600"
                                        />
                                        <span className="text-emerald-700">
                                          Disalin
                                        </span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy size={14} />
                                        <span>Salin</span>
                                      </>
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      onUpdateSettings({
                                        coordinateFormat: opt.id,
                                      });
                                      handleShareLocation(opt.id);
                                    }}
                                    className="px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-[13px] font-bold flex items-center gap-1 transition-colors"
                                  >
                                    <Share2 size={14} />
                                    <span>Kongsi</span>
                                  </button>
                                </div>
                              </div>

                              <div className="mt-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200/90 font-mono text-sm sm:text-base font-bold text-slate-900 tracking-tight select-all break-all">
                                {opt.value}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Kotak Kongsi Pautan & Koordinat Terpilih */}
                    <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-slate-700">
                          Koordinat ({activeCoordOption.label}):
                        </span>
                        <span className="font-mono text-sm font-extrabold text-emerald-700">
                          {activeCoordOption.value}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleShareLocation()}
                          className="flex-1 min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                        >
                          <Share2 size={16} />
                          <span>Kongsi Lokasi ({activeCoordOption.label})</span>
                        </button>

                        <button
                          type="button"
                          onClick={async () => {
                            const textToCopy = `${activeCoordOption.label}: ${activeCoordOption.value} — ${shareUrl}`;
                            await navigator.clipboard.writeText(textToCopy);
                            setCopiedLink(true);
                            window.setTimeout(() => setCopiedLink(false), 2500);
                          }}
                          className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-sm font-bold flex items-center gap-1.5 transition-colors"
                        >
                          {copiedLink ? (
                            <>
                              <Check size={16} className="text-emerald-600" />
                              <span>Disalin!</span>
                            </>
                          ) : (
                            <>
                              <Copy size={16} />
                              <span>Salin Semua</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
              </div>
            )}

            {/* 9. TENTANG KAMI */}
            {activeTab === 'about' && (
              <div className="space-y-4 max-w-xl">
                <div className="flex items-center gap-3.5 p-4 rounded-2xl bg-[#e9f5fe] border border-sky-100">
                  <div className="w-16 h-16 rounded-2xl bg-white p-1.5 shadow-sm border border-sky-100 flex items-center justify-center shrink-0 overflow-hidden">
                    <img
                      src="/assets/aistudio/IMG_20261123_114630_42aedfce.png"
                      alt="Logo Baharu Derap"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-xl font-extrabold text-slate-900 leading-tight">
                      Derap · Navigasi Malaysia
                    </h3>
                    <p className="text-xs sm:text-sm font-semibold text-[#0077b6] mt-0.5">
                      Versi 3.0 · Tentang Kami &amp; Terma Penggunaan
                    </p>
                  </div>
                </div>

                <PWAInstallButton />

                <div className="p-4 rounded-2xl bg-white border border-black/15 space-y-3.5 text-sm text-black leading-snug">
                  {/* 1. Penerimaan Terma & Skop Penggunaan */}
                  <div className="p-3 rounded-xl bg-white border border-black/15 space-y-1">
                    <p className="font-extrabold text-black">
                      1. Penerimaan Terma &amp; Skop Penggunaan:
                    </p>
                    <p className="text-xs text-black/80">
                      Dengan menggunakan aplikasi <strong>Derap · Navigasi Malaysia</strong>, anda bersetuju mematuhi semua terma dan syarat penggunaan ini. Aplikasi ini disediakan sebagai bantuan navigasi, carian lokasi dan panduan laluan jalan raya di Malaysia untuk kegunaan peribadi dan komuniti secara percuma.
                    </p>
                  </div>

                  {/* 2. Keselamatan Jalan Raya & Tanggungjawab Pemandu */}
                  <div className="p-3 rounded-xl bg-white border border-black/15 space-y-1">
                    <p className="font-extrabold text-black">
                      2. Keselamatan Jalan Raya &amp; Tanggungjawab Pemandu:
                    </p>
                    <p className="text-xs text-black/80">
                      Patuhi papan tanda fizikal, isyarat trafik, had laju dan undang-undang jalan raya Malaysia pada setiap masa. Jangan pegang atau kendalikan telefon ketika kenderaan sedang bergerak melainkan menggunakan mod bebas tangan. Segala keputusan pemanduan kekal di bawah tanggungjawab penuh pemandu.
                    </p>
                  </div>

                  {/* 3. Ketepatan Data Peta, Trafik & Penafian Liabiliti */}
                  <div className="p-3 rounded-xl bg-white border border-black/15 space-y-1">
                    <p className="font-extrabold text-black">
                      3. Ketepatan Data Laluan &amp; Penafian Liabiliti:
                    </p>
                    <p className="text-xs text-black/80">
                      Maklumat laluan, jarak, anggaran masa tiba (ETA), keadaan trafik, tol serta lokasi tempat menarik (POI) dijana daripada data terbuka dan mungkin berbeza dengan keadaan sebenar di jalan raya (seperti penutupan jalan, lencongan atau kerja pembinaan). Pembangun tidak bertanggungjawab atas sebarang kelewatan, kerugian, saman atau kemalangan akibat penggunaan panduan navigasi ini.
                    </p>
                  </div>

                  {/* 4. Sumber Peta, Enjin Carian & Hak Cipta */}
                  <div className="p-3 rounded-xl bg-white border border-black/15 space-y-1.5">
                    <p className="font-extrabold text-black">
                      4. Sumber Peta, Enjin Carian &amp; Hak Cipta:
                    </p>
                    <p className="text-xs text-black/80 leading-relaxed">
                      Kredit dan penghargaan kepada penyedia peta, enjin carian serta data yang digunakan dalam sistem Derap:
                    </p>
                    <ul className="text-xs text-black/80 space-y-1 list-disc pl-4 leading-relaxed">
                      <li>
                        <strong>Lapisan Peta:</strong>{' '}
                        <a
                          href="https://www.openstreetmap.org/copyright"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#0284c7] font-bold underline"
                        >
                          © OpenStreetMap contributors (ODbL)
                        </a>
                        ,{' '}
                        <a
                          href="https://www.maptiler.com/copyright/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#0284c7] font-bold underline"
                        >
                          © MapTiler
                        </a>{' '}
                        (Peta Positron),{' '}
                        <a
                          href="https://openfreemap.org/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#0284c7] font-bold underline"
                        >
                          OpenFreeMap
                        </a>{' '}
                        &amp; <strong>MapLibre GL</strong> (Peta 3D),{' '}
                        <strong>Esri / ArcGIS World Imagery</strong> (Peta Satelit), dan{' '}
                        <a
                          href="https://opentopomap.org/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#0284c7] font-bold underline"
                        >
                          OpenTopoMap
                        </a>{' '}
                        (Peta Topografi).
                      </li>
                      <li>
                        <strong>Enjin Carian &amp; POI:</strong>{' '}
                        <strong>GrabMaps</strong> (AWS Location Service Place Index),{' '}
                        <strong>Nominatim (OpenStreetMap)</strong>,{' '}
                        <strong>Photon (Komoot)</strong>,{' '}
                        <strong>Overpass API</strong>, dan{' '}
                        <strong>ArcGIS World Geocoder</strong> (sandaran).
                      </li>
                      <li>
                        <strong>Penghalaan &amp; Cuaca Laluan:</strong>{' '}
                        <strong>OSRM (Open Source Routing Machine)</strong> untuk pengiraan laluan serta{' '}
                        <strong>Open-Meteo</strong> untuk amaran cuaca sepanjang laluan navigasi.
                      </li>
                    </ul>
                  </div>

                  {/* 5. Privasi & Perlindungan Data Peribadi */}
                  <div className="p-3 rounded-xl bg-white border border-black/15 space-y-1">
                    <p className="font-extrabold text-black">
                      5. Privasi &amp; Perlindungan Data Peribadi:
                    </p>
                    <p className="text-xs text-black/80">
                      Lokasi GPS, alamat kegemaran dan sejarah perjalanan disimpan secara setempat pada peranti anda. Tiada penjejakan pihak ketiga, tiada iklan komersial, dan tiada penjualan data pergerakan pemandu.
                    </p>
                  </div>

                  {/* 6. Pautan Rasmi, Blog & Komuniti Media Sosial Derap (Gabungan Asal 1–3) */}
                  <div className="p-3 rounded-xl bg-white border border-black/15 space-y-3">
                    <p className="font-extrabold text-black">
                      6. Pautan Rasmi, Blog &amp; Media Sosial Derap:
                    </p>

                    <div className="space-y-2.5 divide-y divide-black/10">
                      {/* Laman Sesawang & Keluaran Versi Derap */}
                      <div className="space-y-1">
                        <p className="text-xs font-extrabold text-black flex items-center justify-between gap-2 flex-wrap">
                          <span>• Laman Sesawang &amp; Keluaran Versi Derap</span>
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-[#00a6fb] text-white">
                            Keluaran Rasmi
                          </span>
                        </p>
                        <p className="text-xs text-black/75">
                          Semak nota keluaran versi terbaharu, fail binaan APK/PWA dan kod sumber:
                        </p>
                        <a
                          href="https://github.com/kimsoju81/derap/releases"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-block text-xs font-mono font-bold text-[#0284c7] hover:underline underline break-all"
                        >
                          https://github.com/kimsoju81/derap/releases
                        </a>
                      </div>

                      {/* Blog Rasmi Derap */}
                      <div className="pt-2.5 space-y-1">
                        <p className="text-xs font-extrabold text-black flex items-center justify-between gap-2 flex-wrap">
                          <span>• Blog Rasmi Derap</span>
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-[#00a6fb] text-white">
                            Artikel &amp; Panduan
                          </span>
                        </p>
                        <p className="text-xs text-black/75">
                          Panduan navigasi, artikel pembangunan tempatan dan perkembangan komuniti pemandu:
                        </p>
                        <a
                          href="https://derapmy.blogspot.com/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-block text-xs font-mono font-bold text-[#0284c7] hover:underline underline break-all"
                        >
                          https://derapmy.blogspot.com/
                        </a>
                      </div>

                      {/* Media Sosial Facebook Rasmi */}
                      <div className="pt-2.5 space-y-1">
                        <p className="text-xs font-extrabold text-black flex items-center justify-between gap-2 flex-wrap">
                          <span>• Media Sosial Facebook Rasmi</span>
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-[#00a6fb] text-white">
                            Komuniti Pemandu
                          </span>
                        </p>
                        <p className="text-xs text-black/75">
                          Sertai komuniti Facebook Derap untuk perkongsian laluan, laporan trafik dan maklum balas:
                        </p>
                        <a
                          href="https://www.facebook.com/share/1JhRDMLTNC/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-block text-xs font-mono font-bold text-[#0284c7] hover:underline underline break-all"
                        >
                          https://www.facebook.com/share/1JhRDMLTNC/
                        </a>
                      </div>
                    </div>
                  </div>

                  {/* 7. Sumbangan & Tajaan Komuniti (Dikekalkan) */}
                  <div className="p-3 rounded-xl bg-white border border-black/15 space-y-2.5">
                    <p className="font-extrabold text-black">
                      7. Sumbangan &amp; Pembangunan Komuniti:
                    </p>
                    <p className="text-xs text-black/80">
                      Aplikasi ini dibangunkan oleh <strong>Mustakim dari Melaka</strong> sebagai projek navigasi bebas &amp; terbuka untuk rakyat Malaysia. Tajaan dan sumbangan sukarela bagi menampung kos pelayan boleh disalurkan ke akaun Bank Muamalat:
                    </p>
                    <div className="p-2.5 rounded-xl bg-white border border-black/15 flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-mono font-black text-black text-sm">
                        Bank Muamalat: 12050055977725
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText('12050055977725');
                            setCopiedBankAcc(true);
                            window.setTimeout(() => setCopiedBankAcc(false), 2500);
                          } catch {
                            // Abaikan
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#00a6fb] hover:bg-[#0284c7] text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        {copiedBankAcc ? (
                          <>
                            <Check size={14} />
                            <span>Disalin!</span>
                          </>
                        ) : (
                          <>
                            <Copy size={14} />
                            <span>Salin No. Akaun</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
