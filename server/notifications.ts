import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import * as webpush from 'web-push';
import type {
  Alarm,
  AlertEvent,
  ExchangeConfig,
  MessengerBotSettings,
  TelegramSettings,
} from '../src/types.ts';
import { assertSafePublicUrl } from './exchanges.ts';

const execFileAsync = promisify(execFile);

export interface PushSubscriptionRecord {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
}

interface PersistedMonitorState {
  enabled: boolean;
  termuxNativeEnabled: boolean;
  exchanges: ExchangeConfig[];
  alarms: Alarm[];
  pushSubscribers: PushSubscriptionRecord[];
  pendingEvents: AlertEvent[];
  persistedAt: number;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STATE_FILE = path.join(DATA_DIR, 'monitor-state.json');

// Initialize VAPID keys from environment or generate an ephemeral keypair in memory.
let vapidPublicKey = process.env.VAPID_PUBLIC_KEY?.trim() || '';
let vapidPrivateKey = process.env.VAPID_PRIVATE_KEY?.trim() || '';
const vapidSubject = process.env.VAPID_SUBJECT?.trim() || 'mailto:alerts@mrtfag.local';

if (!vapidPublicKey || !vapidPrivateKey) {
  const generated = webpush.generateVAPIDKeys();
  vapidPublicKey = generated.publicKey;
  vapidPrivateKey = generated.privateKey;
}

webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

const pushSubscribers = new Map<string, PushSubscriptionRecord>();
let syncedExchanges: ExchangeConfig[] = [];
let syncedAlarms: Alarm[] = [];
let telegramConfig: TelegramSettings = {
  enabled: Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID),
  botToken: process.env.TELEGRAM_BOT_TOKEN?.trim() || '',
  chatId: process.env.TELEGRAM_CHAT_ID?.trim() || '',
};
let baleConfig: MessengerBotSettings = {
  enabled: Boolean(process.env.BALE_BOT_TOKEN && process.env.BALE_CHAT_ID),
  botToken: process.env.BALE_BOT_TOKEN?.trim() || '',
  chatId: process.env.BALE_CHAT_ID?.trim() || '',
};
let rubikaConfig: MessengerBotSettings = {
  enabled: Boolean(process.env.RUBIKA_BOT_TOKEN && process.env.RUBIKA_CHAT_ID),
  botToken: process.env.RUBIKA_BOT_TOKEN?.trim() || '',
  chatId: process.env.RUBIKA_CHAT_ID?.trim() || '',
};
let pendingEvents: AlertEvent[] = [];
let lastCycleAt: number | null = null;
let monitorEnabledFlag = true;
let monitorRunning = false;
let termuxNativeEnabled = true;
let persistedAt: number | null = null;

function sanitizeExchangesForDisk(list: ExchangeConfig[]): ExchangeConfig[] {
  return list.map(({ apiHeaderValue: _omitSecret, ...rest }) => rest);
}

