import {
  ManeuverType,
  RouteStep,
  VoiceGenderType,
  VoiceLanguageType,
  VoicePromptLengthType,
} from '../types/navigation';

export interface VoicePackInfo {
  id: string;
  language: VoiceLanguageType;
  languageLabel: string;
  gender: VoiceGenderType;
  genderLabel: string;
  speakerName: string;
  sizeMb: string;
  sampleText: string;
  sampleTextShort: string;
}

export const VOICE_PACKS: VoicePackInfo[] = [
  {
    id: 'ms-female',
    language: 'ms',
    languageLabel: 'Bahasa Melayu',
    gender: 'female',
    genderLabel: 'Suara Perempuan',
    speakerName: 'Aisyah (Melayu · Perempuan)',
    sizeMb: '4.2 MB',
    sampleText:
      'Dalam dua ratus meter, belok kiri. Pandu dengan selamat bersama Derap.',
    sampleTextShort: 'Dua ratus meter, belok kiri.',
  },
  {
    id: 'ms-male',
    language: 'ms',
    languageLabel: 'Bahasa Melayu',
    gender: 'male',
    genderLabel: 'Suara Lelaki',
    speakerName: 'Hakim (Melayu · Lelaki)',
    sizeMb: '4.4 MB',
    sampleText:
      'Dalam dua ratus meter, belok kiri. Pandu dengan selamat bersama Derap.',
    sampleTextShort: 'Dua ratus meter, belok kiri.',
  },
  {
    id: 'en-female',
    language: 'en',
    languageLabel: 'Bahasa Inggeris (English)',
    gender: 'female',
    genderLabel: 'Suara Perempuan',
    speakerName: 'Sarah (English · Female)',
    sizeMb: '4.1 MB',
    sampleText:
      'In two hundred meters, turn left. Drive safely with Derap navigation.',
    sampleTextShort: 'Two hundred meters, turn left.',
  },
  {
    id: 'en-male',
    language: 'en',
    languageLabel: 'Bahasa Inggeris (English)',
    gender: 'male',
    genderLabel: 'Suara Lelaki',
    speakerName: 'Daniel (English · Male)',
    sizeMb: '4.3 MB',
    sampleText:
      'In two hundred meters, turn left. Drive safely with Derap navigation.',
    sampleTextShort: 'Two hundred meters, turn left.',
  },
  {
    id: 'zh-female',
    language: 'zh',
    languageLabel: 'Bahasa Mandarin (中文)',
    gender: 'female',
    genderLabel: 'Suara Perempuan',
    speakerName: 'Mei Ling 美玲 (Mandarin · Perempuan)',
    sizeMb: '4.5 MB',
    sampleText: '前方两百米左转。请小心驾驶。',
    sampleTextShort: '两百米，左转。',
  },
  {
    id: 'zh-male',
    language: 'zh',
    languageLabel: 'Bahasa Mandarin (中文)',
    gender: 'male',
    genderLabel: 'Suara Lelaki',
    speakerName: 'Wei Ming 伟明 (Mandarin · Lelaki)',
    sizeMb: '4.6 MB',
    sampleText: '前方两百米左转。请小心驾驶。',
    sampleTextShort: '两百米，左转。',
  },
];

export function getVoicePackSampleText(
  pack: VoicePackInfo,
  promptLength: VoicePromptLengthType = 'full'
): string {
  return promptLength === 'short' ? pack.sampleTextShort : pack.sampleText;
}

const CORE_PRELOAD_PHRASES: Record<VoiceLanguageType, string[]> = {
  ms: [
    'Dalam dua ratus meter, belok kiri.',
    'Dalam dua ratus meter, belok kanan.',
    'Dua ratus meter, belok kiri.',
    'Dua ratus meter, belok kanan.',
    'Sekarang, belok kiri.',
    'Sekarang, belok kanan.',
    'Belok kiri.',
    'Belok kanan.',
    'Teruskan perjalanan lurus.',
    'Terus lurus.',
    'Derap.',
  ],
  en: [
    'In two hundred meters, turn left.',
    'In two hundred meters, turn right.',
    'Two hundred meters, turn left.',
    'Two hundred meters, turn right.',
    'Now, turn left.',
    'Now, turn right.',
    'Turn left.',
    'Turn right.',
    'Continue straight ahead.',
    'Continue straight.',
    'Recalculating new route.',
  ],
  zh: [
    '前方两百米左转。',
    '前方两百米右转。',
    '两百米，左转。',
    '两百米，右转。',
    '现在左转。',
    '现在右转。',
    '左转。',
    '右转。',
    '请继续直行。',
    '直行。',
    '正在重新规划路线。',
  ],
};

