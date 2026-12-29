import * as L from 'leaflet';
import { Place } from '../types/navigation';

export type PetrolBrandId =
  | 'petronas'
  | 'shell'
  | 'petron'
  | 'bhp'
  | 'caltex'
  | 'five'
  | 'buraq'
  | 'generic';

export function detectPetrolBrand(place: Place): PetrolBrandId {
  const hay = `${place.shortName || ''} ${place.name || ''} ${
    place.subtitle || ''
  }`.toLowerCase();

  if (hay.includes('petronas') || hay.includes('mesra')) return 'petronas';
  if (hay.includes('shell')) return 'shell';
  if (hay.includes('petron')) return 'petron';
  if (hay.includes('bhp') || hay.includes('boustead')) return 'bhp';
  if (hay.includes('caltex')) return 'caltex';
  if (/\bfive\b|five petroleum|5 petroleum/.test(hay)) return 'five';
  if (hay.includes('buraq')) return 'buraq';
  return 'generic';
}

export function isLikelyPetrolPlace(place: Place, categoryId?: string): boolean {
  if (categoryId === 'gas' || categoryId === 'petrol') return true;
  return detectPetrolBrand(place) !== 'generic';
}

function buildPetrolBrandInnerHtml(brand: PetrolBrandId): {
  bg: string;
  border: string;
  svg: string;
  label: string;
} {
  switch (brand) {
    case 'petronas':
      return {
        bg: '#00A19B',
        border: '#ffffff',
        label: 'Petronas',
        svg: `
          <svg viewBox="0 0 32 32" width="22" height="22" xmlns="http://www.w3.org/2000/svg">
            <path d="M16 3.5C16 3.5 7.5 13 7.5 19.6C7.5 24.5 11.3 28.2 16 28.2C20.7 28.2 24.5 24.5 24.5 19.6C24.5 13 16 3.5 16 3.5Z" fill="#ffffff"/>
            <path d="M16 7.4C16 7.4 10.6 14 10.6 19.1C10.6 22.3 13 24.8 16 24.8C19 24.8 21.4 22.3 21.4 19.1C21.4 14 16 7.4 16 7.4Z" fill="#00A19B"/>
            <circle cx="16" cy="19.2" r="3.4" fill="#ffffff"/>
            <path d="M14.4 14.3L17.6 14.3L16 10.4Z" fill="#ffffff"/>
          </svg>
        `,
      };

    case 'shell':
      return {
        bg: '#FFD500',
        border: '#DD1D21',
        label: 'Shell',
        svg: `
          <svg viewBox="0 0 32 32" width="22" height="22" xmlns="http://www.w3.org/2000/svg">
            <path d="M16 5.2C10.2 5.2 5.4 9.5 4.8 15.2C4.5 18 6.4 20.6 8.9 21.5L10.3 25.6H21.7L23.1 21.5C25.6 20.6 27.5 18 27.2 15.2C26.6 9.5 21.8 5.2 16 5.2Z" fill="#FFD500" stroke="#DD1D21" stroke-width="2.4" stroke-linejoin="round"/>
            <path d="M16 6.8V21.5M16 21.5L10.2 9.4M16 21.5L21.8 9.4M16 21.5L6.8 14.6M16 21.5L25.2 14.6" stroke="#DD1D21" stroke-width="1.65" stroke-linecap="round"/>
          </svg>
        `,
      };

    case 'petron':
      return {
        bg: '#00529B',
        border: '#ffffff',
        label: 'Petron',
        svg: `
          <svg viewBox="0 0 32 32" width="22" height="22" xmlns="http://www.w3.org/2000/svg">
            <circle cx="16" cy="16" r="13.5" fill="#00529B"/>
            <path d="M16.2 4.5C22.4 4.5 26.8 8.8 26.8 14.4C26.8 19.6 22.7 23.4 16.8 23.4H13.4V27.2H8.6V4.5H16.2Z" fill="#E31837"/>
            <path d="M13.4 9.2V18.7H16.5C19.6 18.7 21.7 16.9 21.7 14C21.7 11.1 19.6 9.2 16.5 9.2H13.4Z" fill="#ffffff"/>
          </svg>
        `,
      };

    case 'bhp':
      return {
        bg: '#F36F21',
        border: '#ffffff',
        label: 'BHPetrol',
        svg: `
          <svg viewBox="0 0 36 32" width="26" height="22" xmlns="http://www.w3.org/2000/svg">
            <text x="18" y="21.5" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="13" letter-spacing="-0.6" fill="#ffffff">BHP</text>
          </svg>
        `,
      };

    case 'caltex':
      return {
        bg: '#ffffff',
        border: '#E11B22',
        label: 'Caltex',
        svg: `
          <svg viewBox="0 0 32 32" width="22" height="22" xmlns="http://www.w3.org/2000/svg">
            <circle cx="16" cy="16" r="12.5" fill="#ffffff" stroke="#E11B22" stroke-width="2.4"/>
            <polygon points="16,6.2 18.7,13.1 26,13.4 20.2,17.9 22.2,25 16,20.8 9.8,25 11.8,17.9 6,13.4 13.3,13.1" fill="#E11B22"/>
            <circle cx="16" cy="16.4" r="2.2" fill="#007A78"/>
          </svg>
        `,
      };

    case 'five':
      return {
        bg: '#1D4ED8',
        border: '#ffffff',
        label: 'Five',
        svg: `
          <svg viewBox="0 0 32 32" width="22" height="22" xmlns="http://www.w3.org/2000/svg">
            <circle cx="16" cy="16" r="13" fill="#1D4ED8"/>
            <text x="16" y="22.5" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="18" fill="#ffffff">5</text>
            <circle cx="23.5" cy="8.5" r="3" fill="#EF4444"/>
          </svg>
        `,
      };

    case 'buraq':
      return {
        bg: '#047857',
        border: '#FACC15',
        label: 'BuraqOil',
        svg: `
          <svg viewBox="0 0 36 32" width="24" height="22" xmlns="http://www.w3.org/2000/svg">
            <text x="18" y="21" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="13.5" fill="#FDE047">BQ</text>
          </svg>
        `,
      };

    default:
      return {
        bg: '#10b981',
        border: '#ffffff',
        label: 'Petrol',
        svg: `
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg">
            <path d="M3 22V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v17"/>
            <path d="M15 11h2a2 2 0 0 1 2 2v3a2 2 0 0 0 2 2 2 2 0 0 0 2-2V9.83a2 2 0 0 0-.59-1.42L19 5"/>
            <rect x="6" y="6" width="6" height="5" rx="1"/>
          </svg>
        `,
      };
  }
}

