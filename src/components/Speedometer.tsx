import { AlertTriangle } from 'lucide-react';

interface SpeedometerProps {
  speedKmh: number;
  speedLimitKmh?: number;
  onClick?: () => void;
  ariaExpanded?: boolean;
  compact?: boolean;
}

/**
 * Komponen Visual Speedometer Moden Derap + Papan Tanda HAD Laju Malaysia (HAD 90)
 * Menukar bulatan kelajuan kepada merah menyala dengan pil amaran "Had Laju" apabila melebihi had.
 */
export function Speedometer({
  speedKmh,
  speedLimitKmh = 90,
  onClick,
  ariaExpanded,
  compact = false,
}: SpeedometerProps) {
  const displaySpeed = Math.max(0, Math.round(speedKmh));
  const isOverspeed = displaySpeed > speedLimitKmh;

  const dialSizeClass = compact
    ? 'w-[58px] h-[58px] sm:w-[64px] sm:h-[64px]'
    : 'w-[64px] h-[64px] sm:w-[70px] sm:h-[70px]';

  const limitSizeClass = compact
    ? 'w-[44px] h-[44px] sm:w-[48px] sm:h-[48px]'
    : 'w-[48px] h-[48px] sm:w-[52px] sm:h-[52px]';

  const DialWrapper = onClick ? 'button' : 'div';

  return (
    <div
      className="relative flex flex-col items-start gap-1.5 select-none pointer-events-auto"
      aria-label={`Kelajuan semasa ${displaySpeed} kilometer sejam, had laju ${speedLimitKmh}`}
    >
      {/* Pil Amaran Merah "Had Laju" apabila kelajuan melebihi had */}
      {isOverspeed && (
        <div
          role="alert"
          className="inline-flex items-center gap-1.5 rounded-full bg-[#dc2626] px-3 py-1 text-[11px] sm:text-xs font-extrabold text-white shadow-lg shadow-red-600/40 animate-in fade-in zoom-in-95 duration-150"
        >
          <AlertTriangle size={13} className="shrink-0 stroke-[2.5]" />
          <span>Had Laju</span>
        </div>
      )}

      <div className="flex items-end gap-2">
        {/* Dial Speedometer Bulat */}
        <DialWrapper
          {...(onClick
            ? {
                type: 'button' as const,
                onClick,
                'aria-expanded': ariaExpanded,
                title:
                  'Speedometer (Tekan untuk tukar paparan peta 2D / 3D / Normal)',
              }
            : {})}
          className={`${dialSizeClass} rounded-full flex flex-col items-center justify-center border-[2.5px] border-white/90 transition-all ${
            onClick ? 'cursor-pointer active:scale-95' : ''
          } ${
            isOverspeed
              ? 'bg-gradient-to-b from-[#d9382e] via-[#c42a22] to-[#9b1b15] text-white shadow-[0_8px_24px_rgba(220,38,38,0.5)] ring-2 ring-red-400/50'
              : 'derap-speedometer-dial-normal bg-gradient-to-b from-[#334155] via-[#1e293b] to-[#0f172a] text-white shadow-[0_8px_22px_rgba(15,23,42,0.45)]'
          }`}
        >
          <span
            className={`${
              compact ? 'text-[22px] sm:text-2xl' : 'text-2xl sm:text-[26px]'
            } font-extrabold tabular-nums leading-none tracking-tight text-white`}
          >
            {displaySpeed}
          </span>
          <span className="text-[9.5px] font-bold tracking-wide text-white/85 mt-0.5 leading-none">
            km/j
          </span>
        </DialWrapper>

        {/* Papan Tanda Bulat Had Laju Malaysia (HAD 90) */}
        <div
          aria-label={`Had laju ${speedLimitKmh} km/j`}
          className={`derap-theme-preserve ${limitSizeClass} rounded-full bg-white border-[3.5px] border-[#dc2626] text-slate-950 shadow-[0_6px_18px_rgba(15,23,42,0.28)] flex flex-col items-center justify-center shrink-0`}
        >
          <span className="text-[7.5px] sm:text-[8px] font-extrabold uppercase tracking-wider text-slate-700 leading-none">
            HAD
          </span>
          <span className="text-sm sm:text-base font-black tabular-nums leading-tight text-slate-950">
            {speedLimitKmh}
          </span>
        </div>
      </div>
    </div>
  );
}
