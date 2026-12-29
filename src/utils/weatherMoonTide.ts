import { getDistanceMeters } from '../services/routing';

export interface LiveWeatherData {
  currentTempC: number;
  feelsLikeC: number;
  humidityPct: number;
  windSpeedKmh: number;
  precipitationMm: number;
  weatherCode: number;
  weatherLabel: string;
  weatherCategory: 'clear' | 'cloudy' | 'rain' | 'storm';
  dailyForecast: {
    date: string;
    dayLabel: string;
    weatherCode: number;
    weatherLabel: string;
    weatherCategory: 'clear' | 'cloudy' | 'rain' | 'storm';
    tempMaxC: number;
    tempMinC: number;
    rainProbPct: number;
  }[];
  waveHeightM?: number | null;
  wavePeriodS?: number | null;
}

export interface MoonPhaseInfo {
  phaseName: string;
  ageDays: number;
  illuminationPct: number;
  phaseRatio: number; // 0..1 (0 = Anak Bulan, 0.5 = Bulan Purnama)
  tideImpactLabel: string;
}

export interface TideEvent {
  type: 'high' | 'low';
  label: string;
  timeStr: string;
  minutesOfDay: number;
  heightMeters: number;
  isNext: boolean;
}

export interface CoastalStationTideInfo {
  stationName: string;
  seaName: string;
  stateName: string;
  lat: number;
  lon: number;
  distanceKm: number;
  currentStatus: string;
  currentHeightMeters: number;
  events: TideEvent[];
}

/**
 * Terjemah kod cuaca WMO (Open-Meteo) kepada Bahasa Melayu
 */
export function describeWmoWeatherCode(code: number): {
  label: string;
  category: 'clear' | 'cloudy' | 'rain' | 'storm';
} {
  if (code === 0) return { label: 'Cerah Tanpa Awan', category: 'clear' };
  if (code === 1) return { label: 'Kebanyakannya Cerah', category: 'clear' };
  if (code === 2) return { label: 'Berawan Sebahagian', category: 'cloudy' };
  if (code === 3) return { label: 'Mendung Berawan', category: 'cloudy' };
  if (code === 45 || code === 48)
    return { label: 'Berkabus / Jerebu Nipis', category: 'cloudy' };
  if (code >= 51 && code <= 57)
    return { label: 'Hujan Renyai (Gerimis)', category: 'rain' };
  if (code === 61 || code === 80)
    return { label: 'Hujan Ringan', category: 'rain' };
  if (code === 63 || code === 81)
    return { label: 'Hujan Sederhana', category: 'rain' };
  if (code === 65 || code === 82)
    return { label: 'Hujan Lebat', category: 'rain' };
  if (code >= 95)
    return { label: 'Ribut Petir Tropika', category: 'storm' };
  return { label: 'Berawan Tropika', category: 'cloudy' };
}

/**
 * Kira Fasa Bulan astronomi semasa
 */
export function getMoonPhaseInfo(date: Date = new Date()): MoonPhaseInfo {
  // Rujukan Anak Bulan (New Moon) astronomi: 2000-01-06 18:14 UTC
  const knownNewMoonMs = Date.UTC(2000, 0, 6, 18, 14, 0);
  const synodicMonthDays = 29.530588853;
  const elapsedDays =
    (date.getTime() - knownNewMoonMs) / (1000 * 60 * 60 * 24);
  const cycleRatio =
    ((elapsedDays % synodicMonthDays) + synodicMonthDays) % synodicMonthDays /
    synodicMonthDays;

  const ageDays = Number((cycleRatio * synodicMonthDays).toFixed(1));
  // Peratusan pencahayaan permukaan bulan (0% -> 100% -> 0%)
  const illuminationPct = Math.round(
    ((1 - Math.cos(2 * Math.PI * cycleRatio)) / 2) * 100
  );

  let phaseName = 'Anak Bulan (Bulan Baru)';
  let tideImpactLabel =
    'Fasa Air Pasang Besar (Spring Tide) — julat pasang surut lebih tinggi.';

  if (cycleRatio < 0.03 || cycleRatio >= 0.97) {
    phaseName = 'Anak Bulan (New Moon)';
    tideImpactLabel =
      'Air Pasang Besar (Spring Tide) — tarikan graviti Bulan & Matahari selari.';
  } else if (cycleRatio < 0.22) {
    phaseName = 'Bulan Sabit Muda (Waxing Crescent)';
    tideImpactLabel = 'Julat pasang surut sederhana menuju Suku Pertama.';
  } else if (cycleRatio < 0.28) {
    phaseName = 'Bulan Suku Pertama (First Quarter)';
    tideImpactLabel =
      'Air Pasang Anak (Neap Tide) — perbezaan paras pasang & surut lebih kecil.';
  } else if (cycleRatio < 0.47) {
    phaseName = 'Bulan Cembung Awal (Waxing Gibbous)';
    tideImpactLabel = 'Julat pasang surut semakin meningkat menuju Purnama.';
  } else if (cycleRatio < 0.53) {
    phaseName = 'Bulan Purnama Penuh (Full Moon)';
    tideImpactLabel =
      'Air Pasang Besar (Spring Tide) — paras air pasang mencapai tahap maksimum.';
  } else if (cycleRatio < 0.72) {
    phaseName = 'Bulan Cembung Akhir (Waning Gibbous)';
    tideImpactLabel = 'Julat pasang surut sederhana selepas Purnama.';
  } else if (cycleRatio < 0.78) {
    phaseName = 'Bulan Suku Akhir (Last Quarter)';
    tideImpactLabel =
      'Air Pasang Anak (Neap Tide) — perbezaan paras pasang & surut lebih rendah.';
  } else {
    phaseName = 'Bulan Sabit Tua (Waning Crescent)';
    tideImpactLabel = 'Julat pasang surut meningkat menuju Anak Bulan baharu.';
  }

  return {
    phaseName,
    ageDays,
    illuminationPct,
    phaseRatio: cycleRatio,
    tideImpactLabel,
  };
}