let sharedAudioCtx: AudioContext | null = null;
let currentBufferSource: AudioBufferSourceNode | null = null;
let currentHtmlAudio: HTMLAudioElement | null = null;
let activeUtteranceRef: SpeechSynthesisUtterance | null = null;
const decodedAudioCache = new Map<string, AudioBuffer>();

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

/**
 * Buka kunci (unlock) konteks audio dan sintesis pertuturan apabila pengguna menekan butang.
 */
export function unlockNavigationVoice(): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.resume();
    }
  } catch {
    // Abaikan
  }
}

/**
 * Mainkan nada isyarat pendek (chime) navigasi sebelum arahan suara Turn-by-Turn.
 */
export function playNavigationChime(
  type: 'turn' | 'now' | 'reroute' = 'turn'
): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    if (type === 'now') {
      osc.frequency.setValueAtTime(659.25, now); // E5
      osc.frequency.setValueAtTime(880, now + 0.08); // A5
    } else if (type === 'reroute') {
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(440, now + 0.09);
    } else {
      osc.frequency.setValueAtTime(587.33, now); // D5
      osc.frequency.setValueAtTime(783.99, now + 0.08); // G5
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.18, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.24);
  } catch {
    // Abaikan
  }
}

/**
 * Mainkan bunyi loceng tunggal ("ding..") sekali sahaja apabila banner trafik atau cuaca muncul.
 */
export function playBannerDingBell(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    // Nada utama loceng (C6 - 1046.5 Hz)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(1046.5, now);

    gain1.gain.setValueAtTime(0.001, now);
    gain1.gain.linearRampToValueAtTime(0.28, now + 0.015);
    gain1.gain.exponentialRampToValueAtTime(0.0008, now + 0.85);

    // Harmonik loceng kristal (C7 - 2093 Hz) untuk bunyi "ding.." yang jelas
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(2093.0, now);

    gain2.gain.setValueAtTime(0.001, now);
    gain2.gain.linearRampToValueAtTime(0.12, now + 0.01);
    gain2.gain.exponentialRampToValueAtTime(0.0008, now + 0.45);

    osc1.connect(gain1);
    gain1.connect(ctx.destination);

    osc2.connect(gain2);
    gain2.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.88);
    osc2.stop(now + 0.48);
  } catch {
    // Abaikan
  }
}

/**
 * Format jarak dalam sebutan penuh mengikut bahasa pilihan (Melayu / Inggeris / Mandarin).
 */
function formatSpokenDistance(
  meters: number,
  lang: VoiceLanguageType
): string {
  const m = Math.max(10, Math.round(meters / 10) * 10);
  if (m >= 1000) {
    const km = (meters / 1000).toFixed(1).replace(/\.0$/, '');
    if (lang === 'en') return `${km} kilometers`;
    if (lang === 'zh') return `${km} 公里`;
    return `${km} kilometer`;
  }
  if (lang === 'en') return `${m} meters`;
  if (lang === 'zh') return `${m} 米`;
  return `${m} meter`;
}

/**
 * Bina tindakan belokan ringkas (Arahan Pendek) tanpa membaca nama jalan yang panjang.
 */
