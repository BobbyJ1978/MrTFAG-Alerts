import { Capacitor, CapacitorHttp, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { AlertSoundId, ExchangeConfig } from '../types.ts';

export interface NativeAndroidStatus {
  serviceRunning: boolean;
  ignoringBatteryOptimizations: boolean;
  notificationPermissionGranted: boolean;
  androidSdk: number;
}

export interface NativeAppVersion {
  versionName: string;
  versionCode: number;
  packageName: string;
}

export interface NativeUpdateInstallResult {
  ok: boolean;
  needsInstallPermission?: boolean;
  error?: string;
}

export interface NativeBackupExportResult {
  ok: boolean;
  savedToDownloads?: boolean;
  shareOpened?: boolean;
  filename?: string;
  error?: string;
}

export interface NativeTestAlarmResult {
  ok: boolean;
  posted?: boolean;
  postError?: string;
  notificationGranted?: boolean;
  channelImportance?: number;
  musicVol?: number;
  alarmVol?: number;
}

interface MrTFAGNativePlugin {
  startMonitorService(options: { intervalSec: number; activeCount: number }): Promise<{ running: boolean }>;
  stopMonitorService(): Promise<{ running: boolean }>;
  fireAlarmNotification(options: {
    title: string;
    body: string;
    tag: string;
    soundId?: string;
    vibrate?: boolean;
    playAlarmSound?: boolean;
  }): Promise<{ ok: boolean; posted?: boolean; notificationGranted?: boolean; postError?: string }>;
  testAlarmSound(options: { soundId?: string; vibrate?: boolean }): Promise<NativeTestAlarmResult>;
  previewSound(options: { soundId?: string }): Promise<{ ok: boolean }>;
  stopAlarmSound(): Promise<{ ok: boolean }>;
  exportBackupJson(options: { filename: string; json: string }): Promise<NativeBackupExportResult>;
  getNativeStatus(): Promise<NativeAndroidStatus>;
  getAppVersion(): Promise<NativeAppVersion>;
  downloadAndInstallUpdate(options: { apkUrl: string }): Promise<NativeUpdateInstallResult>;
  requestNotificationPermission(): Promise<{ granted: boolean; needsSettings?: boolean }>;
  openNotificationSettings(): Promise<{ opened: boolean }>;
  requestBatteryOptimizationExemption(): Promise<{ opened: boolean }>;
  addListener(
    eventName: 'backgroundTick',
    listenerFunc: (data: { timestamp: number }) => void
  ): Promise<PluginListenerHandle>;
}

const MrTFAGNative = registerPlugin<MrTFAGNativePlugin>('MrTFAGNative');

export function isCapacitorNative(): boolean {
  try {
    return typeof window !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function isPrivateIpHost(host: string): boolean {
  const clean = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean || clean === 'localhost' || clean.endsWith('.local')) return true;

  const v4Match = clean.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4Match) {
    const parts = v4Match.slice(1).map(Number);
    if (parts.some((n) => n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (clean.includes(':')) {
    if (clean === '::1' || clean === '::') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:')) return true;
    if (clean.startsWith('::ffff:')) {
      return isPrivateIpHost(clean.replace('::ffff:', ''));
    }
  }
  return false;
}

export function assertSafePublicHttpUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('آدرس URL نامعتبر است.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('تنها پروتکل‌های HTTP و HTTPS مجاز هستند.');
  }
  if (isPrivateIpHost(parsed.hostname)) {
    throw new Error('آدرس‌های داخلی یا localhost مجاز نیستند.');
  }
  return parsed;
}

const BLOCKED_HEADERS = new Set([
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
  'cookie',
  'set-cookie',
  'origin',
  'referer',
]);

export async function capacitorFetchJson(
  url: string,
  config?: ExchangeConfig
): Promise<unknown> {
  const safeUrl = assertSafePublicHttpUrl(url);
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'MrTFAG-Alerts-Android/1.0',
  };

  if (
    config?.apiHeaderName &&
    config?.apiHeaderValue &&
    /^[a-zA-Z0-9-]+$/.test(config.apiHeaderName.trim()) &&
    !BLOCKED_HEADERS.has(config.apiHeaderName.trim().toLowerCase())
  ) {
    headers[config.apiHeaderName.trim()] = config.apiHeaderValue.trim();
  }

  const res = await CapacitorHttp.get({
    url: safeUrl.toString(),
    headers,
    connectTimeout: 8500,
    readTimeout: 8500,
    disableRedirects: true,
    responseType: 'text',
  });

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`پاسخ ناموفق سرور صرافی (HTTP ${res.status})`);
  }

  if (typeof res.data === 'string') {
    if (res.data.length > 15 * 1024 * 1024) {
      throw new Error('حجم پاسخ صرافی بیش از حد مجاز است.');
    }
    try {
      return JSON.parse(res.data);
    } catch {
      throw new Error('پاسخ دریافتی از صرافی در قالب JSON معتبر نیست.');
    }
  }
  return res.data;
}

