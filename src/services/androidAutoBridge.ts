import { GpsPosition, Place, RouteData, RouteStep } from '../types/navigation';

/**
 * Payload standard untuk disegerakkan ke Android Auto (`androidx.car.app:app:1.4.0` & `app-projected:1.4.0`)
 * melalui JavascriptInterface (`window.DerapAndroidAutoHost`) atau CustomEvent.
 */
export interface AndroidAutoNavigationTelemetry {
  isNavigating: boolean;
  hasArrived: boolean;
  destinationName: string;
  destinationLat: number | null;
  destinationLon: number | null;
  waypointName: string | null;
  currentRoadName: string;
  instructionText: string;
  maneuverType: string;
  maneuverModifier: string;
  distanceToNextTurnMeters: number;
  remainingDistanceMeters: number;
  remainingDurationSeconds: number;
  speedKmh: number;
  gpsLat: number | null;
  gpsLon: number | null;
  gpsHeading: number | null;
  carAppLibraryVersion: '1.4.0';
  timestamp: number;
}

export interface DerapAndroidAutoHostBridge {
  onNavigationStateChanged?: (jsonPayload: string) => void;
  onNavigationStarted?: (jsonPayload: string) => void;
  onNavigationEnded?: () => void;
  onUpdateSurfaceLocation?: (lat: number, lon: number, bearing: number, speedKmh: number) => void;
}

declare global {
  interface Window {
    DerapAndroidAutoHost?: DerapAndroidAutoHostBridge;
    DerapAndroidAutoClient?: {
      version: string;
      dependencies: string[];
      carService: {
        name: '.MyNavigationCarService';
        exported: true;
        label: 'Navigasi Saya';
        action: 'androidx.car.app.CarAppService';
        category: 'androidx.car.app.category.NAVIGATION';
        metaDataName: 'com.google.android.gms.car.application';
        metaDataResource: '@xml/automotive_app_desc';
      };
      getLatestTelemetry: () => AndroidAutoNavigationTelemetry | null;
      triggerStartNavigationFromCar: () => void;
      triggerStopNavigationFromCar: () => void;
      triggerSelectDestinationFromCar: (name: string, lat: number, lon: number) => void;
    };
  }
}

let latestTelemetrySnapshot: AndroidAutoNavigationTelemetry | null = null;

/**
 * Peta jenis belokan OSRM/Derap kepada konstanta `androidx.car.app.navigation.model.Maneuver`
 */
export function mapToAndroidXCarManeuver(step?: RouteStep | null): {
  type: string;
  modifier: string;
  carAppManeuverType: string;
} {
  if (!step) {
    return {
      type: 'straight',
      modifier: 'straight',
      carAppManeuverType: 'TYPE_STRAIGHT',
    };
  }

  const t = (step.maneuverType || 'straight').toLowerCase();

  if (t === 'arrive') {
    return { type: t, modifier: t, carAppManeuverType: 'TYPE_DESTINATION' };
  }
  if (t === 'depart') {
    return { type: t, modifier: t, carAppManeuverType: 'TYPE_DEPART' };
  }
  if (t === 'roundabout') {
    return {
      type: t,
      modifier: t,
      carAppManeuverType: 'TYPE_ROUNDABOUT_ENTER_AND_EXIT_CW',
    };
  }
  if (t === 'uturn') {
    return {
      type: t,
      modifier: t,
      carAppManeuverType: 'TYPE_U_TURN_RIGHT',
    };
  }
  if (t === 'exit') {
    return {
      type: t,
      modifier: t,
      carAppManeuverType: 'TYPE_OFF_RAMP_NORMAL_LEFT',
    };
  }
  if (t === 'fork-left') {
    return { type: t, modifier: 'left', carAppManeuverType: 'TYPE_FORK_LEFT' };
  }
  if (t === 'fork-right') {
    return { type: t, modifier: 'right', carAppManeuverType: 'TYPE_FORK_RIGHT' };
  }
  if (t === 'merge') {
    return { type: t, modifier: 'merge', carAppManeuverType: 'TYPE_MERGE_SIDE_UNSPECIFIED' };
  }
  if (t === 'turn-sharp-left') {
    return { type: t, modifier: 'sharp left', carAppManeuverType: 'TYPE_TURN_SHARP_LEFT' };
  }
  if (t === 'turn-slight-left') {
    return { type: t, modifier: 'slight left', carAppManeuverType: 'TYPE_TURN_SLIGHT_LEFT' };
  }
  if (t === 'turn-left') {
    return { type: t, modifier: 'left', carAppManeuverType: 'TYPE_TURN_NORMAL_LEFT' };
  }
  if (t === 'turn-sharp-right') {
    return { type: t, modifier: 'sharp right', carAppManeuverType: 'TYPE_TURN_SHARP_RIGHT' };
  }
  if (t === 'turn-slight-right') {
    return { type: t, modifier: 'slight right', carAppManeuverType: 'TYPE_TURN_SLIGHT_RIGHT' };
  }
  if (t === 'turn-right') {
    return { type: t, modifier: 'right', carAppManeuverType: 'TYPE_TURN_NORMAL_RIGHT' };
  }

  return { type: t, modifier: 'straight', carAppManeuverType: 'TYPE_STRAIGHT' };
}