export function buildShortManeuverAction(
  step: RouteStep,
  lang: VoiceLanguageType
): string {
  const type: ManeuverType = step.maneuverType;

  if (lang === 'en') {
    switch (type) {
      case 'depart':
        return 'start driving';
      case 'arrive':
        return 'arrived at destination';
      case 'roundabout':
        return step.exitNumber
          ? `roundabout exit ${step.exitNumber}`
          : 'take roundabout exit';
      case 'exit':
        return 'take exit';
      case 'merge':
        return 'merge';
      case 'fork-left':
        return 'keep left';
      case 'fork-right':
        return 'keep right';
      case 'uturn':
        return 'make U-turn';
      case 'turn-sharp-left':
        return 'sharp left';
      case 'turn-left':
        return 'turn left';
      case 'turn-slight-left':
        return 'slight left';
      case 'turn-sharp-right':
        return 'sharp right';
      case 'turn-right':
        return 'turn right';
      case 'turn-slight-right':
        return 'slight right';
      default:
        return 'continue straight';
    }
  }

  if (lang === 'zh') {
    switch (type) {
      case 'depart':
        return '出发';
      case 'arrive':
        return '到达目的地';
      case 'roundabout':
        return step.exitNumber ? `环岛第 ${step.exitNumber} 出口` : '驶出环岛';
      case 'exit':
        return '驶出匝道';
      case 'merge':
        return '汇入主路';
      case 'fork-left':
        return '靠左';
      case 'fork-right':
        return '靠右';
      case 'uturn':
        return '掉头';
      case 'turn-sharp-left':
        return '左急转';
      case 'turn-left':
        return '左转';
      case 'turn-slight-left':
        return '左微转';
      case 'turn-sharp-right':
        return '右急转';
      case 'turn-right':
        return '右转';
      case 'turn-slight-right':
        return '右微转';
      default:
        return '直行';
    }
  }

  // Bahasa Melayu ('ms') — Arahan Pendek & Ringkas
  switch (type) {
    case 'depart':
      return 'mula bergerak';
    case 'arrive':
      return 'tiba di destinasi';
    case 'roundabout':
      return step.exitNumber
        ? `bulatan, simpang ${step.exitNumber}`
        : 'keluar bulatan';
    case 'exit':
      return 'keluar simpang';
    case 'merge':
      return 'masuk lorong';
    case 'fork-left':
      return 'ikut kiri';
    case 'fork-right':
      return 'ikut kanan';
    case 'uturn':
      return 'pusingan U';
    case 'turn-sharp-left':
      return 'belok tajam kiri';
    case 'turn-left':
      return 'belok kiri';
    case 'turn-slight-left':
      return 'ke kiri sedikit';
    case 'turn-sharp-right':
      return 'belok tajam kanan';
    case 'turn-right':
      return 'belok kanan';
    case 'turn-slight-right':
      return 'ke kanan sedikit';
    default:
      return 'terus lurus';
  }
}

/**
 * Terjemah tindakan belokan (ManeuverType) + nama jalan kepada ayat penuh mengikut bahasa pilihan
 * (Bahasa Melayu, Bahasa Inggeris, atau Bahasa Mandarin).
 */
