/**
 * Jambatan Notifikasi Android (`window.AndroidNotifier`) & Web Push / Service Worker
 * untuk memaparkan makluman Derap Navigasi terus di ruangan notification shade telefon.
 */

export interface AndroidNotifierBridge {
  showNotification: (title: string, message: string) => void;
  updateNavigationNotification?: (title: string, message: string) => void;
  clearNavigationNotification?: () => void;
  isNotificationSupported?: () => boolean;
  setKeepScreenOn?: (enabled: boolean) => void;
}

declare global {
  interface Window {
    AndroidNotifier?: AndroidNotifierBridge;
  }
}

export interface DerapNotificationOptions {
  tag?: string;
  silent?: boolean;
  renotify?: boolean;
  url?: string;
  dedupeKey?: string;
  cooldownMs?: number;
}

const lastSentByKey = new Map<string, number>();
let lastLiveFallbackKey = '';
let lastLiveFallbackAt = 0;

export function hasAndroidNotifierBridge(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(
      window.AndroidNotifier &&
        typeof window.AndroidNotifier.showNotification === 'function'
    )
  );
}

/**
 * Aktifkan Always-On Display pada perumah Android WebView (FLAG_KEEP_SCREEN_ON).
 */
export function keepAndroidScreenAwake(enabled = true): void {
  if (typeof window === 'undefined') return;
  try {
    window.AndroidNotifier?.setKeepScreenOn?.(enabled);
  } catch {
    // Abaikan jika tidak berjalan dalam Android WebView
  }
}

/**
 * Hantar notifikasi pop-up ke ruangan notification shade telefon:
 * 1. Jika jambatan `window.AndroidNotifier` wujud (Android WebView APK), terus panggil `showNotification(title, message)`.
 * 2. Jika tidak, gunakan Service Worker / Web Notification API apabila kebenaran diberikan.
 */
export function showDerapShadeNotification(
  title: string,
  message: string,
  options?: DerapNotificationOptions
): boolean {
  if (typeof window === 'undefined') return false;

  const cleanTitle = title.trim() || 'Derap Navigasi';
  const cleanMessage = message.trim() || 'Kemas kini perjalanan Derap.';

  if (options?.dedupeKey) {
    const cooldown = options.cooldownMs ?? 8000;
    const prevTs = lastSentByKey.get(options.dedupeKey) || 0;
    if (Date.now() - prevTs < cooldown) {
      return false;
    }
    lastSentByKey.set(options.dedupeKey, Date.now());
  }

  // 1. Laluan utama: Jambatan AndroidNotifier (muncul terus di notification shade Android)
  if (
    window.AndroidNotifier &&
    typeof window.AndroidNotifier.showNotification === 'function'
  ) {
    try {
      window.AndroidNotifier.showNotification(cleanTitle, cleanMessage);
      return true;
    } catch {
      // Teruskan ke fallback Web Notification jika panggilan jambatan gagal
    }
  }

  // 2. Laluan fallback: Service Worker / Web Notifications API (PWA & pelayar web)
  if (!('Notification' in window) || Notification.permission !== 'granted') {
    return false;
  }

  const notificationOptions = {
    body: cleanMessage,
    tag: options?.tag || 'derap-nav-alert',
    renotify: options?.renotify ?? true,
    silent: options?.silent ?? false,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    data: { url: options?.url || '/' },
  } as NotificationOptions & { renotify?: boolean; silent?: boolean };

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then((reg) => {
        reg.showNotification(cleanTitle, notificationOptions).catch(() => {});
      })
      .catch(() => {
        try {
          const notif = new Notification(cleanTitle, notificationOptions);
          notif.onclick = () => {
            window.focus();
            notif.close();
          };
        } catch {
          // Abaikan jika pelayar tidak menyokong
        }
      });
    return true;
  }

  try {
    const notif = new Notification(cleanTitle, notificationOptions);
    notif.onclick = () => {
      window.focus();
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}

/**
 * Kemas kini notifikasi navigasi langsung (ETA, jarak & arahan belokan semasa)
 * pada notification shade telefon tanpa menghasilkan bunyi/getaran berulang setiap saat.
 */
export function updateDerapLiveShadeNotification(
  title: string,
  message: string
): void {
  if (typeof window === 'undefined') return;

  const cleanTitle = title.trim() || 'Derap • Navigasi Aktif';
  const cleanMessage = message.trim() || 'Mengikuti laluan destinasi';

  if (window.AndroidNotifier) {
    try {
      if (typeof window.AndroidNotifier.updateNavigationNotification === 'function') {
        window.AndroidNotifier.updateNavigationNotification(cleanTitle, cleanMessage);
        return;
      }

      // Jika hos hanya menyediakan `showNotification(title, message)` asas,
      // hadkan kekerapan kemas kini supaya tidak berbunyi berulang-ulang pada setiap tik GPS.
      if (typeof window.AndroidNotifier.showNotification === 'function') {
        const now = Date.now();
        const sig = `${cleanTitle}|${cleanMessage.split('•')[0]?.trim() || cleanMessage}`;
        if (sig !== lastLiveFallbackKey || now - lastLiveFallbackAt > 25000) {
          lastLiveFallbackKey = sig;
          lastLiveFallbackAt = now;
          window.AndroidNotifier.showNotification(cleanTitle, cleanMessage);
        }
        return;
      }
    } catch {
      // Teruskan ke Web Notifications API
    }
  }

  if (!('Notification' in window) || Notification.permission !== 'granted') {
    return;
  }

  const notificationOptions = {
    body: cleanMessage,
    tag: 'derap-live-nav',
    renotify: false,
    silent: true,
    icon: '/assets/aistudio/IMG_20261031_152414_43923075.jpg',
    badge: '/assets/aistudio/IMG_20261031_152414_43923075.jpg',
    data: { url: '/' },
  } as NotificationOptions & { renotify?: boolean; silent?: boolean };

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then((reg) => {
        reg.showNotification(cleanTitle, notificationOptions).catch(() => {});
      })
      .catch(() => {
        try {
          const notif = new Notification(cleanTitle, notificationOptions);
          notif.onclick = () => {
            window.focus();
            notif.close();
          };
        } catch {
          // Abaikan
        }
      });
  } else {
    try {
      const notif = new Notification(cleanTitle, notificationOptions);
      notif.onclick = () => {
        window.focus();
        notif.close();
      };
    } catch {
      // Abaikan
    }
  }
}

/**
 * Padamkan notifikasi navigasi langsung daripada notification shade telefon.
 */
export function clearDerapLiveShadeNotification(): void {
  if (typeof window === 'undefined') return;

  lastLiveFallbackKey = '';
  lastLiveFallbackAt = 0;

  try {
    window.AndroidNotifier?.clearNavigationNotification?.();
  } catch {
    // Abaikan
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then((reg) => {
        reg
          .getNotifications({ tag: 'derap-live-nav' })
          .then((notifications) => {
            notifications.forEach((n) => n.close());
          })
          .catch(() => {});
      })
      .catch(() => {});
  }
}
