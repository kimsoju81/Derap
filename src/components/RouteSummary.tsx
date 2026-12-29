import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  Coins,
  Navigation,
  X,
} from 'lucide-react';
import {
  GpsPosition,
  RouteData,
  StartNavTransportMode,
  VehicleType,
} from '../types/navigation';
import {
  START_NAV_TRANSPORT_PROFILES,
  calculateEtaString,
  formatDistance,
  formatDuration,
  getTransportModeProfile,
} from '../services/routing';
import { unlockNavigationVoice } from '../utils/voiceGuidance';
import { Speedometer } from './Speedometer';

interface RouteSummaryProps {
  route: RouteData;
  alternativeRoutes: RouteData[];
  selectedRouteIndex: number;
  onSelectRoute: (index: number) => void;
  avoidTolls: boolean;
  onToggleAvoidTolls: () => void;
  osmandTrafficOverlay?: boolean;
  onStartNavigation: () => void;
  onBack?: () => void;
  loadingRoute?: boolean;
  showAlternatives?: boolean;
  onCloseAlternatives?: () => void;
  vehicleType?: VehicleType;
  onSelectVehicleType?: (mode: StartNavTransportMode) => void;
  isReviewMode?: boolean;
  onFinishReview?: () => void;
  isAutoLandscape?: boolean;
  gps?: GpsPosition | null;
}

const TRANSPORT_MODE_ITEMS: {
  mode: StartNavTransportMode;
  label: string;
}[] = [
  { mode: 'sedan', label: 'Kereta' },
  { mode: 'bus', label: 'Bas' },
  { mode: 'motorcycle', label: 'Motosikal' },
  { mode: 'walk', label: 'Jalan Kaki' },
  { mode: 'bicycle', label: 'Basikal' },
];

