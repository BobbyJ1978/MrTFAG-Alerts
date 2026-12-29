import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  BellRing,
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Moon,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Sun,
  Terminal,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  fetchMonitorStatus,
  fetchVapidPublicKey,
  registerPushSubscription,
  testBaleAlert,
  testRubikaAlert,
  testServerWebPush,
  testTelegramAlert,
  testTermuxAlert,
  unregisterPushSubscription,
} from '../lib/api.ts';
import {
  checkForAppUpdate,
  getInstalledAppVersion,
  GITHUB_RELEASES_PAGE,
  installAppUpdate,
  type InstalledVersionInfo,
  type UpdateCheckResult,
} from '../lib/appUpdater.ts';
import { ALERT_SOUNDS, playAlertSound, triggerVibration } from '../lib/audio.ts';
import { formatTimeAgo } from '../lib/format.ts';
import {
  exportNativeBackupJson,
  getNativeAndroidStatus,
  isCapacitorNative,
  openNativeFullScreenIntentSettings,
  openNativeNotificationSettings,
  requestBatteryOptimizationExemption,
  requestNativeNotificationPermission,
  testNativeAlarmSound,
  type NativeAndroidStatus,
} from '../lib/nativeBridge.ts';
import {
  getNotificationPermission,
  requestNotificationPermission,
  showSystemNotification,
  subscribeToWebPush,
  unsubscribeFromWebPush,
} from '../lib/notifications.ts';
import type {
  Alarm,
  AlertSoundId,
  AppSettings,
  ExchangeConfig,
  ServerMonitorStatus,
} from '../types.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface SettingsViewProps {
  settings: AppSettings;
  onChangeSettings: (patch: Partial<AppSettings>) => void;
  alarms: Alarm[];
  exchanges: ExchangeConfig[];
  onImportBackup: (data: { alarms?: Alarm[]; exchanges?: ExchangeConfig[] }) => void;
}

const TERMUX_CMD = `bash scripts/termux-setup.sh
bash scripts/termux-start.sh`;

