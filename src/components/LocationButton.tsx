import { useState } from 'react';
import { LocateFixed, Minus, Moon, Plus, Sun } from 'lucide-react';

interface LocationButtonProps {
  onLocateMe: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onOpenMapPicker?: () => void;
  onRecenterMap: () => void;
  hasGps: boolean;
  isFollowingGps: boolean;
  navigating: boolean;
  isNightMode?: boolean;
  onToggleNightMode?: () => void;
  bottomOffsetClass?: string;
}

export function LocationButton({
  onLocateMe,
  onZoomIn,
  onZoomOut,
  onOpenMapPicker,
  onRecenterMap,
  hasGps,
  isFollowingGps,
  navigating,
  isNightMode = false,
  onToggleNightMode,
  bottomOffsetClass,
}: LocationButtonProps) {
  const [isCenteringPulse, setIsCenteringPulse] = useState(false);

  const handleRecenterClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setIsCenteringPulse(true);
    window.setTimeout(() => setIsCenteringPulse(false), 380);

    if (navigating) {
      onRecenterMap();
    } else {
      onLocateMe();
    }
  };

  const defaultPositionClass = navigating
    ? 'bottom-28 landscape:bottom-5'
    : 'bottom-[340px] sm:bottom-[350px] landscape:bottom-5';

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      className={`derap-theme-surface derap-map-controls fixed right-3 sm:right-4 z-20 flex flex-col items-center gap-2.5 transition-all duration-200 ${
        bottomOffsetClass || defaultPositionClass
      }`}
    >
      {/* Butang Mod Siang / Malam (Ikon Matahari / Bulan Kuning Emas dalam Bulatan Gelap) */}
      {onToggleNightMode && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleNightMode();
          }}
          title={
            isNightMode
              ? 'Mod Malam Aktif (Tekan untuk Mod Siang)'
              : 'Mod Siang Aktif (Tekan untuk Mod Malam)'
          }
          aria-label={isNightMode ? 'Tukar ke Mod Siang' : 'Tukar ke Mod Malam'}
          aria-pressed={isNightMode}
          className="flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full bg-[#111a27]/95 backdrop-blur-md text-amber-400 border border-white/10 shadow-[0_8px_22px_rgba(15,23,42,0.42)] hover:bg-[#1a2638] active:scale-95 transition-all cursor-pointer"
        >
          {isNightMode ? (
            <Moon size={20} className="stroke-[2.2]" />
          ) : (
            <Sun size={21} className="stroke-[2.2]" />
          )}
        </button>
      )}

      {/* Kapsul Menegak Zum Masuk (+) & Zum Keluar (-) */}
      <div className="flex flex-col items-center rounded-full bg-[#111a27]/95 backdrop-blur-md border border-white/10 shadow-[0_8px_22px_rgba(15,23,42,0.42)] overflow-hidden divide-y divide-white/10">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onZoomIn();
          }}
          title="Zum Masuk"
          aria-label="Zum Masuk"
          className="flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center text-white hover:bg-white/10 active:scale-90 transition-all cursor-pointer"
        >
          <Plus size={20} strokeWidth={2.8} />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onZoomOut();
          }}
          title="Zum Keluar"
          aria-label="Zum Keluar"
          className="flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center text-white hover:bg-white/10 active:scale-90 transition-all cursor-pointer"
        >
          <Minus size={20} strokeWidth={2.8} />
        </button>
      </div>

      {/* Butang Lokasi Semasa / Recenter GPS (Bulatan Gelap Ikon Biru Langit) */}
      <button
        type="button"
        onClick={handleRecenterClick}
        title={
          navigating
            ? 'Kembali ke Lokasi Saya (Tengah Skrin)'
            : 'Lokasi Semasa Saya (Tengah Skrin)'
        }
        aria-label="Kembali ke Lokasi Semasa Saya"
        className={`flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full shadow-[0_8px_22px_rgba(15,23,42,0.42)] border transition-all active:scale-90 cursor-pointer ${
          (hasGps || navigating) && isFollowingGps
            ? 'bg-[#111a27]/95 text-[#00a6fb] border-[#00a6fb]/60 hover:bg-[#1a2638]'
            : 'bg-[#111a27]/95 text-slate-300 border-white/10 hover:bg-[#1a2638] hover:text-white'
        } ${isCenteringPulse ? 'ring-4 ring-sky-400/50 scale-95' : ''}`}
      >
        <LocateFixed
          size={21}
          className={`transition-transform duration-300 ${
            isCenteringPulse ? 'rotate-90 scale-110' : ''
          }`}
        />
      </button>
    </div>
  );
}
