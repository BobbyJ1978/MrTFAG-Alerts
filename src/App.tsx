import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, BellRing, Loader2, WifiOff, X } from 'lucide-react';
import { AlarmModal, type AlarmDraft } from './components/AlarmModal.tsx';
import { AlarmsView } from './components/AlarmsView.tsx';
import { BottomNav } from './components/BottomNav.tsx';
import { ChartView } from './components/ChartView.tsx';
import { ExchangesView } from './components/ExchangesView.tsx';
import { Header, type NavTab } from './components/Header.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { useOnlineStatus } from './hooks/useOnlineStatus.ts';
import { checkAlarmsBatch, pullServerEvents, syncServerMonitor } from './lib/api.ts';
import {
  checkForAppUpdate,
  installAppUpdate,
  type UpdateCheckResult,
} from './lib/appUpdater.ts';
import { playAlertSound, triggerVibration, unlockAudio } from './lib/audio.ts';
import { formatPrice } from './lib/format.ts';
import {
  fireNativeAlarmNotification,
  getNativeAndroidStatus,
  isCapacitorNative,
  pullNativeAlarmEvents,
  requestNativeNotificationPermission,
  sendBaleNative,
  sendRubikaNative,
  sendTelegramNative,
  stopNativeAlarmSound,
  subscribeNativeAlarmEvents,
  subscribeNativeBackgroundTicks,
  syncNativeMonitorConfig,
} from './lib/nativeBridge.ts';
import { showSystemNotification } from './lib/notifications.ts';
import {
  loadAlarms,
  loadExchanges,
  loadHistory,
  loadSettings,
  saveAlarms,
  saveExchanges,
  saveHistory,
  saveSettings,
} from './lib/storage.ts';
import type { Alarm, AlertEvent, AppSettings, ExchangeConfig } from './types.ts';

interface ToastBanner {
  id: string;
  title: string;
  message: string;
}