const CAPACITOR_CMD = `npm i -D @capacitor/cli && npm i @capacitor/core @capacitor/android
npx cap add android
npm run build && npx cap sync android
npx cap open android`;

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onChangeSettings,
  alarms,
  exchanges,
  onImportBackup,
}) => {
  const isNativeApk = isCapacitorNative();
  const [permState, setPermState] = useState(getNotificationPermission());
  const [feedback, setFeedback] = useState<string | null>(null);
  const [monitorStatus, setMonitorStatus] = useState<ServerMonitorStatus | null>(null);
  const [nativeStatus, setNativeStatus] = useState<NativeAndroidStatus | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [msgBusy, setMsgBusy] = useState(false);
  const [activeMessenger, setActiveMessenger] = useState<'telegram' | 'bale' | 'rubika'>('telegram');
  const [termuxBusy, setTermuxBusy] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [copiedTermux, setCopiedTermux] = useState(false);
  const [installedVersion, setInstalledVersion] = useState<InstalledVersionInfo>({
    versionName: '1.1.0',
    versionCode: 0,
  });
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    getInstalledAppVersion()
      .then((v) => setInstalledVersion(v))
      .catch(() => undefined);
  }, []);

  const refreshNativeStatus = () => {
    if (!isNativeApk) return;
    getNativeAndroidStatus()
      .then((s) => {
        if (s) setNativeStatus(s);
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    if (isNativeApk) {
      refreshNativeStatus();
      const onVis = () => {
        if (document.visibilityState === 'visible') refreshNativeStatus();
      };
      document.addEventListener('visibilitychange', onVis);
      return () => document.removeEventListener('visibilitychange', onVis);
    }

    fetchMonitorStatus()
      .then((res) => {
        if (res.ok && res.status) setMonitorStatus(res.status);
      })
      .catch(() => undefined);
  }, [
    isNativeApk,
    settings.serverMonitorEnabled,
    settings.nativeForegroundEnabled,
    settings.webPushEnabled,
    settings.termuxNativeEnabled,
    settings.telegram.enabled,
    settings.bale.enabled,
    settings.rubika.enabled,
    alarms.length,
  ]);

  const showTempMsg = (msg: string, durationMs = 7500) => {
    setFeedback(msg);
    setTimeout(() => setFeedback((prev) => (prev === msg ? null : prev)), durationMs);
  };

  const handleRequestNotif = async () => {
    const res = await requestNotificationPermission();
    setPermState(res);
    if (res === 'granted') {
      onChangeSettings({ notificationsEnabled: true });
      await showSystemNotification('MrTFAG Alerts', 'نوتیفیکیشن‌ها با موفقیت فعال شدند.');
      showTempMsg('مجوز اعلان‌ها فعال شد.');
    } else if (res === 'denied') {
      showTempMsg('دسترسی اعلان در مرورگر مسدود است. از تنظیمات گوشی فعال کنید.');
    }
  };

  const handleToggleWebPush = async () => {
    setPushBusy(true);
    try {
      if (settings.webPushEnabled) {
        const endpoint = await unsubscribeFromWebPush();
        if (endpoint) await unregisterPushSubscription(endpoint);
        onChangeSettings({ webPushEnabled: false });
        showTempMsg('اشتراک Web Push غیرفعال شد.');
      } else {
        const keyRes = await fetchVapidPublicKey();
        if (!keyRes.ok || !keyRes.publicKey) {
          showTempMsg('کلید سرور Web Push دریافت نشد.');
          return;
        }
        const subRes = await subscribeToWebPush(keyRes.publicKey);
        if (!subRes.ok || !subRes.subscription) {
          showTempMsg(subRes.error || 'خطا در فعال‌سازی Web Push');
          return;
        }
        const regRes = await registerPushSubscription(subRes.subscription);
        if (!regRes.ok) {
          showTempMsg(regRes.error || 'ثبت اشتراک در سرور ناموفق بود.');
          return;
        }
        setPermState(getNotificationPermission());
        if (regRes.status) setMonitorStatus(regRes.status);
        onChangeSettings({ webPushEnabled: true, notificationsEnabled: true });
        showTempMsg('اعلان Web Push سرور فعال شد.');
      }
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestWebPush = async () => {
    const res = await testServerWebPush();
    if (res.ok) {
      showTempMsg('اعلان آزمایشی Web Push از سرور ارسال شد.');
    } else {
      showTempMsg(res.error || 'ابتدا Web Push را فعال کنید.');
    }
  };

  const handleTestMessenger = async (channel: 'telegram' | 'bale' | 'rubika') => {
    const cfg = settings[channel];
    const label = channel === 'telegram' ? 'تلگرام' : channel === 'bale' ? 'بله' : 'روبیکا';
    if (!cfg.botToken.trim() || !cfg.chatId.trim()) {
      showTempMsg(`ابتدا توکن ربات و Chat ID ${label} را وارد کنید.`);
      return;
    }
    setMsgBusy(true);
    try {
      const res =
        channel === 'telegram'
          ? await testTelegramAlert(cfg.botToken, cfg.chatId)
          : channel === 'bale'
            ? await testBaleAlert(cfg.botToken, cfg.chatId)
            : await testRubikaAlert(cfg.botToken, cfg.chatId);

      if (res.ok) {
        onChangeSettings({ [channel]: { ...cfg, enabled: true } });
        showTempMsg(`پیام آزمایشی با موفقیت به ${label} شما ارسال شد.`);
      } else {
        showTempMsg(res.error || `ارسال پیام به ${label} ناموفق بود.`);
      }
    } catch {
      showTempMsg(`خطا در ارتباط با سرور برای تست ${label}.`);
    } finally {
      setMsgBusy(false);
    }
  };

  const handleTestTermux = async () => {
    setTermuxBusy(true);
    try {
      const res = await testTermuxAlert();
      showTempMsg(
        res.ok
          ? 'اعلان مستقیم از طریق Termux:API روی گوشی ارسال شد.'
          : res.error || 'Termux API در این سرور در دسترس نیست.'
      );
    } catch {
      showTempMsg('خطا در تست اعلان Termux.');
    } finally {
      setTermuxBusy(false);
    }
  };

  const runNativeAlarmTest = async (openFullScreen: boolean) => {
    const status = await getNativeAndroidStatus();
    if (status && !status.notificationPermissionGranted) {
      await requestNativeNotificationPermission();
      refreshNativeStatus();
    }
    const res = await testNativeAlarmSound(settings.soundId, settings.vibrationEnabled, openFullScreen);
    refreshNativeStatus();

    if (res.pluginError) {
      showTempMsg(`خطای ارتباط با ماژول اندروید: ${res.pluginError}`, 12000);
      return;
    }
    if (res.notificationGranted === false) {
      showTempMsg('مجوز اعلان برنامه در گوشی خاموش است — صفحه تنظیمات اعلان باز می‌شود تا آن را روشن کنید.', 10000);
      await openNativeNotificationSettings();
      return;
    }
    if (typeof res.channelImportance === 'number' && res.channelImportance === 0) {
      showTempMsg('کانال اعلان برنامه در گوشی مسدود شده است — در صفحه بازشده آن را فعال کنید.', 10000);
      await openNativeNotificationSettings();
      return;
    }
    if (res.posted === false) {
      showTempMsg(res.postError || 'ارسال اعلان در نوار بالای گوشی انجام نشد.', 10000);
      return;
    }
    if (res.musicVol === 0 && res.alarmVol === 0 && (res.ringVol ?? 0) === 0) {
      showTempMsg('اعلان ارسال شد، ولی تمام صداهای گوشی (آلارم/مدیا/زنگ) روی صفر است — لطفاً صدا را زیاد کنید.', 10000);
      return;
    }
    if (res.audioError) {
      showTempMsg(`اعلان ارسال شد (روش پخش: ${res.audioMethod || '—'} · خطا: ${res.audioError})`, 12000);
      return;
    }
    if (openFullScreen && res.fullScreenIntentAllowed === false) {
      showTempMsg('پنجره آلارم باز شد؛ برای باز شدن روی صفحه قفل در اندروید ۱۴+ مجوز Full-screen alarm را روشن کنید.', 10000);
      return;
    }
    showTempMsg(
      openFullScreen
        ? `پنجره آلارم تمام‌صفحه و زنگ (${res.audioMethod || 'wav'}) اجرا شد.`
        : `تست زنگ، لرزش و اعلان نوار بالا اجرا شد (صدا: ${res.audioMethod || 'wav'} · آلارم: ${res.alarmVol ?? '—'} · مدیا: ${res.musicVol ?? '—'}).`,
      10000
    );
  };

  const handleTestAlert = async () => {
    if (isNativeApk) {
      await runNativeAlarmTest(false);
      return;
    }
    if (settings.soundEnabled) playAlertSound(settings.soundId);
    triggerVibration(settings.vibrationEnabled);
    if (permState === 'granted') {
      await showSystemNotification(
        'تست هشدار MrTFAG Alerts',
        'صدای زنگ، لرزش و نوتیفیکیشن به‌درستی کار می‌کنند.'
      );
    }
    showTempMsg('تست هشدار صوتی و اعلان اجرا شد.');
  };

  const handleOpenFullScreenPerm = async () => {
    await openNativeFullScreenIntentSettings();
    showTempMsg('در صفحه بازشده گزینه Allow full-screen alarms / نمایش روی صفحه قفل را فعال کنید.', 9000);
    setTimeout(refreshNativeStatus, 1500);
  };

  const handleRequestNativePerms = async () => {
    const granted = await requestNativeNotificationPermission();
    refreshNativeStatus();
    if (granted) {
      onChangeSettings({ notificationsEnabled: true });
      showTempMsg('مجوز اعلان اندروید فعال شد.');
    } else {
      showTempMsg('در صفحه تنظیمات بازشده، گزینه Show notifications را روشن کنید.');
      await openNativeNotificationSettings();
    }
  };

  const handleBatteryExemption = async () => {
    const opened = await requestBatteryOptimizationExemption();
    if (opened) {
      showTempMsg('در پنجره بازشده گزینه Allow / Unrestricted را انتخاب کنید.');
      setTimeout(refreshNativeStatus, 1500);
    } else {
      showTempMsg('از تنظیمات گوشی → برنامه‌ها → MrTFAG Alerts → باتری را روی Unrestricted بگذارید.');
    }
  };

  const handleDownloadCapacitorConfig = () => {
    const config = {
      appId: 'com.mrtfag.alerts',
      appName: 'MrTFAG Alerts',
      webDir: 'dist',
      plugins: {
        CapacitorHttp: {
          enabled: true,
        },
      },
    };
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'capacitor.config.json';
    a.click();
    URL.revokeObjectURL(url);
    showTempMsg('فایل capacitor.config.json نسخه مستقل (بدون نیاز به سرور) دانلود شد.');
  };

  const handleCopyCmd = () => {
    navigator.clipboard?.writeText(CAPACITOR_CMD).catch(() => undefined);
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 2000);
  };

  const handleCopyTermux = () => {
    navigator.clipboard?.writeText(TERMUX_CMD).catch(() => undefined);
    setCopiedTermux(true);
    setTimeout(() => setCopiedTermux(false), 2000);
  };

  const handleExport = async () => {
    const filename = `mrtfag-alerts-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const payload = JSON.stringify(
      { alarms, exchanges, exportedAt: Date.now() },
      null,
      2
    );

    if (isNativeApk) {
      const res = await exportNativeBackupJson(filename, payload);
      if (res.ok) {
        if (res.savedToDownloads && res.shareOpened) {
          showTempMsg(`فایل پشتیبان (${res.filename || filename}) در پوشه Downloads ذخیره و پنجره ذخیره/ارسال باز شد.`);
        } else if (res.savedToDownloads) {
          showTempMsg(`فایل پشتیبان با نام ${res.filename || filename} در پوشه Downloads گوشی ذخیره شد.`);
        } else {
          showTempMsg('پنجره ذخیره و اشتراک‌گذاری فایل پشتیبان باز شد.');
        }
      } else {
        showTempMsg(res.error || 'خطا در خروجی گرفتن فایل پشتیبان.');
      }
      return;
    }

    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    showTempMsg('فایل پشتیبان دانلود شد.');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { alarms?: Alarm[]; exchanges?: ExchangeConfig[] };
      if (!parsed.alarms && !parsed.exchanges) {
        showTempMsg('فایل پشتیبان معتبر نیست.');
        return;
      }
      onImportBackup(parsed);
      showTempMsg('اطلاعات پشتیبان با موفقیت بازیابی شد.');
    } catch {
      showTempMsg('خطا در خواندن فایل JSON.');
    } finally {
      e.target.value = '';
    }
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const res = await checkForAppUpdate();
      setUpdateResult(res);
      setInstalledVersion(res.installed);
      if (!res.ok) {
        showTempMsg(res.error || 'بررسی نسخه جدید ناموفق بود.');
      } else if (res.updateAvailable) {
        showTempMsg(`نسخه جدید ${res.latest?.tagName} روی گیت‌هاب آماده نصب است!`);
      } else {
        showTempMsg('برنامه شما روی آخرین نسخه است.');
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    const apkUrl = updateResult?.latest?.apkUrl;
    if (!apkUrl || installingUpdate) return;
    setInstallingUpdate(true);
    try {
      const res = await installAppUpdate(apkUrl);
      if (res.ok) {
        showTempMsg('فایل نسخه جدید دانلود شد؛ لطفاً در صفحه بازشده دکمه Update / Install را بزنید.');
      } else {
        showTempMsg(res.error || 'خطا در نصب نسخه جدید.');
      }
    } finally {
      setInstallingUpdate(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-slate-900 dark:text-slate-50">
          تنظیمات و نصب اپلیکیشن
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          مدیریت نصب اندروید، Web Push، پیام‌رسان‌های تلگرام، بله و روبیکا، صدای زنگ و ساخت APK.
        </p>
      </div>

      {feedback && (
        <div className="rounded-xl border border-blue-500/25 bg-blue-500/10 px-4 py-3 text-xs font-medium text-blue-700 dark:text-blue-300">
          {feedback}
        </div>
      )}

      {/* Standalone Android Lock-Screen Service (inside APK) */}
      {isNativeApk && (
        <section className="rounded-2xl border border-emerald-500/30 bg-white dark:bg-[#131823] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  پایش مستقل پس‌زمینه و صفحه قفل (بدون Termux)
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  اپلیکیشن مستقیماً به صرافی‌ها متصل می‌شود و با سرویس اختصاصی اندروید هنگام قفل بودن صفحه هم آلارم‌ها را بررسی و با صدای زنگ گوشی هشدار می‌دهد.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.nativeForegroundEnabled}
              onClick={() =>
                onChangeSettings({ nativeForegroundEnabled: !settings.nativeForegroundEnabled })
              }
              className={`relative h-7 w-12 shrink-0 rounded-full transition-colors cursor-pointer ${
                settings.nativeForegroundEnabled ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  settings.nativeForegroundEnabled ? 'left-1' : 'right-1'
                }`}
              />
            </button>
          </div>

          {nativeStatus && (
            <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  سرویس قفل صفحه: {nativeStatus.serviceRunning ? 'فعال در پس‌زمینه' : 'در انتظار آلارم فعال'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  مجوز اعلان: {nativeStatus.notificationPermissionGranted ? 'تایید شده' : 'نیاز به تایید'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  هشدار تمام‌صفحه: {nativeStatus.fullScreenIntentAllowed === false ? 'خاموش (مهم)' : 'فعال'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  محدودیت باتری: {nativeStatus.ignoringBatteryOptimizations ? 'خاموش (عالی)' : 'روشن'}
                </span>
              </div>
              {nativeStatus.lastNativeCycleAt ? (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  آخرین پایش پس‌زمینه: {formatTimeAgo(nativeStatus.lastNativeCycleAt, settings.persianDigits)}
                  {nativeStatus.lastNativeError ? ` · خطا: ${nativeStatus.lastNativeError}` : ''}
                </div>
              ) : null}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {nativeStatus && !nativeStatus.notificationPermissionGranted && (
              <button
                type="button"
                onClick={handleRequestNativePerms}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
              >
                <BellRing className="h-3.5 w-3.5" />
                فعال‌سازی مجوز اعلان اندروید
              </button>
            )}
            {nativeStatus && nativeStatus.fullScreenIntentAllowed === false && (
              <button
                type="button"
                onClick={handleOpenFullScreenPerm}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
              >
                <Smartphone className="h-3.5 w-3.5" />
                اجازه باز شدن آلارم روی صفحه قفل
              </button>
            )}
            {nativeStatus && !nativeStatus.ignoringBatteryOptimizations && (
              <button
                type="button"
                onClick={handleBatteryExemption}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-medium text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                آزادسازی مصرف باتری برای صفحه قفل
              </button>
            )}
            <button
              type="button"
              onClick={handleTestAlert}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Volume2 className="h-3.5 w-3.5" />
              تست زنگ و اعلان نوار بالا
            </button>
            <button
              type="button"
              onClick={() => runNativeAlarmTest(true)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-medium text-white hover:bg-emerald-500 cursor-pointer"
            >
              <BellRing className="h-3.5 w-3.5" />
              تست پنجره آلارم تمام‌صفحه
            </button>
          </div>
        </section>
      )}

      {/* App Version & GitHub Auto-Updater */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ArrowDownToLine className="mt-0.5 h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                نسخه برنامه و بروزرسانی از GitHub
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                نسخه فعلی:{' '}
                <span dir="ltr" className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                  v{installedVersion.versionName}
                  {installedVersion.versionCode > 0 ? ` (Build ${installedVersion.versionCode})` : ''}
                </span>
                {updateResult?.ok && updateResult.latest && (
                  <>
                    {' · '}آخرین نسخه گیت‌هاب:{' '}
                    <span dir="ltr" className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                      {updateResult.latest.tagName}
                      {updateResult.latest.buildNumber ? ` (Build ${updateResult.latest.buildNumber})` : ''}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCheckUpdate}
            disabled={checkingUpdate || installingUpdate}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer disabled:opacity-50"
          >
            {checkingUpdate ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {checkingUpdate ? 'در حال بررسی...' : 'بررسی آپدیت'}
          </button>
        </div>

        {updateResult && !updateResult.ok && updateResult.error && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
            {updateResult.error}
          </div>
        )}

        {updateResult?.ok && updateResult.updateAvailable && updateResult.latest && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                نسخه جدید <span dir="ltr" className="font-mono">{updateResult.latest.tagName}</span> آماده دانلود و نصب است
                {updateResult.latest.apkSizeBytes
                  ? ` (${(updateResult.latest.apkSizeBytes / (1024 * 1024)).toFixed(1)} MB)`
                  : ''}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isNativeApk && updateResult.latest.apkUrl ? (
                <button
                  type="button"
                  onClick={handleInstallUpdate}
                  disabled={installingUpdate}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer disabled:opacity-60"
                >
                  {installingUpdate ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ArrowDownToLine className="h-4 w-4" />
                  )}
                  {installingUpdate
                    ? 'در حال دانلود و آماده‌سازی...'
                    : 'دانلود و نصب آپدیت روی گوشی'}
                </button>
              ) : (
                <a
                  href={updateResult.latest.apkUrl || updateResult.latest.releasePageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  <Download className="h-3.5 w-3.5" />
                  دانلود APK جدید از گیت‌هاب
                </a>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span>آلارم‌ها و تنظیمات ذخیره شده شما پس از نصب آپدیت حفظ می‌شوند.</span>
          <a
            href={GITHUB_RELEASES_PAGE}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-blue-600 dark:text-blue-400 hover:underline"
          >
            صفحه Releases گیت‌هاب
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </section>

      {/* 24/7 Server Monitoring & Web Push (Web / Server mode only) */}
      {!isNativeApk && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                پایش سرور ۲۴/۷ و Web Push
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                آلارم‌های فعال روی سرور هم پایش می‌شوند تا حتی با بسته بودن صفحه مرورگر، اعلان Web Push یا پیام تلگرام ارسال شود.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.serverMonitorEnabled}
              onClick={() =>
                onChangeSettings({ serverMonitorEnabled: !settings.serverMonitorEnabled })
              }
              className={`relative h-7 w-12 shrink-0 rounded-full transition-colors cursor-pointer ${
                settings.serverMonitorEnabled ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  settings.serverMonitorEnabled ? 'left-1' : 'right-1'
                }`}
              />
            </button>
          </div>

          {monitorStatus && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span>آلارم همگام‌شده: {monitorStatus.syncedAlarmCount}</span>
              <span aria-hidden="true">·</span>
              <span>دستگاه Web Push: {monitorStatus.pushSubscriberCount}</span>
              <span aria-hidden="true">·</span>
              <span>تلگرام: {monitorStatus.telegramConfigured ? 'متصل' : 'غیرفعال'}</span>
              <span aria-hidden="true">·</span>
              <span>بله: {monitorStatus.baleConfigured ? 'متصل' : 'غیرفعال'}</span>
              <span aria-hidden="true">·</span>
              <span>روبیکا: {monitorStatus.rubikaConfigured ? 'متصل' : 'غیرفعال'}</span>
              <span aria-hidden="true">·</span>
              <span>Termux API: {monitorStatus.termuxAvailable ? 'آماده' : 'غیرفعال'}</span>
              {monitorStatus.persistedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>ذخیره روی فایل: فعال</span>
                </>
              )}
              {monitorStatus.lastCycleAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>آخرین بررسی سرور: {formatTimeAgo(monitorStatus.lastCycleAt, settings.persianDigits)}</span>
                </>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleToggleWebPush}
              disabled={pushBusy}
              className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 text-xs font-medium cursor-pointer disabled:opacity-50 ${
                settings.webPushEnabled
                  ? 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'bg-blue-600 text-white hover:bg-blue-500'
              }`}
            >
              {pushBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BellRing className="h-3.5 w-3.5" />}
              {settings.webPushEnabled ? 'Web Push فعال است (غیرفعال‌سازی)' : 'فعال‌سازی Web Push سرور'}
            </button>

            {settings.webPushEnabled && (
              <button
                type="button"
                onClick={handleTestWebPush}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                تست Web Push
              </button>
            )}
          </div>
        </section>
      )}

      {/* Termux Local Server + Native Android Alert (Optional when using Web/Termux) */}
      {!isNativeApk && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Terminal className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  حالت جایگزین: اجرای سرور در Termux
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  فایل APK جدید به‌صورت کاملاً مستقل و بدون Termux کار می‌کند؛ این بخش صرفاً برای زمانی است که بخواهید پروژه را دستی داخل Termux اجرا کنید.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.termuxNativeEnabled}
              onClick={() =>
                onChangeSettings({ termuxNativeEnabled: !settings.termuxNativeEnabled })
              }
              className={`relative h-7 w-12 shrink-0 rounded-full transition-colors cursor-pointer ${
                settings.termuxNativeEnabled ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  settings.termuxNativeEnabled ? 'left-1' : 'right-1'
                }`}
              />
            </button>
          </div>

          <pre
            dir="ltr"
            className="overflow-x-auto rounded-xl bg-slate-900 p-3.5 font-mono text-[11px] leading-relaxed text-slate-100"
          >
            {TERMUX_CMD}
          </pre>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyTermux}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              {copiedTermux ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedTermux ? 'کپی شد' : 'کپی دستورات Termux'}
            </button>
            <button
              type="button"
              onClick={handleTestTermux}
              disabled={termuxBusy}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              {termuxBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BellRing className="h-3.5 w-3.5" />}
              تست اعلان مستقیم Termux
            </button>
          </div>
        </section>
      )}

      {/* Messenger Bots Alert Section (Telegram / Bale / Rubika) */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] p-5 space-y-4">
        {(() => {
          const cfg = settings[activeMessenger];
          const meta =
            activeMessenger === 'telegram'
              ? {
                  label: 'تلگرام',
                  desc: 'توکن ربات (@BotFather در تلگرام) و شناسه چت (Chat ID) را وارد کنید.',
                  tokenPh: '123456789:AAH...',
                  chatPh: 'مثلاً 123456789 یا @mychannel',
                }
              : activeMessenger === 'bale'
                ? {
                    label: 'بله',
                    desc: 'توکن بازوی بله (@BotFather در پیام‌رسان بله) و شناسه چت را وارد کنید تا بدون نیاز به فیلترشکن هشدار دریافت کنید.',
                    tokenPh: '123456789:abcd...',
                    chatPh: 'مثلاً 123456789 یا @channel',
                  }
                : {
                    label: 'روبیکا',
                    desc: 'توکن ربات روبیکا (@BotFather در روبیکا) و شناسه چت (Chat ID) را وارد کنید تا بدون نیاز به فیلترشکن هشدار دریافت کنید.',
                    tokenPh: 'توکن دریافت‌شده از BotFather روبیکا',
                    chatPh: 'مثلاً b0QF... یا u0...',
                  };

          return (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    ارسال هشدار به پیام‌رسان‌ها (تلگرام · بله · روبیکا)
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    {meta.desc}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={cfg.enabled}
                  onClick={() =>
                    onChangeSettings({
                      [activeMessenger]: { ...cfg, enabled: !cfg.enabled },
                    })
                  }
                  className={`relative h-7 w-12 shrink-0 rounded-full transition-colors cursor-pointer ${
                    cfg.enabled ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      cfg.enabled ? 'left-1' : 'right-1'
                    }`}
                  />
                </button>
              </div>

              {/* Channel Selector Tabs */}
              <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 dark:bg-[#0B0E14] p-1">
                {(
                  [
                    { id: 'telegram', label: 'تلگرام' },
                    { id: 'bale', label: 'بله' },
                    { id: 'rubika', label: 'روبیکا' },
                  ] as const
                ).map((tab) => {
                  const selected = activeMessenger === tab.id;
                  const chActive = settings[tab.id].enabled && Boolean(settings[tab.id].botToken);
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveMessenger(tab.id)}
                      className={`min-h-[38px] rounded-lg px-2 text-xs font-medium transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                        selected
                          ? 'bg-white dark:bg-[#1E2534] text-slate-900 dark:text-slate-50 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      <span>{tab.label}</span>
                      {chActive && (
                        <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                          · فعال
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                    توکن ربات {meta.label}
                  </label>
                  <input
                    type="password"
                    dir="ltr"
                    value={cfg.botToken}
                    onChange={(e) =>
                      onChangeSettings({
                        [activeMessenger]: { ...cfg, botToken: e.target.value },
                      })
                    }
                    placeholder={meta.tokenPh}
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 font-mono text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                    شناسه چت (Chat ID)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={cfg.chatId}
                    onChange={(e) =>
                      onChangeSettings({
                        [activeMessenger]: { ...cfg, chatId: e.target.value },
                      })
                    }
                    placeholder={meta.chatPh}
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 font-mono text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleTestMessenger(activeMessenger)}
                disabled={msgBusy}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                {msgBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                ارسال پیام آزمایشی به {meta.label}
              </button>
            </>
          );
        })()}
      </section>

      {/* Install PWA Section (hidden inside APK) */}
      {!isNativeApk && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              نصب روی گوشی اندروید و آیفون
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              MrTFAG Alerts به‌صورت اپلیکیشن وب پیشرو (PWA) طراحی شده و مستقیماً بدون نیاز به فروشگاه روی صفحه اصلی گوشی نصب می‌شود.
            </p>
          </div>
          <PWAInstallButton variant="full" />
          <div className="rounded-xl bg-slate-50 dark:bg-[#0B0E14] p-3.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400 space-y-1.5">
            <div className="font-semibold text-slate-800 dark:text-slate-200">
              نکته برای پایداری بهتر در پس‌زمینه اندروید:
            </div>
            <p>
              ۱. پس از نصب، در تنظیمات گوشی → برنامه‌ها → Chrome / MrTFAG Alerts → مصرف باتری، گزینه Unrestricted را فعال کنید.
            </p>
            <p>
              ۲. مجوز اعلان را تایید کنید و برای بیدار کردن گوشی هنگام بسته بودن مرورگر، Web Push یا ربات تلگرام را فعال کنید.
            </p>
          </div>
        </section>
      )}

      {/* Android APK Packaging (Standalone Capacitor) */}
      {!isNativeApk && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] p-5 space-y-3">
          <div className="flex items-start gap-2.5">
            <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                دریافت فایل APK مستقل اندروید (بدون Termux)
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                کد را به مخزن GitHub خودتان بفرستید و در تب <span dir="ltr" className="font-mono">Actions</span> فایل APK مستقل را بسازید. این APK بدون نیاز به Termux یا سرور جداگانه، با سرویس قفل صفحه و صدای آلارم اندروید روی گوشی کار می‌کند.
              </p>
            </div>
          </div>

          <pre
            dir="ltr"
            className="overflow-x-auto rounded-xl bg-slate-900 p-3.5 font-mono text-[11px] leading-relaxed text-slate-100"
          >
            {CAPACITOR_CMD}
          </pre>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleDownloadCapacitorConfig}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-slate-100 px-3.5 text-xs font-medium text-white dark:text-slate-900 hover:opacity-90 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              دانلود capacitor.config.json
            </button>
            <button
              type="button"
              onClick={handleCopyCmd}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              {copiedCmd ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedCmd ? 'کپی شد' : 'کپی دستورات'}
            </button>
          </div>
        </section>
      )}

      {/* Alerts & Sound Section */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              اعلان مرورگر و هشدار صوتی
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              وضعیت مجوز اعلان:{' '}
              {permState === 'granted'
                ? 'فعال'
                : permState === 'denied'
                  ? 'مسدود در مرورگر'
                  : permState === 'unsupported'
                    ? 'پشتیبانی نمی‌شود'
                    : 'هنوز درخواست نشده'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {permState !== 'granted' && permState !== 'unsupported' && (
              <button
                type="button"
                onClick={handleRequestNotif}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
              >
                <BellRing className="h-3.5 w-3.5" />
                فعال‌سازی اعلان
              </button>
            )}
            <button
              type="button"
              onClick={handleTestAlert}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Volume2 className="h-3.5 w-3.5" />
              تست هشدار
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
          <div className="flex items-center justify-between py-3">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">پخش صدای هشدار</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">پخش زنگ صوتی هنگام رسیدن به هدف</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.soundEnabled}
              onClick={() => onChangeSettings({ soundEnabled: !settings.soundEnabled })}
              className={`relative h-7 w-12 rounded-full transition-colors cursor-pointer ${
                settings.soundEnabled ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  settings.soundEnabled ? 'left-1' : 'right-1'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between py-3">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">لرزش گوشی (Vibration)</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">الگوی لرزش هنگام فعال شدن آلارم در اندروید</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.vibrationEnabled}
              onClick={() => onChangeSettings({ vibrationEnabled: !settings.vibrationEnabled })}
              className={`relative h-7 w-12 rounded-full transition-colors cursor-pointer ${
                settings.vibrationEnabled ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  settings.vibrationEnabled ? 'left-1' : 'right-1'
                }`}
              />
            </button>
          </div>

          <div className="py-3 space-y-2">
            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">انتخاب زنگ پیش‌فرض</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {ALERT_SOUNDS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    onChangeSettings({ soundId: s.id as AlertSoundId });
                    playAlertSound(s.id);
                  }}
                  className={`rounded-xl border px-3 py-2.5 text-right transition-colors cursor-pointer ${
                    settings.soundId === s.id
                      ? 'border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="text-xs font-semibold">{s.label}</div>
                  <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">لمس برای پخش</div>
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 py-3">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">بازه بررسی قیمت</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">فاصله زمانی استعلام از صرافی‌ها</div>
            </div>
            <select
              value={settings.pollIntervalSec}
              onChange={(e) => onChangeSettings({ pollIntervalSec: Number(e.target.value) })}
              className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 text-xs font-medium text-slate-900 dark:text-slate-100"
            >
              <option value={10}>هر ۱۰ ثانیه</option>
              <option value={15}>هر ۱۵ ثانیه</option>
              <option value={30}>هر ۳۰ ثانیه</option>
              <option value={60}>هر ۶۰ ثانیه</option>
            </select>
          </div>
        </div>
      </section>

      {/* Appearance & Display */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] p-5 space-y-3">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          ظاهر برنامه
        </h2>

        <div className="flex items-center justify-between py-2">
          <div className="text-sm text-slate-700 dark:text-slate-200">پوسته رنگی</div>
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-[#0B0E14] p-1">
            <button
              type="button"
              onClick={() => onChangeSettings({ theme: 'dark' })}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium cursor-pointer ${
                settings.theme === 'dark' ? 'bg-[#1E2534] text-white' : 'text-slate-500'
              }`}
            >
              <Moon className="h-3.5 w-3.5" />
              تاریک
            </button>
            <button
              type="button"
              onClick={() => onChangeSettings({ theme: 'light' })}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium cursor-pointer ${
                settings.theme === 'light' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
              روشن
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800/70 pt-3">
          <div>
            <div className="text-sm text-slate-700 dark:text-slate-200">نمایش اعداد فارسی</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">در صورت خاموش بودن، قیمت‌ها خواناتر با ارقام انگلیسی نمایش داده می‌شوند</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.persianDigits}
            onClick={() => onChangeSettings({ persianDigits: !settings.persianDigits })}
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors cursor-pointer ${
              settings.persianDigits ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                settings.persianDigits ? 'left-1' : 'right-1'
              }`}
            />
          </button>
        </div>
      </section>

      {/* Backup / Restore */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] p-5 space-y-3">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          پشتیبان‌گیری
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          تمام آلارم‌ها و صرافی‌های دستی خود را در یک فایل JSON ذخیره یا بازیابی کنید.
        </p>
        <div className="flex flex-wrap gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            خروجی پشتیبان (JSON)
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Upload className="h-4 w-4" />
            بازیابی از فایل
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleImportFile}
            className="hidden"
          />
        </div>
      </section>
    </div>
  );
};