function buildCategoryPinInnerHtml(categoryId: string): {
  bg: string;
  border: string;
  svg: string;
} {
  switch (categoryId) {
    case 'restaurant':
    case 'warung':
      return {
        bg: '#f97316',
        border: '#ffffff',
        svg: `
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#ffffff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
            <path d="M4 12h16a8 8 0 0 1-16 0Z" fill="#ffffff"/>
            <path d="M7 8c0-1.2 1-1.6 1-2.8M12 8c0-1.2 1-1.6 1-2.8M17 8c0-1.2 1-1.6 1-2.8"/>
          </svg>
        `,
      };

    case 'mosque':
    case 'masjid':
      return {
        bg: '#059669',
        border: '#ffffff',
        svg: `
          <svg viewBox="0 0 24 24" width="18" height="18" fill="#ffffff">
            <path d="M12 3.2c.6 1.5 2.4 2.4 4.2 4.1 1.4 1.3 2.3 2.7 2.3 4.5H5.5c0-1.8.9-3.2 2.3-4.5 1.8-1.7 3.6-2.6 4.2-4.1ZM4 13.3h16v6.7H4v-6.7Zm6.3 6.7v-3.8c0-1 .8-1.8 1.7-1.8s1.7.8 1.7 1.8V20h-3.4Z"/>
          </svg>
        `,
      };

    case 'hospital_clinic':
    case 'klinik':
      return {
        bg: '#ef4444',
        border: '#ffffff',
        svg: `
          <svg viewBox="0 0 24 24" width="17" height="17" fill="#ffffff">
            <path d="M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5V4Z"/>
          </svg>
        `,
      };

    case 'atm':
      return {
        bg: '#2563eb',
        border: '#ffffff',
        svg: `
          <svg viewBox="0 0 32 24" width="22" height="17">
            <text x="16" y="16.5" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="11.5" fill="#ffffff">ATM</text>
          </svg>
        `,
      };

    case 'bank':
      return {
        bg: '#1d4ed8',
        border: '#ffffff',
        svg: `
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="#ffffff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 21h18M4 10h16M5 6l7-3 7 3M6 10v8M10 10v8M14 10v8M18 10v8"/>
          </svg>
        `,
      };

    case 'ev_charging':
    case 'ev':
      return {
        bg: '#0ea5e9',
        border: '#ffffff',
        svg: `
          <svg viewBox="0 0 24 24" width="18" height="18" fill="#ffffff">
            <path d="M13 2 4.5 13.2h6.2L9.8 22l9.7-11.8h-6.3L13 2Z"/>
          </svg>
        `,
      };

    case 'toilet':
    case 'tandas':
      return {
        bg: '#0d9488',
        border: '#ffffff',
        svg: `
          <svg viewBox="0 0 32 24" width="22" height="17">
            <text x="16" y="16.5" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="12" fill="#ffffff">WC</text>
          </svg>
        `,
      };

    case 'groceries':
    case 'runcit':
      return {
        bg: '#16a34a',
        border: '#ffffff',
        svg: `
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="#ffffff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="9" cy="20" r="1.5"/>
            <circle cx="18" cy="20" r="1.5"/>
            <path d="M2 3h3l2.4 11.2a2 2 0 0 0 2 1.6h8.2a2 2 0 0 0 1.9-1.5L21 7H6"/>
          </svg>
        `,
      };

    case 'shopping':
      return {
        bg: '#9333ea',
        border: '#ffffff',
        svg: `
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="#ffffff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
            <path d="M6 8h12l1 12H5L6 8Z"/>
            <path d="M9 8V6a3 3 0 0 1 6 0v2"/>
          </svg>
        `,
      };

    case 'hotel':
      return {
        bg: '#4f46e5',
        border: '#ffffff',
        svg: `
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="#ffffff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 7v11M21 18v-6a3 3 0 0 0-3-3H3M3 14h18"/>
            <circle cx="7.5" cy="10.5" r="1.5" fill="#ffffff"/>
          </svg>
        `,
      };

    case 'workshop':
    case 'bengkel':
      return {
        bg: '#475569',
        border: '#ffffff',
        svg: `
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="#ffffff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
            <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z"/>
          </svg>
        `,
      };

    case 'attraction':
    case 'tarikan':
      return {
        bg: '#d97706',
        border: '#ffffff',
        svg: `
          <svg viewBox="0 0 24 24" width="17" height="17" fill="#ffffff">
            <polygon points="12,2.5 14.9,8.7 21.7,9.5 16.6,14.2 18,20.9 12,17.5 6,20.9 7.4,14.2 2.3,9.5 9.1,8.7"/>
          </svg>
        `,
      };

    default:
      return {
        bg: '#0284c7',
        border: '#ffffff',
        svg: `
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 21s-6-5.7-6-10a6 6 0 1 1 12 0c0 4.3-6 10-6 10Z"/>
            <circle cx="12" cy="11" r="2" fill="#ffffff"/>
          </svg>
        `,
      };
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function createMapPoiMarkerIcon(
  place: Place,
  categoryId: string,
  counterRotationDeg: number = 0,
  showLabel: boolean = true
): L.DivIcon {
  const isPetrol = isLikelyPetrolPlace(place, categoryId);
  const brand = isPetrol ? detectPetrolBrand(place) : null;
  const style = brand
    ? buildPetrolBrandInnerHtml(brand)
    : buildCategoryPinInnerHtml(categoryId);

  const rawTitle = (place.shortName || place.name || '').split(',')[0].trim();
  const shortLabel =
    rawTitle.length > 18 ? `${rawTitle.slice(0, 17).trim()}…` : rawTitle;

  const badgeSize = isPetrol ? 34 : 30;
  const labelHtml =
    showLabel && shortLabel
      ? `<div style="margin-top:2px;max-width:116px;padding:1px 5px;border-radius:6px;background:rgba(255,255,255,0.92);color:#0f172a;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:700;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 1px 4px rgba(15,23,42,0.22);border:1px solid rgba(148,163,184,0.35);text-align:center;">${escapeHtml(
          shortLabel
        )}</div>`
      : '';

  return L.divIcon({
    className: 'custom-div-icon',
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;transform:rotate(${counterRotationDeg}deg);pointer-events:auto;">
        <div style="width:${badgeSize}px;height:${badgeSize}px;border-radius:9999px;background:${style.bg};border:2.5px solid ${style.border};box-shadow:0 3px 10px rgba(15,23,42,0.35);display:flex;align-items:center;justify-content:center;overflow:hidden;">
          ${style.svg}
        </div>
        <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:6px solid ${style.border};margin-top:-1px;filter:drop-shadow(0 2px 2px rgba(15,23,42,0.25));"></div>
        ${labelHtml}
      </div>
    `,
    iconSize: [120, showLabel ? 56 : 42],
    iconAnchor: [60, badgeSize + 5],
    popupAnchor: [0, -(badgeSize + 4)],
  });
}