export async function sendTelegramNative(
  botToken: string,
  chatId: string,
  text: string
): Promise<{ ok: boolean; error?: string }> {
  const token = botToken.trim();
  const chat = chatId.trim();
  if (!/^\d{6,14}:[A-Za-z0-9_-]{25,60}$/.test(token)) {
    return { ok: false, error: 'فرمت توکن ربات تلگرام نامعتبر است (مثال: 123456789:AAH...).' };
  }
  if (!/^-?\d{4,20}$|^@[A-Za-z0-9_]{4,40}$/.test(chat)) {
    return { ok: false, error: 'شناسه چت (Chat ID) نامعتبر است (عدد یا @username).' };
  }

  try {
    const res = await CapacitorHttp.post({
      url: `https://api.telegram.org/bot${token}/sendMessage`,
      headers: { 'Content-Type': 'application/json' },
      data: {
        chat_id: chat,
        text,
        disable_web_page_preview: true,
      },
      connectTimeout: 8500,
      readTimeout: 8500,
      disableRedirects: true,
    });
    if (res.status < 200 || res.status >= 300) {
      return {
        ok: false,
        error: `ارسال به تلگرام ناموفق بود (HTTP ${res.status}). توکن و Chat ID را بررسی کنید.`,
      };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'امکان اتصال گوشی به api.telegram.org برقرار نشد.' };
  }
}

export async function sendBaleNative(
  botToken: string,
  chatId: string,
  text: string
): Promise<{ ok: boolean; error?: string }> {
  const token = botToken.trim();
  const chat = chatId.trim();
  if (!/^\d{5,16}:[A-Za-z0-9_-]{20,90}$/.test(token)) {
    return { ok: false, error: 'فرمت توکن بازوی بله نامعتبر است (مثال: 123456789:abcd...).' };
  }
  if (!/^-?\d{4,24}$|^@[A-Za-z0-9_]{3,40}$/.test(chat)) {
    return { ok: false, error: 'شناسه چت (Chat ID) بله نامعتبر است (عدد یا @username).' };
  }

  try {
    const res = await CapacitorHttp.post({
      url: `https://tapi.bale.ai/bot${token}/sendMessage`,
      headers: { 'Content-Type': 'application/json' },
      data: { chat_id: chat, text },
      connectTimeout: 8500,
      readTimeout: 8500,
      disableRedirects: true,
    });
    const parsed = typeof res.data === 'string' ? (JSON.parse(res.data) as { ok?: boolean }) : (res.data as { ok?: boolean } | null);
    if (res.status < 200 || res.status >= 300 || parsed?.ok === false) {
      return {
        ok: false,
        error: `ارسال به پیام‌رسان بله ناموفق بود (HTTP ${res.status}). توکن و Chat ID را بررسی کنید.`,
      };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'امکان اتصال گوشی به tapi.bale.ai برقرار نشد.' };
  }
}

export async function sendRubikaNative(
  botToken: string,
  chatId: string,
  text: string
): Promise<{ ok: boolean; error?: string }> {
  const token = botToken.trim();
  const chat = chatId.trim();
  if (!/^[A-Za-z0-9_:-]{12,120}$/.test(token)) {
    return { ok: false, error: 'فرمت توکن ربات روبیکا نامعتبر است.' };
  }
  if (!/^[A-Za-z0-9_@-]{4,80}$/.test(chat)) {
    return { ok: false, error: 'شناسه چت (Chat ID) روبیکا نامعتبر است (مثلاً b0QF... یا u0...).' };
  }

  try {
    const res = await CapacitorHttp.post({
      url: `https://botapi.rubika.ir/v3/${token}/sendMessage`,
      headers: { 'Content-Type': 'application/json' },
      data: { chat_id: chat, text },
      connectTimeout: 8500,
      readTimeout: 8500,
      disableRedirects: true,
    });
    const parsed =
      typeof res.data === 'string'
        ? (JSON.parse(res.data) as { status?: string; ok?: boolean })
        : (res.data as { status?: string; ok?: boolean } | null);
    const statusErr = parsed?.status && parsed.status !== 'OK';
    if (res.status < 200 || res.status >= 300 || parsed?.ok === false || statusErr) {
      return {
        ok: false,
        error: `ارسال به پیام‌رسان روبیکا ناموفق بود (HTTP ${res.status}). توکن و Chat ID را بررسی کنید.`,
      };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'امکان اتصال گوشی به botapi.rubika.ir برقرار نشد.' };
  }
}