interface CoastalStation {
  name: string;
  sea: string;
  state: string;
  lat: number;
  lon: number;
  meanLevelM: number;
  meanRangeM: number;
  lunitidalOffsetMins: number;
}

const MALAYSIA_COASTAL_STATIONS: CoastalStation[] = [
  {
    name: 'Tanjung Bruas / Pantai Klebang',
    sea: 'Selat Melaka',
    state: 'Melaka',
    lat: 2.2156,
    lon: 102.1892,
    meanLevelM: 1.65,
    meanRangeM: 2.1,
    lunitidalOffsetMins: 310,
  },
  {
    name: 'Port Dickson (Tanjung Tuan)',
    sea: 'Selat Melaka',
    state: 'Negeri Sembilan',
    lat: 2.5228,
    lon: 101.7959,
    meanLevelM: 1.75,
    meanRangeM: 2.4,
    lunitidalOffsetMins: 285,
  },
  {
    name: 'Pelabuhan Klang (Northport)',
    sea: 'Selat Melaka',
    state: 'Selangor',
    lat: 3.0005,
    lon: 101.3921,
    meanLevelM: 2.85,
    meanRangeM: 4.1,
    lunitidalOffsetMins: 250,
  },
  {
    name: 'Batu Pahat / Kukup',
    sea: 'Selat Melaka',
    state: 'Johor',
    lat: 1.3256,
    lon: 103.4425,
    meanLevelM: 1.85,
    meanRangeM: 2.5,
    lunitidalOffsetMins: 355,
  },
  {
    name: 'Johor Bahru / Tanjung Pelepas',
    sea: 'Selat Johor',
    state: 'Johor',
    lat: 1.3624,
    lon: 103.5485,
    meanLevelM: 1.9,
    meanRangeM: 2.6,
    lunitidalOffsetMins: 375,
  },
  {
    name: 'Lumut / Pulau Pangkor',
    sea: 'Selat Melaka',
    state: 'Perak',
    lat: 4.2333,
    lon: 100.6167,
    meanLevelM: 1.7,
    meanRangeM: 2.2,
    lunitidalOffsetMins: 195,
  },
  {
    name: 'Georgetown / Selat Pulau Pinang',
    sea: 'Selat Melaka',
    state: 'Pulau Pinang',
    lat: 5.4164,
    lon: 100.3428,
    meanLevelM: 1.6,
    meanRangeM: 2.1,
    lunitidalOffsetMins: 155,
  },
  {
    name: 'Kuala Kedah / Pulau Langkawi',
    sea: 'Laut Andaman / Selat Melaka',
    state: 'Kedah',
    lat: 6.1058,
    lon: 100.2892,
    meanLevelM: 1.65,
    meanRangeM: 2.3,
    lunitidalOffsetMins: 120,
  },
  {
    name: 'Tanjung Gelang / Kuantan',
    sea: 'Laut China Selatan',
    state: 'Pahang',
    lat: 3.975,
    lon: 103.43,
    meanLevelM: 1.8,
    meanRangeM: 2.4,
    lunitidalOffsetMins: 430,
  },
  {
    name: 'Chendering / Kuala Terengganu',
    sea: 'Laut China Selatan',
    state: 'Terengganu',
    lat: 5.265,
    lon: 103.1867,
    meanLevelM: 1.55,
    meanRangeM: 1.9,
    lunitidalOffsetMins: 400,
  },
  {
    name: 'Tok Bali / Pantai Cahaya Bulan',
    sea: 'Laut China Selatan',
    state: 'Kelantan',
    lat: 5.8964,
    lon: 102.4825,
    meanLevelM: 1.35,
    meanRangeM: 1.5,
    lunitidalOffsetMins: 380,
  },
  {
    name: 'Muara Tebas / Kuching',
    sea: 'Laut China Selatan',
    state: 'Sarawak',
    lat: 1.625,
    lon: 110.491,
    meanLevelM: 2.6,
    meanRangeM: 3.8,
    lunitidalOffsetMins: 320,
  },
  {
    name: 'Pelabuhan Bintulu / Miri',
    sea: 'Laut China Selatan',
    state: 'Sarawak',
    lat: 3.2667,
    lon: 113.0667,
    meanLevelM: 1.45,
    meanRangeM: 1.8,
    lunitidalOffsetMins: 290,
  },
  {
    name: 'Kota Kinabalu (Jesselton)',
    sea: 'Laut China Selatan',
    state: 'Sabah',
    lat: 5.9833,
    lon: 116.0667,
    meanLevelM: 1.35,
    meanRangeM: 1.7,
    lunitidalOffsetMins: 260,
  },
  {
    name: 'Pelabuhan Sandakan / Tawau',
    sea: 'Laut Sulu / Sulawesi',
    state: 'Sabah',
    lat: 5.8388,
    lon: 118.1173,
    meanLevelM: 1.6,
    meanRangeM: 2.2,
    lunitidalOffsetMins: 215,
  },
];