export function buildLocalizedManeuverAction(
  step: RouteStep,
  lang: VoiceLanguageType
): string {
  const type: ManeuverType = step.maneuverType;
  const rawRoad =
    step.roadName &&
    step.roadName !== 'Laluan Mula' &&
    step.roadName !== 'Jalan Semasa' &&
    step.roadName !== 'Destinasi Anda'
      ? step.roadName
          .replace(/\bFT(\d+)\b/gi, lang === 'en' ? 'Federal Route $1' : 'Laluan Persekutuan $1')
          .replace(/\s*\(Bebas Tol\)/gi, '')
      : '';

  if (lang === 'en') {
    const onto = rawRoad ? ` onto ${rawRoad}` : '';
    switch (type) {
      case 'depart':
        return rawRoad ? `start driving on ${rawRoad}` : 'start driving on the route';
      case 'arrive':
        return 'you have arrived at your destination';
      case 'roundabout':
        return step.exitNumber
          ? `at the roundabout, take exit ${step.exitNumber}${onto}`
          : `at the roundabout, take the exit${onto}`;
      case 'exit':
        return `take the exit ramp${onto}`;
      case 'merge':
        return `merge${onto}`;
      case 'fork-left':
        return `keep left at the fork${onto}`;
      case 'fork-right':
        return `keep right at the fork${onto}`;
      case 'uturn':
        return `make a U-turn${onto}`;
      case 'turn-sharp-left':
        return `make a sharp left turn${onto}`;
      case 'turn-left':
        return `turn left${onto}`;
      case 'turn-slight-left':
        return `bear slightly left${onto}`;
      case 'turn-sharp-right':
        return `make a sharp right turn${onto}`;
      case 'turn-right':
        return `turn right${onto}`;
      case 'turn-slight-right':
        return `bear slightly right${onto}`;
      default:
        return rawRoad ? `continue straight on ${rawRoad}` : 'continue straight ahead';
    }
  }

  if (lang === 'zh') {
    const onto = rawRoad ? `进入 ${rawRoad}` : '';
    switch (type) {
      case 'depart':
        return rawRoad ? `请沿着 ${rawRoad} 出发` : '请沿着导航路线出发';
      case 'arrive':
        return '您已到达目的地';
      case 'roundabout':
        return step.exitNumber
          ? `在环岛处，走第 ${step.exitNumber} 个出口${onto}`
          : `在环岛处驶出${onto}`;
      case 'exit':
        return `驶出匝道${onto}`;
      case 'merge':
        return `汇入主路${onto}`;
      case 'fork-left':
        return `在岔路口靠左行驶${onto}`;
      case 'fork-right':
        return `在岔路口靠右行驶${onto}`;
      case 'uturn':
        return `请掉头${onto}`;
      case 'turn-sharp-left':
        return `向左急转${onto}`;
      case 'turn-left':
        return `左转${onto}`;
      case 'turn-slight-left':
        return `向左微转${onto}`;
      case 'turn-sharp-right':
        return `向右急转${onto}`;
      case 'turn-right':
        return `右转${onto}`;
      case 'turn-slight-right':
        return `向右微转${onto}`;
      default:
        return rawRoad ? `继续沿着 ${rawRoad} 直行` : '请继续直行';
    }
  }

  // Bahasa Melayu ('ms')
  return step.instruction
    .replace(/\bkm\b/gi, 'kilometer')
    .replace(/\bm\b/g, 'meter')
    .replace(/\bFT(\d+)\b/gi, 'Laluan Persekutuan $1');
}

/**
 * Bina ayat panduan suara Turn-by-Turn mengikut fasa jarak, bahasa pilihan & mod Arahan Penuh / Arahan Pendek.
 */