export async function startNativeMonitorService(
  intervalSec: number,
  activeCount: number
): Promise<boolean> {
  if (!isCapacitorNative()) return false;
  try {
    const res = await MrTFAGNative.startMonitorService({
      intervalSec: Math.max(10, Math.min(300, Math.round(intervalSec || 15))),
      activeCount: Math.max(0, Math.round(activeCount || 0)),
    });
    return Boolean(res?.running);
  } catch {
    return false;
  }
}

export async function stopNativeMonitorService(): Promise<boolean> {
  if (!isCapacitorNative()) return false;
  try {
    await MrTFAGNative.stopMonitorService();
    return true;
  } catch {
    return false;
  }
}

export async function fireNativeAlarmNotification(payload: {
  title: string;
  body: string;
  tag: string;
  soundId?: AlertSoundId;
  vibrate?: boolean;
  playAlarmSound?: boolean;
}): Promise<boolean> {
  if (!isCapacitorNative()) return false;
  try {
    const res = await MrTFAGNative.fireAlarmNotification({
      title: payload.title,
      body: payload.body,
      tag: payload.tag,
      soundId: payload.soundId ?? 'chime',
      vibrate: payload.vibrate ?? true,
      playAlarmSound: payload.playAlarmSound ?? true,
    });
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export async function testNativeAlarmSound(
  soundId: AlertSoundId,
  vibrate: boolean
): Promise<NativeTestAlarmResult> {
  if (!isCapacitorNative()) return { ok: false };
  try {
    return await MrTFAGNative.testAlarmSound({ soundId, vibrate });
  } catch {
    return { ok: false };
  }
}

export async function previewNativeAlarmSound(soundId: AlertSoundId): Promise<boolean> {
  if (!isCapacitorNative()) return false;
  try {
    const res = await MrTFAGNative.previewSound({ soundId });
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export async function stopNativeAlarmSound(): Promise<void> {
  if (!isCapacitorNative()) return;
  try {
    await MrTFAGNative.stopAlarmSound();
  } catch {
  }
}

export async function getNativeAndroidStatus(): Promise<NativeAndroidStatus | null> {
  if (!isCapacitorNative()) return null;
  try {
    return await MrTFAGNative.getNativeStatus();
  } catch {
    return null;
  }
}

export async function requestNativeNotificationPermission(): Promise<boolean> {
  if (!isCapacitorNative()) return false;
  try {
    const res = await MrTFAGNative.requestNotificationPermission();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function openNativeNotificationSettings(): Promise<boolean> {
  if (!isCapacitorNative()) return false;
  try {
    const res = await MrTFAGNative.openNotificationSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function requestBatteryOptimizationExemption(): Promise<boolean> {
  if (!isCapacitorNative()) return false;
  try {
    const res = await MrTFAGNative.requestBatteryOptimizationExemption();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function subscribeNativeBackgroundTicks(
  onTick: (timestamp: number) => void
): Promise<() => void> {
  if (!isCapacitorNative()) return () => undefined;
  try {
    const handle = await MrTFAGNative.addListener('backgroundTick', (data) => {
      onTick(data?.timestamp || Date.now());
    });
    return () => {
      handle.remove().catch(() => undefined);
    };
  } catch {
    return () => undefined;
  }
}

export async function getNativeAppVersion(): Promise<NativeAppVersion | null> {
  if (!isCapacitorNative()) return null;
  try {
    return await MrTFAGNative.getAppVersion();
  } catch {
    return null;
  }
}

export async function downloadAndInstallNativeUpdate(
  apkUrl: string
): Promise<NativeUpdateInstallResult> {
  if (!isCapacitorNative()) {
    return { ok: false, error: 'نصب مستقیم APK فقط داخل اپلیکیشن اندروید پشتیبانی می‌شود.' };
  }
  try {
    return await MrTFAGNative.downloadAndInstallUpdate({ apkUrl });
  } catch {
    return { ok: false, error: 'امکان ارتباط با ماژول بروزرسانی اندروید برقرار نشد.' };
  }
}

export async function exportNativeBackupJson(
  filename: string,
  json: string
): Promise<NativeBackupExportResult> {
  if (!isCapacitorNative()) {
    return { ok: false, error: 'فقط داخل اپلیکیشن اندروید پشتیبانی می‌شود.' };
  }
  try {
    return await MrTFAGNative.exportBackupJson({ filename, json });
  } catch {
    return { ok: false, error: 'امکان ذخیره‌سازی فایل پشتیبان در اندروید برقرار نشد.' };
  }
}
