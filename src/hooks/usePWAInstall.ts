import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface SyncManagerLike {
  register: (tag: string) => Promise<void>;
}

interface PeriodicSyncManagerLike {
  register: (tag: string, options?: { minInterval?: number }) => Promise<void>;
  getTags?: () => Promise<string[]>;
}

type ExtendedServiceWorkerRegistration = ServiceWorkerRegistration & {
  sync?: SyncManagerLike;
  periodicSync?: PeriodicSyncManagerLike;
};

/**
 * Daftar tugasan Background Sync (cth: laporan jalan / nota perjalanan yang dibuat semasa luar talian).
 */
export async function registerDerapBackgroundSync(
  tag: 'derap-background-sync' | 'derap-sync-reports' | 'derap-sync-notes' = 'derap-background-sync'
): Promise<boolean> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }
  try {
    const reg = (await navigator.serviceWorker.ready) as ExtendedServiceWorkerRegistration;
    if (reg.sync && typeof reg.sync.register === 'function') {
      await reg.sync.register(tag);
      return true;
    }
  } catch {
    // Pelayar tidak menyokong Background Sync API atau kebenaran ditolak
  }
  return false;
}

/**
 * Daftar Periodic Background Sync supaya data peta & widget dikemas kini secara berkala di latar belakang.
 */
export async function registerDerapPeriodicSync(
  minIntervalMs = 12 * 60 * 60 * 1000
): Promise<boolean> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }
  try {
    const reg = (await navigator.serviceWorker.ready) as ExtendedServiceWorkerRegistration;
    if (!reg.periodicSync || typeof reg.periodicSync.register !== 'function') {
      return false;
    }

    if ('permissions' in navigator && navigator.permissions?.query) {
      const status = await navigator.permissions
        .query({ name: 'periodic-background-sync' as PermissionName })
        .catch(() => null);
      if (status && status.state !== 'granted') {
        return false;
      }
    }

    await reg.periodicSync.register('derap-periodic-sync', {
      minInterval: minIntervalMs,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Mohon kebenaran Web Push Notifications & aktifkan sokongan notifikasi latar belakang.
 */
export async function requestDerapPushPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const permission = await Notification.requestPermission();
    return permission;
  } catch {
    return Notification.permission;
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [pushPermission, setPushPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: tabbed)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const userAgent = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(userAgent));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  }, [deferredPrompt]);

  const enablePushNotifications = useCallback(async () => {
    const result = await requestDerapPushPermission();
    setPushPermission(result);
    if (result === 'granted') {
      await registerDerapPeriodicSync();
    }
    return result;
  }, []);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    pushPermission,
    install,
    enablePushNotifications,
  };
}
