import { useEffect, useMemo, useRef } from 'react';
import { Circle, Marker, Popup, useMap } from 'react-leaflet';
import * as L from 'leaflet';
import {
  DerapSettings,
  GpsPosition,
  RouteData,
  VehicleIconType,
  VehicleType,
} from '../types/navigation';
import { calculateBearing, getDistanceMeters } from '../services/routing';

export type Supported3DVehicleKind =
  | 'default'
  | 'car'
  | 'mpv'
  | 'motorcycle'
  | 'lorry';

/**
 * Normalisasikan pilihan ikon kenderaan kepada 5 model 3D utama:
 * Anak Panah Lalai 3D ('default'), Kereta ('car'), MPV ('mpv'), Motosikal ('motorcycle'), atau Lori ('lorry').
 */
export function resolve3DVehicleKind(
  vehicleIcon?: VehicleIconType,
  vehicleType?: VehicleType
): Supported3DVehicleKind {
  if (!vehicleIcon || vehicleIcon === 'default') {
    return 'default';
  }
  if (vehicleIcon === 'mpv' || vehicleIcon === 'car3d') {
    return 'mpv';
  }
  if (vehicleIcon === 'motorcycle') {
    return 'motorcycle';
  }
  if (vehicleIcon === 'lorry' || vehicleIcon === 'bus') {
    return 'lorry';
  }
  if (vehicleIcon === 'car') {
    return 'car';
  }
  if (vehicleType === 'motorcycle') return 'motorcycle';
  if (vehicleType === 'truck' || vehicleType === 'bus') return 'lorry';
  if (vehicleType === 'suv') return 'mpv';
  return 'default';
}

/**
 * Kira perubahan sudut terpendek (-180° hingga +180°) supaya putaran 3D Vehicle Marker
 * tidak berpusing 360° apabila melintasi Utara (0° / 360°).
 */
export function shortestAngleDelta(fromDeg: number, toDeg: number): number {
  return ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
}

/**
 * Hasilkan markup SVG vektor 3D berkualiti tinggi (Top-Down 3D Shaded Perspective)
 * untuk Kereta, MPV, Motosikal, dan Lori.
 */
