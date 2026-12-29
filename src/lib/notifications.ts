import {
  fireNativeAlarmNotification,
  getNativeAndroidStatus,
  isCapacitorNative,
  requestNativeNotificationPermission,
} from './nativeBridge.ts';

export type NotifPermissionState = NotificationPermission | 'unsupported';

export function getNotificationPermission(): NotifPermissionState {
  if (isCapacitorNative()) {
    return 'granted';
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotifPermissionState> {
  if (isCapacitorNative()) {
    const ok = await requestNativeNotificationPermission();
    if (ok) return 'granted';
    const status = await getNativeAndroidStatus();
    return status?.notificationPermissionGranted ? 'granted' : 'denied';
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const res = await Notification.requestPermission();
    return res;
  } catch {
    return Notification.permission;
  }
}

export async function showSystemNotification(
  title: string,
  body: string,
  tag = 'nabdarz-alert'
): Promise<boolean> {
  if (isCapacitorNative()) {
    const res = await fireNativeAlarmNotification({
      title,
      body,
      tag,
      playAlarmSound: false,
      vibrate: false,
      openFullScreen: false,
    });
    return Boolean(res.ok && res.posted !== false);
  }
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const options: NotificationOptions & { vibrate?: number[]; renotify?: boolean } = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    renotify: true,
    dir: 'rtl',
    lang: 'fa',
    vibrate: [220, 100, 220],
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return true;
      }
    }
    new Notification(title, options);
    return true;
  } catch {
    try {
      new Notification(title, { body, icon: '/pwa-192x192.png', tag });
      return true;
    } catch {
      return false;
    }
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function subscribeToWebPush(
  publicKey: string
): Promise<{ ok: boolean; subscription?: PushSubscriptionJSON; error?: string }> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return { ok: false, error: 'مرورگر شما از Web Push پشتیبانی نمی‌کند.' };
  }
  const perm = await requestNotificationPermission();
  if (perm !== 'granted') {
    return { ok: false, error: 'برای فعال‌سازی Web Push ابتدا مجوز اعلان را تایید کنید.' };
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();
    const sub =
      existing ||
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
      }));
    return { ok: true, subscription: sub.toJSON() };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'خطا در ثبت اشتراک Web Push',
    };
  }
}

export async function unsubscribeFromWebPush(): Promise<string | null> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  try {
    const reg = await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();
    if (!existing) return null;
    const endpoint = existing.endpoint;
    await existing.unsubscribe();
    return endpoint;
  } catch {
    return null;
  }
}