export default function App() {
  const isOnline = useOnlineStatus();

  const [activeTab, setActiveTab] = useState<NavTab>('alarms');
  const [alarms, setAlarms] = useState<Alarm[]>(() => loadAlarms());
  const [exchanges, setExchanges] = useState<ExchangeConfig[]>(() => loadExchanges());
  const [history, setHistory] = useState<AlertEvent[]>(() => loadHistory());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());

  const [modalOpen, setModalOpen] = useState(false);
  const [editingAlarm, setEditingAlarm] = useState<Alarm | null>(null);
  const [alarmDraft, setAlarmDraft] = useState<AlarmDraft | null>(null);

  const [chartTarget, setChartTarget] = useState<{
    exchangeId: string;
    symbol: string;
    displaySymbol: string;
    quoteAsset: string;
  } | null>(null);

  const [checking, setChecking] = useState(false);
  const [lastGlobalCheck, setLastGlobalCheck] = useState<number | null>(null);
  const [toast, setToast] = useState<ToastBanner | null>(null);
  const [activeAlertModal, setActiveAlertModal] = useState<AlertEvent | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);

  // Refs to avoid stale closures inside background worker loop
  const alarmsRef = useRef(alarms);
  const exchangesRef = useRef(exchanges);
  const settingsRef = useRef(settings);
  const checkingRef = useRef(false);

  alarmsRef.current = alarms;
  exchangesRef.current = exchanges;
  settingsRef.current = settings;

  // Persist changes
  useEffect(() => saveAlarms(alarms), [alarms]);
  useEffect(() => saveExchanges(exchanges), [exchanges]);
  useEffect(() => saveHistory(history), [history]);
  useEffect(() => saveSettings(settings), [settings]);

  // Sync alarms & alert channels to 24/7 server monitor (web/Termux) or native Android ForegroundService (APK)
  useEffect(() => {
    if (isCapacitorNative()) {
      const timer = window.setTimeout(() => {
        syncNativeMonitorConfig({
          enabled: settings.nativeForegroundEnabled,
          intervalSec: settings.pollIntervalSec,
          alarms,
          exchanges,
          soundEnabled: settings.soundEnabled,
          soundId: settings.soundId,
          vibrationEnabled: settings.vibrationEnabled,
          notificationsEnabled: settings.notificationsEnabled,
          telegram: settings.telegram,
          bale: settings.bale,
          rubika: settings.rubika,
        }).catch(() => undefined);
      }, 300);
      return () => clearTimeout(timer);
    }

    const timer = window.setTimeout(() => {
      syncServerMonitor({
        enabled: settings.serverMonitorEnabled,
        termuxEnabled: settings.termuxNativeEnabled,
        exchanges,
        alarms,
        telegram: settings.telegram,
        bale: settings.bale,
        rubika: settings.rubika,
      }).catch(() => undefined);
    }, 600);
    return () => clearTimeout(timer);
  }, [
    alarms,
    exchanges,
    settings.serverMonitorEnabled,
    settings.nativeForegroundEnabled,
    settings.pollIntervalSec,
    settings.soundEnabled,
    settings.soundId,
    settings.vibrationEnabled,
    settings.notificationsEnabled,
    settings.termuxNativeEnabled,
    settings.telegram,
    settings.bale,
    settings.rubika,
  ]);

  // Pull any events triggered by server monitor or native Android background service
  const reconcileServerEvents = useCallback(async () => {
    if (isCapacitorNative()) {
      try {
        const queued = await pullNativeAlarmEvents();
        if (queued.length === 0) return;

        const alerts: AlertEvent[] = [];
        const snoozes: Array<{ alarmId: string; snoozedUntil: number; timestamp: number }> = [];
        for (const item of queued) {
          if (item.kind === 'snooze' && item.snoozedUntil) {
            snoozes.push({
              alarmId: item.alarmId,
              snoozedUntil: item.snoozedUntil,
              timestamp: item.timestamp,
            });
          } else if (item.kind === 'alert') {
            alerts.push({
              id: item.id || `nat_${item.timestamp}_${item.alarmId}`,
              alarmId: item.alarmId,
              exchangeName: item.exchangeName || '',
              symbol: item.symbol || '',
              displaySymbol: item.displaySymbol || item.symbol || '',
              type: item.type || 'price',
              price: item.price ?? 0,
              message: item.message || 'هشدار قیمت فعال شد',
              note: item.note,
              timestamp: item.timestamp,
              source: 'server',
            });
          }
        }

        if (alerts.length > 0) {
          setHistory((prev) => {
            const existingIds = new Set(prev.map((e) => e.id));
            const fresh = alerts.filter((e) => !existingIds.has(e.id));
            return fresh.length > 0 ? [...fresh, ...prev].slice(0, 100) : prev;
          });
        }

        if (alerts.length > 0 || snoozes.length > 0) {
          setAlarms((prev) => {
            const latestAlert = new Map<string, AlertEvent>();
            for (const ev of alerts) {
              const ex = latestAlert.get(ev.alarmId);
              if (!ex || ev.timestamp > ex.timestamp) latestAlert.set(ev.alarmId, ev);
            }
            const latestSnooze = new Map<string, { snoozedUntil: number; timestamp: number }>();
            for (const sn of snoozes) {
              const ex = latestSnooze.get(sn.alarmId);
              if (!ex || sn.timestamp > ex.timestamp) latestSnooze.set(sn.alarmId, sn);
            }
            let changed = false;
            const next = prev.map((alarm) => {
              let updated = alarm;
              const ev = latestAlert.get(alarm.id);
              if (ev && (!updated.triggeredAt || ev.timestamp > updated.triggeredAt)) {
                changed = true;
                updated = {
                  ...updated,
                  triggered: true,
                  triggeredAt: ev.timestamp,
                  triggeredPrice: ev.price,
                  triggeredMessage: ev.message,
                  enabled: updated.repeat ? updated.enabled : false,
                  updatedAt: Math.max(updated.updatedAt, ev.timestamp),
                };
              }
              const sn = latestSnooze.get(alarm.id);
              if (sn && sn.timestamp >= updated.updatedAt) {
                changed = true;
                updated = {
                  ...updated,
                  snoozedUntil: sn.snoozedUntil,
                  updatedAt: Math.max(updated.updatedAt, sn.timestamp),
                };
              }
              return updated;
            });
            return changed ? next : prev;
          });
        }
      } catch {
        // Ignore transient bridge errors
      }
      return;
    }

    try {
      const res = await pullServerEvents();
      if (res.ok && res.events && res.events.length > 0) {
        const events = res.events;
        setHistory((prev) => {
          const existingIds = new Set(prev.map((e) => e.id));
          const fresh = events.filter((e) => !existingIds.has(e.id));
          return fresh.length > 0 ? [...fresh, ...prev].slice(0, 100) : prev;
        });
        setAlarms((prev) => {
          const latestByAlarm = new Map<string, AlertEvent>();
          for (const ev of events) {
            const existing = latestByAlarm.get(ev.alarmId);
            if (!existing || ev.timestamp > existing.timestamp) {
              latestByAlarm.set(ev.alarmId, ev);
            }
          }
          let changed = false;
          const next = prev.map((alarm) => {
            const ev = latestByAlarm.get(alarm.id);
            if (!ev) return alarm;
            if (alarm.triggeredAt && alarm.triggeredAt >= ev.timestamp) return alarm;
            changed = true;
            return {
              ...alarm,
              triggered: true,
              triggeredAt: ev.timestamp,
              triggeredPrice: ev.price,
              triggeredMessage: ev.message,
              enabled: alarm.repeat ? alarm.enabled : false,
              updatedAt: Math.max(alarm.updatedAt, ev.timestamp),
            };
          });
          return changed ? next : prev;
        });
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  useEffect(() => {
    reconcileServerEvents();
    let unsubNativeEv: (() => void) | null = null;
    if (isCapacitorNative()) {
      subscribeNativeAlarmEvents(() => {
        reconcileServerEvents();
      }).then((unsub) => {
        unsubNativeEv = unsub;
      });
    }
    const onVis = () => {
      if (document.visibilityState === 'visible') reconcileServerEvents();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      if (unsubNativeEv) unsubNativeEv();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [reconcileServerEvents]);

  // Sync dual-theme class & mobile status bar theme-color
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', settings.theme === 'dark' ? '#0B0E14' : '#F6F7F9');
    }
  }, [settings.theme]);

  // Unlock Web Audio on first user interaction so background chimes can play on Android
  useEffect(() => {
    const unlock = () => {
      unlockAudio();
      window.removeEventListener('pointerdown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  const showToast = useCallback((title: string, message: string) => {
    const id = `${Date.now()}`;
    setToast({ id, title, message });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 6500);
  }, []);

  // Request Android 13+ notification permission automatically inside APK so taskbar alerts never drop silently
  useEffect(() => {
    if (!isCapacitorNative()) return;
    const permTimer = window.setTimeout(() => {
      getNativeAndroidStatus()
        .then((status) => {
          if (status && !status.notificationPermissionGranted) {
            return requestNativeNotificationPermission();
          }
        })
        .catch(() => undefined);
    }, 1200);
    return () => clearTimeout(permTimer);
  }, []);

  // Silent startup update check inside standalone APK
  useEffect(() => {
    if (!isCapacitorNative()) return;
    const t = window.setTimeout(() => {
      checkForAppUpdate()
        .then((res) => {
          if (res.ok && res.updateAvailable && res.latest?.apkUrl) {
            setAvailableUpdate(res);
          }
        })
        .catch(() => undefined);
    }, 2500);
    return () => clearTimeout(t);
  }, []);

  const handleInstallBannerUpdate = async () => {
    const apkUrl = availableUpdate?.latest?.apkUrl;
    if (!apkUrl || installingUpdate) return;
    setInstallingUpdate(true);
    try {
      const res = await installAppUpdate(apkUrl);
      if (!res.ok) {
        showToast(
          res.needsInstallPermission ? 'نیاز به مجوز نصب' : 'خطا در بروزرسانی',
          res.error || 'بروزرسانی انجام نشد.'
        );
      }
    } finally {
      setInstallingUpdate(false);
    }
  };

  const runAlarmCheck = useCallback(async () => {
    if (checkingRef.current) return;
    const currentAlarms = alarmsRef.current;
    const activeToCheck = currentAlarms.filter((a) => a.enabled);
    if (activeToCheck.length === 0) return;

    checkingRef.current = true;
    setChecking(true);
    try {
      const res = await checkAlarmsBatch(exchangesRef.current, activeToCheck);
      if (!res.ok || !res.evaluations) return;

      const evalMap = new Map(res.evaluations.map((ev) => [ev.alarmId, ev]));
      const now = res.checkedAt ?? Date.now();
      const s = settingsRef.current;
      const newEvents: AlertEvent[] = [];

      setAlarms((prev) =>
        prev.map((alarm) => {
          const ev = evalMap.get(alarm.id);
          if (!ev) return alarm;

          const basePatch: Partial<Alarm> = {
            lastCheckedAt: ev.checkedAt,
            lastPrice: ev.price ?? alarm.lastPrice,
            lastTargetValue: ev.targetValue ?? alarm.lastTargetValue,
            lastIndicatorValue: ev.indicatorValue ?? alarm.lastIndicatorValue,
            lastError: ev.error,
          };

          const isSnoozed = alarm.snoozedUntil && alarm.snoozedUntil > now;
          const canRepeat =
            alarm.repeat &&
            (!alarm.triggeredAt ||
              now - alarm.triggeredAt >= (alarm.cooldownMinutes || 5) * 60 * 1000);

          const shouldFire =
            ev.triggered &&
            !isSnoozed &&
            ((!alarm.triggered) || canRepeat);

          if (shouldFire) {
            const eventMsg = `${ev.message} — قیمت: ${formatPrice(ev.price, s.persianDigits)}`;
            newEvents.push({
              id: `evt_${now}_${Math.random().toString(36).slice(2, 6)}`,
              alarmId: alarm.id,
              exchangeName: alarm.exchangeName,
              symbol: alarm.symbol,
              displaySymbol: alarm.displaySymbol,
              type: alarm.type,
              price: ev.price ?? 0,
              message: eventMsg,
              note: alarm.note,
              timestamp: now,
            });

            return {
              ...alarm,
              ...basePatch,
              triggered: true,
              triggeredAt: now,
              triggeredPrice: ev.price ?? undefined,
              triggeredMessage: ev.message,
              enabled: alarm.repeat ? alarm.enabled : false,
              updatedAt: now,
            };
          }

          return { ...alarm, ...basePatch };
        })
      );

      setLastGlobalCheck(now);

      if (newEvents.length > 0) {
        setHistory((prev) => [...newEvents, ...prev].slice(0, 100));
        const first = newEvents[0];
        const firstAlarm = currentAlarms.find((a) => a.id === first.alarmId);
        const chosenSound = firstAlarm?.sound ?? s.soundId;

        if (s.soundEnabled && !isCapacitorNative()) {
          playAlertSound(chosenSound);
        }
        if (!isCapacitorNative()) {
          triggerVibration(s.vibrationEnabled);
        }
        showToast(
          `هشدار ${first.displaySymbol} (${first.exchangeName})`,
          first.message
        );
        setActiveAlertModal(first);

        if (isCapacitorNative()) {
          for (const ev of newEvents) {
            const alarmObj = currentAlarms.find((a) => a.id === ev.alarmId);
            const title = `هشدار ${ev.displaySymbol} — ${ev.exchangeName}`;
            const body = ev.note ? `${ev.message} | ${ev.note}` : ev.message;

            if (s.notificationsEnabled || s.soundEnabled || s.vibrationEnabled) {
              const fireRes = await fireNativeAlarmNotification({
                alarmId: ev.alarmId,
                title,
                body,
                exchangeName: ev.exchangeName,
                displaySymbol: ev.displaySymbol,
                note: ev.note,
                tag: `alarm-${ev.alarmId}`,
                soundId: alarmObj?.sound ?? s.soundId,
                vibrate: s.vibrationEnabled,
                playAlarmSound: s.soundEnabled,
                openFullScreen: true,
              });
              if (fireRes.pluginError) {
                showToast('خطای ماژول هشدار اندروید', fireRes.pluginError);
              } else if (fireRes.postError) {
                showToast('هشدار اعلان اندروید', fireRes.postError);
              }
            }

            const deliveries: Array<Promise<unknown>> = [];
            if (s.telegram.enabled && s.telegram.botToken && s.telegram.chatId) {
              deliveries.push(
                sendTelegramNative(s.telegram.botToken, s.telegram.chatId, `${title}\n${body}`)
              );
            }
            if (s.bale.enabled && s.bale.botToken && s.bale.chatId) {
              deliveries.push(
                sendBaleNative(s.bale.botToken, s.bale.chatId, `${title}\n${body}`)
              );
            }
            if (s.rubika.enabled && s.rubika.botToken && s.rubika.chatId) {
              deliveries.push(
                sendRubikaNative(s.rubika.botToken, s.rubika.chatId, `${title}\n${body}`)
              );
            }
            if (deliveries.length > 0) {
              await Promise.allSettled(deliveries);
            }
          }
        } else if (s.notificationsEnabled) {
          for (const ev of newEvents) {
            await showSystemNotification(
              `هشدار ${ev.displaySymbol} — ${ev.exchangeName}`,
              ev.note ? `${ev.message} | ${ev.note}` : ev.message,
              `alarm-${ev.alarmId}`
            );
          }
        }
      }
    } catch {
      // Fail quietly on transient network hiccup
    } finally {
      checkingRef.current = false;
      setChecking(false);
    }
  }, [showToast]);

  // Background-resilient Web Worker timer for polling
  useEffect(() => {
    const intervalMs = Math.max(10, settings.pollIntervalSec) * 1000;
    const workerCode = `
      let timer = null;
      self.onmessage = (e) => {
        if (e.data === 'stop') {
          if (timer) clearInterval(timer);
          timer = null;
        } else if (typeof e.data === 'number') {
          if (timer) clearInterval(timer);
          timer = setInterval(() => self.postMessage('tick'), e.data);
        }
      };
    `;

    let worker: Worker | null = null;
    let fallbackTimer: number | null = null;

    try {
      const blob = new Blob([workerCode], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      worker = new Worker(url);
      worker.onmessage = () => {
        runAlarmCheck();
      };
      worker.postMessage(intervalMs);
      URL.revokeObjectURL(url);
    } catch {
      fallbackTimer = window.setInterval(runAlarmCheck, intervalMs);
    }

    let unsubscribeNative: (() => void) | null = null;
    if (isCapacitorNative()) {
      subscribeNativeBackgroundTicks(() => {
        runAlarmCheck();
      }).then((unsub) => {
        unsubscribeNative = unsub;
      });
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        runAlarmCheck();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      if (unsubscribeNative) {
        unsubscribeNative();
      }
      if (worker) {
        worker.postMessage('stop');
        worker.terminate();
      }
      if (fallbackTimer !== null) {
        clearInterval(fallbackTimer);
      }
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [settings.pollIntervalSec, runAlarmCheck]);

  // Run one initial check shortly after boot if alarms exist
  useEffect(() => {
    if (alarms.some((a) => a.enabled)) {
      const t = window.setTimeout(runAlarmCheck, 1200);
      return () => clearTimeout(t);
    }
  }, []);

  const handleSaveAlarm = (alarm: Alarm) => {
    setAlarms((prev) => {
      const exists = prev.some((a) => a.id === alarm.id);
      if (exists) {
        return prev.map((a) => (a.id === alarm.id ? alarm : a));
      }
      return [alarm, ...prev];
    });
    if (isCapacitorNative() && alarm.enabled) {
      getNativeAndroidStatus()
        .then((status) => {
          if (status && !status.notificationPermissionGranted) {
            return requestNativeNotificationPermission();
          }
        })
        .catch(() => undefined);
    }
    setTimeout(runAlarmCheck, 400);
    showToast('ذخیره شد', `آلارم ${alarm.displaySymbol} با موفقیت ثبت شد.`);
  };

  const handleDeleteAlarm = (id: string) => {
    setAlarms((prev) => prev.filter((a) => a.id !== id));
  };

  const handleToggleAlarm = (id: string) => {
    setAlarms((prev) =>
      prev.map((a) =>
        a.id === id
          ? {
              ...a,
              enabled: !a.enabled,
              snoozedUntil: undefined,
              updatedAt: Date.now(),
            }
          : a
      )
    );
  };

  const handleResetAlarm = (id: string) => {
    setAlarms((prev) =>
      prev.map((a) =>
        a.id === id
          ? {
              ...a,
              enabled: true,
              triggered: false,
              triggeredAt: undefined,
              triggeredPrice: undefined,
              triggeredMessage: undefined,
              snoozedUntil: undefined,
              updatedAt: Date.now(),
            }
          : a
      )
    );
    setTimeout(runAlarmCheck, 400);
  };

  const handleSnoozeAlarm = (id: string, minutes: number) => {
    setAlarms((prev) =>
      prev.map((a) =>
        a.id === id
          ? { ...a, snoozedUntil: Date.now() + minutes * 60 * 1000, updatedAt: Date.now() }
          : a
      )
    );
    showToast('حالت سکوت فعال شد', `این آلارم تا ${minutes} دقیقه آینده هشدار نمی‌دهد.`);
  };

  const handleSaveExchange = (ex: ExchangeConfig) => {
    setExchanges((prev) => {
      const exists = prev.some((e) => e.id === ex.id);
      if (exists) return prev.map((e) => (e.id === ex.id ? ex : e));
      return [...prev, ex];
    });
    showToast('صرافی ذخیره شد', `تنظیمات صرافی ${ex.name} بروزرسانی شد.`);
  };

  const handleDeleteExchange = (id: string) => {
    setExchanges((prev) => prev.filter((e) => e.id !== id));
  };

  const handleUpdateExchangeStatus = (id: string, patch: Partial<ExchangeConfig>) => {
    setExchanges((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  };

  const triggeredCount = alarms.filter((a) => a.triggered).length;

  return (
    <div className="min-h-dvh bg-[#F6F7F9] text-slate-900 dark:bg-[#0B0E14] dark:text-slate-100">
      <Header
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onCreateAlarm={() => {
          setEditingAlarm(null);
          setAlarmDraft(null);
          setModalOpen(true);
        }}
      />

      {/* In-app Alert Toast */}
      {toast && (
        <div className="fixed top-16 md:top-20 left-4 right-4 sm:left-6 sm:right-auto sm:w-96 z-50 animate-toast-in">
          <div className="flex items-start gap-3 rounded-2xl border border-blue-500/30 bg-white dark:bg-[#131823] p-4 shadow-2xl">
            <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-50">
                {toast.title}
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {toast.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="بستن اعلان"
              className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Offline Banner */}
      {!isOnline && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-2 text-center text-xs font-medium text-amber-800 dark:text-amber-300">
          <span className="inline-flex items-center gap-1.5">
            <WifiOff className="h-3.5 w-3.5" />
            اتصال اینترنت قطع است — داده‌های ذخیره‌شده نمایش داده می‌شوند.
          </span>
        </div>
      )}

      {/* In-App APK Update Banner */}
      {availableUpdate?.updateAvailable &&
        availableUpdate.latest?.apkUrl &&
        !updateBannerDismissed && (
          <div className="border-b border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 text-xs">
              <div className="font-medium text-emerald-900 dark:text-emerald-200">
                نسخه جدید <span dir="ltr" className="font-mono font-bold">{availableUpdate.latest.tagName}</span> روی گیت‌هاب منتشر شده است.
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleInstallBannerUpdate}
                  disabled={installingUpdate}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer disabled:opacity-60"
                >
                  {installingUpdate ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ArrowDownToLine className="h-3.5 w-3.5" />
                  )}
                  {installingUpdate ? 'در حال دانلود...' : 'آپدیت برنامه'}
                </button>
                <button
                  type="button"
                  onClick={() => setUpdateBannerDismissed(true)}
                  aria-label="بستن پیام آپدیت"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 md:px-6 pt-5 pb-24 md:pb-12">
        {activeTab === 'alarms' && (
          <AlarmsView
            alarms={alarms}
            history={history}
            checking={checking}
            lastGlobalCheck={lastGlobalCheck}
            persianDigits={settings.persianDigits}
            onRefreshNow={runAlarmCheck}
            onCreateAlarm={() => {
              setEditingAlarm(null);
              setAlarmDraft(null);
              setModalOpen(true);
            }}
            onEditAlarm={(alarm) => {
              setEditingAlarm(alarm);
              setAlarmDraft(null);
              setModalOpen(true);
            }}
            onDeleteAlarm={handleDeleteAlarm}
            onToggleAlarm={handleToggleAlarm}
            onResetAlarm={handleResetAlarm}
            onSnoozeAlarm={handleSnoozeAlarm}
            onOpenChart={(alarm) => {
              setChartTarget({
                exchangeId: alarm.exchangeId,
                symbol: alarm.symbol,
                displaySymbol: alarm.displaySymbol,
                quoteAsset: alarm.quoteAsset,
              });
              setActiveTab('chart');
            }}
            onClearHistory={() => setHistory([])}
          />
        )}

        {activeTab === 'chart' && (
          <ChartView
            exchanges={exchanges}
            alarms={alarms}
            initialExchangeId={chartTarget?.exchangeId}
            initialSymbol={chartTarget?.symbol}
            initialDisplaySymbol={chartTarget?.displaySymbol}
            initialQuoteAsset={chartTarget?.quoteAsset}
            persianDigits={settings.persianDigits}
            theme={settings.theme}
            onCreateAlarmFromChart={(draft) => {
              setEditingAlarm(null);
              setAlarmDraft(draft);
              setModalOpen(true);
            }}
          />
        )}

        {activeTab === 'exchanges' && (
          <ExchangesView
            exchanges={exchanges}
            persianDigits={settings.persianDigits}
            onSaveExchange={handleSaveExchange}
            onDeleteExchange={handleDeleteExchange}
            onUpdateExchangeStatus={handleUpdateExchangeStatus}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            onChangeSettings={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
            alarms={alarms}
            exchanges={exchanges}
            onImportBackup={(data) => {
              if (Array.isArray(data.alarms)) setAlarms(data.alarms);
              if (Array.isArray(data.exchanges)) setExchanges(data.exchanges);
            }}
          />
        )}
      </main>

      <BottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        triggeredCount={triggeredCount}
      />

      <AlarmModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        exchanges={exchanges}
        editingAlarm={editingAlarm}
        draft={alarmDraft}
        defaultSound={settings.soundId}
        persianDigits={settings.persianDigits}
        theme={settings.theme}
        onSave={handleSaveAlarm}
      />

      {/* In-App Triggered Alarm Window */}
      {activeAlertModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="پنجره هشدار قیمت"
        >
          <div className="w-full max-w-md rounded-2xl border border-blue-500/40 bg-white dark:bg-[#131823] p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-600/15 text-blue-600 dark:text-blue-400">
                <BellRing className="h-6 w-6 animate-bounce" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-blue-600 dark:text-blue-400">
                  آلارم قیمت فعال شد · {activeAlertModal.exchangeName}
                </div>
                <h2 className="mt-0.5 text-lg font-bold text-slate-900 dark:text-slate-50" dir="ltr">
                  {activeAlertModal.displaySymbol}
                </h2>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-[#0B0E14] p-3.5 text-sm leading-relaxed text-slate-800 dark:text-slate-100">
              <div>{activeAlertModal.message}</div>
              {activeAlertModal.note && (
                <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  یادداشت: {activeAlertModal.note}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  stopNativeAlarmSound().catch(() => undefined);
                  setActiveAlertModal(null);
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-500 cursor-pointer"
              >
                متوجه شدم (قطع زنگ)
              </button>
              <button
                type="button"
                onClick={() => {
                  stopNativeAlarmSound().catch(() => undefined);
                  handleSnoozeAlarm(activeAlertModal.alarmId, 5);
                  setActiveAlertModal(null);
                }}
                className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                سکوت ۵ دقیقه
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