export function build3DVehicleSvgMarkup(
  kind: Supported3DVehicleKind,
  uid = 'map'
): string {
  if (kind === 'default') {
    // Model 3D Anak Panah Navigasi Lalai (Faceted 3D Emerald-Cyan Chevron dengan sayap berfaset kiri/kanan, tulang tengah 3D & bayang jatuh)
    return `
      <svg width="56" height="56" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="arrowLeft_${uid}" x1="12" y1="8" x2="32" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#6ee7b7"/>
            <stop offset="55%" stop-color="#10b981"/>
            <stop offset="100%" stop-color="#059669"/>
          </linearGradient>
          <linearGradient id="arrowRight_${uid}" x1="32" y1="8" x2="52" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#10b981"/>
            <stop offset="55%" stop-color="#047857"/>
            <stop offset="100%" stop-color="#064e3b"/>
          </linearGradient>
          <linearGradient id="arrowBase_${uid}" x1="20" y1="40" x2="44" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#0f172a"/>
            <stop offset="100%" stop-color="#1e293b"/>
          </linearGradient>
        </defs>

        <!-- Bayang Jatuh 3D (Drop Shadow Atas Jalan) -->
        <ellipse cx="32" cy="37" rx="19" ry="22" fill="rgba(2, 6, 23, 0.48)" />

        <!-- Dinding Bawah/Belakang 3D Extrusion untuk Kedalaman Anak Panah -->
        <path d="M12 52L32 41L52 52L32 46.5L12 52Z" fill="url(#arrowBase_${uid})" stroke="#ffffff" stroke-width="1.2" stroke-linejoin="round"/>

        <!-- Faset Sayap Kiri 3D (Cahaya Utama) -->
        <path d="M32 7L12 52L32 41V7Z" fill="url(#arrowLeft_${uid})" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/>

        <!-- Faset Sayap Kanan 3D (Bayang Kontras 3D) -->
        <path d="M32 7L52 52L32 41V7Z" fill="url(#arrowRight_${uid})" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/>

        <!-- Faset Dalam Bevel Kiri & Kanan untuk Efek Permata/3D Prisma -->
        <path d="M32 14L18.5 45.5L32 38V14Z" fill="rgba(255, 255, 255, 0.22)"/>
        <path d="M32 14L45.5 45.5L32 38V14Z" fill="rgba(2, 6, 23, 0.18)"/>

        <!-- Tulang Tengah 3D (Center Spine Highlight) -->
        <line x1="32" y1="8.5" x2="32" y2="40.5" stroke="#ecfdf5" stroke-width="1.8" stroke-linecap="round"/>

        <!-- Titik Puncak Bercahaya (Apex Glow) -->
        <circle cx="32" cy="10" r="2" fill="#fef08a"/>
      </svg>
    `;
  }

  if (kind === 'car') {
    // Model 3D Kereta Sedan / Coupe (Metallic Sky-Blue dengan pencahayaan 3D, cermin pandang sisi, lampu LED & bayang bawah)
    return `
      <svg width="56" height="56" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="carBody_${uid}" x1="18" y1="6" x2="46" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#38bdf8"/>
            <stop offset="45%" stop-color="#0284c7"/>
            <stop offset="100%" stop-color="#0369a1"/>
          </linearGradient>
          <linearGradient id="carRoof_${uid}" x1="22" y1="18" x2="42" y2="46" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#7dd3fc"/>
            <stop offset="100%" stop-color="#0284c7"/>
          </linearGradient>
          <linearGradient id="carGlass_${uid}" x1="20" y1="14" x2="44" y2="30" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#334155"/>
            <stop offset="50%" stop-color="#0f172a"/>
            <stop offset="100%" stop-color="#1e293b"/>
          </linearGradient>
        </defs>

        <!-- Bayang Jatuh 3D (Drop Shadow Atas Jalan) -->
        <ellipse cx="32" cy="34" rx="15.5" ry="26" fill="rgba(2, 6, 23, 0.45)" />

        <!-- 4 Tayar 3D -->
        <rect x="15" y="13" width="4" height="9" rx="2" fill="#0f172a" stroke="#475569" stroke-width="0.8"/>
        <rect x="45" y="13" width="4" height="9" rx="2" fill="#0f172a" stroke="#475569" stroke-width="0.8"/>
        <rect x="15" y="41" width="4" height="9" rx="2" fill="#0f172a" stroke="#475569" stroke-width="0.8"/>
        <rect x="45" y="41" width="4" height="9" rx="2" fill="#0f172a" stroke="#475569" stroke-width="0.8"/>

        <!-- Cermin Pandang Sisi Kiri & Kanan 3D -->
        <path d="M18 22L13.5 23.5C13 23.7 13 25 13.8 25.2L18 25.5V22Z" fill="#0284c7" stroke="#e0f2fe" stroke-width="0.9"/>
        <path d="M46 22L50.5 23.5C51 23.7 51 25 50.2 25.2L46 25.5V22Z" fill="#0284c7" stroke="#e0f2fe" stroke-width="0.9"/>

        <!-- Casis Utama Kereta 3D -->
        <path d="M21 9.5C23.5 6.8 27.5 6 32 6C36.5 6 40.5 6.8 43 9.5C45.2 12 46 16.5 46 22V47.5C46 52.8 43.2 56.5 39 57.5C36.5 58 27.5 58 25 57.5C20.8 56.5 18 52.8 18 47.5V22C18 16.5 18.8 12 21 9.5Z" fill="url(#carBody_${uid})" stroke="#f8fafc" stroke-width="1.6"/>

        <!-- Garisan Kontur Bonet Hadapan 3D -->
        <path d="M23.5 9.5L25 18.5" stroke="#bae6fd" stroke-width="1.1" stroke-linecap="round" opacity="0.75"/>
        <path d="M40.5 9.5L39 18.5" stroke="#bae6fd" stroke-width="1.1" stroke-linecap="round" opacity="0.75"/>

        <!-- Cermin Hadapan (Windshield) 3D dengan Pantulan Cahaya -->
        <path d="M20.5 20.5C24 18.8 28 18.2 32 18.2C36 18.2 40 18.8 43.5 20.5L41.5 27.5H22.5L20.5 20.5Z" fill="url(#carGlass_${uid})" stroke="#bae6fd" stroke-width="1"/>
        <path d="M23.5 20.2L29.5 20L26.5 26.5H23L23.5 20.2Z" fill="rgba(255,255,255,0.22)"/>

        <!-- Bumbung Kabin 3D -->
        <rect x="22" y="27.2" width="20" height="15.5" rx="3.5" fill="url(#carRoof_${uid})" stroke="#e0f2fe" stroke-width="1"/>
        <!-- Sunroof Kaca Gelap -->
        <rect x="25" y="29.5" width="14" height="6.5" rx="1.8" fill="#0f172a" stroke="#7dd3fc" stroke-width="0.7" opacity="0.88"/>

        <!-- Cermin Belakang 3D -->
        <path d="M22.5 43H41.5L43 49.2C39.5 50.4 35.8 50.8 32 50.8C28.2 50.8 24.5 50.4 21 49.2L22.5 43Z" fill="url(#carGlass_${uid})" stroke="#bae6fd" stroke-width="0.9"/>

        <!-- Lampu Hadapan LED Kiri & Kanan -->
        <path d="M19.8 10.2C20.8 8.6 22.8 7.8 25.2 7.6L24.6 10.4C22.6 10.6 21 11.2 19.8 10.2Z" fill="#fef08a"/>
        <path d="M44.2 10.2C43.2 8.6 41.2 7.8 38.8 7.6L39.4 10.4C41.4 10.6 43 11.2 44.2 10.2Z" fill="#fef08a"/>

        <!-- Lampu Brek Belakang LED -->
        <rect x="20.2" y="54.2" width="6.5" height="2.2" rx="1" fill="#ef4444"/>
        <rect x="37.3" y="54.2" width="6.5" height="2.2" rx="1" fill="#ef4444"/>
      </svg>
    `;
  }

  if (kind === 'mpv') {
    // Model 3D MPV (Metallic Cyan-Teal dengan Bumbung Panoramik, Roof Rail & Badan Lebar 7-Tempat Duduk)
    return `
      <svg width="58" height="58" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="mpvBody_${uid}" x1="16" y1="5" x2="48" y2="59" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#22d3ee"/>
            <stop offset="50%" stop-color="#0891b2"/>
            <stop offset="100%" stop-color="#155e75"/>
          </linearGradient>
          <linearGradient id="mpvRoof_${uid}" x1="20" y1="16" x2="44" y2="50" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#67e8f9"/>
            <stop offset="100%" stop-color="#0891b2"/>
          </linearGradient>
        </defs>

        <!-- Bayang Jatuh 3D -->
        <ellipse cx="32" cy="34" rx="17" ry="27" fill="rgba(2, 6, 23, 0.48)" />

        <!-- 4 Tayar MPV -->
        <rect x="14" y="12.5" width="4" height="9.5" rx="2" fill="#0f172a" stroke="#475569" stroke-width="0.8"/>
        <rect x="46" y="12.5" width="4" height="9.5" rx="2" fill="#0f172a" stroke="#475569" stroke-width="0.8"/>
        <rect x="14" y="42" width="4" height="9.5" rx="2" fill="#0f172a" stroke="#475569" stroke-width="0.8"/>
        <rect x="46" y="42" width="4" height="9.5" rx="2" fill="#0f172a" stroke="#475569" stroke-width="0.8"/>

        <!-- Cermin Sisi 3D -->
        <path d="M17 20.5L12.5 22C12 22.2 12 23.6 12.8 23.8L17 24.2V20.5Z" fill="#0891b2" stroke="#cffafe" stroke-width="0.9"/>
        <path d="M47 20.5L51.5 22C52 22.2 52 23.6 51.2 23.8L47 24.2V20.5Z" fill="#0891b2" stroke="#cffafe" stroke-width="0.9"/>

        <!-- Badan Utama MPV 3D -->
        <path d="M19.5 8.5C22.5 6 26.8 5.2 32 5.2C37.2 5.2 41.5 6 44.5 8.5C46.5 10.6 47.2 14.5 47.2 20V50C47.2 55 44.5 58.2 39.5 58.8C36 59.2 28 59.2 24.5 58.8C19.5 58.2 16.8 55 16.8 50V20C16.8 14.5 17.5 10.6 19.5 8.5Z" fill="url(#mpvBody_${uid})" stroke="#ffffff" stroke-width="1.6"/>

        <!-- Gril & Kontur Bonet Hadapan -->
        <path d="M23 7.5H41" stroke="#cffafe" stroke-width="1.5" stroke-linecap="round"/>
        <path d="M22.5 9L24 16.8" stroke="#a5f3fc" stroke-width="1.1" stroke-linecap="round"/>
        <path d="M41.5 9L40 16.8" stroke="#a5f3fc" stroke-width="1.1" stroke-linecap="round"/>

        <!-- Cermin Hadapan Lebar MPV -->
        <path d="M19.2 18.2C23.5 16.5 27.8 16 32 16C36.2 16 40.5 16.5 44.8 18.2L43 25.5H21L19.2 18.2Z" fill="#0f172a" stroke="#a5f3fc" stroke-width="1"/>
        <path d="M22 18L28 17.6L25 24.5H21.5L22 18Z" fill="rgba(255,255,255,0.22)"/>

        <!-- Bumbung Panjang MPV dengan Roof Rails Perak -->
        <rect x="20.5" y="25.2" width="23" height="23.5" rx="4" fill="url(#mpvRoof_${uid})" stroke="#ecfeff" stroke-width="1.1"/>
        <line x1="23.2" y1="27" x2="23.2" y2="46.5" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round"/>
        <line x1="40.8" y1="27" x2="40.8" y2="46.5" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round"/>

        <!-- Kaca Panoramik Bumbung MPV -->
        <rect x="25.5" y="28.2" width="13" height="7.5" rx="1.6" fill="#0f172a" opacity="0.85"/>
        <rect x="25.5" y="38" width="13" height="7.5" rx="1.6" fill="#0f172a" opacity="0.85"/>

        <!-- Cermin Belakang MPV -->
        <path d="M21.2 49H42.8L44 54.2C40 55.2 36 55.6 32 55.6C28 55.6 24 55.2 20 54.2L21.2 49Z" fill="#0f172a" stroke="#a5f3fc" stroke-width="0.9"/>

        <!-- Lampu Hadapan LED DRL -->
        <rect x="19" y="7.2" width="6" height="2.4" rx="1.1" fill="#fef08a"/>
        <rect x="39" y="7.2" width="6" height="2.4" rx="1.1" fill="#fef08a"/>

        <!-- Lampu Brek Belakang MPV -->
        <rect x="19" y="55.8" width="7.2" height="2.2" rx="1" fill="#ef4444"/>
        <rect x="37.8" y="55.8" width="7.2" height="2.2" rx="1" fill="#ef4444"/>
      </svg>
    `;
  }

  if (kind === 'motorcycle') {
    // Model 3D Motosikal / Superbike (Tayar hadapan/belakang, fairing aerodinamik, hendal, tangki 3D & topi keledar penunggang)
    return `
      <svg width="56" height="56" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="motoBody_${uid}" x1="24" y1="12" x2="40" y2="52" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#fbbf24"/>
            <stop offset="55%" stop-color="#f59e0b"/>
            <stop offset="100%" stop-color="#b45309"/>
          </linearGradient>
          <radialGradient id="helmetGrad_${uid}" cx="50%" cy="40%" r="55%">
            <stop offset="0%" stop-color="#f8fafc"/>
            <stop offset="65%" stop-color="#cbd5e1"/>
            <stop offset="100%" stop-color="#475569"/>
          </radialGradient>
        </defs>

        <!-- Bayang Jatuh 3D Motosikal -->
        <ellipse cx="32" cy="34" rx="11.5" ry="25" fill="rgba(2, 6, 23, 0.48)" />

        <!-- Tayar Hadapan & Belakang 3D -->
        <rect x="29" y="5" width="6" height="11" rx="3" fill="#0f172a" stroke="#94a3b8" stroke-width="1.1"/>
        <rect x="28.5" y="47" width="7" height="12" rx="3.2" fill="#0f172a" stroke="#94a3b8" stroke-width="1.1"/>

        <!-- Ekzos Sisi Kanan Perak -->
        <rect x="36.8" y="38" width="3.2" height="12" rx="1.5" fill="#94a3b8" stroke="#1e293b" stroke-width="0.8"/>

        <!-- Hendal (Handlebar) & Cermin Sisi Kiri/Kanan -->
        <path d="M16 21.5L26 20.5M48 21.5L38 20.5" stroke="#e2e8f0" stroke-width="2.6" stroke-linecap="round"/>
        <circle cx="15.5" cy="19.5" r="2.2" fill="#0f172a" stroke="#f8fafc" stroke-width="0.9"/>
        <circle cx="48.5" cy="19.5" r="2.2" fill="#0f172a" stroke="#f8fafc" stroke-width="0.9"/>

        <!-- Fairing Hadapan Aerodinamik & Tangki 3D -->
        <path d="M32 11L39.5 18.5C40.5 23 39.8 29 38.2 34L36.5 49.5C35.5 52 28.5 52 27.5 49.5L25.8 34C24.2 29 23.5 23 24.5 18.5L32 11Z" fill="url(#motoBody_${uid})" stroke="#ffffff" stroke-width="1.5" stroke-linejoin="round"/>

        <!-- Visor Windscreen Hadapan & Lampu LED -->
        <path d="M28.5 14.5L32 11.8L35.5 14.5L34.5 18.5H29.5L28.5 14.5Z" fill="#0f172a" stroke="#fef08a" stroke-width="0.9"/>
        <ellipse cx="32" cy="11.5" rx="2.6" ry="1.3" fill="#fef08a"/>

        <!-- Bahu Jaket & Topi Keledar 3D Penunggang -->
        <rect x="22.5" y="26.5" width="19" height="11" rx="5.5" fill="#1e293b" stroke="#f8fafc" stroke-width="1"/>
        <circle cx="32" cy="31.5" r="6.2" fill="url(#helmetGrad_${uid})" stroke="#0f172a" stroke-width="1.2"/>
        <!-- Visor Gelap Topi Keledar -->
        <path d="M27.2 29.2C29 27.2 35 27.2 36.8 29.2C36.2 31.2 27.8 31.2 27.2 29.2Z" fill="#0f172a"/>

        <!-- Tempat Duduk Belakang & Lampu Brek LED -->
        <rect x="29" y="39.5" width="6" height="7.5" rx="2.5" fill="#0f172a"/>
        <rect x="29.5" y="49.5" width="5" height="2" rx="1" fill="#ef4444"/>
      </svg>
    `;
  }

  // Model 3D Lori Kargo / Box Truck (Kabin putih aerodinamik 3D + Kontena Kargo Berusuk 3D)
  return `
    <svg width="60" height="60" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="lorryCab_${uid}" x1="18" y1="5" x2="46" y2="23" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="100%" stop-color="#cbd5e1"/>
        </linearGradient>
        <linearGradient id="lorryBox_${uid}" x1="15" y1="22" x2="49" y2="59" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#c084fc"/>
          <stop offset="45%" stop-color="#9333ea"/>
          <stop offset="100%" stop-color="#581c87"/>
        </linearGradient>
      </defs>

      <!-- Bayang Jatuh 3D Lori -->
      <ellipse cx="32" cy="34" rx="18" ry="28" fill="rgba(2, 6, 23, 0.5)" />

      <!-- 6 Tayar Lori (Gandar Hadapan & Gandar Berkembar Belakang) -->
      <rect x="14" y="10.5" width="4" height="8.5" rx="1.8" fill="#0f172a" stroke="#64748b" stroke-width="0.8"/>
      <rect x="46" y="10.5" width="4" height="8.5" rx="1.8" fill="#0f172a" stroke="#64748b" stroke-width="0.8"/>
      <rect x="13.5" y="38" width="4" height="8" rx="1.6" fill="#0f172a" stroke="#64748b" stroke-width="0.8"/>
      <rect x="46.5" y="38" width="4" height="8" rx="1.6" fill="#0f172a" stroke="#64748b" stroke-width="0.8"/>
      <rect x="13.5" y="47.5" width="4" height="8" rx="1.6" fill="#0f172a" stroke="#64748b" stroke-width="0.8"/>
      <rect x="46.5" y="47.5" width="4" height="8" rx="1.6" fill="#0f172a" stroke="#64748b" stroke-width="0.8"/>

      <!-- Cermin Sisi Panjang Lori -->
      <path d="M17.5 11.5L12 12.5V16.5L17.5 16" stroke="#e2e8f0" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M46.5 11.5L52 12.5V16.5L46.5 16" stroke="#e2e8f0" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>

      <!-- Kabin Pemandu Hadapan 3D -->
      <path d="M19.5 8.5C21 6.4 25.5 5.5 32 5.5C38.5 5.5 43 6.4 44.5 8.5C45.5 10 46 13 46 17.5V22H18V17.5C18 13 18.5 10 19.5 8.5Z" fill="url(#lorryCab_${uid})" stroke="#0f172a" stroke-width="1.4"/>

      <!-- Cermin Hadapan Kabin Lori -->
      <path d="M20 10.5C24 9.2 28 8.8 32 8.8C36 8.8 40 9.2 44 10.5L42.8 15.2H21.2L20 10.5Z" fill="#0f172a" stroke="#94a3b8" stroke-width="0.9"/>
      <!-- Deflektor Angin Aerodinamik Atas Bumbung Kabin -->
      <path d="M23 16.2H41L39.5 20.5H24.5L23 16.2Z" fill="#e2e8f0" stroke="#64748b" stroke-width="0.8"/>

      <!-- Kontena Kargo 3D Berusuk -->
      <rect x="16.5" y="21.5" width="31" height="36.5" rx="3" fill="url(#lorryBox_${uid})" stroke="#ffffff" stroke-width="1.6"/>
      <!-- Bevel Dalam Bumbung Kontena -->
      <rect x="19" y="24" width="26" height="31.5" rx="1.5" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1"/>
      <!-- Rusuk Struktur Bumbung Kargo 3D -->
      <line x1="19" y1="30" x2="45" y2="30" stroke="rgba(255,255,255,0.4)" stroke-width="1.2"/>
      <line x1="19" y1="36.5" x2="45" y2="36.5" stroke="rgba(255,255,255,0.4)" stroke-width="1.2"/>
      <line x1="19" y1="43" x2="45" y2="43" stroke="rgba(255,255,255,0.4)" stroke-width="1.2"/>
      <line x1="19" y1="49.5" x2="45" y2="49.5" stroke="rgba(255,255,255,0.4)" stroke-width="1.2"/>

      <!-- Lampu Hadapan Lori & Lampu Penanda Atas -->
      <rect x="19.5" y="6.2" width="5.5" height="2.2" rx="1" fill="#fef08a"/>
      <rect x="39" y="6.2" width="5.5" height="2.2" rx="1" fill="#fef08a"/>

      <!-- Lampu Belakang Kontena Lori -->
      <rect x="18" y="56.2" width="7" height="2.2" rx="1" fill="#ef4444"/>
      <rect x="39" y="56.2" width="7" height="2.2" rx="1" fill="#ef4444"/>
    </svg>
  `;
}

