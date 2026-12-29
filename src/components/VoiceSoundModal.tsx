import { useState } from 'react';
import {
  Check,
  Download,
  Globe,
  Loader2,
  Play,
  User,
  Volume2,
  X,
} from 'lucide-react';
import {
  DerapSettings,
  VoiceLanguageType,
  VoicePromptLengthType,
} from '../types/navigation';
import {
  downloadVoicePack,
  getVoicePackSampleText,
  speakTurnByTurn,
  VOICE_PACKS,
  VoicePackInfo,
} from '../utils/voiceGuidance';

interface VoiceSoundModalProps {
  isOpen: boolean;
  onClose: () => void;
  voiceEnabled: boolean;
  onToggleVoice: () => void;
  onTestVoice: () => void;
  settings: DerapSettings;
  onUpdateSettings: (partial: Partial<DerapSettings>) => void;
}

export function VoiceSoundModal({
  isOpen,
  onClose,
  voiceEnabled,
  onToggleVoice,
  onTestVoice,
  settings,
  onUpdateSettings,
}: VoiceSoundModalProps) {
  const [downloadingPackId, setDownloadingPackId] = useState<string | null>(
    null
  );
  const [downloadProgress, setDownloadProgress] = useState<number>(0);

  if (!isOpen) return null;

  const selectedLang: VoiceLanguageType = settings.voiceLanguage || 'ms';
  const selectedGender = settings.voiceGender || 'female';
  const selectedPromptLength: VoicePromptLengthType =
    settings.voicePromptLength || 'full';
  const downloadedPacks = settings.downloadedVoicePacks || ['ms-female'];
  const filteredPacks = VOICE_PACKS.filter(
    (pack) => pack.language === selectedLang
  );

  async function handleDownloadAndActivatePack(pack: VoicePackInfo) {
    if (downloadingPackId) return;
    setDownloadingPackId(pack.id);
    setDownloadProgress(10);

    try {
      await downloadVoicePack(pack, (pct) => {
        setDownloadProgress(pct);
      });

      const updatedPacks = Array.from(new Set([...downloadedPacks, pack.id]));
      onUpdateSettings({
        voiceLanguage: pack.language,
        voiceGender: pack.gender,
        downloadedVoicePacks: updatedPacks,
      });
      if (!voiceEnabled) {
        onToggleVoice();
      }
    } finally {
      setDownloadingPackId(null);
      setDownloadProgress(0);
    }
  }

  function handleSelectDownloadedPack(pack: VoicePackInfo) {
    onUpdateSettings({
      voiceLanguage: pack.language,
      voiceGender: pack.gender,
    });
    if (!voiceEnabled) {
      onToggleVoice();
    }
    speakTurnByTurn(getVoicePackSampleText(pack, selectedPromptLength), {
      lang: pack.language,
      gender: pack.gender,
      chimeType: 'turn',
    });
  }

  return (
    <div
      data-allow-horizontal-scroll="true"
      onClick={onClose}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className="pointer-events-auto fixed inset-0 z-[1300] flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[88dvh] text-slate-900"
      >
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#e9f5fe] border-b border-sky-100 text-slate-900 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-white text-[#00a6fb] flex items-center justify-center shadow-xs">
              <Volume2 size={19} />
            </div>
            <h2 className="text-base sm:text-lg font-extrabold leading-tight">
              Bunyi &amp; Suara Turn-by-Turn
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup menu bunyi"
            className="w-9 h-9 rounded-full bg-white hover:bg-slate-100 text-slate-700 flex items-center justify-center shadow-xs cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-3.5 overflow-y-auto overscroll-y-contain touch-pan-y [-webkit-overflow-scrolling:touch]">
          <div className="flex items-center justify-between p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
            <p className="text-sm sm:text-base font-bold text-slate-900">
              Suara Arahan Belokan
            </p>
            <button
              type="button"
              onClick={onToggleVoice}
              className={`px-4 py-2 rounded-full text-xs sm:text-sm font-extrabold transition-colors shrink-0 ml-3 cursor-pointer ${
                voiceEnabled
                  ? 'bg-[#00a6fb] text-white shadow-xs'
                  : 'bg-slate-200 text-slate-700'
              }`}
            >
              {voiceEnabled ? 'AKTIF' : 'BISU'}
            </button>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                Mod Arahan Suara
              </span>
              <span className="text-xs font-bold text-[#0077b6] bg-sky-100 px-2.5 py-0.5 rounded-full">
                {selectedPromptLength === 'short'
                  ? 'Arahan Pendek'
                  : 'Arahan Penuh'}
              </span>
            </div>

            <div
              role="tablist"
              aria-label="Tab Mod Arahan Suara"
              className="grid grid-cols-2 gap-2 p-1 rounded-full bg-slate-200/70"
            >
              <button
                type="button"
                role="tab"
                aria-selected={selectedPromptLength === 'full'}
                onClick={() =>
                  onUpdateSettings({ voicePromptLength: 'full' })
                }
                className={`min-h-[40px] px-3 py-1.5 rounded-full text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  selectedPromptLength === 'full'
                    ? 'bg-[#00a6fb] text-white shadow-sm'
                    : 'text-slate-700 hover:bg-white/70'
                }`}
              >
                {selectedPromptLength === 'full' && <Check size={15} />}
                <span>Arahan Penuh</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={selectedPromptLength === 'short'}
                onClick={() =>
                  onUpdateSettings({ voicePromptLength: 'short' })
                }
                className={`min-h-[40px] px-3 py-1.5 rounded-full text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  selectedPromptLength === 'short'
                    ? 'bg-[#00a6fb] text-white shadow-sm'
                    : 'text-slate-700 hover:bg-white/70'
                }`}
              >
                {selectedPromptLength === 'short' && <Check size={15} />}
                <span>Arahan Pendek</span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-600">
              <Globe size={15} className="text-[#00a6fb]" />
              <span>Pilihan Bahasa Suara</span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[
                { code: 'ms' as VoiceLanguageType, label: 'Melayu' },
                { code: 'en' as VoiceLanguageType, label: 'Inggeris' },
                { code: 'zh' as VoiceLanguageType, label: 'Mandarin' },
              ].map((langOpt) => {
                const isLangSelected = selectedLang === langOpt.code;
                return (
                  <button
                    key={langOpt.code}
                    type="button"
                    onClick={() =>
                      onUpdateSettings({ voiceLanguage: langOpt.code })
                    }
                    className={`py-2.5 px-2 rounded-2xl border-2 text-center transition-all cursor-pointer ${
                      isLangSelected
                        ? 'border-[#00a6fb] bg-sky-50 text-[#0077b6]'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <span className="text-sm font-extrabold block">
                      {langOpt.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                Suara Lelaki &amp; Perempuan
              </span>
              <span className="text-xs font-semibold text-[#0077b6]">
                {downloadedPacks.length} Pek Sedia
              </span>
            </div>

            {filteredPacks.map((pack) => {
              const isDownloaded = downloadedPacks.includes(pack.id);
              const isActiveVoice =
                selectedLang === pack.language &&
                selectedGender === pack.gender;
              const isDownloadingThis = downloadingPackId === pack.id;

              return (
                <div
                  key={pack.id}
                  className={`p-3.5 rounded-2xl border-2 transition-all space-y-2.5 ${
                    isActiveVoice
                      ? 'border-[#00a6fb] bg-sky-50/40'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 font-bold ${
                          pack.gender === 'male'
                            ? 'bg-sky-100 text-sky-700'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        <User size={18} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-extrabold text-slate-900">
                            {pack.genderLabel}
                          </span>
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                            {pack.sizeMb}
                          </span>
                          {isActiveVoice && (
                            <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-[#00a6fb] text-white">
                              Digunakan
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isDownloaded ? (
                        <button
                          type="button"
                          onClick={() => handleSelectDownloadedPack(pack)}
                          className={`px-3 py-1.5 rounded-full text-xs font-extrabold transition-colors cursor-pointer ${
                            isActiveVoice
                              ? 'bg-[#00a6fb] text-white'
                              : 'bg-slate-900 hover:bg-slate-800 text-white'
                          }`}
                        >
                          {isActiveVoice ? 'Aktif' : 'Pilih'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(downloadingPackId)}
                          onClick={() => handleDownloadAndActivatePack(pack)}
                          className="px-3 py-1.5 rounded-full bg-[#00a6fb] hover:bg-sky-500 text-white text-xs font-extrabold flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                        >
                          {isDownloadingThis ? (
                            <>
                              <Loader2 size={13} className="animate-spin" />
                              <span>{downloadProgress}%</span>
                            </>
                          ) : (
                            <>
                              <Download size={13} />
                              <span>Muat Turun</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onTestVoice}
            className="w-full min-h-[44px] rounded-full bg-[#00a6fb] hover:bg-sky-500 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-md shadow-sky-500/25 cursor-pointer"
          >
            <Play size={16} className="fill-current" />
            <span>Uji Suara Turn-by-Turn Sekarang</span>
          </button>
        </div>
      </div>
    </div>
  );
}