function saveStateToDisk(): void {
  try {
    if (!STATE_FILE.startsWith(DATA_DIR + path.sep)) return;
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    const now = Date.now();
    const payload: PersistedMonitorState = {
      enabled: monitorEnabledFlag,
      termuxNativeEnabled,
      exchanges: sanitizeExchangesForDisk(syncedExchanges),
      alarms: syncedAlarms,
      pushSubscribers: Array.from(pushSubscribers.values()),
      pendingEvents,
      persistedAt: now,
    };
    const tmpFile = `${STATE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpFile, STATE_FILE);
    persistedAt = now;
  } catch {
    // Ignore read-only filesystem errors gracefully
  }
}

function loadStateFromDisk(): void {
  try {
    if (!STATE_FILE.startsWith(DATA_DIR + path.sep) || !fs.existsSync(STATE_FILE)) return;
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedMonitorState>;
    if (typeof parsed.enabled === 'boolean') monitorEnabledFlag = parsed.enabled;
    if (typeof parsed.termuxNativeEnabled === 'boolean') {
      termuxNativeEnabled = parsed.termuxNativeEnabled;
    }
    if (Array.isArray(parsed.exchanges)) syncedExchanges = parsed.exchanges;
    if (Array.isArray(parsed.alarms)) syncedAlarms = parsed.alarms;
    if (Array.isArray(parsed.pendingEvents)) pendingEvents = parsed.pendingEvents.slice(0, 100);
    if (Array.isArray(parsed.pushSubscribers)) {
      for (const sub of parsed.pushSubscribers) {
        if (sub?.endpoint && sub?.keys?.p256dh && sub?.keys?.auth) {
          pushSubscribers.set(sub.endpoint, sub);
        }
      }
    }
    if (typeof parsed.persistedAt === 'number') persistedAt = parsed.persistedAt;
    monitorRunning = monitorEnabledFlag && syncedAlarms.some((a) => a.enabled);
  } catch {
    // Ignore corrupt state files cleanly
  }
}

loadStateFromDisk();

function hasExecutable(binName: string): boolean {
  const pathEnv = process.env.PATH || '';
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    try {
      fs.accessSync(path.join(dir, binName), fs.constants.X_OK);
      return true;
    } catch {
      continue;
    }
  }
  return false;
}

const ALARM_WAV_FILE = path.join(DATA_DIR, 'alarm.wav');

function ensureAlarmWavFile(): string | null {
  try {
    if (!ALARM_WAV_FILE.startsWith(DATA_DIR + path.sep)) return null;
    if (fs.existsSync(ALARM_WAV_FILE)) return ALARM_WAV_FILE;
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });

    const sampleRate = 22050;
    const durationSec = 2.4;
    const numSamples = Math.floor(sampleRate * durationSec);
    const dataSize = numSamples * 2;
    const buffer = Buffer.alloc(44 + dataSize);

    buffer.write('RIFF', 0);
    buffer.writeUInt32LE(36 + dataSize, 4);
    buffer.write('WAVE', 8);
    buffer.write('fmt ', 12);
    buffer.writeUInt32LE(16, 16); // PCM chunk size
    buffer.writeUInt16LE(1, 20); // PCM format
    buffer.writeUInt16LE(1, 22); // Mono
    buffer.writeUInt32LE(sampleRate, 24);
    buffer.writeUInt32LE(sampleRate * 2, 28);
    buffer.writeUInt16LE(2, 32);
    buffer.writeUInt16LE(16, 34);
    buffer.write('data', 36);
    buffer.writeUInt32LE(dataSize, 40);

    // 3 crisp ascending double-beeps (880Hz / 1174Hz / 1568Hz)
    const tones = [
      { start: 0.0, end: 0.25, freq: 880 },
      { start: 0.32, end: 0.57, freq: 1174.66 },
      { start: 0.64, end: 0.96, freq: 1567.98 },
      { start: 1.25, end: 1.50, freq: 880 },
      { start: 1.57, end: 1.82, freq: 1174.66 },
      { start: 1.89, end: 2.30, freq: 1567.98 },
    ];

    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      let sample = 0;
      for (const tone of tones) {
        if (t >= tone.start && t <= tone.end) {
          const env = Math.min(1, (t - tone.start) * 40, (tone.end - t) * 30);
          sample = Math.sin(2 * Math.PI * tone.freq * t) * env * 0.78;
          break;
        }
      }
      buffer.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(sample * 32767))), 44 + i * 2);
    }

    fs.writeFileSync(ALARM_WAV_FILE, buffer, { mode: 0o600 });
    return ALARM_WAV_FILE;
  } catch {
    return null;
  }
}

export function isTermuxApiAvailable(): boolean {
  return hasExecutable('termux-notification');
}

function cleanArgText(input: string, maxLen: number): string {
  return input
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export async function sendTermuxAlert(payload: {
  title: string;
  body: string;
  tag: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (!isTermuxApiAvailable()) {
    return {
      ok: false,
      error: 'پکیج termux-api روی سیستم نصب نیست یا این سرور خارج از Termux اجرا می‌شود.',
    };
  }

  const safeId = cleanArgText(payload.tag.replace(/[^A-Za-z0-9_-]/g, '_'), 48) || 'mrtfag_alert';
  const safeTitle = cleanArgText(payload.title, 90) || 'MrTFAG Alerts';
  const safeBody = cleanArgText(payload.body, 260) || 'هشدار جدید قیمت';

  const tasks: Array<Promise<unknown>> = [
    execFileAsync(
      'termux-notification',
      [
        '--id',
        safeId,
        '--title',
        safeTitle,
        '--content',
        safeBody,
        '--priority',
        'max',
        '--sound',
        '--vibrate',
        '300,150,300,150,500',
      ],
      { timeout: 12000 }
    ),
  ];

  if (hasExecutable('termux-vibrate')) {
    tasks.push(execFileAsync('termux-vibrate', ['-d', '700', '-f'], { timeout: 6000 }));
  }

  if (hasExecutable('termux-media-player')) {
    const wavPath = ensureAlarmWavFile();
    if (wavPath) {
      tasks.push(execFileAsync('termux-media-player', ['play', wavPath], { timeout: 8000 }));
    }
  }

  const results = await Promise.allSettled(tasks);
  const notifOk = results[0].status === 'fulfilled';
  if (notifOk) {
    return { ok: true };
  }
  return {
    ok: false,
    error: 'خطا در اجرای termux-notification. مطمئن شوید اپلیکیشن Termux:API (از F-Droid) هم نصب شده، باتری آن Unrestricted و مجوز اعلان آن فعال است.',
  };
}

export function getVapidPublicKey(): string {
  return vapidPublicKey;
}

export async function addPushSubscriber(sub: PushSubscriptionRecord): Promise<void> {
  await assertSafePublicUrl(sub.endpoint);
  pushSubscribers.set(sub.endpoint, sub);
  saveStateToDisk();
}

export function removePushSubscriber(endpoint: string): boolean {
  const deleted = pushSubscribers.delete(endpoint);
  if (deleted) saveStateToDisk();
  return deleted;
}

export function getPushSubscriberCount(): number {
  return pushSubscribers.size;
}

export function validateTelegramCredentials(botToken: string, chatId: string): string | null {
  if (!/^\d{6,14}:[A-Za-z0-9_-]{25,60}$/.test(botToken.trim())) {
    return 'فرمت توکن ربات تلگرام نامعتبر است (مثال: 123456789:AAH...).';
  }
  if (!/^-?\d{4,20}$|^@[A-Za-z0-9_]{4,40}$/.test(chatId.trim())) {
    return 'شناسه چت (Chat ID) نامعتبر است (عدد یا @username).';
  }
  return null;
}

export function validateBaleCredentials(botToken: string, chatId: string): string | null {
  if (!/^\d{5,16}:[A-Za-z0-9_-]{20,90}$/.test(botToken.trim())) {
    return 'فرمت توکن بازوی بله نامعتبر است (مثال: 123456789:abcd...).';
  }
  if (!/^-?\d{4,24}$|^@[A-Za-z0-9_]{3,40}$/.test(chatId.trim())) {
    return 'شناسه چت (Chat ID) بله نامعتبر است (عدد یا @username).';
  }
  return null;
}

export function validateRubikaCredentials(botToken: string, chatId: string): string | null {
  if (!/^[A-Za-z0-9_:-]{12,120}$/.test(botToken.trim())) {
    return 'فرمت توکن ربات روبیکا نامعتبر است.';
  }
  if (!/^[A-Za-z0-9_@-]{4,80}$/.test(chatId.trim())) {
    return 'شناسه چت (Chat ID) روبیکا نامعتبر است (مثلاً b0QF... یا u0...).';
  }
  return null;
}

export async function sendBaleMessage(
  botToken: string,
  chatId: string,
  text: string
): Promise<{ ok: boolean; error?: string }> {
  const err = validateBaleCredentials(botToken, chatId);
  if (err) return { ok: false, error: err };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8500);
  try {
    const url = `https://tapi.bale.ai/bot${botToken.trim()}/sendMessage`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId.trim(),
        text,
      }),
      redirect: 'error',
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean } | null;
    if (!res.ok || data?.ok === false) {
      return {
        ok: false,
        error: `ارسال به پیام‌رسان بله ناموفق بود (HTTP ${res.status}). توکن و Chat ID را بررسی کنید.`,
      };
    }
    return { ok: true };
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') {
      return { ok: false, error: 'زمان انتظار ارتباط با سرور بله به پایان رسید.' };
    }
    return { ok: false, error: 'امکان اتصال سرور به tapi.bale.ai برقرار نشد.' };
  } finally {
    clearTimeout(timer);
  }
}

