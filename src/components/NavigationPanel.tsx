import { useEffect, useRef, useState } from 'react';
import {
  Ban,
  BatteryLow,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  GitFork,
  ListOrdered,
  LogOut,
  Map as MapIcon,
  MapPin,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  Search,
  Share2,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  DerapSettings,
  GpsPosition,
  NavMapViewMode,
  Place,
  RouteData,
  RouteWeatherWarning,
  TrafficRouteSuggestion,
} from '../types/navigation';
import {
  calculateEtaString,
  formatDistance,
  formatDuration,
} from '../services/routing';
import { playBannerDingBell } from '../utils/voiceGuidance';
import { ManeuverIcon } from './ManeuverIcon';
import { Speedometer } from './Speedometer';
import { VoiceSoundModal } from './VoiceSoundModal';

interface NavigationPanelProps {
  route: RouteData;
  alternativeRoutes?: RouteData[];
  selectedRouteIndex?: number;
  onSelectAlternativeRoute?: (index: number) => void;
  destinationName?: string;
  onOpenAddStop?: () => void;
  stepIndex: number;
  distanceToNextTurn: number | null;
  onChangeStep: (nextIndex: number) => void;
  onStopNavigation: () => void;
  onStopNavigationToMenu?: () => void;
  onLocateMe: () => void;
  onManualRecalculate: () => void;
  isOffRoute: boolean;
  isRecalculatingRoute: boolean;
  offRouteDistanceMeters: number | null;
  offRouteReasonLabel?: string;
  rerouteIntervalSeconds?: 2 | 3 | 4;
  gps: GpsPosition | null;
  voiceEnabled: boolean;
  onToggleVoice: () => void;
  onSpeakCurrentStep?: () => void;
  isSpeakingVoice?: boolean;
  isSimulating: boolean;
  onToggleSimulation: () => void;
  isNightMode: boolean;
  onToggleNightMode: () => void;
  isAlwaysOnActive: boolean;
  navMapViewMode: NavMapViewMode;
  onChangeNavMapViewMode: (mode: NavMapViewMode) => void;
  arrivalCountdown?: number | null;
  showArrivalStopPopup?: boolean;
  osmandTrafficOverlay?: boolean;
  trafficSuggestion?: TrafficRouteSuggestion | null;
  onAcceptTrafficSuggestion?: () => void;
  onIgnoreTrafficSuggestion?: () => void;
  onRefreshOsmandTrafficNow?: () => void;
  onAddStopDuringNavigation?: (place: Place) => void;
  activeWaypoint?: Place | null;
  settings?: DerapSettings;
  onUpdateSettings?: (partial: Partial<DerapSettings>) => void;
  batterySaverActive?: boolean;
  routeWeatherWarnings?: RouteWeatherWarning[];
  onFocusWeatherWarning?: (lat: number, lon: number) => void;
  onDismissWeatherWarnings?: () => void;
  onMinimizeToMiniWindow?: () => void;
  avoidTolls?: boolean;
  onToggleAvoidTolls?: () => void;
  onOpenMapPicker?: () => void;
  isAutoLandscape?: boolean;
}