/**
 * Komponen Pratonton Vektor 3D Kenderaan untuk digunakan dalam pemilih "Pilihan Ikon Kenderaan"
 */
export function Vehicle3DSvgPreview({
  kind,
  size = 48,
  headingDeg = 0,
}: {
  kind: Supported3DVehicleKind;
  size?: number;
  headingDeg?: number;
}) {
  const uid = useMemo(
    () => `preview_${kind}_${Math.random().toString(36).slice(2, 7)}`,
    [kind]
  );
  const svgMarkup = useMemo(
    () => build3DVehicleSvgMarkup(kind, uid),
    [kind, uid]
  );

  return (
    <div
      className="relative flex items-center justify-center select-none"
      style={{
        width: size,
        height: size,
        transform: `rotate3d(0, 0, 1, ${headingDeg}deg)`,
        willChange: 'transform',
        transition: 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
      dangerouslySetInnerHTML={{ __html: svgMarkup }}
    />
  );
}

/**
 * Cipta Leaflet DivIcon bagi 3D Vehicle Marker (tanpa anak panah biru lalai).
 * Orientasi (bearing/heading) dikemas kini pada elemen dalaman `.derap-3d-vehicle-rotator`
 * menggunakan `rotate3d(...)` dengan `will-change: transform` dan hanya apabila perubahan > 5°.
 */
export function create3DVehicleLeafletIcon(
  initialHeadingDeg: number,
  vehicleIcon: DerapSettings['vehicleIcon'],
  vehicleType: DerapSettings['vehicleType'],
  navigating: boolean,
  batterySaverActive = false
) {
  const kind = resolve3DVehicleKind(vehicleIcon, vehicleType);
  const rotation = Number.isFinite(initialHeadingDeg) ? initialHeadingDeg : 0;
  const svgMarkup = build3DVehicleSvgMarkup(kind, `live_${kind}`);

  const headlightConeHtml =
    navigating && !batterySaverActive
      ? `<div style="position:absolute;top:-26px;left:50%;transform:translateX(-50%);width:48px;height:40px;background:radial-gradient(ellipse at 50% 100%, rgba(56,189,248,0.52) 0%, rgba(16,185,129,0.22) 55%, rgba(16,185,129,0) 100%);clip-path:polygon(50% 100%, 4% 0%, 96% 0%);pointer-events:none;"></div>`
      : '';

  const groundHaloColor =
    kind === 'default'
      ? 'rgba(16, 185, 129, 0.36)'
      : kind === 'car'
      ? 'rgba(56, 189, 248, 0.32)'
      : kind === 'mpv'
      ? 'rgba(6, 182, 212, 0.32)'
      : kind === 'motorcycle'
      ? 'rgba(245, 158, 11, 0.34)'
      : 'rgba(168, 85, 247, 0.32)';

  return L.divIcon({
    className: 'custom-div-icon',
    html: `
      <div class="derap-3d-vehicle-rotator" style="position:relative;width:68px;height:68px;display:flex;align-items:center;justify-content:center;transform:rotate3d(0,0,1,${rotation.toFixed(
        2
      )}deg);will-change:transform;transition:transform 260ms ease-out;">
        ${headlightConeHtml}
        <div style="position:absolute;width:48px;height:48px;border-radius:9999px;background:radial-gradient(circle, ${groundHaloColor} 0%, rgba(15,23,42,0) 72%);pointer-events:none;"></div>
        <div style="position:relative;z-index:2;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 6px 10px rgba(2,6,23,0.55));">
          ${svgMarkup}
        </div>
      </div>
    `,
    iconSize: [68, 68],
    iconAnchor: [34, 34],
    popupAnchor: [0, -28],
  });
}

interface Smooth3DVehicleMarkerProps {
  targetPosition: { lat: number; lon: number };
  targetBearingDeg: number;
  gps: GpsPosition | null;
  route: RouteData | null;
  navigating: boolean;
  isMapTouched: boolean;
  settings: DerapSettings;
  batterySaverActive?: boolean;
  maxNavigationZoom?: number;
  project3DLatLng?: ((lat: number, lon: number) => [number, number] | null) | null;
  register3DMarkerSync?: ((syncFn: (() => void) | null) => void) | null;
}

/**
 * Komponen Penanda Kenderaan 3D Masa Nyata dengan Pengoptimuman Suhu & Prestasi (Eco-Thermal Mode):
 * - Hanya mengemas kini posisi marker & kamera peta apabila pengguna bergerak > 3.5 meter (antara 3-5m)
 *   dan dihadkan maksimum sekali setiap 1.5 - 2 saat (1500ms).
 * - Hanya mengemas kini sudut putaran (`rotate3d(...)` dengan `will-change: transform`) jika perubahan darjah melebihi 5°.
 * - Mematikan gelung animasi `requestAnimationFrame` / `flyTo` / `panTo` yang berterusan semasa navigasi bergerak
 *   dan menghentikan kemas kini apabila skrin telefon dimatikan (`document.visibilitychange`).
 */
export function Smooth3DVehicleMarker({
  targetPosition,
  targetBearingDeg,
  gps,
  navigating,
  isMapTouched,
  settings,
  batterySaverActive = false,
  maxNavigationZoom = 19,
  project3DLatLng = null,
  register3DMarkerSync = null,
}: Smooth3DVehicleMarkerProps) {
  const map = useMap();
  const markerRef = useRef<L.Marker | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);
  const lastViewUpdateMsRef = useRef<number>(0);
  const isPageVisibleRef = useRef<boolean>(
    typeof document !== 'undefined' ? document.visibilityState === 'visible' : true
  );
  const isOfm3DMode = settings.mapType === 'ofm-3d';
  const project3DLatLngRef = useRef(project3DLatLng);
  project3DLatLngRef.current = project3DLatLng;

  const getProjectedDisplayPosition = (
    lat: number,
    lon: number
  ): [number, number] => {
    const projected = project3DLatLngRef.current?.(lat, lon);
    if (
      projected &&
      Number.isFinite(projected[0]) &&
      Number.isFinite(projected[1])
    ) {
      return projected;
    }
    return [lat, lon];
  };

  // Keadaan semasa (lat, lon, bearing)
  const animStateRef = useRef<{
    currentLat: number;
    currentLon: number;
    currentBearing: number;
    hasInitializedPosition: boolean;
  }>({
    currentLat: targetPosition.lat,
    currentLon: targetPosition.lon,
    currentBearing: targetBearingDeg,
    hasInitializedPosition: false,
  });

  // Pantau Page Visibility untuk menghentikan lukisan semula apabila skrin telefon dimatikan / di latar belakang
  useEffect(() => {
    const handleVisibilityChange = () => {
      isPageVisibleRef.current = document.visibilityState === 'visible';
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Daftar penyegerakan kedudukan penanda 3D supaya ikon sentiasa tepat di atas garisan laluan 3D walaupun ketika peta dipan/condong
  const syncRafRef = useRef<number | null>(null);
  useEffect(() => {
    if (!isOfm3DMode || !register3DMarkerSync) {
      return;
    }
    const syncMarkerProjection = () => {
      if (!isPageVisibleRef.current) return;
      if (syncRafRef.current !== null) return;
      syncRafRef.current = window.requestAnimationFrame(() => {
        syncRafRef.current = null;
        if (!isPageVisibleRef.current) return;
        const st = animStateRef.current;
        const displayPos = getProjectedDisplayPosition(
          st.currentLat,
          st.currentLon
        );
        markerRef.current?.setLatLng(displayPos);
        accuracyCircleRef.current?.setLatLng(displayPos);
      });
    };
    register3DMarkerSync(syncMarkerProjection);
    syncMarkerProjection();
    return () => {
      register3DMarkerSync(null);
      if (syncRafRef.current !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(syncRafRef.current);
        syncRafRef.current = null;
      }
    };
  }, [isOfm3DMode, register3DMarkerSync]);

  // Bina ikon Leaflet hanya apabila jenis ikon kenderaan atau mod navigasi berubah
  const vehicleKind = resolve3DVehicleKind(
    settings.vehicleIcon,
    settings.vehicleType
  );
  const memoizedIcon = useMemo(
    () =>
      create3DVehicleLeafletIcon(
        animStateRef.current.currentBearing,
        settings.vehicleIcon,
        settings.vehicleType,
        navigating,
        batterySaverActive
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vehicleKind, navigating, batterySaverActive]
  );

  // Fungsi untuk mengemas kini putaran DOM 3D Vehicle Marker secara langsung menggunakan rotate3d & will-change: transform
  const pendingRotationRafRef = useRef<number | null>(null);
  const applyDomRotation = (deg: number, force = false) => {
    if (!isPageVisibleRef.current) return;
    const st = animStateRef.current;
    const deltaDeg = Math.abs(shortestAngleDelta(st.currentBearing, deg));
    const minAngleStep = isOfm3DMode ? 2.5 : 5;
    if (!force && deltaDeg <= minAngleStep) {
      return;
    }
    st.currentBearing = deg;

    const applyToElement = () => {
      const markerEl = markerRef.current?.getElement();
      if (!markerEl) return false;
      const rotator = markerEl.querySelector(
        '.derap-3d-vehicle-rotator'
      ) as HTMLElement | null;
      if (!rotator) return false;
      rotator.style.willChange = 'transform';
      rotator.style.transform = `rotate3d(0, 0, 1, ${st.currentBearing.toFixed(2)}deg)`;
      return true;
    };

    if (!applyToElement() && typeof window !== 'undefined') {
      if (pendingRotationRafRef.current !== null) {
        window.cancelAnimationFrame(pendingRotationRafRef.current);
      }
      pendingRotationRafRef.current = window.requestAnimationFrame(() => {
        pendingRotationRafRef.current = null;
        applyToElement();
      });
    }
  };

  const trailingViewTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pendingRotationRafRef.current !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(pendingRotationRafRef.current);
      }
      if (trailingViewTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(trailingViewTimerRef.current);
      }
    };
  }, []);

  // Apabila koordinat GPS atau bearing sasaran baharu diterima:
  // Abaikan noise GPS (< 3.5 meter untuk mod biasa; < 1.5m untuk 3D supaya lancar & tidak membekukan WebGL)
  useEffect(() => {
    if (!isPageVisibleRef.current) return;

    const st = animStateRef.current;
    const movedMeters = getDistanceMeters(
      st.currentLat,
      st.currentLon,
      targetPosition.lat,
      targetPosition.lon
    );

    // Kira bearing pergerakan sebenar jika pengguna sedang bergerak antara dua titik GPS (> 3.5m)
    let effectiveTargetBearing = targetBearingDeg;
    if (
      !isOfm3DMode &&
      movedMeters >= 3.5 &&
      movedMeters <= 500 &&
      (gps?.heading === null || gps?.heading === undefined)
    ) {
      effectiveTargetBearing = calculateBearing(
        st.currentLat,
        st.currentLon,
        targetPosition.lat,
        targetPosition.lon
      );
    }

    const angleDelta = shortestAngleDelta(
      st.currentBearing,
      effectiveTargetBearing
    );
    const minAngleStep = isOfm3DMode ? 2.5 : 5;
    if (Math.abs(angleDelta) > minAngleStep || !st.hasInitializedPosition) {
      applyDomRotation(st.currentBearing + angleDelta, true);
    }

    const minMoveMeters = isOfm3DMode && navigating ? 1.5 : 3.0;
    // Abaikan perubahan GPS yang terlalu kecil selepas posisi awal ditetapkan,
    // kecuali jika pusat kamera peta telah hanyut > 18m dari kenderaan semasa navigasi
    const mapCenter = map.getCenter();
    const cameraDriftMeters =
      navigating && !isMapTouched
        ? getDistanceMeters(
            mapCenter.lat,
            mapCenter.lng,
            targetPosition.lat,
            targetPosition.lon
          )
        : 0;

    if (
      st.hasInitializedPosition &&
      movedMeters < minMoveMeters &&
      cameraDriftMeters < 18
    ) {
      return;
    }

    const commitPositionAndCamera = (lat: number, lon: number) => {
      lastViewUpdateMsRef.current = Date.now();
      st.hasInitializedPosition = true;
      st.currentLat = lat;
      st.currentLon = lon;

      const displayPos = getProjectedDisplayPosition(lat, lon);
      markerRef.current?.setLatLng(displayPos);
      accuracyCircleRef.current?.setLatLng(displayPos);

      // Semasa navigasi aktif dan peta tidak disentuh, kemas kini terus posisi peta tanpa animasi flyTo/panTo yang berat
      if (navigating && !isMapTouched) {
        map.setView([lat, lon], maxNavigationZoom, {
          animate: false,
        });
        if (isOfm3DMode) {
          const postViewPos = getProjectedDisplayPosition(lat, lon);
          markerRef.current?.setLatLng(postViewPos);
          accuracyCircleRef.current?.setLatLng(postViewPos);
        }
      }
    };

    const nowMs = Date.now();
    const minThrottleMs = isOfm3DMode
      ? navigating
        ? batterySaverActive
          ? 1100
          : 650
        : batterySaverActive
        ? 1100
        : 600
      : batterySaverActive
      ? 1800
      : 950;

    const elapsedMs = nowMs - lastViewUpdateMsRef.current;
    if (
      st.hasInitializedPosition &&
      movedMeters < 1500 &&
      cameraDriftMeters < 40 &&
      elapsedMs < minThrottleMs
    ) {
      if (trailingViewTimerRef.current !== null) {
        window.clearTimeout(trailingViewTimerRef.current);
      }
      const nextLat = targetPosition.lat;
      const nextLon = targetPosition.lon;
      trailingViewTimerRef.current = window.setTimeout(() => {
        trailingViewTimerRef.current = null;
        if (isPageVisibleRef.current) {
          commitPositionAndCamera(nextLat, nextLon);
        }
      }, Math.max(60, minThrottleMs - elapsedMs));
      return;
    }

    if (trailingViewTimerRef.current !== null) {
      window.clearTimeout(trailingViewTimerRef.current);
      trailingViewTimerRef.current = null;
    }

    commitPositionAndCamera(targetPosition.lat, targetPosition.lon);
  }, [
    targetPosition.lat,
    targetPosition.lon,
    targetBearingDeg,
    gps?.heading,
    navigating,
    isMapTouched,
    isOfm3DMode,
    batterySaverActive,
    maxNavigationZoom,
    map,
  ]);

  // Pastikan sudut putaran kekal apabila jenis ikon kenderaan ditukar oleh pengguna
  useEffect(() => {
    applyDomRotation(animStateRef.current.currentBearing, true);
  }, [memoizedIcon]);

  const renderedDisplayPos = useMemo<[number, number]>(
    () =>
      isOfm3DMode
        ? getProjectedDisplayPosition(
            animStateRef.current.currentLat,
            animStateRef.current.currentLon
          )
        : [animStateRef.current.currentLat, animStateRef.current.currentLon],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      isOfm3DMode,
      targetPosition.lat,
      targetPosition.lon,
      navigating,
      isMapTouched,
    ]
  );

  return (
    <>
      {gps?.accuracy && gps.accuracy < 500 && (
        <Circle
          ref={accuracyCircleRef}
          center={renderedDisplayPos}
          radius={gps.accuracy}
          pathOptions={{
            color: '#10b981',
            fillColor: '#10b981',
            fillOpacity: 0.1,
            weight: 1,
          }}
        />
      )}
      <Marker
        ref={markerRef}
        position={renderedDisplayPos}
        zIndexOffset={1000}
        icon={memoizedIcon}
      >
        <Popup>
          <div className="text-xs space-y-0.5">
            <strong className="text-emerald-700 block">
              3D Vehicle Marker ({settings.vehiclePlate || 'Derap'})
            </strong>
            <span className="text-slate-600 font-mono block">
              {targetPosition.lat.toFixed(5)}, {targetPosition.lon.toFixed(5)}
            </span>
            <span className="text-slate-500 text-[11px] block">
              Orientasi GPS: {Math.round(((targetBearingDeg % 360) + 360) % 360)}°
            </span>
          </div>
        </Popup>
      </Marker>
    </>
  );
}
