import { DEFAULT_EXCHANGES } from './format.ts';
import type { Alarm, AlertEvent, AppSettings, ExchangeConfig } from '../types.ts';

const KEYS = {
  alarms: 'nabdarz_alarms_v1',
  exchanges: 'nabdarz_exchanges_v1',
  history: 'nabdarz_history_v1',
  settings: 'nabdarz_settings_v1',
};

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  soundEnabled: true,
  soundId: 'chime',
  vibrationEnabled: true,
  notificationsEnabled: true,
  pollIntervalSec: 15,
  persianDigits: false,
  serverMonitorEnabled: true,
  nativeForegroundEnabled: true,
  webPushEnabled: false,
  termuxNativeEnabled: true,
  telegram: {
    enabled: false,
    botToken: '',
    chatId: '',
  },
  bale: {
    enabled: false,
    botToken: '',
    chatId: '',
  },
  rubika: {
    enabled: false,
    botToken: '',
    chatId: '',
  },
};

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadAlarms(): Alarm[] {
  return readJson<Alarm[]>(KEYS.alarms, []);
}

export function saveAlarms(alarms: Alarm[]): void {
  writeJson(KEYS.alarms, alarms);
}

export function loadExchanges(): ExchangeConfig[] {
  const saved = readJson<ExchangeConfig[] | null>(KEYS.exchanges, null);
  if (!saved || !Array.isArray(saved) || saved.length === 0) {
    return DEFAULT_EXCHANGES;
  }
  // Ensure all built-in exchanges always exist while preserving user edits & custom exchanges
  const byId = new Map(saved.map((e) => [e.id, e]));
  const merged: ExchangeConfig[] = DEFAULT_EXCHANGES.map((def) => {
    const existing = byId.get(def.id);
    return existing ? { ...def, ...existing, isBuiltIn: true, kind: def.kind } : def;
  });
  const customs = saved.filter((e) => !e.isBuiltIn && e.kind === 'custom');
  return [...merged, ...customs];
}

export function saveExchanges(exchanges: ExchangeConfig[]): void {
  writeJson(KEYS.exchanges, exchanges);
}

export function loadHistory(): AlertEvent[] {
  return readJson<AlertEvent[]>(KEYS.history, []);
}

export function saveHistory(history: AlertEvent[]): void {
  writeJson(KEYS.history, history.slice(0, 100));
}

export function loadSettings(): AppSettings {
  const saved = readJson<Partial<AppSettings>>(KEYS.settings, {});
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    telegram: {
      ...DEFAULT_SETTINGS.telegram,
      ...(saved.telegram ?? {}),
    },
    bale: {
      ...DEFAULT_SETTINGS.bale,
      ...(saved.bale ?? {}),
    },
    rubika: {
      ...DEFAULT_SETTINGS.rubika,
      ...(saved.rubika ?? {}),
    },
  };
}

export function saveSettings(settings: AppSettings): void {
  writeJson(KEYS.settings, settings);
}