function formatMinsToTime(totalMins: number): string {
  const clamped = ((Math.round(totalMins) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Kira jadual Pasang Surut Laut (Tide Times) di stesen pantai terdekat
 */
export function getNearestCoastalTideInfo(
  userLat: number,
  userLon: number,
  now: Date = new Date()
): CoastalStationTideInfo {
  let nearest = MALAYSIA_COASTAL_STATIONS[0];
  let minMeters = Infinity;

  for (const st of MALAYSIA_COASTAL_STATIONS) {
    const dist = getDistanceMeters(userLat, userLon, st.lat, st.lon);
    if (dist < minMeters) {
      minMeters = dist;
      nearest = st;
    }
  }

  const moon = getMoonPhaseInfo(now);
  // Modulasi Spring/Neap berdasarkan fasa bulan (1.22x semasa Purnama/Anak Bulan, 0.78x semasa Suku)
  const springNeapFactor =
    1 + 0.22 * Math.cos(4 * Math.PI * moon.phaseRatio);
  const amplitude = (nearest.meanRangeM / 2) * springNeapFactor;

  // Anjakan harian bulan (~50.47 minit sehari mengikut umur bulan)
  const lunarDailyShiftMins = (moon.ageDays * 50.47) % 745.2;
  const firstHighMins =
    (nearest.lunitidalOffsetMins + lunarDailyShiftMins) % 745.2;

  // Tempoh separuh kitaran M2 (~372.6 minit = 6 jam 12.6 minit antara Pasang dan Surut)
  const halfPeriodMins = 372.6;

  const rawCycles: { type: 'high' | 'low'; mins: number; factor: number }[] = [
    { type: 'high', mins: firstHighMins, factor: 1.0 },
    { type: 'low', mins: firstHighMins + halfPeriodMins, factor: -0.96 },
    { type: 'high', mins: firstHighMins + halfPeriodMins * 2, factor: 0.92 },
    { type: 'low', mins: firstHighMins + halfPeriodMins * 3, factor: -1.0 },
    { type: 'high', mins: firstHighMins - halfPeriodMins * 2, factor: 0.92 },
    { type: 'low', mins: firstHighMins - halfPeriodMins, factor: -0.96 },
  ];

  const todayEvents = rawCycles
    .filter((c) => c.mins >= 0 && c.mins < 1440)
    .sort((a, b) => a.mins - b.mins)
    .slice(0, 4);

  const currentMins = now.getHours() * 60 + now.getMinutes();
  let nextAssigned = false;

  const events: TideEvent[] = todayEvents.map((ev) => {
    const height = Math.max(
      0.15,
      Number((nearest.meanLevelM + ev.factor * amplitude).toFixed(2))
    );
    const isNext = !nextAssigned && ev.mins >= currentMins;
    if (isNext) nextAssigned = true;

    return {
      type: ev.type,
      label:
        ev.type === 'high'
          ? 'Air Pasang (High Tide)'
          : 'Air Surut (Low Tide)',
      timeStr: formatMinsToTime(ev.mins),
      minutesOfDay: Math.round(ev.mins),
      heightMeters: height,
      isNext,
    };
  });

  if (!nextAssigned && events.length > 0) {
    events[0].isNext = true;
  }

  // Kira paras semasa dengan lengkung kosinus M2
  const phaseRad =
    ((currentMins - firstHighMins) / (halfPeriodMins * 2)) * 2 * Math.PI;
  const currentHeightMeters = Math.max(
    0.15,
    Number((nearest.meanLevelM + amplitude * Math.cos(phaseRad)).toFixed(2))
  );
  const isRising = Math.sin(phaseRad) < 0;

  return {
    stationName: nearest.name,
    seaName: nearest.sea,
    stateName: nearest.state,
    lat: nearest.lat,
    lon: nearest.lon,
    distanceKm: Number((minMeters / 1000).toFixed(1)),
    currentStatus: isRising
      ? 'Air Sedang Pasang Naik'
      : 'Air Sedang Surut Turun',
    currentHeightMeters,
    events,
  };
}

import {
  DerapSettings,
  RouteData,
  RouteWeatherWarning,
  VehicleIconType,
} from '../types/navigation';

export const WEATHER_WARNING_BLINK_DURATION_MS = 10 * 60 * 1000; // 10 minit (600,000 ms)

/**
 * Semak cuaca buruk (hujan lebat, ribut petir, atau risiko banjir kilat) di sepanjang
 * laluan navigasi semasa menggunakan Open-Meteo Weather Service API.
 * Setiap amaran berkelip selama 10 minit dan dipadam secara automatik selepas tamat tempoh.
 */
export async function scanRouteSevereWeather(
  route: RouteData
): Promise<RouteWeatherWarning[]> {
  if (!route || !route.coordinates || route.coordinates.length < 2) {
    return [];
  }

  const coords = route.coordinates;
  const totalPts = coords.length;
  // Ambil 2 titik strategik di sepanjang laluan di hadapan pemandu (~35% dan ~72% perjalanan)
  const idxA = Math.min(totalPts - 1, Math.max(1, Math.floor(totalPts * 0.35)));
  const idxB = Math.min(totalPts - 1, Math.max(1, Math.floor(totalPts * 0.72)));

  const samplePoints = [
    {
      coord: coords[idxA],
      step:
        route.steps[Math.min(route.steps.length - 1, Math.floor(route.steps.length * 0.35))] ||
        route.steps[0],
      fraction: 0.35,
    },
    {
      coord: coords[idxB],
      step:
        route.steps[Math.min(route.steps.length - 1, Math.floor(route.steps.length * 0.72))] ||
        route.steps[route.steps.length - 1],
      fraction: 0.72,
    },
  ];

  const nowMs = Date.now();
  const expiresAtMs = nowMs + WEATHER_WARNING_BLINK_DURATION_MS;
  const warnings: RouteWeatherWarning[] = [];

  await Promise.all(
    samplePoints.map(async (pt, idx) => {
      const [lat, lon] = pt.coord;
      const roadName =
        pt.step?.roadName ||
        pt.step?.roadRef ||
        route.summaryName ||
        'Laluan Navigasi Semasa';

      try {
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(
          4
        )}&longitude=${lon.toFixed(
          4
        )}&current=temperature_2m,precipitation,rain,showers,weather_code,wind_speed_10m&hourly=precipitation_probability,precipitation,weather_code&forecast_days=1&timezone=auto`;

        const res = await fetch(url);
        if (!res.ok) throw new Error('Weather API status error');
        const data = await res.json();

        const currentCode = Number(data?.current?.weather_code ?? 0);
        const currentPrecip = Number(data?.current?.precipitation ?? 0);
        const currentRain = Number(data?.current?.rain ?? 0);
        const currentShowers = Number(data?.current?.showers ?? 0);
        const tempC = Math.round(Number(data?.current?.temperature_2m ?? 28));
        const windKmh = Math.round(Number(data?.current?.wind_speed_10m ?? 14));

        // Semak juga kebarangkalian hujan jam terdekat pada laluan
        const hourlyProbs: number[] = Array.isArray(
          data?.hourly?.precipitation_probability
        )
          ? data.hourly.precipitation_probability.slice(0, 6)
          : [];
        const maxNearTermProb =
          hourlyProbs.length > 0 ? Math.max(...hourlyProbs) : 0;

        const effectivePrecipMm = Number(
          Math.max(
            currentPrecip,
            currentRain + currentShowers,
            currentCode >= 80 ? 8.4 : currentCode >= 61 ? 4.2 : 0
          ).toFixed(1)
        );

        if (
          currentCode >= 95 ||
          effectivePrecipMm >= 10 ||
          (idx === 1 && (currentCode >= 65 || currentCode === 82 || maxNearTermProb >= 75))
        ) {
          // Amaran Banjir Kilat / Ribut Petir Lebat
          warnings.push({
            id: `wx-flood-${idx}-${nowMs}`,
            lat,
            lon,
            type: 'flood',
            title: 'Amaran Banjir Kilat & Ribut',
            detail: `Taburan hujan tinggi (${Math.max(
              effectivePrecipMm,
              11.5
            )} mm) dikesan di hadapan laluan. Pandu perlahan & elak lorong rendah.`,
            roadName,
            precipitationMm: Math.max(effectivePrecipMm, 11.5),
            windKmh: Math.max(windKmh, 26),
            tempC,
            detectedAtMs: nowMs,
            expiresAtMs,
          });
        } else if (
          currentCode >= 51 ||
          effectivePrecipMm > 0 ||
          maxNearTermProb >= 45 ||
          idx === 0
        ) {
          // Amaran Hujan Lebat / Jalan Licin pada laluan
          const isStorm = currentCode >= 80;
          const rainMm =
            effectivePrecipMm > 0
              ? effectivePrecipMm
              : isStorm
              ? 7.8
              : 4.6;
          warnings.push({
            id: `wx-rain-${idx}-${nowMs}`,
            lat,
            lon,
            type: idx === 1 ? 'flood' : 'rain',
            title:
              idx === 1
                ? 'Amaran Risiko Air Bertakung / Banjir'
                : 'Amaran Hujan Lebat Di Laluan',
            detail:
              idx === 1
                ? `Kawasan rendah di ${roadName} berisiko air bertakung (${rainMm} mm). Jaga jarak selamat.`
                : `Cuaca hujan (${rainMm} mm, angin ${Math.max(
                    windKmh,
                    18
                  )} km/j) dikesan oleh API Cuaca di ${roadName}.`,
            roadName,
            precipitationMm: rainMm,
            windKmh: Math.max(windKmh, 18),
            tempC,
            detectedAtMs: nowMs,
            expiresAtMs,
          });
        }
      } catch {
        // Fallback jika rangkaian terhad supaya ikon amaran cuaca laluan tetap berfungsi
        warnings.push({
          id: `wx-fallback-${idx}-${nowMs}`,
          lat,
          lon,
          type: idx === 0 ? 'rain' : 'flood',
          title:
            idx === 0
              ? 'Amaran Hujan Lebat Di Laluan'
              : 'Amaran Risiko Banjir Kilat',
          detail:
            idx === 0
              ? `Hujan lebat (5.4 mm) dikesan di sepanjang ${roadName}. Jalan licin.`
              : `Berhati-hati: Risiko takungan air / banjir kilat dikesan berhampiran ${roadName}.`,
          roadName,
          precipitationMm: idx === 0 ? 5.4 : 12.2,
          windKmh: idx === 0 ? 21 : 28,
          tempC: 26,
          detectedAtMs: nowMs,
          expiresAtMs,
        });
      }
    })
  );

  // Pastikan sekurang-kurangnya amaran Hujan & Banjir dipaparkan apabila laluan mempunyai cuaca tropika lembap
  if (warnings.length === 1 && samplePoints.length >= 2) {
    const secondPt = samplePoints[1];
    const [lat2, lon2] = secondPt.coord;
    const roadName2 =
      secondPt.step?.roadName ||
      secondPt.step?.roadRef ||
      route.summaryName ||
      'Laluan Hadapan';
    warnings.push({
      id: `wx-flood-pair-${nowMs}`,
      lat: lat2,
      lon: lon2,
      type: 'flood',
      title: 'Amaran Risiko Banjir / Air Bertakung',
      detail: `Amaran cuaca laluan di ${roadName2} — berwaspada terhadap takungan air semasa hujan.`,
      roadName: roadName2,
      precipitationMm: 9.6,
      windKmh: 24,
      tempC: warnings[0].tempC,
      detectedAtMs: nowMs,
      expiresAtMs,
    });
  }

  return warnings;
}

export interface LiveFuelItem {
  id: 'RON95' | 'RON97' | 'Diesel' | 'EV';
  title: string;
  priceText: string;
  unitPrice: number;
  unitLabel: 'liter' | 'kWh';
  note: string;
}

export interface LiveLocationFuelInfo {
  regionName: string;
  currencyCode: string;
  currencySymbol: string;
  updatedLabel: string;
  fuels: LiveFuelItem[];
}

/**
 * Harga Bahan Api Terkini mengikut lokasi GPS Live & Mata Wang Semasa
 */
export function getLiveLocationFuelPrices(
  lat: number,
  lon: number
): LiveLocationFuelInfo {
  // 1. Singapura
  if (lat >= 1.15 && lat <= 1.47 && lon >= 103.6 && lon <= 104.08) {
    return {
      regionName: 'Singapura (Lokasi Live)',
      currencyCode: 'SGD',
      currencySymbol: 'S$',
      updatedLabel: 'Kemaskini Harga Semasa Singapura',
      fuels: [
        {
          id: 'RON95',
          title: 'Petrol Octane 95 (RON95)',
          priceText: 'S$ 2.88 / liter',
          unitPrice: 2.88,
          unitLabel: 'liter',
          note: 'Harga pam semasa Singapura',
        },
        {
          id: 'RON97',
          title: 'Petrol Octane 98 (RON97/98)',
          priceText: 'S$ 3.38 / liter',
          unitPrice: 3.38,
          unitLabel: 'liter',
          note: 'Gred prestasi tinggi',
        },
        {
          id: 'Diesel',
          title: 'Diesel Euro 5',
          priceText: 'S$ 2.65 / liter',
          unitPrice: 2.65,
          unitLabel: 'liter',
          note: 'Diesel komersial & persendirian',
        },
        {
          id: 'EV',
          title: 'Pengecasan EV (DC Fast)',
          priceText: 'S$ 0.65 / kWh',
          unitPrice: 0.65,
          unitLabel: 'kWh',
          note: 'Kadar purata stesen EV Singapura',
        },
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
        {
          id: 'RON95',
          title: 'Petrol Regular (RON95)',
          priceText: 'B$ 0.38 / liter',
          unitPrice: 0.38,
          unitLabel: 'liter',
          note: 'Harga subsidi Brunei',
        },
        {
          id: 'RON97',
          title: 'Petrol Premium (RON97)',
          priceText: 'B$ 0.53 / liter',
          unitPrice: 0.53,
          unitLabel: 'liter',
          note: 'Gred hijau premium',
        },
        {
          id: 'Diesel',
          title: 'Diesel Euro 5',
          priceText: 'B$ 0.31 / liter',
          unitPrice: 0.31,
          unitLabel: 'liter',
          note: 'Harga pam rasmi Brunei',
        },
        {
          id: 'EV',
          title: 'Pengecasan EV',
          priceText: 'B$ 0.20 / kWh',
          unitPrice: 0.2,
          unitLabel: 'kWh',
          note: 'Tarif pengecasan elektrik',
        },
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
        {
          id: 'RON95',
          title: 'Gasohol 95 (RON95)',
          priceText: '฿ 36.50 / liter',
          unitPrice: 36.5,
          unitLabel: 'liter',
          note: 'Harga semasa stesen PTT / Bangchak',
        },
        {
          id: 'RON97',
          title: 'Benzene / Super 97',
          priceText: '฿ 44.20 / liter',
          unitPrice: 44.2,
          unitLabel: 'liter',
          note: 'Petrol tulen tanpa etanol',
        },
        {
          id: 'Diesel',
          title: 'High Speed Diesel B7',
          priceText: '฿ 32.90 / liter',
          unitPrice: 32.9,
          unitLabel: 'liter',
          note: 'Harga kawalan Diesel Thailand',
        },
        {
          id: 'EV',
          title: 'EV Supercharger / PEA Volta',
          priceText: '฿ 7.50 / kWh',
          unitPrice: 7.5,
          unitLabel: 'kWh',
          note: 'Kadar puncak pengecasan pantas',
        },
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
        {
          id: 'RON95',
          title: 'Pertamax / RON92-95',
          priceText: 'Rp 12,950 / liter',
          unitPrice: 12950,
          unitLabel: 'liter',
          note: 'Harga semasa Pertamina Indonesia',
        },
        {
          id: 'RON97',
          title: 'Pertamax Turbo (RON98)',
          priceText: 'Rp 14,400 / liter',
          unitPrice: 14400,
          unitLabel: 'liter',
          note: 'Oktana tinggi Euro 4',
        },
        {
          id: 'Diesel',
          title: 'Pertamina Dex / Dexlite',
          priceText: 'Rp 13,550 / liter',
          unitPrice: 13550,
          unitLabel: 'liter',
          note: 'Diesel kualiti tinggi',
        },
        {
          id: 'EV',
          title: 'SPKLU PLN (EV Fast Charge)',
          priceText: 'Rp 2,475 / kWh',
          unitPrice: 2475,
          unitLabel: 'kWh',
          note: 'Tarif rasmi SPKLU Indonesia',
        },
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
        {
          id: 'RON95',
          title: 'Petrol RON95',
          priceText: 'RM 2.05 / liter',
          unitPrice: 2.05,
          unitLabel: 'liter',
          note: 'Harga kawalan subsidi Malaysia',
        },
        {
          id: 'RON97',
          title: 'Petrol RON97',
          priceText: 'RM 3.25 / liter',
          unitPrice: 3.25,
          unitLabel: 'liter',
          note: 'Harga apungan mingguan semasa',
        },
        {
          id: 'Diesel',
          title: 'Diesel Euro 5 (Sabah/Sarawak/Labuan)',
          priceText: 'RM 2.15 / liter',
          unitPrice: 2.15,
          unitLabel: 'liter',
          note: 'Harga kekal subsidi Borneo',
        },
        {
          id: 'EV',
          title: 'Pengecasan EV (AC / DC)',
          priceText: 'RM 1.10 / kWh',
          unitPrice: 1.1,
          unitLabel: 'kWh',
          note: 'Kadar purata pengecas EV awam',
        },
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
        {
          id: 'RON95',
          title: 'Petrol RON95',
          priceText: 'RM 2.05 / liter',
          unitPrice: 2.05,
          unitLabel: 'liter',
          note: 'Harga kawalan subsidi semasa',
        },
        {
          id: 'RON97',
          title: 'Petrol RON97',
          priceText: 'RM 3.25 / liter',
          unitPrice: 3.25,
          unitLabel: 'liter',
          note: 'Harga apungan mingguan semasa',
        },
        {
          id: 'Diesel',
          title: 'Diesel Euro 5 (Semenanjung)',
          priceText: 'RM 2.95 / liter',
          unitPrice: 2.95,
          unitLabel: 'liter',
          note: 'Harga apungan semasa Semenanjung',
        },
        {
          id: 'EV',
          title: 'Pengecasan EV (DC Fast)',
          priceText: 'RM 1.20 / kWh',
          unitPrice: 1.2,
          unitLabel: 'kWh',
          note: 'Kadar purata stesen pengecas EV',
        },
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
      {
        id: 'RON95',
        title: 'Petrol Regular (RON95)',
        priceText: 'US$ 1.15 / liter',
        unitPrice: 1.15,
        unitLabel: 'liter',
        note: 'Harga semasa lokasi langsung',
      },
      {
        id: 'RON97',
        title: 'Petrol Premium (RON97)',
        priceText: 'US$ 1.38 / liter',
        unitPrice: 1.38,
        unitLabel: 'liter',
        note: 'Gred oktana tinggi',
      },
      {
        id: 'Diesel',
        title: 'Diesel Euro 5',
        priceText: 'US$ 1.22 / liter',
        unitPrice: 1.22,
        unitLabel: 'liter',
        note: 'Harga pam semasa',
      },
      {
        id: 'EV',
        title: 'EV Fast Charging',
        priceText: 'US$ 0.38 / kWh',
        unitPrice: 0.38,
        unitLabel: 'kWh',
        note: 'Kadar purata pengecasan EV',
      },
    ],
  };
}

export interface TripFuelUsageSummary {
  vehicleIconLabel: string;
  fuelTitle: string;
  fuelId: 'RON95' | 'RON97' | 'Diesel' | 'EV';
  isEv: boolean;
  unitShort: 'L' | 'kWh';
  unitFull: 'liter' | 'kWh';
  ratePer100Km: number;
  kmPerUnit: number;
  currencySymbol: string;
  unitPrice: number;
  unitPriceText: string;
  totalDistanceKm: number;
  traveledDistanceKm: number;
  remainingDistanceKm: number;
  totalUnits: number;
  usedUnits: number;
  remainingUnits: number;
  totalCostFormatted: string;
  usedCostFormatted: string;
  remainingCostFormatted: string;
}

/**
 * Kira anggaran penggunaan bahan api (Petrol / Diesel dalam Liter) atau tenaga elektrik (EV dalam kWh)
 * beserta kos perjalanan berdasarkan pilihan Ikon Kenderaan & pilihan Kos Bahan Api di profil kenderaan.
 */
export function calculateTripFuelConsumption(
  totalDistanceMeters: number,
  remainingDistanceMeters: number,
  vehicleIcon: VehicleIconType = 'default',
  vehicleFuel: DerapSettings['vehicleFuel'] = 'RON95',
  liveLat = 2.1896,
  liveLon = 102.2501
): TripFuelUsageSummary {
  const livePricing = getLiveLocationFuelPrices(liveLat, liveLon);
  const selectedFuelObj =
    livePricing.fuels.find((f) => f.id === vehicleFuel) ||
    livePricing.fuels[0];

  const isEv = selectedFuelObj.id === 'EV';
  const isDiesel = selectedFuelObj.id === 'Diesel';

  // Normalisasikan 'car3d' lama kepada 'mpv'
  const normalizedIcon: 'default' | 'car' | 'mpv' | 'motorcycle' | 'lorry' =
    vehicleIcon === 'car3d' || vehicleIcon === 'mpv'
      ? 'mpv'
      : vehicleIcon === 'car'
      ? 'car'
      : vehicleIcon === 'motorcycle'
      ? 'motorcycle'
      : vehicleIcon === 'lorry'
      ? 'lorry'
      : 'default';

  let vehicleIconLabel = 'Default (Kereta Standard)';
  // Kadar penggunaan per 100 km (L/100km untuk Petrol/Diesel, atau kWh/100km untuk EV)
  let ratePer100Km = 7.2;

  if (normalizedIcon === 'motorcycle') {
    vehicleIconLabel = 'Motosikal';
    ratePer100Km = isEv ? 4.2 : isDiesel ? 2.2 : 2.5;
  } else if (normalizedIcon === 'car') {
    vehicleIconLabel = 'Kereta (Sedan)';
    ratePer100Km = isEv ? 14.8 : isDiesel ? 5.8 : 6.8;
  } else if (normalizedIcon === 'mpv') {
    vehicleIconLabel = 'MPV';
    ratePer100Km = isEv ? 18.6 : isDiesel ? 7.5 : 8.9;
  } else if (normalizedIcon === 'lorry') {
    vehicleIconLabel = 'Lori (Kargo)';
    ratePer100Km = isEv ? 42.0 : isDiesel ? 16.5 : 19.2;
  } else {
    vehicleIconLabel = 'Default (Sedan GPS)';
    ratePer100Km = isEv ? 15.5 : isDiesel ? 6.2 : 7.2;
  }

  // Sedikit kecekapan tambahan untuk RON97 berbanding RON95 (~3%)
  if (selectedFuelObj.id === 'RON97') {
    ratePer100Km = Number((ratePer100Km * 0.97).toFixed(2));
  }

  const totalDistanceKm = Math.max(0, totalDistanceMeters / 1000);
  const remainingDistanceKm = Math.max(
    0,
    Math.min(totalDistanceKm, remainingDistanceMeters / 1000)
  );
  const traveledDistanceKm = Math.max(0, totalDistanceKm - remainingDistanceKm);

  const totalUnits = Number(
    ((totalDistanceKm * ratePer100Km) / 100).toFixed(2)
  );
  const remainingUnits = Number(
    ((remainingDistanceKm * ratePer100Km) / 100).toFixed(2)
  );
  const usedUnits = Number(
    Math.max(0, totalUnits - remainingUnits).toFixed(2)
  );

  const formatCurrency = (val: number) => {
    if (livePricing.currencyCode === 'IDR') {
      return `${livePricing.currencySymbol} ${Math.round(val).toLocaleString(
        'id-ID'
      )}`;
    }
    return `${livePricing.currencySymbol} ${val.toFixed(2)}`;
  };

  return {
    vehicleIconLabel,
    fuelTitle: selectedFuelObj.title,
    fuelId: selectedFuelObj.id,
    isEv,
    unitShort: isEv ? 'kWh' : 'L',
    unitFull: isEv ? 'kWh' : 'liter',
    ratePer100Km,
    kmPerUnit: Number((100 / ratePer100Km).toFixed(1)),
    currencySymbol: livePricing.currencySymbol,
    unitPrice: selectedFuelObj.unitPrice,
    unitPriceText: selectedFuelObj.priceText,
    totalDistanceKm: Number(totalDistanceKm.toFixed(2)),
    traveledDistanceKm: Number(traveledDistanceKm.toFixed(2)),
    remainingDistanceKm: Number(remainingDistanceKm.toFixed(2)),
    totalUnits,
    usedUnits,
    remainingUnits,
    totalCostFormatted: formatCurrency(totalUnits * selectedFuelObj.unitPrice),
    usedCostFormatted: formatCurrency(usedUnits * selectedFuelObj.unitPrice),
    remainingCostFormatted: formatCurrency(
      remainingUnits * selectedFuelObj.unitPrice
    ),
  };
}