export function NavigationPanel({
  route,
  alternativeRoutes = [],
  selectedRouteIndex = 0,
  onSelectAlternativeRoute,
  destinationName,
  onOpenAddStop,
  stepIndex,
  distanceToNextTurn,
  onChangeStep,
  onStopNavigation,
  onStopNavigationToMenu,
  onManualRecalculate,
  isOffRoute,
  isRecalculatingRoute,
  gps,
  voiceEnabled,
  onToggleVoice,
  onSpeakCurrentStep,
  isSimulating,
  onToggleSimulation,
  navMapViewMode,
  onChangeNavMapViewMode,
  arrivalCountdown = null,
  showArrivalStopPopup = false,
  osmandTrafficOverlay = true,
  trafficSuggestion = null,
  onAcceptTrafficSuggestion,
  onIgnoreTrafficSuggestion,
  activeWaypoint = null,
  settings,
  onUpdateSettings,
  batterySaverActive = false,
  onMinimizeToMiniWindow,
  avoidTolls = false,
  onToggleAvoidTolls,
  onOpenMapPicker,
  isAutoLandscape = false,
}: NavigationPanelProps) {
  const [currentTimeMs, setCurrentTimeMs] = useState<number>(() => Date.now());
  const [isBottomSheetOpen, setIsBottomSheetOpen] = useState(false);
  const [isVoiceMenuOpen, setIsVoiceMenuOpen] = useState(false);
  const [showTurnByTurnSection, setShowTurnByTurnSection] = useState(false);
  const [showAlternativeRoutesSection, setShowAlternativeRoutesSection] =
    useState(false);
  const [shareEtaNotice, setShareEtaNotice] = useState<string | null>(null);
  const [showSpeedometerMapPopup, setShowSpeedometerMapPopup] = useState(false);

  const closeBottomSheet = () => {
    setShowTurnByTurnSection(false);
    setShowAlternativeRoutesSection(false);
    setIsBottomSheetOpen(false);
  };

  useEffect(() => {
    if (!isBottomSheetOpen) {
      setShowTurnByTurnSection(false);
      setShowAlternativeRoutesSection(false);
    }
  }, [isBottomSheetOpen]);

  const touchStartYRef = useRef<number | null>(null);

  const hasRungTrafficBellRef = useRef(false);
  const [trafficCountdownMs, setTrafficCountdownMs] = useState<number>(5000);
  const onIgnoreTrafficRef = useRef(onIgnoreTrafficSuggestion);

  useEffect(() => {
    onIgnoreTrafficRef.current = onIgnoreTrafficSuggestion;
  }, [onIgnoreTrafficSuggestion]);

  const isTrafficBannerVisible = Boolean(
    trafficSuggestion && !showArrivalStopPopup
  );

  // Bunyikan loceng (ding..) sekali sahaja apabila banner OsmAnd Trafik muncul
  useEffect(() => {
    if (isTrafficBannerVisible) {
      if (!hasRungTrafficBellRef.current) {
        hasRungTrafficBellRef.current = true;
        playBannerDingBell();
      }
    } else {
      hasRungTrafficBellRef.current = false;
    }
  }, [isTrafficBannerVisible]);

  // Kiraan masa 5 saat pusingan jam (clockwise countdown) untuk butang bulatan "Setuju".
  useEffect(() => {
    if (!isTrafficBannerVisible) {
      setTrafficCountdownMs(5000);
      return;
    }

    const DURATION_MS = 5000;
    const startMs = Date.now();
    setTrafficCountdownMs(DURATION_MS);

    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      const elapsed = Date.now() - startMs;
      const remaining = Math.max(0, DURATION_MS - elapsed);
      setTrafficCountdownMs(remaining);

      if (remaining <= 0) {
        window.clearInterval(timer);
        onIgnoreTrafficRef.current?.();
      }
    }, 200);

    return () => window.clearInterval(timer);
  }, [isTrafficBannerVisible, trafficSuggestion]);

  // Countdown 3 saat mengikut arah jam (clockwise) untuk ikon kecil re-routing di atas speedometer
  const isRerouteIconActive =
    (isOffRoute || isRecalculatingRoute) && arrivalCountdown === null;
  const [rerouteElapsedMs, setRerouteElapsedMs] = useState<number>(0);

  useEffect(() => {
    if (!isRerouteIconActive) {
      setRerouteElapsedMs(0);
      return;
    }

    const DURATION_MS = 3000;
    const startMs = Date.now();
    setRerouteElapsedMs(0);

    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      const elapsed = (Date.now() - startMs) % DURATION_MS;
      setRerouteElapsedMs(elapsed);
    }, 200);

    return () => window.clearInterval(timer);
  }, [isRerouteIconActive]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      setCurrentTimeMs(Date.now());
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const currentStep = route.steps[stepIndex] || route.steps[0];
  const nextStep = route.steps[stepIndex + 1] || null;

  // Kira baki jarak dan baki tempoh OSRM berdasarkan langkah semasa hingga akhir
  const remainingSteps = route.steps.slice(stepIndex);
  const remainingDistance =
    remainingSteps.length > 0
      ? remainingSteps.reduce((acc, s, idx) => {
          if (idx === 0 && distanceToNextTurn !== null) {
            return acc + Math.min(s.distance, distanceToNextTurn);
          }
          return acc + s.distance;
        }, 0)
      : route.distance;

  const baseRemainingDuration =
    remainingSteps.length > 0
      ? remainingSteps.reduce((acc, s) => acc + s.duration, 0)
      : route.duration;

  const progressRatio =
    route.distance > 0
      ? Math.min(1, Math.max(0, remainingDistance / route.distance))
      : 1;
  const remainingTrafficDelay = osmandTrafficOverlay
    ? Math.round((route.trafficDelaySeconds || 0) * progressRatio)
    : 0;
  const remainingDuration = baseRemainingDuration + remainingTrafficDelay;

  const arrivalDate = new Date(
    currentTimeMs + Math.max(0, remainingDuration) * 1000
  );
  const etaTimeFormatted = arrivalDate.toLocaleTimeString('ms-MY', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const displayedStepDistance =
    distanceToNextTurn !== null
      ? formatDistance(distanceToNextTurn)
      : formatDistance(currentStep?.distance || 0);

  const currentSpeedKmh =
    gps?.speedKmh !== null && gps?.speedKmh !== undefined
      ? Math.round(gps.speedKmh)
      : isSimulating
      ? 68
      : 0;

  const currentRoadRef = currentStep?.roadRef || 'FT1';
  const currentRoadName = currentStep?.roadName || 'Jalan Utama';
  const speedLimitKmh = currentRoadRef.toUpperCase().startsWith('E') ? 110 : 90;

  return (
    <>
      {/* BAHAGIAN ATAS: KAD ARAHAN TURN-BY-TURN GELAP MODEN + PANDUAN LORONG BERNOMBOR (KEKAL MOD MALAM) */}
      <header
        aria-label="Arahan Belokan Turn-by-Turn"
        className={
          isAutoLandscape
            ? 'fixed top-3 left-3 w-[calc(33.333vw-18px)] min-w-[290px] max-w-[370px] z-40 select-none space-y-2'
            : 'fixed top-3 left-3 right-3 md:left-1/2 md:-translate-x-1/2 md:w-[540px] z-30 select-none space-y-2'
        }
      >
        {/* Banner Ketibaan Destinasi */}
        {arrivalCountdown !== null && arrivalCountdown > 0 && (
          <div className="rounded-2xl bg-[#00a6fb] text-white px-4 py-2.5 shadow-xl border border-sky-300 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-[#00a6fb] shrink-0">
                <Check size={16} strokeWidth={3} />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-extrabold leading-tight truncate">
                  Anda telah sampai di destinasi!
                </p>
                <p className="text-[11px] font-semibold text-sky-100 truncate">
                  Tamat navigasi automatik dalam {arrivalCountdown} saat...
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-slate-950/80 text-white text-xs font-extrabold tabular-nums shrink-0">
              {arrivalCountdown}s
            </span>
          </div>
        )}

        {/* Kad Utama Turn-by-Turn Gelap Navy */}
        <div className="rounded-[26px] bg-[#0f1722]/96 backdrop-blur-md text-white shadow-[0_14px_38px_rgba(0,0,0,0.48)] border border-white/10 overflow-hidden">
          {/* BAHAGIAN ATAS KAD: PANDUAN LORONG WAZE / WME LANETOOLS (SENSITIF SIMPANG, SUSUR MASUK/KELUAR, MERGE & BULATAN) */}
          {(() => {
            if (!currentStep || currentStep.maneuverType === 'arrive') {
              return null;
            }

            // Peraturan WME LaneTools: MAX_LEN_HEUR = 50m (median pendek) + sensitiviti awal lebuhraya/bandar
            const WME_MAX_LEN_HEUR_M = 50;
            const effectiveDistMeters =
              distanceToNextTurn !== null
                ? distanceToNextTurn
                : currentStep.distance || 0;

            const isCurrentStraightLike =
              currentStep.maneuverType === 'straight' ||
              currentStep.maneuverType === 'depart';

            const nextJunction = nextStep?.junctionType || 'straight';
            const isNextPriorityManeuver = Boolean(
              nextStep &&
                nextStep.maneuverType !== 'arrive' &&
                nextStep.maneuverType !== 'straight' &&
                nextStep.maneuverType !== 'depart'
            );
            const isNextHighwayCritical =
              nextJunction === 'off_ramp' ||
              nextJunction === 'on_ramp' ||
              nextJunction === 'merge' ||
              nextJunction === 'fork' ||
              nextJunction === 'roundabout' ||
              nextStep?.maneuverType === 'exit' ||
              nextStep?.maneuverType === 'merge' ||
              nextStep?.maneuverType === 'roundabout';

            const shouldLookaheadNext = Boolean(
              nextStep &&
                isNextPriorityManeuver &&
                isCurrentStraightLike &&
                (effectiveDistMeters <= WME_MAX_LEN_HEUR_M ||
                  (isNextHighwayCritical && effectiveDistMeters <= 1200) ||
                  (!isNextHighwayCritical && effectiveDistMeters <= 500))
            );

            const targetStep =
              shouldLookaheadNext && nextStep ? nextStep : currentStep;
            const mType = targetStep.maneuverType || 'straight';
            const jType =
              targetStep.junctionType ||
              (mType === 'roundabout'
                ? 'roundabout'
                : mType === 'exit'
                ? 'off_ramp'
                : mType === 'merge'
                ? 'merge'
                : mType === 'fork-left' || mType === 'fork-right'
                ? 'fork'
                : mType === 'uturn'
                ? 'uturn'
                : mType === 'straight' || mType === 'depart'
                ? 'straight'
                : 'junction');
            const mod = (targetStep.maneuverModifier || '').toLowerCase();
            const isHighwayRoad =
              targetStep.highwayClass === 'motorway' ||
              targetStep.highwayClass === 'trunk' ||
              (targetStep.roadRef || '').toUpperCase().startsWith('E');

            type LaneArrowKind =
              | 'straight'
              | 'left'
              | 'sharp-left'
              | 'slight-left'
              | 'right'
              | 'sharp-right'
              | 'slight-right'
              | 'uturn'
              | 'merge-left'
              | 'merge-right'
              | 'roundabout-left'
              | 'roundabout-straight'
              | 'roundabout-right';

            interface LaneSpec {
              arrow: LaneArrowKind;
              active: boolean;
              secondaryArrow?: LaneArrowKind;
              secondaryActive?: boolean;
            }

            const exitMatch = targetStep.instruction?.match(
              /susur keluar ke-(\d+)|exit\s*(\d+)/i
            );
            const parsedExitFromText = exitMatch
              ? Number(exitMatch[1] || exitMatch[2])
              : undefined;
            const roundaboutExitNumber =
              targetStep.exitNumber || parsedExitFromText || 2;

            // Label kapsul panduan lorong di bawah anak panah (gaya "MASUK LORONG · KANAN")
            let tioBadge = 'KEKAL LORONG · TERUS';
            if (jType === 'roundabout' || mType === 'roundabout') {
              tioBadge = `BULATAN · EXIT ${roundaboutExitNumber}`;
            } else if (jType === 'off_ramp' || mType === 'exit') {
              tioBadge = mod.includes('right')
                ? 'SUSUR KELUAR · KANAN'
                : 'SUSUR KELUAR · KIRI';
            } else if (jType === 'on_ramp') {
              tioBadge = mod.includes('right')
                ? 'SUSUR MASUK · KANAN'
                : 'SUSUR MASUK · KIRI';
            } else if (jType === 'merge' || mType === 'merge') {
              tioBadge = mod.includes('left')
                ? 'GABUNG LORONG · KIRI'
                : 'GABUNG LORONG · KANAN';
            } else if (mType === 'fork-left') {
              tioBadge = 'MASUK LORONG · KIRI';
            } else if (mType === 'fork-right') {
              tioBadge = 'MASUK LORONG · KANAN';
            } else if (jType === 'uturn' || mType === 'uturn') {
              tioBadge = 'PUSINGAN U · KANAN';
            } else if (
              mType === 'turn-left' ||
              mType === 'turn-sharp-left' ||
              mType === 'turn-slight-left'
            ) {
              tioBadge = 'MASUK LORONG · KIRI';
            } else if (
              mType === 'turn-right' ||
              mType === 'turn-sharp-right' ||
              mType === 'turn-slight-right'
            ) {
              tioBadge = 'MASUK LORONG · KANAN';
            }

            const mapIndicationToArrow = (ind: string): LaneArrowKind => {
              const s = ind.toLowerCase();
              if (s.includes('sharp left')) return 'sharp-left';
              if (s.includes('slight left')) return 'slight-left';
              if (s.includes('left')) return 'left';
              if (s.includes('sharp right')) return 'sharp-right';
              if (s.includes('slight right')) return 'slight-right';
              if (s.includes('right')) return 'right';
              if (s.includes('uturn')) return 'uturn';
              return 'straight';
            };

            const isArrowMatchingManeuver = (arrow: LaneArrowKind): boolean => {
              if (
                mType === 'turn-left' ||
                mType === 'turn-sharp-left' ||
                mType === 'turn-slight-left' ||
                mType === 'fork-left'
              ) {
                return (
                  arrow === 'left' ||
                  arrow === 'sharp-left' ||
                  arrow === 'slight-left'
                );
              }
              if (
                mType === 'turn-right' ||
                mType === 'turn-sharp-right' ||
                mType === 'turn-slight-right' ||
                mType === 'fork-right'
              ) {
                return (
                  arrow === 'right' ||
                  arrow === 'sharp-right' ||
                  arrow === 'slight-right'
                );
              }
              if (mType === 'uturn') return arrow === 'uturn';
              if (jType === 'off_ramp' || mType === 'exit') {
                return mod.includes('right')
                  ? arrow === 'right' || arrow === 'slight-right'
                  : arrow === 'left' || arrow === 'slight-left';
              }
              return arrow === 'straight';
            };

            let lanes: LaneSpec[] = [];

            // KEUTAMAAN 1: Data lorong sebenar OSRM (OSM turn:lanes)
            if (
              Array.isArray(targetStep.lanes) &&
              targetStep.lanes.length >= 2 &&
              jType !== 'roundabout' &&
              jType !== 'on_ramp' &&
              jType !== 'merge'
            ) {
              lanes = targetStep.lanes.slice(0, 6).map((ln) => {
                const rawInds =
                  ln.indications && ln.indications.length > 0
                    ? ln.indications
                    : ['straight'];
                const arrows = Array.from(
                  new Set(rawInds.map(mapIndicationToArrow))
                );
                const primary =
                  arrows.find((a) => ln.valid && isArrowMatchingManeuver(a)) ||
                  arrows[0] ||
                  'straight';
                const secondary = arrows.find((a) => a !== primary);
                return {
                  arrow: primary,
                  active: Boolean(ln.valid),
                  secondaryArrow: secondary,
                  secondaryActive: false,
                };
              });
            }

            // KEUTAMAAN 2: Peraturan WME LaneTools & ClickSaver (Malaysia Pemanduan Sebelah Kiri / LHD)
            if (lanes.length === 0) {
              if (jType === 'roundabout' || mType === 'roundabout') {
                // Bulatan Malaysia (arah jam, isLeftHand = true):
                // Exit 1 -> Lorong 1 (Kiri), Exit 2 -> Lorong 1 & 2 (Lurus), Exit 3+ -> Lorong Kanan
                if (roundaboutExitNumber <= 1) {
                  lanes = [
                    { arrow: 'roundabout-left', active: true },
                    { arrow: 'roundabout-straight', active: false },
                    { arrow: 'roundabout-right', active: false },
                  ];
                } else if (roundaboutExitNumber === 2) {
                  lanes = [
                    {
                      arrow: 'roundabout-straight',
                      active: true,
                      secondaryArrow: 'roundabout-left',
                    },
                    { arrow: 'roundabout-straight', active: true },
                    { arrow: 'roundabout-right', active: false },
                  ];
                } else {
                  lanes = [
                    { arrow: 'roundabout-left', active: false },
                    { arrow: 'roundabout-straight', active: false },
                    { arrow: 'roundabout-right', active: true },
                  ];
                }
              } else if (jType === 'off_ramp' || mType === 'exit') {
                // Susur Keluar Lebuhraya (Malaysia LHD: lazimnya di lorong kiri melainkan modifier kanan)
                if (mod.includes('right')) {
                  lanes = [
                    { arrow: 'straight', active: false },
                    { arrow: 'straight', active: false },
                    {
                      arrow: 'slight-right',
                      active: true,
                      secondaryArrow: 'straight',
                    },
                    { arrow: 'slight-right', active: true },
                  ];
                } else {
                  lanes = [
                    { arrow: 'slight-left', active: true },
                    {
                      arrow: 'slight-left',
                      active: isHighwayRoad,
                      secondaryArrow: 'straight',
                    },
                    { arrow: 'straight', active: false },
                    { arrow: 'straight', active: false },
                  ];
                }
              } else if (jType === 'on_ramp') {
                // Susur Masuk (Slip Road): Malaysia LHD masuk dari kiri ke aliran utama sebelah kanan
                if (mod.includes('right')) {
                  lanes = [
                    { arrow: 'straight', active: false },
                    { arrow: 'straight', active: false },
                    { arrow: 'merge-left', active: true },
                  ];
                } else {
                  lanes = [
                    { arrow: 'merge-right', active: true },
                    { arrow: 'straight', active: false },
                    { arrow: 'straight', active: false },
                  ];
                }
              } else if (jType === 'merge' || mType === 'merge') {
                // Gabung Lorong (Merge Road): tunjuk anak panah gabung mengikut arah
                if (mod.includes('left')) {
                  lanes = [
                    { arrow: 'straight', active: false },
                    { arrow: 'straight', active: false },
                    { arrow: 'merge-left', active: true },
                  ];
                } else {
                  lanes = [
                    { arrow: 'merge-right', active: true },
                    { arrow: 'straight', active: false },
                    { arrow: 'straight', active: false },
                  ];
                }
              } else if (mType === 'fork-left') {
                lanes = [
                  { arrow: 'slight-left', active: true },
                  {
                    arrow: 'slight-left',
                    active: true,
                    secondaryArrow: 'straight',
                  },
                  { arrow: 'slight-right', active: false },
                  { arrow: 'slight-right', active: false },
                ];
              } else if (mType === 'fork-right') {
                lanes = [
                  { arrow: 'slight-left', active: false },
                  { arrow: 'slight-left', active: false },
                  {
                    arrow: 'slight-right',
                    active: true,
                    secondaryArrow: 'straight',
                  },
                  { arrow: 'slight-right', active: true },
                ];
              } else if (mType === 'turn-sharp-left') {
                lanes = [
                  { arrow: 'sharp-left', active: true },
                  { arrow: 'straight', active: false },
                  { arrow: 'straight', active: false },
                  { arrow: 'right', active: false },
                ];
              } else if (mType === 'turn-left') {
                lanes = [
                  { arrow: 'left', active: true },
                  {
                    arrow: 'straight',
                    active: false,
                    secondaryArrow: 'left',
                  },
                  { arrow: 'straight', active: false },
                  { arrow: 'right', active: false },
                ];
              } else if (mType === 'turn-slight-left') {
                lanes = [
                  { arrow: 'slight-left', active: true },
                  {
                    arrow: 'slight-left',
                    active: false,
                    secondaryArrow: 'straight',
                  },
                  { arrow: 'straight', active: false },
                  { arrow: 'right', active: false },
                ];
              } else if (mType === 'turn-sharp-right') {
                lanes = [
                  { arrow: 'left', active: false },
                  { arrow: 'straight', active: false },
                  { arrow: 'straight', active: false },
                  { arrow: 'sharp-right', active: true },
                ];
              } else if (mType === 'turn-right') {
                lanes = [
                  { arrow: 'left', active: false },
                  { arrow: 'straight', active: false },
                  {
                    arrow: 'straight',
                    active: false,
                    secondaryArrow: 'right',
                  },
                  { arrow: 'right', active: true },
                ];
              } else if (mType === 'turn-slight-right') {
                lanes = [
                  { arrow: 'slight-left', active: false },
                  { arrow: 'straight', active: false },
                  {
                    arrow: 'slight-right',
                    active: false,
                    secondaryArrow: 'straight',
                  },
                  { arrow: 'slight-right', active: true },
                ];
              } else if (jType === 'uturn' || mType === 'uturn') {
                // Malaysia LHD: Pusingan U di lorong paling kanan
                lanes = [
                  { arrow: 'straight', active: false },
                  { arrow: 'straight', active: false },
                  { arrow: 'right', active: false },
                  { arrow: 'uturn', active: true },
                ];
              } else {
                lanes = isHighwayRoad
                  ? [
                      { arrow: 'straight', active: true },
                      { arrow: 'straight', active: true },
                      { arrow: 'straight', active: true },
                    ]
                  : [
                      { arrow: 'slight-left', active: false },
                      { arrow: 'straight', active: true },
                      { arrow: 'straight', active: true },
                      { arrow: 'right', active: false },
                    ];
              }
            }

            const renderArrowGlyph = (
              arrow: LaneArrowKind,
              color: string,
              opacity = 1
            ) => (
              <g opacity={opacity}>
                {arrow === 'straight' && (
                  <>
                    <path
                      d="M18 34 L18 11"
                      fill="none"
                      stroke={color}
                      strokeWidth="3.6"
                      strokeLinecap="round"
                    />
                    <polygon points="18,3 12,13 24,13" fill={color} />
                  </>
                )}

                {arrow === 'left' && (
                  <>
                    <path
                      d="M21 34 L21 20 Q21 14 15 14 L9 14"
                      fill="none"
                      stroke={color}
                      strokeWidth="3.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <polygon points="3,14 12,8 12,20" fill={color} />
                  </>
                )}

                {arrow === 'sharp-left' && (
                  <>
                    <path
                      d="M23 34 L23 15 Q23 11 19 14 L9 23"
                      fill="none"
                      stroke={color}
                      strokeWidth="3.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <polygon points="4,27 8,17 15,25" fill={color} />
                  </>
                )}

                {arrow === 'slight-left' && (
                  <>
                    <path
                      d="M21 34 L21 22 L10 10"
                      fill="none"
                      stroke={color}
                      strokeWidth="3.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <polygon points="5,5 8,15 16,8" fill={color} />
                  </>
                )}

                {arrow === 'right' && (
                  <>
                    <path
                      d="M15 34 L15 20 Q15 14 21 14 L27 14"
                      fill="none"
                      stroke={color}
                      strokeWidth="3.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <polygon points="33,14 24,8 24,20" fill={color} />
                  </>
                )}

                {arrow === 'sharp-right' && (
                  <>
                    <path
                      d="M13 34 L13 15 Q13 11 17 14 L27 23"
                      fill="none"
                      stroke={color}
                      strokeWidth="3.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <polygon points="32,27 28,17 21,25" fill={color} />
                  </>
                )}

                {arrow === 'slight-right' && (
                  <>
                    <path
                      d="M15 34 L15 22 L26 10"
                      fill="none"
                      stroke={color}
                      strokeWidth="3.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <polygon points="31,5 20,8 28,15" fill={color} />
                  </>
                )}

                {arrow === 'merge-right' && (
                  <>
                    <path
                      d="M9 34 C9 23 19 20 21 12 L21 10"
                      fill="none"
                      stroke={color}
                      strokeWidth="3.6"
                      strokeLinecap="round"
                    />
                    <path
                      d="M24 34 L24 14"
                      fill="none"
                      stroke={color}
                      strokeWidth="2.2"
                      strokeDasharray="3 3"
                      strokeLinecap="round"
                      opacity="0.55"
                    />
                    <polygon points="21,3 15,12 27,12" fill={color} />
                  </>
                )}

                {arrow === 'merge-left' && (
                  <>
                    <path
                      d="M27 34 C27 23 17 20 15 12 L15 10"
                      fill="none"
                      stroke={color}
                      strokeWidth="3.6"
                      strokeLinecap="round"
                    />
                    <path
                      d="M12 34 L12 14"
                      fill="none"
                      stroke={color}
                      strokeWidth="2.2"
                      strokeDasharray="3 3"
                      strokeLinecap="round"
                      opacity="0.55"
                    />
                    <polygon points="15,3 9,12 21,12" fill={color} />
                  </>
                )}

                {arrow === 'uturn' && (
                  <>
                    <path
                      d="M12 34 L12 14 C12 7 24 7 24 14 L24 24"
                      fill="none"
                      stroke={color}
                      strokeWidth="3.5"
                      strokeLinecap="round"
                    />
                    <polygon points="24,31 18,22 30,22" fill={color} />
                  </>
                )}

                {arrow === 'roundabout-left' && (
                  <>
                    <path
                      d="M18 34 L18 25"
                      fill="none"
                      stroke={color}
                      strokeWidth="3.4"
                      strokeLinecap="round"
                    />
                    <circle
                      cx="18"
                      cy="19"
                      r="5.5"
                      fill="none"
                      stroke={color}
                      strokeWidth="3"
                    />
                    <path
                      d="M12.5 19 L6 14"
                      fill="none"
                      stroke={color}
                      strokeWidth="3.4"
                      strokeLinecap="round"
                    />
                    <polygon points="3,11 11,11 6,18" fill={color} />
                  </>
                )}

                {arrow === 'roundabout-straight' && (
                  <>
                    <path
                      d="M18 34 L18 25"
                      fill="none"
                      stroke={color}
                      strokeWidth="3.4"
                      strokeLinecap="round"
                    />
                    <circle
                      cx="18"
                      cy="19"
                      r="5.5"
                      fill="none"
                      stroke={color}
                      strokeWidth="3"
                    />
                    <path
                      d="M18 13.5 L18 8"
                      fill="none"
                      stroke={color}
                      strokeWidth="3.4"
                      strokeLinecap="round"
                    />
                    <polygon points="18,2 13,10 23,10" fill={color} />
                  </>
                )}

                {arrow === 'roundabout-right' && (
                  <>
                    <path
                      d="M18 34 L18 25"
                      fill="none"
                      stroke={color}
                      strokeWidth="3.4"
                      strokeLinecap="round"
                    />
                    <circle
                      cx="18"
                      cy="19"
                      r="5.5"
                      fill="none"
                      stroke={color}
                      strokeWidth="3"
                    />
                    <path
                      d="M23.5 19 L30 14"
                      fill="none"
                      stroke={color}
                      strokeWidth="3.4"
                      strokeLinecap="round"
                    />
                    <polygon points="33,11 25,11 30,18" fill={color} />
                  </>
                )}
              </g>
            );

            const renderLaneArrowSvg = (spec: LaneSpec, idx: number) => {
              const isAct = spec.active;
              const mainColor = isAct ? '#3ec5ff' : '#636a75';
              const secondaryColor = '#4a515c';

              return (
                <div
                  key={idx}
                  className="flex-1 flex items-center justify-center relative"
                >
                  <div
                    className="flex items-center justify-center py-0.5 transition-all"
                    style={
                      isAct
                        ? {
                            filter:
                              'drop-shadow(0 0 11px rgba(62, 197, 255, 0.72))',
                          }
                        : undefined
                    }
                  >
                    <svg
                      viewBox="0 0 36 38"
                      className="w-9 h-10 sm:w-10 sm:h-11"
                    >
                      {spec.secondaryArrow &&
                        renderArrowGlyph(
                          spec.secondaryArrow,
                          secondaryColor,
                          0.75
                        )}
                      {renderArrowGlyph(spec.arrow, mainColor, 1)}
                    </svg>
                  </div>

                  {/* Garisan pembahagi lorong menegak kelabu lembut di antara anak panah */}
                  {idx < lanes.length - 1 && (
                    <span
                      aria-hidden="true"
                      className="absolute right-0 top-1/2 -translate-y-1/2 h-9 w-[2px] rounded-full bg-[#3f4650]"
                    />
                  )}
                </div>
              );
            };

            return (
              <div
                aria-label="Panduan Lorong Jalan Raya"
                className="bg-[#070a0f] px-4 pt-4 pb-3.5 flex flex-col items-center gap-3"
              >
                {/* Barisan Anak Panah Lorong Besar dengan Garisan Menegak */}
                <div className="w-full flex items-center justify-between">
                  {lanes.map((spec, idx) => renderLaneArrowSvg(spec, idx))}
                </div>

                {/* Kapsul Tengah "MASUK LORONG · KANAN" */}
                <div className="inline-flex items-center justify-center px-5 py-1.5 rounded-full bg-[#191f26] border border-white/25 text-white text-[11px] sm:text-xs font-bold uppercase tracking-[0.09em] shadow-inner max-w-full">
                  <span className="truncate">{tioBadge}</span>
                </div>
              </div>
            );
          })()}

          {/* BAHAGIAN BAWAH KAD: IKON MANUVER + JARAK + LENCANA NOMBOR JALAN BIRU + NAMA JALAN + BUTANG SUARA */}
          <div className="bg-[#0d141d] px-4 py-3.5 border-t border-white/10 flex items-center gap-3.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSpeakCurrentStep?.();
              }}
              title="Sebut semula arahan suara Turn-by-Turn semasa"
              aria-label="Sebut semula arahan belokan"
              className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-[#242c37] hover:bg-[#2e3846] text-white flex items-center justify-center shrink-0 active:scale-95 transition-all cursor-pointer"
            >
              <ManeuverIcon
                type={currentStep?.maneuverType || 'straight'}
                size={29}
                className="text-white stroke-[2.7]"
              />
            </button>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="text-[26px] sm:text-[32px] font-bold tabular-nums tracking-tight text-white leading-none">
                  {displayedStepDistance}
                </span>
                <span
                  aria-label={`Nombor Jalan ${currentRoadRef}`}
                  className="derap-road-number-badge inline-flex items-center justify-center px-3 py-0.5 rounded-full bg-[#0ea5f5] text-white font-bold text-[14px] sm:text-[16px] tracking-wide leading-tight shrink-0"
                >
                  {currentRoadRef}
                </span>
              </div>
              <h2 className="text-base sm:text-lg font-semibold text-[#38bdf8] truncate mt-1 leading-tight">
                {currentRoadName}
              </h2>
              {activeWaypoint && (
                <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-[#7dd3fc] truncate max-w-full">
                  <MapPin size={12} className="shrink-0" />
                  <span className="truncate">
                    Hentian: {activeWaypoint.shortName || activeWaypoint.name}
                  </span>
                </p>
              )}
            </div>

            {onOpenMapPicker && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenMapPicker();
                }}
                title="Pilih Peta"
                aria-label="Pilih Peta"
                className="w-12 h-12 rounded-full bg-[#2a3038] hover:bg-[#353d47] text-[#38bdf8] border border-white/10 flex items-center justify-center shrink-0 active:scale-95 transition-all cursor-pointer"
              >
                <MapIcon size={21} strokeWidth={2.2} />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* BAHAGIAN BAWAH: BAR ETA GELAP NAVY (TERTUTUP) → BOTTOM SHEET GELAP NAVY PENUH (TERBUKA SEPERTI GAMBAR RUJUKAN) */}
      <footer
        aria-label="Kokpit Navigasi Semasa Bottom Sheet"
        className={
          isBottomSheetOpen
            ? isAutoLandscape
              ? 'derap-theme-surface fixed bottom-0 left-0 w-1/3 min-w-[300px] z-40 bg-[#101722] text-white border-t border-r border-white/10 shadow-[10px_-8px_36px_rgba(0,0,0,0.58)] rounded-tr-[28px] max-h-[82dvh] transition-all'
              : 'derap-theme-surface fixed bottom-0 left-0 right-0 md:left-1/2 md:-translate-x-1/2 md:w-[520px] z-40 bg-[#101722] text-white border-t border-white/10 shadow-[0_-14px_42px_rgba(0,0,0,0.62)] rounded-t-[28px] max-h-[88dvh] transition-all'
            : isAutoLandscape
            ? 'derap-theme-surface fixed bottom-3 left-3 w-[calc(33.333vw-18px)] min-w-[290px] max-w-[370px] z-40 bg-[#101722]/96 backdrop-blur-md text-white border border-white/10 shadow-[0_14px_38px_rgba(0,0,0,0.48)] rounded-[26px] transition-all'
            : 'derap-theme-surface fixed bottom-0 left-0 right-0 md:left-1/2 md:-translate-x-1/2 md:w-[520px] z-40 bg-[#101722]/96 backdrop-blur-md text-white border-t border-white/10 shadow-[0_-12px_36px_rgba(0,0,0,0.45)] rounded-t-[28px] transition-all'
        }
      >
        <div className="relative max-w-3xl mx-auto">
          {/* SPEEDOMETER + HAD 90 + IKON TRAFIK/RE-ROUTING TERAPUNG */}
          {!isBottomSheetOpen && (
            <div
              className={
                isAutoLandscape
                  ? 'absolute bottom-1 left-[calc(100%+12px)] z-40 flex items-end gap-2.5'
                  : 'absolute bottom-[calc(100%+12px)] left-3.5 z-40 flex items-end gap-2.5'
              }
            >
              <div className="flex flex-col items-start">
                {/* IKON BULAT BENTUK HIGHWAY WARNA OREN (DI ATAS IKON BULAT RE-ROUTING) — COUNTDOWN CLOCKWISE TEKAN UNTUK ACCEPT */}
                {trafficSuggestion &&
                  !showArrivalStopPopup &&
                  (() => {
                    const DURATION_MS = 5000;
                    const progressClockwise = Math.min(
                      1,
                      Math.max(0, (DURATION_MS - trafficCountdownMs) / DURATION_MS)
                    );
                    const remainingSeconds = Math.max(
                      1,
                      Math.ceil(trafficCountdownMs / 1000)
                    );
                    const radius = 19;
                    const circumference = 2 * Math.PI * radius;
                    const strokeDashoffset =
                      circumference * (1 - progressClockwise);

                    return (
                      <button
                        type="button"
                        onClick={onAcceptTrafficSuggestion}
                        title={`Jalan sesak, ubah haluan (Jimat ${trafficSuggestion.savedMinutes} min) — Tekan untuk terima dalam ${remainingSeconds}s`}
                        aria-label={`Jalan sesak ubah haluan, tekan untuk terima dalam ${remainingSeconds} saat`}
                        className="mb-2 relative w-12 h-12 rounded-full bg-orange-500 hover:bg-orange-600 text-white shadow-[0_4px_20px_rgba(249,115,22,0.75)] flex flex-col items-center justify-center cursor-pointer active:scale-95 transition-all"
                      >
                        <svg
                          className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
                          viewBox="0 0 44 44"
                        >
                          <circle
                            cx="22"
                            cy="22"
                            r={radius}
                            fill="none"
                            stroke="rgba(255,255,255,0.28)"
                            strokeWidth="3.5"
                          />
                          <circle
                            cx="22"
                            cy="22"
                            r={radius}
                            fill="none"
                            stroke="#ffffff"
                            strokeWidth="3.5"
                            strokeLinecap="round"
                            strokeDasharray={circumference}
                            strokeDashoffset={strokeDashoffset}
                          />
                        </svg>

                        <svg
                          viewBox="0 0 24 24"
                          className="w-4 h-4 text-white shrink-0"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M4 20L8.5 4" />
                          <path d="M20 20L15.5 4" />
                          <path d="M12 4v3" />
                          <path d="M12 10.5v3" />
                          <path d="M12 17v3" />
                          <path d="M3 9.5h18" />
                        </svg>

                        <span className="text-[10px] font-black font-mono tabular-nums text-white leading-none mt-0.5">
                          {remainingSeconds}s
                        </span>
                      </button>
                    );
                  })()}

                {isRerouteIconActive &&
                  (() => {
                    const DURATION_MS = 3000;
                    const progressClockwise = Math.min(
                      1,
                      Math.max(0, rerouteElapsedMs / DURATION_MS)
                    );
                    const remainingSecs = Math.max(
                      1,
                      Math.ceil((DURATION_MS - rerouteElapsedMs) / 1000)
                    );
                    const radius = 19;
                    const circumference = 2 * Math.PI * radius;
                    const strokeDashoffset =
                      circumference * (1 - progressClockwise);

                    return (
                      <button
                        type="button"
                        onClick={onManualRecalculate}
                        title="Re-routing automatik (Countdown 3 saat mengikut arah jam)"
                        aria-label={`Re-routing dalam ${remainingSecs} saat`}
                        className="mb-2 relative w-12 h-12 rounded-full bg-slate-950/95 text-amber-300 shadow-2xl flex flex-col items-center justify-center cursor-pointer active:scale-95 transition-transform"
                      >
                        <svg
                          className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
                          viewBox="0 0 44 44"
                        >
                          <circle
                            cx="22"
                            cy="22"
                            r={radius}
                            fill="none"
                            stroke="rgba(255,255,255,0.18)"
                            strokeWidth="3.5"
                          />
                          <circle
                            cx="22"
                            cy="22"
                            r={radius}
                            fill="none"
                            stroke="#f59e0b"
                            strokeWidth="3.5"
                            strokeLinecap="round"
                            strokeDasharray={circumference}
                            strokeDashoffset={strokeDashoffset}
                          />
                        </svg>

                        <RefreshCw
                          size={15}
                          className={`text-amber-300 ${
                            batterySaverActive ? '' : 'animate-spin'
                          }`}
                        />
                        <span className="text-[10px] font-black font-mono tabular-nums text-white leading-none mt-0.5">
                          {remainingSecs}s
                        </span>
                      </button>
                    );
                  })()}

                {showSpeedometerMapPopup && (
                  <div
                    role="dialog"
                    aria-label="Pilihan Paparan Peta Navigasi"
                    className="absolute bottom-full left-0 mb-2.5 w-72 rounded-2xl bg-white border-2 border-slate-300 shadow-2xl p-2 z-50 space-y-1 text-slate-950"
                  >
                    <div className="px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 border-b border-slate-200">
                      Paparan Peta Semasa Memandu
                    </div>

                    {[
                      {
                        mode: 'perspective-2d' as NavMapViewMode,
                        label: 'Perspective View 2D Head-Towards',
                        badge: '2D',
                      },
                      {
                        mode: 'perspective-3d' as NavMapViewMode,
                        label: 'Perspective View 3D Head-Towards',
                        badge: '3D',
                      },
                      {
                        mode: 'normal-2d' as NavMapViewMode,
                        label: '2D Head-Towards',
                        badge: 'Normal',
                      },
                    ].map((opt) => {
                      const isSelected = navMapViewMode === opt.mode;
                      return (
                        <button
                          key={opt.mode}
                          type="button"
                          onClick={() => {
                            onChangeNavMapViewMode(opt.mode);
                            setShowSpeedometerMapPopup(false);
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left text-xs font-bold transition-colors ${
                            isSelected
                              ? 'bg-emerald-600 text-white shadow-sm'
                              : 'text-slate-900 hover:bg-slate-100'
                          }`}
                        >
                          <span className="leading-snug">
                            {opt.label}{' '}
                            <span
                              className={
                                isSelected
                                  ? 'text-amber-200 font-extrabold'
                                  : 'text-emerald-700 font-extrabold'
                              }
                            >
                              ({opt.badge})
                            </span>
                          </span>
                          {isSelected && (
                            <Check size={15} className="shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                <Speedometer
                  speedKmh={currentSpeedKmh}
                  speedLimitKmh={speedLimitKmh}
                  onClick={() => setShowSpeedometerMapPopup((prev) => !prev)}
                  ariaExpanded={showSpeedometerMapPopup}
                  compact={isAutoLandscape}
                />
              </div>
            </div>
          )}

          {/* DRAG HANDLE BAR */}
          <div
            role="button"
            tabIndex={0}
            aria-expanded={isBottomSheetOpen}
            aria-label="Tarik atau tekan untuk buka/tutup Bottom Sheet Navigasi"
            onClick={() => setIsBottomSheetOpen((prev) => !prev)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setIsBottomSheetOpen((prev) => !prev);
              }
            }}
            onTouchStart={(e) => {
              touchStartYRef.current = e.touches[0]?.clientY ?? null;
            }}
            onTouchEnd={(e) => {
              if (touchStartYRef.current === null) return;
              const endY =
                e.changedTouches[0]?.clientY ?? touchStartYRef.current;
              const deltaY = endY - touchStartYRef.current;
              if (deltaY < -25) {
                setIsBottomSheetOpen(true);
              } else if (deltaY > 25) {
                setIsBottomSheetOpen(false);
              }
              touchStartYRef.current = null;
            }}
            className="w-full pt-2.5 pb-1.5 shrink-0 flex flex-col items-center justify-center cursor-pointer select-none rounded-t-[28px]"
          >
            <div className="w-11 h-1 rounded-full bg-slate-600" />
          </div>

          {/* KONTENA SKROL PENUH */}
          <div
            onTouchMove={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            className={
              isBottomSheetOpen
                ? `${
                    isAutoLandscape ? 'max-h-[72dvh]' : 'max-h-[82dvh]'
                  } overflow-y-auto overscroll-y-contain touch-pan-y [-webkit-overflow-scrolling:touch] pb-5`
                : ''
            }
          >
            {/* BAR UTAMA ETA GELAP NAVY */}
            <div className="relative px-4 pb-3 pt-0.5 flex items-center justify-between gap-3">
              {showArrivalStopPopup && !isBottomSheetOpen && (
                <div
                  role="dialog"
                  aria-label="Hentikan Navigasi Selepas Tiba di Destinasi"
                  className="derap-theme-preserve absolute bottom-full left-1/2 -translate-x-1/2 mb-3 w-64 rounded-2xl bg-white border-2 border-[#00a6fb] shadow-2xl p-3 z-50 space-y-2 text-slate-950"
                >
                  <div className="flex items-center gap-2">
                    <div className="flex h-6 w-6 items-center justify-center rounded-full bg-[#00a6fb] text-white shrink-0">
                      <Check size={14} strokeWidth={3} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-slate-950 leading-tight">
                        Tiba di Destinasi (10s)
                      </p>
                      <p className="text-xs font-semibold text-slate-600 leading-tight">
                        Tekan untuk hentikan navigasi &amp; kembali
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (onStopNavigationToMenu) {
                        onStopNavigationToMenu();
                      } else {
                        onStopNavigation();
                      }
                    }}
                    className="w-full py-2 px-3 rounded-full bg-red-600 hover:bg-red-500 text-white text-sm font-extrabold flex items-center justify-center gap-1.5 shadow-md active:scale-95 transition-all cursor-pointer"
                  >
                    <Square size={13} className="fill-current" />
                    <span>Hentikan Navigasi</span>
                  </button>
                </div>
              )}

              {/* Kiri: Spacer seimbang supaya ETA sentiasa betul-betul di tengah (tiada butang Tamat apabila panel tertutup) */}
              <div className="w-11 shrink-0" aria-hidden="true" />

              {/* Tengah: Masa ETA Besar + Baki Tempoh & Jarak */}
              <button
                type="button"
                onClick={() => setIsBottomSheetOpen((prev) => !prev)}
                title="Tekan untuk buka/tutup panel navigasi"
                aria-expanded={isBottomSheetOpen}
                className="flex-1 min-w-0 flex flex-col items-center justify-center py-0.5 rounded-2xl transition-all active:scale-[0.99] cursor-pointer"
              >
                <strong className="text-[32px] sm:text-[36px] font-bold tabular-nums leading-none tracking-tight text-white">
                  {etaTimeFormatted}
                </strong>
                <span className="text-xs sm:text-sm font-medium tabular-nums mt-1 leading-none text-slate-300">
                  {formatDuration(remainingDuration)} ·{' '}
                  {formatDistance(remainingDistance)}
                </span>
              </button>

              {/* Kanan: Butang Bulat Buka Menu Bunyi & Suara */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsVoiceMenuOpen(true);
                }}
                title="Bunyi & Suara"
                aria-label="Buka Menu Bunyi & Suara"
                aria-expanded={isVoiceMenuOpen}
                className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 active:scale-95 transition-all cursor-pointer border ${
                  voiceEnabled
                    ? 'bg-[#1a2536] hover:bg-[#243248] border-white/10 text-white'
                    : 'bg-[#1a2536] hover:bg-[#243248] border-amber-400/50 text-amber-300'
                }`}
              >
                {voiceEnabled ? <Volume2 size={20} /> : <VolumeX size={20} />}
              </button>
            </div>

            {/* KANDUNGAN BOTTOM SHEET GELAP NAVY (SUSUNAN TEPAT SEPERTI GAMBAR RUJUKAN) */}
            {isBottomSheetOpen &&
              (() => {
                const totalDist = Math.max(1, route.distance || 1);
                const progressPct = Math.min(
                  100,
                  Math.max(
                    8,
                    Math.round(
                      ((totalDist - Math.min(totalDist, remainingDistance)) /
                        totalDist) *
                        100
                    )
                  )
                );
                const destTitle =
                  destinationName ||
                  route.steps[route.steps.length - 1]?.roadName ||
                  'Destinasi Anda';
                const navRoutesList =
                  alternativeRoutes.length > 0 ? alternativeRoutes : [route];

                const handleShareEta = async () => {
                  const shareText = `Derap Navigasi · Ke ${destTitle} melalui ${route.summaryName}. ETA ${etaTimeFormatted} (${formatDuration(
                    remainingDuration
                  )} · ${formatDistance(remainingDistance)}).`;
                  try {
                    if (typeof navigator !== 'undefined' && navigator.share) {
                      await navigator.share({
                        title: 'Derap ETA',
                        text: shareText,
                      });
                      setShareEtaNotice('ETA dikongsi');
                    } else if (
                      typeof navigator !== 'undefined' &&
                      navigator.clipboard
                    ) {
                      await navigator.clipboard.writeText(shareText);
                      setShareEtaNotice('ETA disalin ke papan keratan');
                    } else {
                      setShareEtaNotice(`ETA: ${etaTimeFormatted}`);
                    }
                  } catch {
                    setShareEtaNotice('Kongsi ETA dibatalkan');
                  }
                  window.setTimeout(() => setShareEtaNotice(null), 2600);
                };

                return (
                  <div className="px-4 sm:px-5 pt-3.5 pb-2 border-t border-white/10 space-y-4 text-white">
                    {/* 1. Maklumat Destinasi + Melalui + Badge Tol + Bar Kemajuan */}
                    <div className="text-center space-y-2">
                      <p className="text-sm font-medium text-slate-300 truncate px-2">
                        Ke {destTitle}
                      </p>
                      <h3 className="text-lg sm:text-[19px] font-bold text-white truncate px-1 leading-snug">
                        Melalui {route.summaryName}
                      </h3>
                      <div className="flex items-center justify-center pt-0.5">
                        <span className="inline-flex items-center px-3.5 py-1 rounded-lg bg-[#1d283a] text-slate-200 text-xs font-bold tracking-wider uppercase">
                          {avoidTolls || route.isTollFree
                            ? 'BEBAS TOL'
                            : 'IKUT TOL'}
                        </span>
                      </div>
                      <div className="pt-1.5">
                        <div className="w-full h-2 rounded-full bg-[#1e2a3b] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#0ea5f5] transition-all duration-300"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* 2. Bar 3 Butang Utama: Laluan (Jalan Lain) | Kongsi ETA | Cari Hentian (Add Stop) */}
                    <div className="grid grid-cols-3 divide-x divide-white/10 border-y border-white/10 py-3.5">
                      {/* Laluan = Jalan Lain */}
                      <button
                        type="button"
                        onClick={() => {
                          setShowAlternativeRoutesSection((prev) => {
                            const next = !prev;
                            if (next) setShowTurnByTurnSection(false);
                            return next;
                          });
                        }}
                        className="flex flex-col items-center justify-center gap-2 px-2 cursor-pointer active:scale-95 transition-transform"
                      >
                        <span
                          className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                            showAlternativeRoutesSection
                              ? 'bg-[#0ea5f5] text-white shadow-[0_0_16px_rgba(14,165,245,0.4)]'
                              : 'bg-[#3d4756] hover:bg-[#4b5668] text-white'
                          }`}
                        >
                          <GitFork size={20} />
                        </span>
                        <span className="text-xs sm:text-[13px] font-medium text-slate-100">
                          Laluan
                        </span>
                      </button>

                      {/* Kongsi ETA */}
                      <button
                        type="button"
                        onClick={handleShareEta}
                        className="flex flex-col items-center justify-center gap-2 px-2 cursor-pointer active:scale-95 transition-transform"
                      >
                        <span className="w-12 h-12 rounded-full bg-[#3d4756] hover:bg-[#4b5668] text-white flex items-center justify-center transition-colors">
                          <Share2 size={20} />
                        </span>
                        <span className="text-xs sm:text-[13px] font-medium text-slate-100">
                          Kongsi ETA
                        </span>
                      </button>

                      {/* Cari Hentian = Add Stop */}
                      <button
                        type="button"
                        onClick={() => {
                          closeBottomSheet();
                          onOpenAddStop?.();
                        }}
                        className="flex flex-col items-center justify-center gap-2 px-2 cursor-pointer active:scale-95 transition-transform"
                      >
                        <span className="w-12 h-12 rounded-full bg-[#3d4756] hover:bg-[#4b5668] text-white flex items-center justify-center transition-colors">
                          <Search size={20} />
                        </span>
                        <span className="text-xs sm:text-[13px] font-medium text-slate-100">
                          Cari Hentian
                        </span>
                      </button>
                    </div>

                    {shareEtaNotice && (
                      <div className="px-3 py-2 rounded-xl bg-[#0ea5f5]/20 border border-[#0ea5f5]/40 text-center text-xs font-bold text-sky-200">
                        {shareEtaNotice}
                      </div>
                    )}

                    {/* Senarai Jalan Lain (apabila butang "Laluan" ditekan) */}
                    {showAlternativeRoutesSection && (
                      <div className="rounded-2xl bg-[#152031] border border-white/10 p-3 space-y-2 animate-in fade-in slide-in-from-top-2 duration-150">
                        <div className="flex items-center justify-between px-1">
                          <span className="text-xs font-extrabold uppercase tracking-wider text-[#38bdf8]">
                            Jalan Lain ({navRoutesList.length} Laluan)
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setShowAlternativeRoutesSection(false)
                            }
                            className="text-xs font-bold text-slate-400 hover:text-white cursor-pointer"
                          >
                            Tutup
                          </button>
                        </div>
                        <div className="space-y-2 max-h-[26dvh] overflow-y-auto">
                          {navRoutesList.map((altRoute, idx) => {
                            const isSelected = idx === selectedRouteIndex;
                            const altEta = calculateEtaString(
                              altRoute.duration
                            );
                            const altTollRm = altRoute.estimatedTollRm ?? 0;
                            const altIsFree =
                              avoidTolls ||
                              altRoute.isTollFree ||
                              altTollRm < 2.0;

                            return (
                              <button
                                key={altRoute.id || `nav-alt-${idx}`}
                                type="button"
                                onClick={() => {
                                  onSelectAlternativeRoute?.(idx);
                                  setShowAlternativeRoutesSection(false);
                                  closeBottomSheet();
                                }}
                                className={`w-full text-left px-3.5 py-3 rounded-2xl flex items-center justify-between gap-2.5 transition-all cursor-pointer ${
                                  isSelected
                                    ? 'bg-[#0a2135] border-2 border-[#1fa2ff]'
                                    : 'bg-[#0d1522] hover:bg-[#141f32] border border-white/10'
                                }`}
                              >
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div className="flex items-center gap-2">
                                    <span className="text-sm font-bold text-white tabular-nums">
                                      {formatDuration(altRoute.duration)}
                                    </span>
                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[#283346] text-slate-200">
                                      {altIsFree
                                        ? 'Bebas Tol'
                                        : `Ikut Tol · RM ${altTollRm.toFixed(2)}`}
                                    </span>
                                  </div>
                                  <p className="text-xs text-slate-300 truncate">
                                    Melalui {altRoute.summaryName}
                                  </p>
                                  <p className="text-[11px] text-slate-400 tabular-nums">
                                    {formatDistance(altRoute.distance)} · ETA{' '}
                                    {altEta}
                                  </p>
                                </div>
                                {isSelected ? (
                                  <span className="w-7 h-7 rounded-full bg-[#1fa2ff] text-[#041320] flex items-center justify-center shrink-0">
                                    <Check size={15} strokeWidth={3} />
                                  </span>
                                ) : (
                                  <span className="text-xs font-bold text-[#1fa2ff] shrink-0">
                                    Pilih
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* 3. Dua Kad Utama: Kiri "Laluan Tol" (Gelap) | Kanan "Langkah" (Putih Biru) */}
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => onToggleAvoidTolls?.()}
                        className="rounded-2xl bg-[#182232] hover:bg-[#1f2c40] border border-[#2b384d] p-3.5 text-left transition-all active:scale-[0.98] cursor-pointer space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-slate-400">
                            Laluan Tol
                          </span>
                          <Ban size={17} className="text-slate-300 shrink-0" />
                        </div>
                        <p className="text-base font-bold text-white leading-tight">
                          {avoidTolls ? 'Bebas Tol' : 'Ikut Tol'}
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowTurnByTurnSection((prev) => {
                            const next = !prev;
                            if (next) setShowAlternativeRoutesSection(false);
                            return next;
                          });
                        }}
                        className="derap-invert-white-to-black rounded-2xl bg-white hover:bg-sky-50 border-2 border-[#38bdf8] p-3.5 text-left transition-all active:scale-[0.98] cursor-pointer space-y-1.5 shadow-[0_4px_18px_rgba(56,189,248,0.2)]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs sm:text-sm font-semibold text-[#0ea5e9]">
                            Langkah
                          </span>
                          <ListOrdered
                            size={17}
                            className="text-[#0ea5e9] shrink-0"
                          />
                        </div>
                        <p className="text-base font-bold text-[#0ea5e9] tabular-nums leading-tight">
                          {stepIndex + 1} / {route.steps.length}
                        </p>
                      </button>
                    </div>

                    {/* 4. Baris Butang Bawah: Merah "Henti" + Biru Lebar "Teruskan" */}
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          closeBottomSheet();
                          onStopNavigation();
                        }}
                        className="w-[38%] min-h-[50px] px-4 rounded-full bg-[#f45252] hover:bg-[#ef4444] text-white font-bold text-base flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer shadow-[0_6px_20px_rgba(244,82,82,0.35)]"
                      >
                        <LogOut size={18} className="shrink-0" />
                        <span>Henti</span>
                      </button>

                      <button
                        type="button"
                        onClick={closeBottomSheet}
                        className="flex-1 min-h-[50px] px-4 rounded-full bg-[#0ea5f5] hover:bg-[#0284c7] text-white font-bold text-base flex items-center justify-center active:scale-[0.98] transition-all cursor-pointer shadow-[0_6px_24px_rgba(14,165,245,0.42)]"
                      >
                        <span>Teruskan</span>
                      </button>
                    </div>

                    {batterySaverActive && (
                      <div className="px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/35 text-amber-200 text-xs font-extrabold uppercase tracking-wider flex items-center justify-center gap-1.5">
                        <BatteryLow size={14} className="text-amber-300" />
                        <span>Battery Saver Aktif</span>
                      </div>
                    )}

                    {/* 5. Kad Boleh Kembang: Arahan Belokan (Turn-by-Turn · X langkah) */}
                    <div className="rounded-2xl bg-[#162030] border border-white/8 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setShowTurnByTurnSection((prev) => !prev)}
                        aria-expanded={showTurnByTurnSection}
                        className="w-full px-4 py-3.5 flex items-center justify-between gap-2 text-left hover:bg-white/5 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ListOrdered
                            size={18}
                            className="text-[#0ea5e9] shrink-0"
                          />
                          <span className="text-sm font-semibold text-white truncate">
                            Arahan Belokan (Turn-by-Turn · {route.steps.length}{' '}
                            langkah)
                          </span>
                        </div>
                        {showTurnByTurnSection ? (
                          <ChevronUp
                            size={18}
                            className="text-slate-300 shrink-0"
                          />
                        ) : (
                          <ChevronDown
                            size={18}
                            className="text-slate-300 shrink-0"
                          />
                        )}
                      </button>

                      {showTurnByTurnSection && (
                        <div className="border-t border-white/10">
                          <div className="px-3.5 py-2 flex items-center justify-between gap-2 bg-[#121b29] border-b border-white/8">
                            <span className="text-xs font-semibold text-slate-300 truncate">
                              {nextStep
                                ? `Selepas ini: ${nextStep.roadName || 'Simpang seterusnya'}`
                                : 'Menghampiri destinasi akhir'}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={stepIndex <= 0}
                                onClick={() => {
                                  onChangeStep(stepIndex - 1);
                                  closeBottomSheet();
                                }}
                                aria-label="Langkah sebelumnya"
                                className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#1d2a3d] text-white hover:bg-[#273852] disabled:opacity-30 cursor-pointer"
                              >
                                <ChevronLeft size={15} />
                              </button>
                              <button
                                type="button"
                                disabled={stepIndex >= route.steps.length - 1}
                                onClick={() => {
                                  onChangeStep(stepIndex + 1);
                                  closeBottomSheet();
                                }}
                                aria-label="Langkah seterusnya"
                                className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#1d2a3d] text-white hover:bg-[#273852] disabled:opacity-30 cursor-pointer"
                              >
                                <ChevronRight size={15} />
                              </button>
                            </div>
                          </div>

                          <div className="divide-y divide-white/8 px-2 py-1.5 max-h-[30dvh] overflow-y-auto">
                            {route.steps.map((step, idx) => {
                              const isCurrent = idx === stepIndex;
                              const isPast = idx < stepIndex;
                              return (
                                <button
                                  key={`${step.location[0]}-${step.location[1]}-${idx}`}
                                  type="button"
                                  onClick={() => {
                                    onChangeStep(idx);
                                    closeBottomSheet();
                                  }}
                                  className={`w-full text-left px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                                    isCurrent
                                      ? 'bg-[#0a253d] border border-[#1fa2ff] text-white'
                                      : isPast
                                      ? 'opacity-50 text-slate-400 hover:opacity-80'
                                      : 'text-slate-100 hover:bg-white/5'
                                  }`}
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <div
                                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                        isCurrent
                                          ? 'bg-[#0ea5f5] text-white'
                                          : 'bg-[#1e2c40] text-slate-200'
                                      }`}
                                    >
                                      <ManeuverIcon
                                        type={step.maneuverType}
                                        size={17}
                                      />
                                    </div>
                                    <div className="min-w-0">
                                      <p className="text-xs sm:text-sm font-bold text-white truncate">
                                        {idx + 1}. {step.roadName}
                                      </p>
                                      <p className="text-[11px] text-slate-400 truncate">
                                        {step.instruction}
                                      </p>
                                    </div>
                                  </div>

                                  <div className="text-right shrink-0 font-mono">
                                    <span className="text-xs font-bold text-white block">
                                      {isCurrent && distanceToNextTurn !== null
                                        ? formatDistance(distanceToNextTurn)
                                        : formatDistance(step.distance)}
                                    </span>
                                    <span className="text-[10px] text-slate-400">
                                      {formatDuration(step.duration)}
                                    </span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 6. Kad Bawah: Simulasi · Uji laluan turn-by-turn */}
                    <button
                      type="button"
                      onClick={() => {
                        onToggleSimulation();
                        closeBottomSheet();
                      }}
                      className={`w-full rounded-2xl border px-4 py-3.5 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isSimulating
                          ? 'bg-[#0a253d] border-[#1fa2ff] text-white'
                          : 'bg-[#162030] hover:bg-[#1c293d] border-white/8 text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 text-sm font-semibold">
                        {isSimulating ? (
                          <Pause size={17} className="text-[#38bdf8] shrink-0" />
                        ) : (
                          <Play size={17} className="text-white shrink-0" />
                        )}
                        <span>
                          {isSimulating ? 'Jeda Simulasi' : 'Simulasi'}
                        </span>
                      </span>
                      <span className="text-xs sm:text-sm font-normal text-slate-300">
                        Uji laluan turn-by-turn
                      </span>
                    </button>
                  </div>
                );
              })()}
          </div>
        </div>
      </footer>

      {settings && onUpdateSettings && (
        <VoiceSoundModal
          isOpen={isVoiceMenuOpen}
          onClose={() => setIsVoiceMenuOpen(false)}
          voiceEnabled={voiceEnabled}
          onToggleVoice={onToggleVoice}
          onTestVoice={() => {
            onSpeakCurrentStep?.();
          }}
          settings={settings}
          onUpdateSettings={onUpdateSettings}
        />
      )}
    </>
  );
}