export async function sendRubikaMessage(
  botToken: string,
  chatId: string,
  text: string
): Promise<{ ok: boolean; error?: string }> {
  const err = validateRubikaCredentials(botToken, chatId);
  if (err) return { ok: false, error: err };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8500);
  try {
    const url = `https://botapi.rubika.ir/v3/${botToken.trim()}/sendMessage`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId.trim(),
        text,
      }),
      redirect: 'error',
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => null)) as { status?: string; ok?: boolean } | null;
    const statusErr = data?.status && data.status !== 'OK';
    if (!res.ok || data?.ok === false || statusErr) {
      return {
        ok: false,
        error: `ارسال به پیام‌رسان روبیکا ناموفق بود (HTTP ${res.status}). توکن و Chat ID را بررسی کنید.`,
      };
    }
    return { ok: true };
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') {
      return { ok: false, error: 'زمان انتظار ارتباط با سرور روبیکا به پایان رسید.' };
    }
    return { ok: false, error: 'امکان اتصال سرور به botapi.rubika.ir برقرار نشد.' };
  } finally {
    clearTimeout(timer);
  }
}

export async function sendTelegramMessage(
  botToken: string,
  chatId: string,
  text: string
): Promise<{ ok: boolean; error?: string }> {
  const err = validateTelegramCredentials(botToken, chatId);
  if (err) return { ok: false, error: err };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const url = `https://api.telegram.org/bot${botToken.trim()}/sendMessage`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId.trim(),
        text,
        disable_web_page_preview: true,
      }),
      redirect: 'error',
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        error: `ارسال به تلگرام ناموفق بود (HTTP ${res.status}). توکن و Chat ID را بررسی کنید.`,
      };
    }
    return { ok: true };
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') {
      return { ok: false, error: 'زمان انتظار ارتباط با سرور تلگرام به پایان رسید.' };
    }
    return { ok: false, error: 'امکان اتصال سرور به api.telegram.org برقرار نشد.' };
  } finally {
    clearTimeout(timer);
  }
}