export function buildTurnByTurnVoicePrompt(
  step: RouteStep,
  distanceMeters: number,
  phase: 'start' | 'step' | '1km' | '500m' | '200m' | '100m' | 'now' | 'continue' | 'reroute',
  lang: VoiceLanguageType,
  promptLength: VoicePromptLengthType = 'full'
): string {
  const distStr = formatSpokenDistance(distanceMeters, lang);

  // Mod Arahan Pendek: ringkas, padat, tanpa membaca nama jalan yang panjang
  if (promptLength === 'short') {
    const shortAction = buildShortManeuverAction(step, lang);
    if (lang === 'en') {
      switch (phase) {
        case 'now':
          return `${shortAction}.`;
        case '1km':
          return `1 kilometer, ${shortAction}.`;
        case '500m':
          return `500 meters, ${shortAction}.`;
        case '200m':
          return `200 meters, ${shortAction}.`;
        case '100m':
          return `100 meters, ${shortAction}.`;
        case 'reroute':
          return `Rerouting. ${distStr}, ${shortAction}.`;
        default:
          return `${distStr}, ${shortAction}.`;
      }
    }

    if (lang === 'zh') {
      switch (phase) {
        case 'now':
          return `${shortAction}。`;
        case '1km':
          return `一公里，${shortAction}。`;
        case '500m':
          return `五百米，${shortAction}。`;
        case '200m':
          return `两百米，${shortAction}。`;
        case '100m':
          return `一百米，${shortAction}。`;
        case 'reroute':
          return `重新路线。${distStr}，${shortAction}。`;
        default:
          return `${distStr}，${shortAction}。`;
      }
    }

    // Bahasa Melayu ('ms') — Arahan Pendek
    switch (phase) {
      case 'now':
        return `${shortAction}.`;
      case '1km':
        return `Satu kilometer, ${shortAction}.`;
      case '500m':
        return `Lima ratus meter, ${shortAction}.`;
      case '200m':
        return `Dua ratus meter, ${shortAction}.`;
      case '100m':
        return `Seratus meter, ${shortAction}.`;
      case 'reroute':
        return `Derap. ${distStr}, ${shortAction}.`;
      default:
        return `${distStr}, ${shortAction}.`;
    }
  }

  // Mod Arahan Penuh (Default)
  const action = buildLocalizedManeuverAction(step, lang);

  if (lang === 'en') {
    switch (phase) {
      case 'start':
        return `Navigation started. In ${distStr}, ${action}.`;
      case 'reroute':
        return `Derap. In ${distStr}, ${action}.`;
      case '1km':
        return `In one kilometer, ${action}.`;
      case '500m':
        return `In five hundred meters, ${action}.`;
      case '200m':
        return `Get ready. In ${distStr}, ${action}.`;
      case '100m':
        return `In one hundred meters, ${action}.`;
      case 'now':
        return `Now, ${action}.`;
      case 'continue':
        return `Continue driving for ${distStr}, then ${action}.`;
      default:
        return `In ${distStr}, ${action}.`;
    }
  }

  if (lang === 'zh') {
    switch (phase) {
      case 'start':
        return `开始导航。前方 ${distStr}，${action}。`;
      case 'reroute':
        return `路线已重新规划。前方 ${distStr}，${action}。`;
      case '1km':
        return `前方一公里，${action}。`;
      case '500m':
        return `前方五百米，${action}。`;
      case '200m':
        return `请准备，前方 ${distStr}，${action}。`;
      case '100m':
        return `前方一百米，${action}。`;
      case 'now':
        return `现在，${action}。`;
      case 'continue':
        return `请继续行驶 ${distStr}，然后${action}。`;
      default:
        return `前方 ${distStr}，${action}。`;
    }
  }

  // Bahasa Melayu ('ms')
  switch (phase) {
    case 'start':
      return `Navigasi bermula. Dalam ${distStr}, ${action}.`;
    case 'reroute':
      return `Derap. Dalam ${distStr}, ${action}.`;
    case '1km':
      return `Dalam satu kilometer, ${action}.`;
    case '500m':
      return `Dalam lima ratus meter, ${action}.`;
    case '200m':
      return `Bersedia. Dalam ${distStr}, ${action}.`;
    case '100m':
      return `Dalam seratus meter, ${action}.`;
    case 'now':
      return `Sekarang, ${action}.`;
    case 'continue':
      return `Teruskan pemanduan sejauh ${distStr}, kemudian ${action}.`;
    default:
      return `Dalam ${distStr}, ${action}.`;
  }
}

/**
 * Muat turun dan nyahkod (decode) fail audio dari pelayan /api/tts ke dalam AudioBuffer
 */
async function fetchAndDecodeTtsBuffer(
  text: string,
  lang: VoiceLanguageType,
  gender: VoiceGenderType
): Promise<AudioBuffer | null> {
  const ctx = getAudioContext();
  if (!ctx) return null;

  const cacheKey = `${lang}:${gender}:${text}`;
  const existing = decodedAudioCache.get(cacheKey);
  if (existing) return existing;

  const url = `/api/tts?lang=${encodeURIComponent(lang)}&gender=${encodeURIComponent(
    gender
  )}&text=${encodeURIComponent(text)}`;

  try {
    // Semak CacheStorage pelayar dahulu jika telah dimuat turun
    if (typeof window !== 'undefined' && 'caches' in window) {
      const packCache = await window.caches.open('derap-voice-packs-v1');
      const cachedRes = await packCache.match(url);
      if (cachedRes) {
        const arr = await cachedRes.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr.slice(0));
        decodedAudioCache.set(cacheKey, decoded);
        return decoded;
      }
    }

    const res = await fetch(url);
    if (!res.ok) return null;
    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength < 128) return null;

    const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
    decodedAudioCache.set(cacheKey, decoded);
    return decoded;
  } catch {
    return null;
  }
}

/**
 * Mainkan AudioBuffer melalui Web Audio API dengan penalaan vokal Suara Lelaki vs Suara Perempuan
 */
