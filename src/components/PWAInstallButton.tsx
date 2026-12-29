import React, { useState } from 'react';
import { Bell, Download, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    pushPermission,
    install,
    enablePushNotifications,
  } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  return (
    <div className="p-3.5 rounded-2xl bg-sky-50/90 border border-sky-200 space-y-2.5">
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0">
          <p className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
            <Smartphone size={15} className="text-[#0284c7] shrink-0" />
            <span>Aplikasi Web Progresif (PWA) Derap</span>
          </p>
          <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
            {isInstalled
              ? 'Derap sedang berjalan dalam mod aplikasi terpasang (standalone).'
              : 'Pasang Derap ke skrin utama untuk akses pantas, mod luar talian, Background Sync & notifikasi latar belakang.'}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {!isInstalled && isInstallable && (
          <button
            type="button"
            onClick={() => {
              void install();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#00a6fb] hover:bg-[#0284c7] px-3.5 py-2 text-xs font-extrabold text-white shadow-sm transition-colors cursor-pointer"
          >
            <Download size={14} />
            <span>Pasang Aplikasi Derap</span>
          </button>
        )}

        {!isInstalled && !isInstallable && isIOS && (
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-300 bg-white hover:bg-sky-50 px-3.5 py-2 text-xs font-extrabold text-slate-800 transition-colors cursor-pointer"
          >
            <Download size={14} className="text-[#0284c7]" />
            <span>Pasang di iPhone / iPad</span>
          </button>
        )}

        {pushPermission !== 'unsupported' && pushPermission !== 'granted' && (
          <button
            type="button"
            onClick={() => {
              void enablePushNotifications();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 transition-colors cursor-pointer"
          >
            <Bell size={14} className="text-[#0284c7]" />
            <span>Aktifkan Notifikasi Push</span>
          </button>
        )}

        {pushPermission === 'granted' && (
          <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-100 text-emerald-800 px-3 py-1.5 text-[11px] font-bold">
            <Bell size={13} />
            <span>Notifikasi Push Aktif</span>
          </span>
        )}
      </div>

      {showIOSGuide && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl border border-slate-200 space-y-3">
            <h3 className="text-base font-extrabold text-slate-900">
              Pasang Derap di iPhone / iPad
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              1. Ketuk butang <strong>Kongsi (Share)</strong> pada bar bawah pelayar Safari.
              <br />
              2. Tatal ke bawah dan pilih <strong>Tambah ke Skrin Utama (Add to Home Screen)</strong>.
              <br />
              3. Ketuk <strong>Tambah</strong> untuk melancarkan Derap seperti aplikasi natif.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full rounded-xl bg-[#00a6fb] hover:bg-[#0284c7] py-2.5 text-xs font-extrabold text-white transition-colors cursor-pointer"
            >
              Faham
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