export async function broadcastWebPush(payload: {
  title: string;
  body: string;
  tag: string;
  url?: string;
}): Promise<number> {
  if (pushSubscribers.size === 0) return 0;
  let delivered = 0;
  const bodyJson = JSON.stringify({
    title: payload.title,
    body: payload.body,
    tag: payload.tag,
    url: payload.url || '/',
  });

  let pruned = false;
  await Promise.all(
    Array.from(pushSubscribers.entries()).map(async ([endpoint, sub]) => {
      try {
        await webpush.sendNotification(sub, bodyJson, { TTL: 600 });
        delivered += 1;
      } catch (err: unknown) {
        const status = (err as { statusCode?: number })?.statusCode;
        if (status === 404 || status === 410) {
          pushSubscribers.delete(endpoint);
          pruned = true;
        }
      }
    })
  );
  if (pruned) saveStateToDisk();
  return delivered;
}

export function syncMonitorState(params: {
  exchanges: ExchangeConfig[];
  alarms: Alarm[];
  telegram?: TelegramSettings;
  bale?: MessengerBotSettings;
  rubika?: MessengerBotSettings;
  enabled: boolean;
  termuxEnabled?: boolean;
}) {
  syncedExchanges = params.exchanges;
  syncedAlarms = params.alarms;
  monitorEnabledFlag = params.enabled;
  if (typeof params.termuxEnabled === 'boolean') {
    termuxNativeEnabled = params.termuxEnabled;
  }
  if (params.telegram) {
    if (params.telegram.enabled && params.telegram.botToken && params.telegram.chatId) {
      const invalid = validateTelegramCredentials(params.telegram.botToken, params.telegram.chatId);
      if (!invalid) {
        telegramConfig = {
          enabled: true,
          botToken: params.telegram.botToken.trim(),
          chatId: params.telegram.chatId.trim(),
        };
      }
    } else if (!params.telegram.enabled) {
      telegramConfig = { enabled: false, botToken: '', chatId: '' };
    }
  }
  if (params.bale) {
    if (params.bale.enabled && params.bale.botToken && params.bale.chatId) {
      const invalid = validateBaleCredentials(params.bale.botToken, params.bale.chatId);
      if (!invalid) {
        baleConfig = {
          enabled: true,
          botToken: params.bale.botToken.trim(),
          chatId: params.bale.chatId.trim(),
        };
      }
    } else if (!params.bale.enabled) {
      baleConfig = { enabled: false, botToken: '', chatId: '' };
    }
  }
  if (params.rubika) {
    if (params.rubika.enabled && params.rubika.botToken && params.rubika.chatId) {
      const invalid = validateRubikaCredentials(params.rubika.botToken, params.rubika.chatId);
      if (!invalid) {
        rubikaConfig = {
          enabled: true,
          botToken: params.rubika.botToken.trim(),
          chatId: params.rubika.chatId.trim(),
        };
      }
    } else if (!params.rubika.enabled) {
      rubikaConfig = { enabled: false, botToken: '', chatId: '' };
    }
  }
  monitorRunning = monitorEnabledFlag && syncedAlarms.some((a) => a.enabled);
  saveStateToDisk();
}