function TransportModeSvgIcon({
  mode,
  className,
}: {
  mode: StartNavTransportMode;
  className?: string;
}) {
  if (mode === 'sedan') {
    return (
      <svg
        viewBox="0 0 28 24"
        className={className || 'w-6 h-5 fill-current'}
        aria-hidden="true"
      >
        <path d="M6.6 5.2C7.2 3.8 8.5 3 10.1 3h7.8c1.6 0 2.9.8 3.5 2.2l1.8 4.2c1.1.4 1.8 1.5 1.8 2.7v5.2c0 .9-.7 1.7-1.6 1.7h-1.2c-.9 0-1.6-.8-1.6-1.7v-1.3H7.4v1.3c0 .9-.7 1.7-1.6 1.7H4.6c-.9 0-1.6-.8-1.6-1.7v-5.2c0-1.2.7-2.3 1.8-2.7l1.8-4.2zm1.8.8L7.1 9.2h13.8L19.6 6c-.3-.7-1-1.1-1.7-1.1h-7.8c-.7 0-1.4.4-1.7 1.1zM6.8 11.8c-.9 0-1.6.7-1.6 1.5s.7 1.5 1.6 1.5h2c.9 0 1.6-.7 1.6-1.5s-.7-1.5-1.6-1.5h-2zm12.4 0c-.9 0-1.6.7-1.6 1.5s.7 1.5 1.6 1.5h2c.9 0 1.6-.7 1.6-1.5s-.7-1.5-1.6-1.5h-2zM11.2 13h5.6v1.6h-5.6V13z" />
      </svg>
    );
  }

  if (mode === 'bus') {
    return (
      <svg
        viewBox="0 0 28 24"
        className={className || 'w-6 h-5 fill-current'}
        aria-hidden="true"
      >
        <path d="M7 2.5h14c1.9 0 3.3 1.3 3.3 3.1v1.2h1.2c.6 0 1 .4 1 1v2.6c0 .6-.4 1-1 1h-1.2v5.8c0 1.1-.8 2-1.8 2.2v1.3c0 .7-.6 1.3-1.3 1.3h-1.2c-.7 0-1.3-.6-1.3-1.3v-1.2H9.3v1.2c0 .7-.6 1.3-1.3 1.3H6.8c-.7 0-1.3-.6-1.3-1.3v-1.3c-1-.2-1.8-1.1-1.8-2.2v-5.8H2.5c-.6 0-1-.4-1-1V7.8c0-.6.4-1 1-1h1.2V5.6C3.7 3.8 5.1 2.5 7 2.5zm1.5 1.8v1.3h11V4.3h-11zm-2.8 3v6.2h7.6V7.3H5.7zm9 0v6.2h7.6V7.3h-7.6zm-8.5 8.2c-.7 0-1.3.5-1.3 1.2s.6 1.2 1.3 1.2h1.5c.7 0 1.3-.5 1.3-1.2s-.6-1.2-1.3-1.2H6.2zm14.1 0c-.7 0-1.3.5-1.3 1.2s.6 1.2 1.3 1.2h1.5c.7 0 1.3-.5 1.3-1.2s-.6-1.2-1.3-1.2h-1.5zm-9.1.4h5.6V17h-5.6v-1.1z" />
      </svg>
    );
  }

  if (mode === 'motorcycle') {
    return (
      <svg
        viewBox="0 0 28 24"
        className={className || 'w-6 h-5 fill-current'}
        aria-hidden="true"
      >
        <path d="M15.4 2.5a2.4 2.4 0 1 1 0 4.8 2.4 2.4 0 0 1 0-4.8zM13.2 7.8c1-.2 2 .3 2.5 1.1l1.3 2.1h2.9c.6 0 1.1.5 1.1 1.1s-.5 1.1-1.1 1.1h-3.5c-.4 0-.8-.2-1-.6l-.8-1.3-1.4 2.4 2.2 1.5c.5.3.7 1 .5 1.6l-1.1 3c-.2.6-.9.9-1.5.7-.6-.2-.9-.9-.7-1.5l.8-2.2-2.6-1.8c-.7-.5-.9-1.4-.5-2.2l1.8-3.2c.3-.5.7-.7 1.1-.8zm-6.4 6.7a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zm0 2a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zm14.4-2a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zm0 2a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zm-2-5.1 1.7 3.2h-1.8l-1.2-2.2h-2.1l-.7 4.6h-6.6l-.8-2.2h4.2l1.2-2.1h3.5l1.2-1.3h1.4z" />
      </svg>
    );
  }

  if (mode === 'walk') {
    return (
      <svg
        viewBox="0 0 24 24"
        className={className || 'w-5 h-5 fill-current'}
        aria-hidden="true"
      >
        <path d="M13.5 5.5c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zM9.8 8.9 7 23h2.1l1.8-8 2.1 2v6h2v-7.5l-2.1-2 .6-3C14.8 12 16.8 13 19 13v-2c-1.9 0-3.5-1-4.3-2.4l-1-1.6c-.4-.6-1-1-1.7-1-.3 0-.5.1-.8.1L6 8.3V13h2V9.6l1.8-.7z" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 28 24"
      className={className || 'w-6 h-5 fill-current'}
      aria-hidden="true"
    >
      <path d="M18.2 3.2a2.1 2.1 0 1 1 0 4.2 2.1 2.1 0 0 1 0-4.2zM6.5 13a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zm0 1.8a2.7 2.7 0 1 0 0 5.4 2.7 2.7 0 0 0 0-5.4zm15-1.8a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zm0 1.8a2.7 2.7 0 1 0 0 5.4 2.7 2.7 0 0 0 0-5.4zM14.6 6.8c.6 0 1.2.3 1.6.8l1.9 2.4h2.7v1.8h-3.5l-1.3-1.6-2.1 2.1 2.1 2.1v4.6h-2v-3.6l-2.5-2.4c-.6-.6-.6-1.5 0-2.1l2-2c.3-.1.7-.1 1.1-.1z" />
    </svg>
  );
}

export function RouteSummary({
  route,
  alternativeRoutes,
  selectedRouteIndex,
  onSelectRoute,
  avoidTolls,
  onToggleAvoidTolls,
  onStartNavigation,
  onBack,
  showAlternatives: externalShowAlternatives,
  onCloseAlternatives,
  vehicleType = 'sedan',
  onSelectVehicleType,
  isReviewMode = false,
  onFinishReview,
  isAutoLandscape = false,
  gps = null,
}: RouteSummaryProps) {
  const [isSheetExpanded, setIsSheetExpanded] = useState(false);
  const [showTollCostPopup, setShowTollCostPopup] = useState(false);
  const touchStartYRef = useRef<number | null>(null);

  useEffect(() => {
    setIsSheetExpanded(Boolean(externalShowAlternatives));
  }, [externalShowAlternatives]);

  const toggleBottomSheet = () => {
    setIsSheetExpanded((prev) => {
      const next = !prev;
      if (!next) {
        onCloseAlternatives?.();
      }
      return next;
    });
  };

  // Countdown Clockwise 3 Saat sebelum Layer Navigasi bermula
  const [startCountdownMs, setStartCountdownMs] = useState<number | null>(null);
  const onStartNavigationRef = useRef(onStartNavigation);
  useEffect(() => {
    onStartNavigationRef.current = onStartNavigation;
  }, [onStartNavigation]);

  useEffect(() => {
    if (startCountdownMs === null) return;

    const DURATION_MS = 3000;
    const startMs = Date.now();

    const timer = window.setInterval(() => {
      const elapsed = Date.now() - startMs;
      const remaining = Math.max(0, DURATION_MS - elapsed);
      setStartCountdownMs(remaining);

      if (remaining <= 0) {
        window.clearInterval(timer);
        setStartCountdownMs(null);
        onStartNavigationRef.current();
      }
    }, 30);

    return () => window.clearInterval(timer);
  }, [startCountdownMs !== null]);

  const handlePressStartNavigation = () => {
    if (startCountdownMs !== null) return;
    unlockNavigationVoice();
    setStartCountdownMs(3000);
  };

  const eta = calculateEtaString(route.duration);
  const activeTransportProfile = getTransportModeProfile(vehicleType);
  const activeModeKey = activeTransportProfile.mode;

  const slicedAlternatives =
    alternativeRoutes.length > 0 ? alternativeRoutes.slice(0, 6) : [route];
  const routesList: RouteData[] =
    slicedAlternatives.length >= 2
      ? slicedAlternatives
      : [
          slicedAlternatives[0],
          {
            ...slicedAlternatives[0],
            id: `${slicedAlternatives[0].id || 'route'}-alt-min2`,
            routeLabel: 'Jalan Alternatif 2',
            summaryName: `${slicedAlternatives[0].summaryName} (Alternatif)`,
            duration: Math.round(slicedAlternatives[0].duration * 1.07),
            distance: Math.round(slicedAlternatives[0].distance * 1.05),
          },
        ];

  const isTollExemptMode =
    activeModeKey === 'motorcycle' ||
    activeModeKey === 'walk' ||
    activeModeKey === 'bicycle';

  const rawEstimatedTollRm = route.estimatedTollRm ?? 0;
  // Sebarang laluan dengan anggaran jumlah tol di bawah RM 2.00 dikelaskan secara automatik sebagai Bebas Tol (RM 0.00)
  const displayedTollRm =
    avoidTolls || isTollExemptMode || route.isTollFree || rawEstimatedTollRm < 2.0
      ? 0
      : rawEstimatedTollRm;
  const tollRoadsList = displayedTollRm > 0 ? route.tollRoadNames || [] : [];

  const isFreeToll = avoidTolls || isTollExemptMode || displayedTollRm < 2.0;
  const congestedSegments = (route.trafficSegments || []).filter(
    (s) => s.level === 'sederhana' || s.level === 'sesak'
  ).length;
  const trafficSummaryText =
    congestedSegments > 0
      ? `${congestedSegments} zon sesak`
      : 'Trafik lancar';

  const currentSpeedKmh =
    gps?.speedKmh !== null && gps?.speedKmh !== undefined && gps.speedKmh >= 0
      ? Math.round(gps.speedKmh)
      : 0;

  return (
    <>
      {/* Pop-up Ringkas Anggaran Jumlah Kos Tol */}
      {showTollCostPopup && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pop-up Anggaran Kos Tol"
          onClick={() => setShowTollCostPopup(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4 select-none"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-center justify-between px-5 py-3.5 bg-[#e9f5fe] border-b border-sky-100 text-slate-900">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-white text-[#00a6fb] flex items-center justify-center shadow-xs">
                  <Coins size={17} />
                </div>
                <h3 className="text-sm sm:text-[15px] font-extrabold tracking-tight">
                  Anggaran Kos Tol ({activeTransportProfile.label})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowTollCostPopup(false)}
                aria-label="Tutup pop-up kos tol"
                className="w-8 h-8 rounded-full bg-white hover:bg-slate-100 flex items-center justify-center text-slate-700 shadow-xs cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 space-y-3">
              {isFreeToll ? (
                <div className="rounded-2xl bg-sky-50 border border-sky-200 p-3.5 text-center">
                  <span className="text-sm font-extrabold text-slate-900 block">
                    {isTollExemptMode
                      ? `Mod ${activeTransportProfile.label} (RM 0.00 · Bebas Tol)`
                      : 'RM 0.00 · Bebas Tol'}
                  </span>
                  <span className="text-xs font-semibold text-slate-600 block mt-0.5">
                    Tiada kos tol dikenakan bagi laluan ini.
                  </span>
                </div>
              ) : (
                <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-800 block">
                      Jumlah Anggaran Tol
                    </span>
                    <span className="text-xs font-semibold text-slate-700">
                      Ikut Tol
                    </span>
                  </div>
                  <span className="text-lg font-black tabular-nums text-amber-950 bg-amber-200/80 px-2.5 py-1 rounded-xl shrink-0">
                    RM {displayedTollRm.toFixed(2)}
                  </span>
                </div>
              )}

              {!isFreeToll && (
                <div className="text-xs text-slate-600 space-y-1 bg-slate-50 p-3 rounded-2xl border border-slate-200">
                  <p className="font-bold text-slate-800">
                    Lebuhraya Bertol Terlibat:
                  </p>
                  <p className="text-slate-700">
                    {tollRoadsList.length > 0
                      ? tollRoadsList.join(', ')
                      : 'Lebuhraya Bertol Malaysia'}
                  </p>
                </div>
              )}

              <div className="flex items-center gap-2">
                {!isTollExemptMode && (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleAvoidTolls();
                      setShowTollCostPopup(false);
                    }}
                    className={`flex-1 min-h-[44px] rounded-full text-sm font-extrabold transition-colors cursor-pointer border ${
                      avoidTolls
                        ? 'bg-[#111a27] text-white border-slate-800 hover:bg-slate-800'
                        : 'bg-sky-50 text-[#0077b6] border-sky-300 hover:bg-sky-100'
                    }`}
                  >
                    {avoidTolls ? 'Elak Tol' : 'Ikut Tol'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowTollCostPopup(false)}
                  className="flex-1 min-h-[44px] rounded-full bg-[#00a6fb] hover:bg-sky-500 text-white text-sm font-extrabold transition-colors cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Countdown Clockwise 3 Saat Sebelum Navigasi Bermula */}
      {startCountdownMs !== null &&
        (() => {
          const totalMs = 3000;
          const elapsedFraction = Math.min(
            1,
            Math.max(0, (totalMs - startCountdownMs) / totalMs)
          );
          const remainingSeconds = Math.max(
            1,
            Math.ceil(startCountdownMs / 1000)
          );
          const radius = 69;
          const circumference = 2 * Math.PI * radius;
          const pointerAngleRad = elapsedFraction * 2 * Math.PI;
          const pointerX = 76 + radius * Math.cos(pointerAngleRad);
          const pointerY = 76 + radius * Math.sin(pointerAngleRad);
          const selectedTransportItem =
            TRANSPORT_MODE_ITEMS.find((item) => item.mode === activeModeKey) ||
            TRANSPORT_MODE_ITEMS[0];

          return (
            <div
              role="status"
              aria-live="assertive"
              aria-label={`Memulakan navigasi ${selectedTransportItem.label} dalam ${remainingSeconds} saat`}
              className="fixed inset-0 z-50 flex items-center justify-center pointer-events-none select-none"
            >
              <div className="relative w-[4cm] h-[4cm] rounded-full bg-[#0f1722]/95 border-2 border-white/20 shadow-[0_20px_50px_rgba(0,0,0,0.65)] flex flex-col items-center justify-center animate-in fade-in zoom-in-90 duration-150">
                <svg
                  viewBox="0 0 152 152"
                  className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
                >
                  <circle
                    cx="76"
                    cy="76"
                    r={radius}
                    fill="none"
                    stroke="rgba(255, 255, 255, 0.14)"
                    strokeWidth="8"
                  />
                  <circle
                    cx="76"
                    cy="76"
                    r={radius}
                    fill="none"
                    stroke="#00a6fb"
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={-circumference * elapsedFraction}
                  />
                  <circle
                    cx={pointerX}
                    cy={pointerY}
                    r="5.5"
                    fill="#38bdf8"
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                </svg>

                <div className="relative z-10 text-[#38bdf8] flex items-center justify-center">
                  <TransportModeSvgIcon
                    mode={selectedTransportItem.mode}
                    className={
                      selectedTransportItem.mode === 'walk'
                        ? 'w-14 h-14 fill-current'
                        : 'w-16 h-14 fill-current'
                    }
                  />
                </div>

                <span className="relative z-10 mt-1 text-[13px] font-black uppercase tracking-wider text-white leading-none">
                  {selectedTransportItem.label}
                </span>
                <span className="relative z-10 mt-1 px-2.5 py-0.5 rounded-full bg-[#00a6fb] text-white text-[15px] font-black tabular-nums leading-none shadow-xs">
                  {remainingSeconds}s
                </span>
              </div>
            </div>
          );
        })()}

      {/* KAD RINGKASAN LALUAN GELAP MODEN (SEPERTI GAMBAR RUJUKAN "MULA SEKARANG") */}
      <section
        aria-label="Ringkasan Perjalanan Bottom Sheet"
        className={`derap-theme-surface bg-[#030508] text-white shadow-[0_-14px_42px_rgba(0,0,0,0.68)] border-white/10 transition-all select-none ${
          isAutoLandscape
            ? 'fixed bottom-3 left-3 w-[calc(33.333vw-18px)] min-w-[296px] max-w-[390px] z-40 rounded-[28px] border'
            : 'fixed bottom-0 left-0 right-0 md:left-4 md:right-auto md:bottom-4 z-40 md:w-[440px] rounded-t-[28px] md:rounded-[28px] border-t md:border'
        }`}
      >
        {/* Speedometer + HAD 90 Terapung */}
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

        {/* Drag Handle */}
        <div
          role="button"
          tabIndex={0}
          aria-expanded={isSheetExpanded}
          aria-label="Tarik atau tekan untuk buka/tutup pilihan jalan lain"
          onClick={toggleBottomSheet}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              toggleBottomSheet();
            }
          }}
          onTouchStart={(e) => {
            touchStartYRef.current = e.touches[0]?.clientY ?? null;
          }}
          onTouchEnd={(e) => {
            if (touchStartYRef.current === null) return;
            const endY = e.changedTouches[0]?.clientY ?? touchStartYRef.current;
            const deltaY = endY - touchStartYRef.current;
            if (deltaY < -25) {
              setIsSheetExpanded(true);
            } else if (deltaY > 25) {
              setIsSheetExpanded(false);
              onCloseAlternatives?.();
            }
            touchStartYRef.current = null;
          }}
          className="w-full pt-2.5 pb-2 flex items-center justify-center cursor-pointer shrink-0"
        >
          <div className="w-11 h-1 rounded-full bg-neutral-600" />
        </div>

        <div className="px-4 pb-4 pt-0.5 space-y-3">
          {/* 5 Ikon Mod Pengangkutan */}
          <div
            role="tablist"
            aria-label="Pilihan Kenderaan dan Pengangkutan"
            className="grid grid-cols-5 gap-2.5 pb-2.5 border-b border-white/10"
          >
            {TRANSPORT_MODE_ITEMS.map((item) => {
              const isSelected = activeModeKey === item.mode;
              const modeSpec = START_NAV_TRANSPORT_PROFILES[item.mode];
              return (
                <button
                  key={item.mode}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-label={`${item.label} (${modeSpec.speedLimitLabel})`}
                  title={item.label}
                  onClick={() => onSelectVehicleType?.(item.mode)}
                  className={`h-12 rounded-2xl flex items-center justify-center transition-all cursor-pointer active:scale-95 ${
                    isSelected
                      ? 'border-2 border-[#38bdf8] bg-[#d6f0ff] text-[#0066cc] shadow-[0_0_16px_rgba(56,189,248,0.28)]'
                      : 'border border-transparent bg-[#22252b] hover:bg-[#2c3038] text-white'
                  }`}
                >
                  <TransportModeSvgIcon
                    mode={item.mode}
                    className="w-6 h-5 fill-current"
                  />
                </button>
              );
            })}
          </div>

          {/* Ringkasan Tempoh + Butang Togol "Ikut Tol" (Default) / "Bebas Tol" + Jarak */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-[28px] sm:text-[30px] font-bold tracking-tight text-white tabular-nums leading-none">
                  {formatDuration(route.duration)}
                </span>

                {/* Butang Ikut Tol (Default) <-> Bebas Tol (Elak Lebuhraya Kod E) */}
                <button
                  type="button"
                  onClick={() => {
                    if (isTollExemptMode) {
                      setShowTollCostPopup(true);
                    } else {
                      onToggleAvoidTolls();
                    }
                  }}
                  aria-pressed={avoidTolls || route.isTollFree || displayedTollRm < 2.0}
                  title={
                    route.isTollFree || displayedTollRm < 2.0
                      ? 'Laluan Bebas Tol aktif · Tekan untuk tukar keutamaan Ikut Tol / Bebas Tol'
                      : 'Laluan Ikut Tol aktif · Tekan untuk tukar keutamaan Bebas Tol / Ikut Tol'
                  }
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold leading-none shrink-0 cursor-pointer transition-all active:scale-95 border ${
                    isTollExemptMode || route.isTollFree || displayedTollRm < 2.0
                      ? 'bg-[#2c3444] hover:bg-[#374155] text-slate-100 border-white/10'
                      : 'bg-[#1a324d] hover:bg-[#224264] text-[#67c7ff] border-[#1fa2ff]/40'
                  }`}
                >
                  {isTollExemptMode || route.isTollFree || displayedTollRm < 2.0
                    ? 'Bebas Tol'
                    : 'Ikut Tol'}
                </button>

                {!isTollExemptMode && !route.isTollFree && displayedTollRm >= 2.0 && (
                  <button
                    type="button"
                    onClick={() => setShowTollCostPopup(true)}
                    className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/30 text-amber-300 text-[11px] font-bold tabular-nums shrink-0 cursor-pointer"
                  >
                    RM {displayedTollRm.toFixed(2)}
                  </button>
                )}
              </div>

              <span className="text-lg font-semibold text-white tabular-nums shrink-0">
                {formatDistance(route.distance)}
              </span>
            </div>

            <p className="text-sm font-normal text-neutral-300 truncate">
              Melalui {route.summaryName}
            </p>

            <div className="flex items-center gap-1.5 text-sm font-normal text-neutral-400 tabular-nums">
              <Clock size={14} className="text-neutral-400 shrink-0" />
              <span>ETA {eta}</span>
              <span className="mx-0.5">·</span>
              <span
                className={
                  congestedSegments > 0
                    ? 'text-neutral-300 font-medium'
                    : 'text-emerald-400 font-medium'
                }
              >
                {congestedSegments > 0 ? 'Zon Sesak' : trafficSummaryText}
              </span>
            </div>
          </div>

          {/* Senarai Menegak Pilihan "Jalan lain" (Pamerkan jalan Bebas Tol [maks 2] & Ikut Tol [maks 2] apabila bottom sheet "Mula Sekarang" dibuka) */}
          {isSheetExpanded && (
            <div
              className={`space-y-2.5 overflow-y-auto overscroll-contain pr-0.5 transition-all ${
                isAutoLandscape ? 'max-h-[34dvh]' : 'max-h-[40dvh]'
              }`}
            >
              {routesList.slice(0, 4).map((altRoute, idx) => {
              const isSelected = idx === selectedRouteIndex;
              const altEta = calculateEtaString(altRoute.duration);
              const altTollRm = altRoute.estimatedTollRm ?? 0;
              const altIsTollFree =
                isTollExemptMode ||
                altRoute.isTollFree === true ||
                altTollRm < 2.0;

              return (
                <button
                  key={altRoute.id || `alt-route-${idx}`}
                  type="button"
                  onClick={() => onSelectRoute(idx)}
                  className={`w-full text-left px-4 py-3.5 rounded-2xl transition-all flex items-center justify-between gap-3 cursor-pointer ${
                    isSelected
                      ? 'bg-[#0a2135] border-2 border-[#1fa2ff] shadow-[0_0_20px_rgba(31,162,255,0.16)]'
                      : 'bg-[#080a0d] hover:bg-[#10141c] border border-[#242832]'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-lg font-bold tabular-nums text-white leading-none">
                        {formatDuration(altRoute.duration)}
                      </span>
                      <span
                        className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg leading-none ${
                          altIsTollFree
                            ? 'bg-[#2b3344] text-slate-200'
                            : 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                        }`}
                      >
                        {altIsTollFree
                          ? 'Bebas Tol'
                          : `Ikut Tol · RM ${altTollRm.toFixed(2)}`}
                      </span>
                      {idx === 0 && (
                        <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-md bg-[#1fa2ff]/20 text-[#67c7ff] border border-[#1fa2ff]/35 leading-none">
                          Terpantas
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-normal text-neutral-200 truncate">
                      Melalui {altRoute.summaryName}
                    </p>
                    <p className="text-xs font-normal text-neutral-400 tabular-nums">
                      {formatDistance(altRoute.distance)} · ETA {altEta}
                    </p>
                  </div>

                  <div className="shrink-0 flex items-center justify-center pl-1">
                    {isSelected ? (
                      <span className="w-9 h-9 rounded-full bg-[#1fa2ff] text-[#041320] flex items-center justify-center shadow-sm">
                        <Check size={19} strokeWidth={2.8} />
                      </span>
                    ) : (
                      <span className="text-sm font-semibold text-[#1fa2ff] px-1">
                        Pilih
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
            </div>
          )}

          {/* Baris Butang Bawah: Putih "← Kembali" + Biru "Mula Sekarang" */}
          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => {
                if (isReviewMode && onFinishReview) {
                  onFinishReview();
                } else if (onBack) {
                  onBack();
                } else {
                  onCloseAlternatives?.();
                }
              }}
              className="derap-invert-white-to-black flex-1 min-h-[50px] px-4 rounded-full bg-white hover:bg-neutral-100 text-neutral-900 font-bold text-[15px] flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer shadow-md"
            >
              <ArrowLeft size={18} className="shrink-0" />
              <span>Kembali</span>
            </button>

            {isReviewMode ? (
              <button
                type="button"
                onClick={() => onFinishReview?.()}
                className="flex-[1.15] min-h-[50px] px-4 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-[15px] flex items-center justify-center gap-2 shadow-md active:scale-[0.98] transition-all cursor-pointer"
              >
                <Check size={18} className="stroke-[2.8]" />
                <span>Tamat Semakan</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handlePressStartNavigation}
                disabled={startCountdownMs !== null}
                className="flex-[1.15] min-h-[50px] px-4 rounded-full bg-[#10a5f5] hover:bg-[#0ea5e9] disabled:bg-sky-600 text-white font-bold text-[15px] flex items-center justify-center gap-2 shadow-[0_6px_22px_rgba(16,165,245,0.42)] active:scale-[0.98] transition-all cursor-pointer"
              >
                <Navigation size={16} className="fill-current shrink-0" />
                <span className="truncate">
                  {startCountdownMs !== null
                    ? `Mula (${Math.max(1, Math.ceil(startCountdownMs / 1000))}s)...`
                    : 'Mula Sekarang'}
                </span>
              </button>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
