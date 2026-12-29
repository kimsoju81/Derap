import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  Maximize2,
  Navigation,
  PictureInPicture2,
  X,
} from 'lucide-react';
import { GpsPosition, ManeuverType, RouteData, RouteStep } from '../types/navigation';
import { formatDistance, formatDuration } from '../services/routing';
import { ManeuverIcon } from './ManeuverIcon';

interface FloatingNavMiniWindowProps {
  navigating: boolean;
  route: RouteData | null;
  stepIndex: number;
  distanceToNextTurn: number | null;
  gps: GpsPosition | null;
  isFullMapScreen: boolean;
  suppressOverlay?: boolean;
  onMaximize: () => void;
  onStopNavigation: () => void;
}

/**
 * Lukiskan simbol anak panah manuver pada Canvas untuk Web Picture-in-Picture
 */
function drawManeuverCanvasArrow(
  ctx: CanvasRenderingContext2D,
  type: ManeuverType
) {
  ctx.save();
  ctx.strokeStyle = '#38bdf8'; // Sky blue
  ctx.fillStyle = '#38bdf8';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (type) {
    case 'turn-left':
    case 'turn-sharp-left': {
      ctx.beginPath();
      ctx.moveTo(35, 45);
      ctx.lineTo(35, -5);
      ctx.arcTo(35, -35, 0, -35, 30);
      ctx.lineTo(-40, -35);
      ctx.stroke();

      // Kepala anak panah
      ctx.beginPath();
      ctx.moveTo(-45, -35);
      ctx.lineTo(-25, -55);
      ctx.lineTo(-25, -15);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'turn-right':
    case 'turn-sharp-right': {
      ctx.beginPath();
      ctx.moveTo(-35, 45);
      ctx.lineTo(-35, -5);
      ctx.arcTo(-35, -35, 0, -35, 30);
      ctx.lineTo(40, -35);
      ctx.stroke();

      // Kepala anak panah
      ctx.beginPath();
      ctx.moveTo(45, -35);
      ctx.lineTo(25, -55);
      ctx.lineTo(25, -15);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'turn-slight-left': {
      ctx.beginPath();
      ctx.moveTo(25, 45);
      ctx.lineTo(25, 5);
      ctx.lineTo(-30, -35);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-35, -40);
      ctx.lineTo(-10, -45);
      ctx.lineTo(-30, -15);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'turn-slight-right': {
      ctx.beginPath();
      ctx.moveTo(-25, 45);
      ctx.lineTo(-25, 5);
      ctx.lineTo(30, -35);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(35, -40);
      ctx.lineTo(30, -15);
      ctx.lineTo(10, -45);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'uturn': {
      ctx.beginPath();
      ctx.moveTo(25, 45);
      ctx.lineTo(25, -15);
      ctx.arc(0, -15, 25, 0, Math.PI, true);
      ctx.lineTo(-25, 35);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-25, 45);
      ctx.lineTo(-40, 20);
      ctx.lineTo(-10, 20);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'roundabout': {
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(0, 0, 35, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, 45);
      ctx.lineTo(0, 25);
      ctx.stroke();
      break;
    }

    case 'arrive': {
      ctx.fillStyle = '#10b981';
      ctx.strokeStyle = '#10b981';
      ctx.beginPath();
      ctx.arc(0, 0, 45, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(-20, 0);
      ctx.lineTo(-5, 18);
      ctx.lineTo(25, -15);
      ctx.stroke();
      break;
    }

    case 'straight':
    case 'depart':
    default: {
      ctx.beginPath();
      ctx.moveTo(0, 45);
      ctx.lineTo(0, -35);
      ctx.stroke();

      // Kepala anak panah lurus
      ctx.beginPath();
      ctx.moveTo(0, -48);
      ctx.lineTo(-24, -18);
      ctx.lineTo(24, -18);
      ctx.closePath();
      ctx.fill();
      break;
    }
  }

  ctx.restore();
}

export function FloatingNavMiniWindow({
  navigating,
  route,
  stepIndex,
  distanceToNextTurn,
  gps,
  isFullMapScreen,
  suppressOverlay = false,
  onMaximize,
  onStopNavigation,
}: FloatingNavMiniWindowProps) {
  // Rujukan Canvas & Video untuk Web Picture-in-Picture
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [isPipActive, setIsPipActive] = useState(false);

  // Kedudukan Mini-Window Terapung (Draggable Coordinates)
  const [position, setPosition] = useState<{ x: number; y: number }>(() => {
    if (typeof window !== 'undefined') {
      const initX = Math.max(12, window.innerWidth - 180);
      const initY = Math.max(68, window.innerHeight - 250);
      return { x: initX, y: initY };
    }
    return { x: 200, y: 350 };
  });

  const [isDragging, setIsDragging] = useState(false);
  const dragOffsetRef = useRef<{ offsetX: number; offsetY: number }>({
    offsetX: 0,
    offsetY: 0,
  });

  const currentStep = route?.steps?.[stepIndex] || route?.steps?.[0];
  const speedKmh = Math.round(gps?.speedKmh ?? 0);

  // Format Jarak & Masa
  const distText =
    distanceToNextTurn !== null
      ? distanceToNextTurn >= 1000
        ? `${(distanceToNextTurn / 1000).toFixed(1)} km`
        : `${Math.round(distanceToNextTurn)} m`
      : currentStep
      ? currentStep.distance >= 1000
        ? `${(currentStep.distance / 1000).toFixed(1)} km`
        : `${Math.round(currentStep.distance)} m`
      : '0 m';

  const instructionText =
    currentStep?.instruction || route?.summaryName || 'Terus memandu';

  // Lukiskan data penting ke canvas untuk dialirkan ke Video PiP
  const renderNavCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !navigating || !route) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;

    // Latar Belakang Kontras Tinggi
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, w, h);

    // Bar Atas
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 0, w, 76);

    // Titik Hijau Navigasi Aktif
    ctx.fillStyle = '#10b981';
    ctx.beginPath();
    ctx.arc(38, 38, 11, 0, Math.PI * 2);
    ctx.fill();

    // Tajuk Aplikasi
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('DERAP NAVIGASI', 62, 47);

    // Baki Masa & Jarak
    const remDuration = formatDuration(route.duration);
    const remDist = formatDistance(route.distance);
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${remDuration} • ${remDist}`, w - 24, 47);

    // Simbol Anak Panah Manuver Arah
    ctx.save();
    ctx.translate(w / 2, 175);
    drawManeuverCanvasArrow(ctx, currentStep?.maneuverType || 'straight');
    ctx.restore();

    // Jarak ke Simpang (Besar & Jelas)
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 64px sans-serif';
    ctx.fillText(distText, w / 2, 290);

    // Nama Jalan / Arahan Belokan Seterusnya
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 26px sans-serif';
    const truncatedInst =
      instructionText.length > 32
        ? `${instructionText.slice(0, 30)}...`
        : instructionText;
    ctx.fillText(truncatedInst, w / 2, 345);

    // Kad Bawah: Kelajuan Semasa & Lencana Always on Front
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(24, 385, w - 48, 102, 20);
    ctx.fill();
    ctx.stroke();

    // Kelajuan Semasa
    ctx.textAlign = 'left';
    ctx.fillStyle = '#22c55e'; // Neon Green
    ctx.font = 'bold 50px sans-serif';
    ctx.fillText(`${speedKmh}`, 48, 455);
    ctx.font = 'bold 22px sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('km/j', 128, 452);

    // Lencana Always On Front
    ctx.textAlign = 'right';
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 21px sans-serif';
    ctx.fillText('★ ALWAYS ON FRONT', w - 48, 450);
  }, [navigating, route, currentStep, distText, instructionText, speedKmh]);

  // Pastikan elemen <video> tersembunyi TIDAK sekali-kali mencetuskan ikon Cast / Remote Playback / Second Screen
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    try {
      (video as HTMLVideoElement & { disableRemotePlayback?: boolean }).disableRemotePlayback = true;
      video.setAttribute('disableRemotePlayback', '');
      video.setAttribute('x-webkit-airplay', 'deny');
    } catch {
      // Abaikan jika pelayar tidak menyokong atribut ini
    }
  }, [isFullMapScreen, suppressOverlay, navigating]);

  // Sambungkan aliran kanvas ke video hanya apabila PiP benar-benar diminta (elakkan ikon Cast/mirror semasa memilih peta)
  const ensurePipStreamReady = useCallback(async () => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return false;
    renderNavCanvas();
    if (!streamRef.current) {
      try {
        const stream = canvas.captureStream(12);
        streamRef.current = stream;
        video.srcObject = stream;
      } catch {
        return false;
      }
    }
    try {
      (video as HTMLVideoElement & { disableRemotePlayback?: boolean }).disableRemotePlayback = true;
      await video.play().catch(() => {});
      return true;
    } catch {
      return false;
    }
  }, [renderNavCanvas]);

  // Kemas kini lukisan kanvas hanya apabila PiP aktif atau tetingkap mini sedang dipaparkan
  useEffect(() => {
    if (!navigating || !route || suppressOverlay) return;
    if (isPipActive || !isFullMapScreen) {
      renderNavCanvas();
    }
  }, [navigating, route, suppressOverlay, isPipActive, isFullMapScreen, stepIndex, distanceToNextTurn, speedKmh, renderNavCanvas]);

  // Pantau acara Web Picture-in-Picture status
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const handleEnterPip = () => setIsPipActive(true);
    const handleLeavePip = () => setIsPipActive(false);

    video.addEventListener('enterpictureinpicture', handleEnterPip);
    video.addEventListener('leavepictureinpicture', handleLeavePip);

    return () => {
      video.removeEventListener('enterpictureinpicture', handleEnterPip);
      video.removeEventListener('leavepictureinpicture', handleLeavePip);
    };
  }, []);

  // Mekanisme 3: Apabila pengguna menekan Home atau bertukar app (visibilitychange -> hidden),
  // aktifkan videoElement.requestPictureInPicture() secara automatik (kecuali apabila modal Pilih Peta sedang dibuka)
  useEffect(() => {
    const handleVisibilityChange = async () => {
      if (!navigating || !route || suppressOverlay) return;

      if (document.visibilityState === 'hidden') {
        try {
          if (
            typeof document !== 'undefined' &&
            document.pictureInPictureEnabled &&
            videoRef.current &&
            document.pictureInPictureElement !== videoRef.current
          ) {
            const ready = await ensurePipStreamReady();
            if (ready) {
              await videoRef.current.requestPictureInPicture();
            }
          }
        } catch {
          // sesetengah pelayar memerlukan interaksi pengguna langsung terdahulu
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [navigating, route, suppressOverlay, ensurePipStreamReady]);

  // Butang togol PiP manual untuk kemudahan pemandu
  const handleToggleNativePip = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (videoRef.current && document.pictureInPictureEnabled) {
        const ready = await ensurePipStreamReady();
        if (ready) {
          await videoRef.current.requestPictureInPicture();
        }
      }
    } catch (err) {
      console.warn('Gagal memulakan Picture-in-Picture:', err);
    }
  };

  // Mekanisme Drag & Drop Kotak Mini Menggunakan Sentuhan Jari (touchmove) & Tetikus (pointermove)
  const handlePointerDown = (clientX: number, clientY: number) => {
    setIsDragging(true);
    dragOffsetRef.current = {
      offsetX: clientX - position.x,
      offsetY: clientY - position.y,
    };
  };

  const handlePointerMove = (clientX: number, clientY: number) => {
    if (!isDragging) return;
    const maxX = window.innerWidth - 176;
    const maxY = window.innerHeight - 236;
    const newX = Math.max(8, Math.min(maxX, clientX - dragOffsetRef.current.offsetX));
    const newY = Math.max(8, Math.min(maxY, clientY - dragOffsetRef.current.offsetY));
    setPosition({ x: newX, y: newY });
  };

  const handlePointerUp = () => {
    setIsDragging(false);
  };

  // Pastikan kedudukan sentiasa dalam viewport sekiranya orientasi skrin berubah
  useEffect(() => {
    const handleResize = () => {
      setPosition((prev) => ({
        x: Math.max(8, Math.min(window.innerWidth - 176, prev.x)),
        y: Math.max(8, Math.min(window.innerHeight - 236, prev.y)),
      }));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Mekanisme 1: Sembunyikan Semasa Peta Penuh atau apabila modal Pilih Peta sedang dibuka
  if (isFullMapScreen || suppressOverlay || !navigating || !route) {
    return (
      <>
        {/* Elemen tersembunyi untuk Web Picture-in-Picture (Remote Playback / Cast dimatikan) */}
        <canvas
          ref={canvasRef}
          width={512}
          height={512}
          className="hidden"
          aria-hidden="true"
        />
        <video
          ref={videoRef}
          playsInline
          muted
          disableRemotePlayback
          className="hidden"
          aria-hidden="true"
        />
      </>
    );
  }

  // Mekanisme 2: Tetingkap Mini Terapung (Draggable Mini-Map / Floating Mini-Window)
  // z-index: 9999, saiz sekitar 160px x 220px, rounded-2xl, border kontras tinggi
  return (
    <>
      {/* Kanvas & Video tersembunyi untuk sokongan Web Picture-in-Picture (Remote Playback / Cast dimatikan) */}
      <canvas
        ref={canvasRef}
        width={512}
        height={512}
        className="hidden"
        aria-hidden="true"
      />
      <video
        ref={videoRef}
        playsInline
        muted
        disableRemotePlayback
        className="hidden"
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-label="Tetingkap Mini Navigasi Terapung"
        style={{
          transform: `translate3d(${position.x}px, ${position.y}px, 0)`,
          touchAction: 'none',
        }}
        className={`fixed top-0 left-0 z-[9999] w-[164px] h-[228px] rounded-2xl bg-slate-950 text-white border-2 border-white dark:border-white shadow-2xl flex flex-col justify-between overflow-hidden select-none transition-shadow ${
          isDragging ? 'shadow-emerald-500/30 scale-[1.02] opacity-95 ring-2 ring-emerald-400' : ''
        }`}
        onTouchStart={(e) => {
          if (e.touches && e.touches.length === 1) {
            handlePointerDown(e.touches[0].clientX, e.touches[0].clientY);
          }
        }}
        onTouchMove={(e) => {
          if (e.touches && e.touches.length === 1) {
            handlePointerMove(e.touches[0].clientX, e.touches[0].clientY);
          }
        }}
        onTouchEnd={handlePointerUp}
        onTouchCancel={handlePointerUp}
        onMouseDown={(e) => handlePointerDown(e.clientX, e.clientY)}
        onMouseMove={(e) => handlePointerMove(e.clientX, e.clientY)}
        onMouseUp={handlePointerUp}
      >
        {/* Bar Atas: Drag Handle, PiP & Kawalan */}
        <div className="px-2.5 pt-2 pb-1 bg-slate-900 border-b border-slate-800 flex items-center justify-between cursor-grab active:cursor-grabbing">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
            <span className="text-[11px] font-black uppercase tracking-wider text-slate-200 truncate">
              Derap PiP
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Butang Web Picture-in-Picture */}
            <button
              type="button"
              onClick={handleToggleNativePip}
              title={isPipActive ? 'Tutup PiP Skrin' : 'Picture-in-Picture (Always on Front)'}
              aria-label="Picture-in-Picture"
              className={`p-1 rounded-md transition-colors ${
                isPipActive
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              <PictureInPicture2 size={13} />
            </button>

            {/* Butang Buka Peta Penuh */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onMaximize();
              }}
              title="Buka Peta Navigasi Penuh"
              aria-label="Buka Penuh"
              className="p-1 rounded-md text-emerald-400 hover:text-emerald-300 hover:bg-slate-800 transition-colors"
            >
              <Maximize2 size={13} />
            </button>

            {/* Butang Henti Navigasi */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onStopNavigation();
              }}
              title="Tamatkan Navigasi"
              aria-label="Tutup"
              className="p-1 rounded-md text-slate-400 hover:text-red-400 hover:bg-slate-800 transition-colors"
            >
              <X size={13} />
            </button>
          </div>
        </div>

        {/* Bahagian Tengah: Anak Panah Manuver & Jarak ke Simpang */}
        <div
          onClick={onMaximize}
          className="flex-1 flex flex-col items-center justify-center p-2 text-center cursor-pointer hover:bg-slate-900/60 transition-colors min-h-0"
        >
          <div className="w-11 h-11 rounded-xl bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400 mb-1 shrink-0">
            <ManeuverIcon
              type={currentStep?.maneuverType || 'straight'}
              size={24}
              className="text-white drop-shadow-xs"
            />
          </div>

          {/* Jarak ke simpang (cth: '460 m') */}
          <div className="text-xl font-black text-white leading-tight tracking-tight">
            {distText}
          </div>

          {/* Nama jalan seterusnya */}
          <p className="text-[11px] font-semibold text-slate-300 line-clamp-1 mt-0.5 px-1">
            {instructionText}
          </p>
        </div>

        {/* Bar Bawah: Kelajuan Semasa & Ketuk untuk Kembang */}
        <div
          onClick={onMaximize}
          className="px-2.5 py-1.5 bg-slate-900 border-t border-slate-800 flex items-center justify-between gap-1 text-[11px] font-bold cursor-pointer hover:bg-slate-800/80 transition-colors"
        >
          {/* Kelajuan Semasa */}
          <div className="flex items-center gap-1 text-emerald-400">
            <span className="text-xs font-black">{speedKmh}</span>
            <span className="text-[9px] text-slate-400 uppercase">km/j</span>
          </div>

          {/* Baki masa atau butang kembang */}
          <div className="flex items-center gap-1 text-slate-300">
            <span>{formatDuration(route.duration)}</span>
            <ExternalLink size={10} className="text-slate-400" />
          </div>
        </div>
      </div>
    </>
  );
}
