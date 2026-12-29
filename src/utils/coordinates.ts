import { CoordinateFormatType } from '../types/navigation';

/**
 * Tukar nilai darjah perpuluhan tunggal kepada format DMS (Darjah, Minit, Saat)
 */
function toSingleDms(value: number, isLat: boolean): string {
  const hemisphere = isLat ? (value >= 0 ? 'N' : 'S') : value >= 0 ? 'E' : 'W';
  const absVal = Math.abs(value);
  const degrees = Math.floor(absVal);
  const minutesFloat = (absVal - degrees) * 60;
  const minutes = Math.floor(minutesFloat);
  const seconds = (minutesFloat - minutes) * 60;

  const degStr = String(degrees).padStart(isLat ? 2 : 3, '0');
  const minStr = String(minutes).padStart(2, '0');
  const secStr = seconds.toFixed(2).padStart(5, '0');

  return `${degStr}° ${minStr}' ${secStr}" ${hemisphere}`;
}

/**
 * Format DMS penuh: 02° 11' 22.56" N, 102° 15' 00.36" E
 */
export function formatToDMS(lat: number, lon: number): string {
  return `${toSingleDms(lat, true)}, ${toSingleDms(lon, false)}`;
}

/**
 * Format Lat,Long piawai: 2.189600, 102.250100
 */
export function formatToLatLong(lat: number, lon: number): string {
  return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
}

/**
 * Format DD (Decimal Degrees): 2.189600° N, 102.250100° E
 */
export function formatToDD(lat: number, lon: number): string {
  const latHem = lat >= 0 ? 'N' : 'S';
  const lonHem = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(6)}° ${latHem}, ${Math.abs(lon).toFixed(6)}° ${lonHem}`;
}

/**
 * Dapatkan huruf jalur latitud MGRS/UTM (C hingga X, tanpa I dan O)
 */
function getMgrsLatBand(lat: number): string {
  const bands = 'CDEFGHJKLMNPQRSTUVWX';
  if (lat >= 72 && lat <= 84) return 'X';
  const idx = Math.max(0, Math.min(bands.length - 1, Math.floor((lat + 80) / 8)));
  return bands[idx];
}

/**
 * Tukar koordinat WGS84 (lat, lon) kepada MGRS (Military Grid Reference System)
 * @param digits 6 (ketepatan 100m: 3 digit Timur + 3 digit Utara) atau 8 (ketepatan 10m: 4 digit Timur + 4 digit Utara)
 */
export function formatToMGRS(lat: number, lon: number, digits: 6 | 8): string {
  const clampedLat = Math.max(-80, Math.min(84, lat));
  const normLon = ((lon + 180) % 360 + 360) % 360 - 180;

  // Pemalar elipsoid WGS84
  const a = 6378137.0;
  const eccSquared = 0.00669437999014;
  const k0 = 0.9996;

  let zoneNumber = Math.floor((normLon + 180) / 6) + 1;
  if (clampedLat >= 56.0 && clampedLat < 64.0 && normLon >= 3.0 && normLon < 12.0) {
    zoneNumber = 32;
  }

  const latRad = (clampedLat * Math.PI) / 180;
  const lonRad = (normLon * Math.PI) / 180;
  const lonOrigin = (zoneNumber - 1) * 6 - 180 + 3;
  const lonOriginRad = (lonOrigin * Math.PI) / 180;

  const eccPrimeSquared = eccSquared / (1 - eccSquared);
  const N = a / Math.sqrt(1 - eccSquared * Math.sin(latRad) * Math.sin(latRad));
  const T = Math.tan(latRad) * Math.tan(latRad);
  const C = eccPrimeSquared * Math.cos(latRad) * Math.cos(latRad);
  const A = Math.cos(latRad) * (lonRad - lonOriginRad);

  const M =
    a *
    ((1 -
      eccSquared / 4 -
      (3 * eccSquared * eccSquared) / 64 -
      (5 * eccSquared * eccSquared * eccSquared) / 256) *
      latRad -
      ((3 * eccSquared) / 8 +
        (3 * eccSquared * eccSquared) / 32 +
        (45 * eccSquared * eccSquared * eccSquared) / 1024) *
        Math.sin(2 * latRad) +
      ((15 * eccSquared * eccSquared) / 256 +
        (45 * eccSquared * eccSquared * eccSquared) / 1024) *
        Math.sin(4 * latRad) -
      ((35 * eccSquared * eccSquared * eccSquared) / 3072) *
        Math.sin(6 * latRad));

  const utmEasting =
    k0 *
      N *
      (A +
        ((1 - T + C) * A * A * A) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * eccPrimeSquared) *
          A *
          A *
          A *
          A *
          A) /
          120) +
    500000.0;

  let utmNorthing =
    k0 *
    (M +
      N *
        Math.tan(latRad) *
        ((A * A) / 2 +
          ((5 - T + 9 * C + 4 * C * C) * A * A * A * A) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * eccPrimeSquared) *
            A *
            A *
            A *
            A *
            A *
            A) /
            720));

  if (clampedLat < 0) {
    utmNorthing += 10000000.0;
  }

  const bandLetter = getMgrsLatBand(clampedLat);

  // Huruf Grid 100,000 meter (Lajur & Baris)
  const colSets = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'];
  const colSet = colSets[(zoneNumber - 1) % 3];
  const colIdx = Math.max(0, Math.min(7, Math.floor(utmEasting / 100000) - 1));
  const colLetter = colSet[colIdx];

  const rowLetters = 'ABCDEFGHJKLMNPQRSTUV';
  const rowOffset = zoneNumber % 2 === 0 ? 5 : 0;
  const rowIdx = (Math.floor(utmNorthing / 100000) + rowOffset) % 20;
  const rowLetter = rowLetters[rowIdx];

  // Baki 5 digit dalam petak 100km (resolusi 1m)
  const easting5 = String(Math.floor(utmEasting % 100000)).padStart(5, '0');
  const northing5 = String(Math.floor(utmNorthing % 100000)).padStart(5, '0');

  const halfDigits = digits === 6 ? 3 : 4;
  const eastStr = easting5.slice(0, halfDigits);
  const northStr = northing5.slice(0, halfDigits);

  return `${zoneNumber}${bandLetter} ${colLetter}${rowLetter} ${eastStr} ${northStr}`;
}

export interface CoordinateOptionItem {
  id: CoordinateFormatType;
  label: string;
  shortDesc: string;
  value: string;
}

export function getAllCoordinateFormats(
  lat: number,
  lon: number
): CoordinateOptionItem[] {
  return [
    {
      id: 'dms',
      label: 'DMS',
      shortDesc: 'Darjah, Minit, Saat (Degrees, Minutes, Seconds)',
      value: formatToDMS(lat, lon),
    },
    {
      id: 'latlong',
      label: 'Lat,Long',
      shortDesc: 'Pasangan Latitud & Longitud Piawai',
      value: formatToLatLong(lat, lon),
    },
    {
      id: 'dd',
      label: 'DD',
      shortDesc: 'Darjah Perpuluhan (Decimal Degrees)',
      value: formatToDD(lat, lon),
    },
    {
      id: 'mgrs6',
      label: 'MGRS (6 Digit)',
      shortDesc: 'Grid Tentera 6-Digit (Ketepatan 100m: 3 Timur + 3 Utara)',
      value: formatToMGRS(lat, lon, 6),
    },
    {
      id: 'mgrs8',
      label: 'MGRS (8 Digit)',
      shortDesc: 'Grid Tentera 8-Digit (Ketepatan 10m: 4 Timur + 4 Utara)',
      value: formatToMGRS(lat, lon, 8),
    },
  ];
}