/**
 * Hantar kemas kini telemetri Turn-by-Turn ke hos Android Auto (`androidx.car.app:app-projected:1.4.0`)
 */
export function publishAndroidAutoTelemetry(params: {
  enabled: boolean;
  navigating: boolean;
  hasArrived: boolean;
  route: RouteData | null;
  stepIndex: number;
  distanceToNextTurn: number | null;
  destination: Place | null;
  waypoint: Place | null;
  gps: GpsPosition | null;
}): void {
  if (typeof window === 'undefined' || !params.enabled) return;

  const {
    navigating,
    hasArrived,
    route,
    stepIndex,
    distanceToNextTurn,
    destination,
    waypoint,
    gps,
  } = params;

  const activeStep = route?.steps?.[stepIndex] || route?.steps?.[0] || null;
  const maneuverInfo = mapToAndroidXCarManeuver(activeStep);

  const remainingSteps = route ? route.steps.slice(stepIndex) : [];
  const remainingDist =
    remainingSteps.length > 0
      ? remainingSteps.reduce(
          (acc, s, idx) =>
            acc + (idx === 0 && distanceToNextTurn !== null ? distanceToNextTurn : s.distance),
          0
        )
      : route?.distance ?? 0;

  const totalDist = Math.max(1, route?.distance ?? 1);
  const remainingDur = route
    ? Math.round(route.duration * Math.min(1, Math.max(0, remainingDist / totalDist)))
    : 0;

  const payload: AndroidAutoNavigationTelemetry = {
    isNavigating: navigating,
    hasArrived,
    destinationName:
      destination?.shortName ||
      destination?.name ||
      waypoint?.shortName ||
      waypoint?.name ||
      '',
    destinationLat: destination?.lat ?? waypoint?.lat ?? null,
    destinationLon: destination?.lon ?? waypoint?.lon ?? null,
    waypointName: waypoint ? waypoint.shortName || waypoint.name : null,
    currentRoadName: activeStep?.roadName || route?.summaryName || 'Jalan Semasa',
    instructionText: activeStep?.instruction || 'Teruskan perjalanan',
    maneuverType: maneuverInfo.carAppManeuverType,
    maneuverModifier: maneuverInfo.modifier,
    distanceToNextTurnMeters: Math.max(
      0,
      Math.round(distanceToNextTurn ?? activeStep?.distance ?? 0)
    ),
    remainingDistanceMeters: Math.max(0, Math.round(remainingDist)),
    remainingDurationSeconds: Math.max(0, remainingDur),
    speedKmh: Math.max(0, Math.round(gps?.speedKmh ?? 0)),
    gpsLat: gps?.lat ?? null,
    gpsLon: gps?.lon ?? null,
    gpsHeading: gps?.heading ?? null,
    carAppLibraryVersion: '1.4.0',
    timestamp: Date.now(),
  };

  latestTelemetrySnapshot = payload;

  try {
    const host = window.DerapAndroidAutoHost;
    if (host) {
      const serialized = JSON.stringify(payload);
      host.onNavigationStateChanged?.(serialized);
      if (
        gps &&
        typeof host.onUpdateSurfaceLocation === 'function'
      ) {
        host.onUpdateSurfaceLocation(
          gps.lat,
          gps.lon,
          gps.heading ?? 0,
          gps.speedKmh ?? 0
        );
      }
    }
  } catch {
    // Abaikan jika WebView bridge belum bersedia
  }
}

/**
 * Daftarkan pengendali arahan dua hala antara skrin kereta Android Auto (`androidx.car.app:app-projected:1.4.0`)
 * dan aplikasi web Derap.
 */
export function registerAndroidAutoClientBridge(handlers: {
  onStartNavigation: () => void;
  onStopNavigation: () => void;
  onSelectDestination: (place: Place) => void;
}): () => void {
  if (typeof window === 'undefined') return () => {};

  window.DerapAndroidAutoClient = {
    version: '1.4.0',
    dependencies: [
      'androidx.car.app:app:1.4.0',
      'androidx.car.app:app-projected:1.4.0',
    ],
    carService: {
      name: '.MyNavigationCarService',
      exported: true,
      label: 'Navigasi Saya',
      action: 'androidx.car.app.CarAppService',
      category: 'androidx.car.app.category.NAVIGATION',
      metaDataName: 'com.google.android.gms.car.application',
      metaDataResource: '@xml/automotive_app_desc',
    },
    getLatestTelemetry: () => latestTelemetrySnapshot,
    triggerStartNavigationFromCar: () => {
      handlers.onStartNavigation();
    },
    triggerStopNavigationFromCar: () => {
      handlers.onStopNavigation();
    },
    triggerSelectDestinationFromCar: (name: string, lat: number, lon: number) => {
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      handlers.onSelectDestination({
        id: `car-projected-${Date.now()}`,
        name: name || 'Destinasi Android Auto',
        shortName: name || 'Destinasi Android Auto',
        subtitle: `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
        lat,
        lon,
      });
    },
  };

  return () => {
    delete window.DerapAndroidAutoClient;
  };
}
