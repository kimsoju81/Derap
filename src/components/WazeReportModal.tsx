import { ReactNode } from 'react';
import { LocalReport, ReportCategory } from '../types/navigation';

interface WazeReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddReport: (category: ReportCategory, subtype: string, label: string) => void;
  onClearReports: () => void;
  reports: LocalReport[];
  activeCoordLabel: string;
  rewardPoints?: number;
}

interface ReportItemConfig {
  id: ReportCategory;
  label: string;
  subtype: string;
  renderIcon: () => ReactNode;
}

function TrafficIconSvg() {
  return (
    <svg viewBox="0 0 100 100" className="w-[42px] h-[42px] sm:w-[46px] sm:h-[46px]">
      {/* Anak panah melengkung atas */}
      <path
        d="M 18 46 A 33 33 0 0 1 56 17"
        fill="none"
        stroke="#111827"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <path
        d="M 18 46 A 33 33 0 0 1 56 17"
        fill="none"
        stroke="#ef4444"
        strokeWidth="3.8"
        strokeLinecap="round"
      />
      <polygon
        points="63,16 51,11 53,24"
        fill="#ef4444"
        stroke="#111827"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />

      {/* Kereta Kuning (Belakang Kanan) */}
      <g transform="translate(34, 22)">
        <path
          d="M 8 18 L 13 9 C 15 6 27 6 29 9 L 34 18 Z"
          fill="#facc15"
          stroke="#111827"
          strokeWidth="2.8"
          strokeLinejoin="round"
        />
        <rect
          x="4"
          y="16"
          width="34"
          height="13"
          rx="6"
          fill="#facc15"
          stroke="#111827"
          strokeWidth="2.8"
        />
        <circle cx="11" cy="29" r="3.5" fill="#111827" />
        <circle cx="31" cy="29" r="3.5" fill="#111827" />
      </g>

      {/* Kereta Jingga (Tengah) */}
      <g transform="translate(23, 31)">
        <path
          d="M 8 18 L 13 9 C 15 6 27 6 29 9 L 34 18 Z"
          fill="#f97316"
          stroke="#111827"
          strokeWidth="2.8"
          strokeLinejoin="round"
        />
        <rect
          x="4"
          y="16"
          width="34"
          height="13"
          rx="6"
          fill="#f97316"
          stroke="#111827"
          strokeWidth="2.8"
        />
        <circle cx="11" cy="29" r="3.5" fill="#111827" />
        <circle cx="31" cy="29" r="3.5" fill="#111827" />
      </g>

      {/* Kereta Merah (Hadapan Kiri) */}
      <g transform="translate(12, 40)">
        <path
          d="M 8 18 L 13 9 C 15 6 27 6 29 9 L 34 18 Z"
          fill="#ef4444"
          stroke="#111827"
          strokeWidth="2.8"
          strokeLinejoin="round"
        />
        <rect
          x="4"
          y="16"
          width="34"
          height="13"
          rx="6"
          fill="#ef4444"
          stroke="#111827"
          strokeWidth="2.8"
        />
        <circle cx="11" cy="29" r="3.8" fill="#111827" />
        <circle cx="31" cy="29" r="3.8" fill="#111827" />
      </g>

      {/* Anak panah melengkung bawah */}
      <path
        d="M 82 54 A 33 33 0 0 1 46 82"
        fill="none"
        stroke="#111827"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <path
        d="M 82 54 A 33 33 0 0 1 46 82"
        fill="none"
        stroke="#ef4444"
        strokeWidth="3.8"
        strokeLinecap="round"
      />
      <polygon
        points="38,82 50,76 48,89"
        fill="#ef4444"
        stroke="#111827"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PoliceIconSvg() {
  return (
    <svg viewBox="0 0 100 100" className="w-[42px] h-[42px] sm:w-[46px] sm:h-[46px]">
      {/* Muka Polis */}
      <path
        d="M 28 52 C 28 73 40 82 50 82 C 60 82 72 73 72 52 Z"
        fill="#fbd3b4"
        stroke="#111827"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      {/* Senyuman */}
      <path
        d="M 43 68 Q 50 73 57 68"
        fill="none"
        stroke="#111827"
        strokeWidth="2.8"
        strokeLinecap="round"
      />

      {/* Topi Polis Biru */}
      <path
        d="M 20 35 C 20 20 36 16 50 16 C 64 16 80 20 80 35 L 73 46 L 27 46 Z"
        fill="#2b579a"
        stroke="#111827"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      {/* Jalur Topi */}
      <rect
        x="26"
        y="42"
        width="48"
        height="7"
        rx="2"
        fill="#1e3a8a"
        stroke="#111827"
        strokeWidth="2.8"
      />
      {/* Visor Gelap Topi */}
      <path
        d="M 26 49 Q 50 62 74 49 Q 72 58 50 58 Q 28 58 26 49 Z"
        fill="#1e293b"
        stroke="#111827"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      {/* Lencana Emas Polis */}
      <path
        d="M 50 22 L 56 25 L 55 33 C 55 36 50 39 50 39 C 50 39 45 36 45 33 L 44 25 Z"
        fill="#facc15"
        stroke="#111827"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function AccidentIconSvg() {
  return (
    <svg viewBox="0 0 100 100" className="w-[42px] h-[42px] sm:w-[46px] sm:h-[46px]">
      {/* Kereta Kiri */}
      <g transform="rotate(8 30 55)">
        <path
          d="M 10 52 L 16 41 C 18 38 32 38 35 41 L 40 50 L 40 60 L 8 60 C 6 60 6 52 10 52 Z"
          fill="#7c90a0"
          stroke="#111827"
          strokeWidth="2.8"
          strokeLinejoin="round"
        />
        <path
          d="M 16 50 L 20 43 L 32 43 L 35 50 Z"
          fill="#cbd5e1"
          stroke="#111827"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <circle cx="18" cy="61" r="4.5" fill="#111827" />
      </g>

      {/* Kereta Kanan */}
      <g transform="rotate(-8 70 55)">
        <path
          d="M 90 52 L 84 41 C 82 38 68 38 65 41 L 60 50 L 60 60 L 92 60 C 94 60 94 52 90 52 Z"
          fill="#7c90a0"
          stroke="#111827"
          strokeWidth="2.8"
          strokeLinejoin="round"
        />
        <path
          d="M 84 50 L 80 43 L 68 43 L 65 50 Z"
          fill="#cbd5e1"
          stroke="#111827"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <circle cx="82" cy="61" r="4.5" fill="#111827" />
      </g>

      {/* Letupan / Impak Kemalangan di Tengah */}
      <polygon
        points="50,18 55,32 67,24 60,38 74,44 60,51 68,65 54,59 50,74 45,59 32,65 40,51 26,44 40,38 33,24 45,32"
        fill="#f59e0b"
        stroke="#111827"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <polygon
        points="50,27 53,36 61,32 57,41 65,45 57,50 61,58 53,54 50,64 47,54 39,58 43,50 35,45 43,41 39,32 47,36"
        fill="#fde047"
      />
    </svg>
  );
}

function HazardIconSvg() {
  return (
    <svg viewBox="0 0 100 100" className="w-[42px] h-[42px] sm:w-[46px] sm:h-[46px]">
      <path
        d="M 45 20 C 47.5 15.5 52.5 15.5 55 20 L 84 71 C 86.5 75.5 83.2 81 78 81 L 22 81 C 16.8 81 13.5 75.5 16 71 Z"
        fill="#facc15"
        stroke="#111827"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      <rect
        x="46.5"
        y="35"
        width="7"
        height="24"
        rx="3.5"
        fill="#64748b"
        stroke="#111827"
        strokeWidth="2.5"
      />
      <circle
        cx="50"
        cy="69"
        r="4.2"
        fill="#64748b"
        stroke="#111827"
        strokeWidth="2.5"
      />
    </svg>
  );
}

function GasPriceIconSvg() {
  return (
    <svg viewBox="0 0 100 100" className="w-[42px] h-[42px] sm:w-[46px] sm:h-[46px]">
      {/* Badan Pam Minyak */}
      <rect
        x="31"
        y="24"
        width="30"
        height="52"
        rx="4"
        fill="#e5e7eb"
        stroke="#111827"
        strokeWidth="2.8"
      />
      {/* Skrin Pam */}
      <rect
        x="36"
        y="29"
        width="20"
        height="13"
        rx="2"
        fill="#ffffff"
        stroke="#111827"
        strokeWidth="2.4"
      />
      {/* Tapak Pam */}
      <rect
        x="26"
        y="75"
        width="40"
        height="6"
        rx="2"
        fill="#9ca3af"
        stroke="#111827"
        strokeWidth="2.6"
      />
      {/* Tulisan RM pada Pam */}
      <text
        x="46"
        y="58"
        textAnchor="middle"
        fill="#111827"
        fontSize="12"
        fontWeight="900"
        fontFamily="Arial, sans-serif"
      >
        RM
      </text>

      {/* Hos & Nozel Pam di Kanan */}
      <path
        d="M 61 42 L 69 42 L 69 62 C 69 66 64 66 64 61 L 64 50"
        fill="none"
        stroke="#111827"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Tanda Harga Kuning RM di Atas Kanan */}
      <g transform="translate(65, 16) rotate(32)">
        <rect
          x="0"
          y="0"
          width="24"
          height="14"
          rx="2.5"
          fill="#facc15"
          stroke="#111827"
          strokeWidth="2.2"
        />
        <text
          x="12"
          y="10.5"
          textAnchor="middle"
          fill="#111827"
          fontSize="8.5"
          fontWeight="900"
          fontFamily="Arial, sans-serif"
        >
          RM
        </text>
      </g>

      {/* Syiling Emas $ di Kiri Bawah */}
      <circle
        cx="26"
        cy="66"
        r="12"
        fill="#facc15"
        stroke="#111827"
        strokeWidth="2.8"
      />
      <text
        x="26"
        y="71"
        textAnchor="middle"
        fill="#111827"
        fontSize="15"
        fontWeight="900"
        fontFamily="Arial, sans-serif"
      >
        $
      </text>
    </svg>
  );
}

function MapIssueIconSvg() {
  return (
    <svg viewBox="0 0 100 100" className="w-[42px] h-[42px] sm:w-[46px] sm:h-[46px]">
      {/* Peta Berlipat Hijau/Biru */}
      <polygon
        points="14,50 36,44 60,52 84,45 90,74 62,82 38,73 18,79"
        fill="#4ade80"
        stroke="#111827"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <polygon
        points="36,44 60,52 62,82 38,73"
        fill="#86efac"
        stroke="#111827"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <polygon
        points="60,52 84,45 90,74 62,82"
        fill="#38bdf8"
        stroke="#111827"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />

      {/* Siluet Semenanjung Putih di Atas Peta */}
      <path
        d="M 22 25 L 30 22 L 35 28 L 41 26 L 46 37 L 54 48 L 57 62 L 50 74 L 40 66 L 31 54 L 27 40 L 21 33 Z"
        fill="#ffffff"
        stroke="#111827"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />

      {/* Pin Lokasi Merah dengan Tanda Seru ! */}
      <path
        d="M 69 20 C 59 20 53 28 53 37 C 53 49 69 64 69 64 C 69 64 85 49 85 37 C 85 28 79 20 69 20 Z"
        fill="#ef4444"
        stroke="#111827"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      <rect
        x="67"
        y="27"
        width="4"
        height="13"
        rx="2"
        fill="#ffffff"
        stroke="#111827"
        strokeWidth="1.5"
      />
      <circle
        cx="69"
        cy="45"
        r="2.4"
        fill="#ffffff"
        stroke="#111827"
        strokeWidth="1.5"
      />
    </svg>
  );
}

function CameraIconSvg() {
  return (
    <svg viewBox="0 0 100 100" className="w-[42px] h-[42px] sm:w-[46px] sm:h-[46px]">
      {/* Tiang Kamera Bawah */}
      <rect
        x="43"
        y="62"
        width="10"
        height="22"
        fill="#d1d5db"
        stroke="#111827"
        strokeWidth="2.6"
      />
      <rect
        x="39"
        y="56"
        width="18"
        height="7"
        rx="1.5"
        fill="#9ca3af"
        stroke="#111827"
        strokeWidth="2.6"
      />

      {/* Lensa Kanan Kamera */}
      <rect
        x="66"
        y="31"
        width="7"
        height="20"
        rx="1.5"
        fill="#d1d5db"
        stroke="#111827"
        strokeWidth="2.6"
      />
      <rect
        x="73"
        y="34"
        width="5"
        height="14"
        rx="1"
        fill="#9ca3af"
        stroke="#111827"
        strokeWidth="2.6"
      />

      {/* Badan Utama Kamera Kelabu */}
      <rect
        x="27"
        y="24"
        width="40"
        height="34"
        rx="6"
        fill="#9ca3af"
        stroke="#111827"
        strokeWidth="2.8"
      />
      {/* Bulatan Sensor & Lampu Kamera */}
      <circle
        cx="40"
        cy="44"
        r="6"
        fill="#d1d5db"
        stroke="#111827"
        strokeWidth="2.6"
      />
      <circle cx="57" cy="33" r="2.2" fill="#111827" />
    </svg>
  );
}

function RoadClosedIconSvg() {
  return (
    <svg viewBox="0 0 100 100" className="w-[42px] h-[42px] sm:w-[46px] sm:h-[46px]">
      {/* Kaki Tiang Kiri & Kanan */}
      <rect
        x="27"
        y="48"
        width="7"
        height="30"
        fill="#d1d5db"
        stroke="#111827"
        strokeWidth="2.6"
      />
      <rect
        x="66"
        y="48"
        width="7"
        height="30"
        fill="#d1d5db"
        stroke="#111827"
        strokeWidth="2.6"
      />
      {/* Tapak Kaki */}
      <rect
        x="22"
        y="76"
        width="17"
        height="5"
        rx="1.5"
        fill="#d1d5db"
        stroke="#111827"
        strokeWidth="2.6"
      />
      <rect
        x="61"
        y="76"
        width="17"
        height="5"
        rx="1.5"
        fill="#d1d5db"
        stroke="#111827"
        strokeWidth="2.6"
      />

      {/* Papan Penghadang Belang Jingga & Putih */}
      <defs>
        <clipPath id="barrierClip">
          <rect x="17" y="27" width="66" height="23" rx="3" />
        </clipPath>
      </defs>
      <g clipPath="url(#barrierClip)">
        <rect x="17" y="27" width="66" height="23" fill="#f97316" />
        <polygon points="12,50 28,27 38,27 22,50" fill="#ffffff" stroke="#111827" strokeWidth="2.4" />
        <polygon points="34,50 50,27 60,27 44,50" fill="#ffffff" stroke="#111827" strokeWidth="2.4" />
        <polygon points="56,50 72,27 82,27 66,50" fill="#ffffff" stroke="#111827" strokeWidth="2.4" />
      </g>
      <rect
        x="17"
        y="27"
        width="66"
        height="23"
        rx="3"
        fill="none"
        stroke="#111827"
        strokeWidth="2.8"
      />
    </svg>
  );
}

const TOP_SIX_REPORTS: ReportItemConfig[] = [
  {
    id: 'traffic',
    label: 'Trafik',
    subtype: 'traffic-heavy',
    renderIcon: () => <TrafficIconSvg />,
  },
  {
    id: 'police',
    label: 'Polis',
    subtype: 'police-roadblock',
    renderIcon: () => <PoliceIconSvg />,
  },
  {
    id: 'accident',
    label: 'Kemalangan',
    subtype: 'accident-major',
    renderIcon: () => <AccidentIconSvg />,
  },
  {
    id: 'hazard',
    label: 'Bahaya',
    subtype: 'hazard-pothole',
    renderIcon: () => <HazardIconSvg />,
  },
  {
    id: 'gas_price',
    label: 'Harga Minyak',
    subtype: 'gas-price',
    renderIcon: () => <GasPriceIconSvg />,
  },
  {
    id: 'map_issue',
    label: 'Masalah Peta',
    subtype: 'map-issue',
    renderIcon: () => <MapIssueIconSvg />,
  },
];

const BOTTOM_TWO_REPORTS: ReportItemConfig[] = [
  {
    id: 'camera',
    label: 'Kamera',
    subtype: 'speed-camera',
    renderIcon: () => <CameraIconSvg />,
  },
  {
    id: 'road_closed',
    label: 'Tutup Jalan',
    subtype: 'road-closed',
    renderIcon: () => <RoadClosedIconSvg />,
  },
];

export function WazeReportModal({
  isOpen,
  onClose,
  onAddReport,
}: WazeReportModalProps) {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Send a report"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[280px] sm:max-w-[295px] rounded-2xl bg-gradient-to-b from-[#4c4e52]/95 to-[#383a3e]/95 px-3.5 py-4.5 shadow-2xl border border-white/10 animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Tajuk Utama Seperti Dalam Gambar (Dikecilkan 35%) */}
        <h2 className="text-center text-base sm:text-lg font-bold text-white tracking-tight mb-4">
          Send a report
        </h2>

        {/* Baris 1 & 2: Grid 3 Lajur (Trafik, Polis, Kemalangan, Bahaya, Harga Minyak, Masalah Peta) */}
        <div className="grid grid-cols-3 gap-x-2.5 gap-y-4 justify-items-center">
          {TOP_SIX_REPORTS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onAddReport(item.id, item.subtype, item.label);
                onClose();
              }}
              className="group flex flex-col items-center focus:outline-none cursor-pointer"
            >
              <div className="w-[62px] h-[62px] sm:w-[68px] sm:h-[68px] rounded-full bg-white shadow-md flex items-center justify-center group-hover:scale-105 group-active:scale-95 transition-transform">
                {item.renderIcon()}
              </div>
              <span className="mt-1.5 text-[11px] sm:text-[12px] font-medium text-white text-center leading-tight">
                {item.label}
              </span>
            </button>
          ))}
        </div>

        {/* Baris 3: 2 Butang Di Tengah (Kamera, Tutup Jalan) */}
        <div className="mt-4 flex items-start justify-center gap-6 sm:gap-8">
          {BOTTOM_TWO_REPORTS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onAddReport(item.id, item.subtype, item.label);
                onClose();
              }}
              className="group flex flex-col items-center focus:outline-none cursor-pointer"
            >
              <div className="w-[62px] h-[62px] sm:w-[68px] sm:h-[68px] rounded-full bg-white shadow-md flex items-center justify-center group-hover:scale-105 group-active:scale-95 transition-transform">
                {item.renderIcon()}
              </div>
              <span className="mt-1.5 text-[11px] sm:text-[12px] font-medium text-white text-center leading-tight">
                {item.label}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