export function getSyncedState() {
  return {
    exchanges: syncedExchanges,
    alarms: syncedAlarms,
    telegram: telegramConfig,
    bale: baleConfig,
    rubika: rubikaConfig,
    enabled: monitorRunning,
    termuxNativeEnabled,
  };
}

export function updateSyncedAlarms(alarms: Alarm[], cycleAt: number) {
  syncedAlarms = alarms;
  lastCycleAt = cycleAt;
  saveStateToDisk();
}

export function enqueuePendingEvents(events: AlertEvent[]) {
  pendingEvents = [...events, ...pendingEvents].slice(0, 100);
  saveStateToDisk();
}

export function drainPendingEvents(): AlertEvent[] {
  const out = pendingEvents;
  if (out.length > 0) {
    pendingEvents = [];
    saveStateToDisk();
  }
  return out;
}

export function getMonitorStatus() {
  return {
    running: monitorRunning,
    syncedAlarmCount: syncedAlarms.filter((a) => a.enabled).length,
    lastCycleAt,
    pushSubscriberCount: pushSubscribers.size,
    telegramConfigured: Boolean(telegramConfig.enabled && telegramConfig.botToken && telegramConfig.chatId),
    baleConfigured: Boolean(baleConfig.enabled && baleConfig.botToken && baleConfig.chatId),
    rubikaConfigured: Boolean(rubikaConfig.enabled && rubikaConfig.botToken && rubikaConfig.chatId),
    pendingEventCount: pendingEvents.length,
    termuxAvailable: isTermuxApiAvailable(),
    persistedAt,
  };
}