function playAudioBufferWithGenderProfile(
  buffer: AudioBuffer,
  gender: VoiceGenderType,
  onStart?: () => void,
  onEnd?: () => void
): boolean {
  const ctx = getAudioContext();
  if (!ctx) return false;

  try {
    if (currentBufferSource) {
      try {
        currentBufferSource.stop();
      } catch {
        // Abaikan
      }
      currentBufferSource = null;
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    // Penapis formant untuk membezakan karakter Suara Lelaki (mendalam/tegas) vs Suara Perempuan (jelas/nyaring)
    const filter = ctx.createBiquadFilter();
    const gainNode = ctx.createGain();
    gainNode.gain.value = 1.45; // Kuatkan kelantangan suara supaya jelas di dalam kereta

    if (gender === 'male') {
      // Talaan vokal lelaki: lebih rendah & resonans dada pada 190Hz
      source.playbackRate.value = 0.89;
      filter.type = 'peaking';
      filter.frequency.value = 190;
      filter.Q.value = 1.1;
      filter.gain.value = 4.5;
    } else {
      // Talaan vokal perempuan: terang & jelas pada 2400Hz
      source.playbackRate.value = 1.03;
      filter.type = 'peaking';
      filter.frequency.value = 2400;
      filter.Q.value = 1.0;
      filter.gain.value = 3.0;
    }

    source.connect(filter);
    filter.connect(gainNode);
    gainNode.connect(ctx.destination);

    source.onended = () => {
      if (currentBufferSource === source) {
        currentBufferSource = null;
      }
      onEnd?.();
    };

    currentBufferSource = source;
    onStart?.();
    source.start(0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Sandaran Web Speech API tempatan jika pelayan luar talian
 */
function playFallbackBrowserSpeech(
  text: string,
  lang: VoiceLanguageType,
  gender: VoiceGenderType,
  onStart?: () => void,
  onEnd?: () => void
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onEnd?.();
    return;
  }

  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    synth.resume();

    window.setTimeout(() => {
      try {
        const utterance = new SpeechSynthesisUtterance(text);
        const voices = synth.getVoices() || [];

        const targetPrefix =
          lang === 'en' ? 'en' : lang === 'zh' ? 'zh' : 'ms';
        let matchedVoices = voices.filter((v) =>
          v.lang.toLowerCase().startsWith(targetPrefix)
        );
        if (matchedVoices.length === 0 && lang === 'ms') {
          matchedVoices = voices.filter((v) =>
            v.lang.toLowerCase().startsWith('id')
          );
        }

        if (matchedVoices.length > 0) {
          const genderMatch = matchedVoices.find((v) => {
            const n = v.name.toLowerCase();
            return gender === 'male'
              ? n.includes('male') || n.includes('daniel') || n.includes('david') || n.includes('rizwan')
              : n.includes('female') || n.includes('yasmin') || n.includes('samantha') || n.includes('google');
          });
          utterance.voice = genderMatch || matchedVoices[0];
          utterance.lang = utterance.voice.lang;
        } else {
          utterance.lang =
            lang === 'en' ? 'en-US' : lang === 'zh' ? 'zh-CN' : 'ms-MY';
        }

        utterance.pitch = gender === 'male' ? 0.78 : 1.14;
        utterance.rate = gender === 'male' ? 0.96 : 1.02;
        utterance.volume = 1.0;

        utterance.onstart = () => onStart?.();
        utterance.onend = () => {
          activeUtteranceRef = null;
          onEnd?.();
        };
        utterance.onerror = () => {
          activeUtteranceRef = null;
          onEnd?.();
        };

        activeUtteranceRef = utterance;
        synth.speak(utterance);
      } catch {
        onEnd?.();
      }
    }, 60);
  } catch {
    onEnd?.();
  }
}

/**
 * Sebut arahan Turn-by-Turn dengan jaminan audio sebenar (Web Audio API / HTMLAudioElement + Web Speech fallback).
 */
export async function speakTurnByTurn(
  text: string,
  options?: {
    lang?: VoiceLanguageType;
    gender?: VoiceGenderType;
    chimeType?: 'turn' | 'now' | 'reroute';
    onStart?: () => void;
    onEnd?: () => void;
  }
): Promise<void> {
  if (typeof window === 'undefined') return;

  const lang: VoiceLanguageType = options?.lang || 'ms';
  const gender: VoiceGenderType = options?.gender || 'female';

  unlockNavigationVoice();
  playNavigationChime(options?.chimeType || 'turn');

  // 1. Cuba Web Audio API dengan aliran audio /api/tts (dijamin berbunyi pada semua WebView, telefon & pelayar)
  const audioBuffer = await fetchAndDecodeTtsBuffer(text, lang, gender);
  if (audioBuffer) {
    const played = playAudioBufferWithGenderProfile(
      audioBuffer,
      gender,
      options?.onStart,
      options?.onEnd
    );
    if (played) return;
  }

  // 2. Cuba HTMLAudioElement langsung
  try {
    if (currentHtmlAudio) {
      currentHtmlAudio.pause();
      currentHtmlAudio = null;
    }
    const url = `/api/tts?lang=${encodeURIComponent(lang)}&gender=${encodeURIComponent(
      gender
    )}&text=${encodeURIComponent(text)}`;
    const audio = new Audio(url);
    audio.volume = 1.0;
    audio.playbackRate = gender === 'male' ? 0.89 : 1.03;
    currentHtmlAudio = audio;
    audio.onplay = () => options?.onStart?.();
    audio.onended = () => options?.onEnd?.();
    audio.onerror = () => {
      playFallbackBrowserSpeech(
        text,
        lang,
        gender,
        options?.onStart,
        options?.onEnd
      );
    };
    await audio.play();
    return;
  } catch {
    // Teruskan ke sandaran Web Speech API
  }

  // 3. Sandaran Web Speech API
  playFallbackBrowserSpeech(
    text,
    lang,
    gender,
    options?.onStart,
    options?.onEnd
  );
}

/**
 * Muat turun pek suara pilihan (Melayu / Inggeris / Mandarin — Lelaki / Perempuan)
 * ke dalam storan cache pelayar supaya arahan belokan dimainkan serta-merta tanpa lengah.
 */
export async function downloadVoicePack(
  pack: VoicePackInfo,
  onProgress?: (percent: number) => void
): Promise<boolean> {
  unlockNavigationVoice();
  const phrases = [
    pack.sampleText,
    ...(CORE_PRELOAD_PHRASES[pack.language] || CORE_PRELOAD_PHRASES.ms),
  ];

  let completed = 0;
  onProgress?.(10);

  for (const phrase of phrases) {
    const url = `/api/tts?lang=${encodeURIComponent(
      pack.language
    )}&gender=${encodeURIComponent(pack.gender)}&text=${encodeURIComponent(
      phrase
    )}`;

    try {
      const res = await fetch(url);
      if (res.ok) {
        const clone = res.clone();
        if (typeof window !== 'undefined' && 'caches' in window) {
          const cache = await window.caches.open('derap-voice-packs-v1');
          await cache.put(url, clone);
        }
        const ctx = getAudioContext();
        if (ctx) {
          const arr = await res.arrayBuffer();
          if (arr.byteLength > 128) {
            const decoded = await ctx.decodeAudioData(arr.slice(0));
            decodedAudioCache.set(
              `${pack.language}:${pack.gender}:${phrase}`,
              decoded
            );
          }
        }
      }
    } catch {
      // Teruskan ke frasa seterusnya
    }

    completed += 1;
    const pct = Math.min(99, Math.round((completed / phrases.length) * 100));
    onProgress?.(pct);
  }

  onProgress?.(100);

  // Mainkan sampel suara pek yang baru dimuat turun
  await speakTurnByTurn(pack.sampleText, {
    lang: pack.language,
    gender: pack.gender,
    chimeType: 'turn',
  });

  return true;
}

export function stopTurnByTurnSpeech(): void {
  if (currentBufferSource) {
    try {
      currentBufferSource.stop();
    } catch {
      // Abaikan
    }
    currentBufferSource = null;
  }
  if (currentHtmlAudio) {
    try {
      currentHtmlAudio.pause();
    } catch {
      // Abaikan
    }
    currentHtmlAudio = null;
  }
  activeUtteranceRef = null;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Abaikan
    }
  }
}
