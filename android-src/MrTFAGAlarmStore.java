package com.mrtfag.alerts;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import org.json.JSONArray;
import org.json.JSONObject;

public final class MrTFAGAlarmStore {
    public static final String PREFS_NAME = "mrtfag_native_monitor_v1";
    private static final String KEY_CONFIG = "monitor_config_json";
    private static final String KEY_PENDING_EVENTS = "pending_events_json";
    private static final String KEY_ALARM_LAST_PRICE = "alarm_last_prices_json";
    private static final String KEY_LAST_CYCLE = "last_native_cycle_at";
    private static final String KEY_LAST_ERROR = "last_native_error";

    public static final String CHANNEL_PREFIX = "mrtfag_alarm_v6_";
    public static final String ACTION_STOP_ALARM = "com.mrtfag.alerts.ACTION_STOP_ALARM";
    public static final String ACTION_SNOOZE_ALARM = "com.mrtfag.alerts.ACTION_SNOOZE_ALARM";
    public static final String EXTRA_ALARM_ID = "alarmId";
    public static final String EXTRA_NOTIF_ID = "notifId";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_BODY = "body";
    public static final String EXTRA_EXCHANGE = "exchangeName";
    public static final String EXTRA_SYMBOL = "displaySymbol";
    public static final String EXTRA_NOTE = "note";
    public static final String EXTRA_SOUND_ID = "soundId";
    public static final String EXTRA_VIBRATE = "vibrate";
    public static final String EXTRA_PLAY_SOUND = "playSound";
    public static final String EXTRA_IS_TEST = "isTest";

    private static final Object LOCK = new Object();

    private MrTFAGAlarmStore() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static void saveMonitorConfig(Context ctx, String json) {
        if (json == null) return;
        synchronized (LOCK) {
            prefs(ctx).edit().putString(KEY_CONFIG, json).apply();
        }
    }

    public static JSONObject loadMonitorConfig(Context ctx) {
        synchronized (LOCK) {
            String raw = prefs(ctx).getString(KEY_CONFIG, null);
            if (raw == null || raw.isEmpty()) return null;
            try {
                return new JSONObject(raw);
            } catch (Exception e) {
                return null;
            }
        }
    }

    public static int countEnabledAlarms(Context ctx) {
        JSONObject cfg = loadMonitorConfig(ctx);
        if (cfg == null) return 0;
        if (!cfg.optBoolean("enabled", true)) return 0;
        JSONArray alarms = cfg.optJSONArray("alarms");
        if (alarms == null) return 0;
        int count = 0;
        for (int i = 0; i < alarms.length(); i++) {
            JSONObject a = alarms.optJSONObject(i);
            if (a != null && a.optBoolean("enabled", false)) count++;
        }
        return count;
    }

    public static int getConfiguredIntervalSec(Context ctx) {
        JSONObject cfg = loadMonitorConfig(ctx);
        if (cfg == null) return 15;
        return Math.max(10, Math.min(300, cfg.optInt("intervalSec", 15)));
    }

    public static void setLastCycleInfo(Context ctx, long ts, String error) {
        synchronized (LOCK) {
            prefs(ctx).edit()
                .putLong(KEY_LAST_CYCLE, ts)
                .putString(KEY_LAST_ERROR, error == null ? "" : error)
                .apply();
        }
    }

    public static long getLastCycleAt(Context ctx) {
        return prefs(ctx).getLong(KEY_LAST_CYCLE, 0L);
    }

    public static String getLastNativeError(Context ctx) {
        return prefs(ctx).getString(KEY_LAST_ERROR, "");
    }

    public static JSONObject loadLastPrices(Context ctx) {
        synchronized (LOCK) {
            String raw = prefs(ctx).getString(KEY_ALARM_LAST_PRICE, "{}");
            try {
                return new JSONObject(raw);
            } catch (Exception e) {
                return new JSONObject();
            }
        }
    }

    public static void saveLastPrices(Context ctx, JSONObject prices) {
        synchronized (LOCK) {
            prefs(ctx).edit().putString(KEY_ALARM_LAST_PRICE, prices.toString()).apply();
        }
    }

    public static void enqueueEvent(Context ctx, JSONObject eventObj) {
        synchronized (LOCK) {
            JSONArray arr = loadPendingEventsRaw(ctx);
            arr.put(eventObj);
            if (arr.length() > 100) {
                JSONArray trimmed = new JSONArray();
                for (int i = arr.length() - 100; i < arr.length(); i++) {
                    trimmed.put(arr.opt(i));
                }
                arr = trimmed;
            }
            prefs(ctx).edit().putString(KEY_PENDING_EVENTS, arr.toString()).apply();
        }
    }

    public static JSONArray pullPendingEvents(Context ctx) {
        synchronized (LOCK) {
            JSONArray arr = loadPendingEventsRaw(ctx);
            if (arr.length() > 0) {
                prefs(ctx).edit().putString(KEY_PENDING_EVENTS, "[]").apply();
            }
            return arr;
        }
    }

    private static JSONArray loadPendingEventsRaw(Context ctx) {
        String raw = prefs(ctx).getString(KEY_PENDING_EVENTS, "[]");
        try {
            return new JSONArray(raw);
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    public static void markAlarmSnoozed(Context ctx, String alarmId, int minutes) {
        if (alarmId == null || alarmId.isEmpty()) return;
        long snoozedUntil = System.currentTimeMillis() + Math.max(1, minutes) * 60_000L;
        synchronized (LOCK) {
            JSONObject cfg = loadMonitorConfig(ctx);
            if (cfg != null) {
                JSONArray alarms = cfg.optJSONArray("alarms");
                if (alarms != null) {
                    for (int i = 0; i < alarms.length(); i++) {
                        JSONObject a = alarms.optJSONObject(i);
                        if (a != null && alarmId.equals(a.optString("id"))) {
                            try {
                                a.put("snoozedUntil", snoozedUntil);
                                a.put("updatedAt", System.currentTimeMillis());
                            } catch (Exception ignored) {
                            }
                            break;
                        }
                    }
                    prefs(ctx).edit().putString(KEY_CONFIG, cfg.toString()).apply();
                }
            }
        }
        try {
            JSONObject snoozeEvent = new JSONObject();
            snoozeEvent.put("kind", "snooze");
            snoozeEvent.put("alarmId", alarmId);
            snoozeEvent.put("snoozedUntil", snoozedUntil);
            snoozeEvent.put("timestamp", System.currentTimeMillis());
            enqueueEvent(ctx, snoozeEvent);
        } catch (Exception ignored) {
        }
        MrTFAGNativePlugin.dispatchNativeAlarmEvent();
    }

    public static void markAlarmTriggered(
        Context ctx,
        String alarmId,
        double price,
        String message,
        long now,
        boolean disableIfOneShot
    ) {
        synchronized (LOCK) {
            JSONObject cfg = loadMonitorConfig(ctx);
            if (cfg == null) return;
            JSONArray alarms = cfg.optJSONArray("alarms");
            if (alarms == null) return;
            for (int i = 0; i < alarms.length(); i++) {
                JSONObject a = alarms.optJSONObject(i);
                if (a != null && alarmId.equals(a.optString("id"))) {
                    try {
                        a.put("triggered", true);
                        a.put("triggeredAt", now);
                        a.put("triggeredPrice", price);
                        a.put("triggeredMessage", message);
                        a.put("updatedAt", now);
                        if (disableIfOneShot && !a.optBoolean("repeat", false)) {
                            a.put("enabled", false);
                        }
                    } catch (Exception ignored) {
                    }
                    break;
                }
            }
            prefs(ctx).edit().putString(KEY_CONFIG, cfg.toString()).apply();
        }
    }

    public static boolean hasNotificationPermission(Context ctx) {
        Context appCtx = ctx.getApplicationContext();
        if (Build.VERSION.SDK_INT >= 33) {
            return ContextCompat.checkSelfPermission(appCtx, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
        }
        NotificationManager nm = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && nm != null) {
            return nm.areNotificationsEnabled();
        }
        return true;
    }

    public static boolean canUseFullScreenIntent(Context ctx) {
        if (Build.VERSION.SDK_INT < 34) return true;
        NotificationManager nm = (NotificationManager) ctx.getApplicationContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return false;
        try {
            return nm.canUseFullScreenIntent();
        } catch (Exception e) {
            return false;
        }
    }

    public static String getChannelId(String soundId, boolean playSound) {
        if (!playSound) return CHANNEL_PREFIX + "silent";
        if ("digital".equals(soundId)) return CHANNEL_PREFIX + "digital";
        if ("ascending".equals(soundId)) return CHANNEL_PREFIX + "ascending";
        if ("pulse".equals(soundId)) return CHANNEL_PREFIX + "pulse";
        return CHANNEL_PREFIX + "chime";
    }

    public static void ensureAllAlarmChannels(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        Context appCtx = ctx.getApplicationContext();
        NotificationManager nm = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        AudioAttributes alarmAttrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();

        String[][] defs = new String[][]{
            {"chime", "آلارم‌های MrTFAG (زنگ شفاف)"},
            {"digital", "آلارم‌های MrTFAG (بوق دیجیتال)"},
            {"ascending", "آلارم‌های MrTFAG (ملودی صعودی)"},
            {"pulse", "آلارم‌های MrTFAG (پالس فوری)"},
        };

        for (String[] def : defs) {
            String chId = CHANNEL_PREFIX + def[0];
            NotificationChannel ch = new NotificationChannel(
                chId,
                def[1],
                NotificationManager.IMPORTANCE_HIGH
            );
            ch.setDescription("هشدار فوری قیمتی روی نوار اعلان و صفحه قفل گوشی");
            ch.enableVibration(true);
            ch.enableLights(true);
            ch.setShowBadge(true);
            ch.setVibrationPattern(new long[]{0, 350, 180, 350, 180, 500});
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            ch.setBypassDnd(true);
            ch.setSound(MrTFAGAlarmPlayer.resolveRawSoundUri(appCtx, def[0]), alarmAttrs);
            nm.createNotificationChannel(ch);
        }

        NotificationChannel silentCh = new NotificationChannel(
            CHANNEL_PREFIX + "silent",
            "آلارم‌های MrTFAG (بی‌صدا)",
            NotificationManager.IMPORTANCE_HIGH
        );
        silentCh.setDescription("هشدار تصویری قیمتی بدون صدای اعلان");
        silentCh.enableVibration(true);
        silentCh.enableLights(true);
        silentCh.setShowBadge(true);
        silentCh.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        silentCh.setSound(null, null);
        nm.createNotificationChannel(silentCh);
    }

    public static int getChannelImportance(Context ctx, String soundId, boolean playSound) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return 4;
        NotificationManager nm = (NotificationManager) ctx.getApplicationContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return 0;
        NotificationChannel ch = nm.getNotificationChannel(getChannelId(soundId, playSound));
        if (ch == null) return 4;
        return ch.getImportance();
    }

    public static String postAlarmNotificationAndRing(
        Context ctx,
        String alarmId,
        String title,
        String body,
        String exchangeName,
        String displaySymbol,
        String note,
        String tag,
        String soundId,
        boolean vibrate,
        boolean playSound,
        boolean openFullScreenNow,
        boolean isTest
    ) {
        Context appCtx = ctx.getApplicationContext();
        ensureAllAlarmChannels(appCtx);

        int notifId = (tag != null ? Math.abs(tag.hashCode()) : 2001) % 50000 + 2000;
        String safeSoundId = soundId == null || soundId.isEmpty() ? "chime" : soundId;
        String channelId = getChannelId(safeSoundId, playSound);

        String postError = null;
        if (!hasNotificationPermission(appCtx)) {
            postError = "مجوز اعلان برنامه در تنظیمات اندروید خاموش است.";
        } else {
            try {
                Intent alertIntent = new Intent(appCtx, AlarmAlertActivity.class);
                alertIntent.addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP
                );
                alertIntent.putExtra(EXTRA_ALARM_ID, alarmId != null ? alarmId : "");
                alertIntent.putExtra(EXTRA_NOTIF_ID, notifId);
                alertIntent.putExtra(EXTRA_TITLE, title != null ? title : "MrTFAG Alerts");
                alertIntent.putExtra(EXTRA_BODY, body != null ? body : "هشدار قیمت فعال شد");
                alertIntent.putExtra(EXTRA_EXCHANGE, exchangeName != null ? exchangeName : "");
                alertIntent.putExtra(EXTRA_SYMBOL, displaySymbol != null ? displaySymbol : "");
                alertIntent.putExtra(EXTRA_NOTE, note != null ? note : "");
                alertIntent.putExtra(EXTRA_SOUND_ID, safeSoundId);
                alertIntent.putExtra(EXTRA_VIBRATE, vibrate);
                alertIntent.putExtra(EXTRA_PLAY_SOUND, playSound);
                alertIntent.putExtra(EXTRA_IS_TEST, isTest);

                int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    piFlags |= PendingIntent.FLAG_IMMUTABLE;
                }
                PendingIntent fullScreenPi = PendingIntent.getActivity(appCtx, notifId, alertIntent, piFlags);

                Intent stopIntent = new Intent(appCtx, MrTFAGAlarmActionReceiver.class);
                stopIntent.setAction(ACTION_STOP_ALARM);
                stopIntent.putExtra(EXTRA_NOTIF_ID, notifId);
                PendingIntent stopPi = PendingIntent.getBroadcast(appCtx, notifId + 1, stopIntent, piFlags);

                Intent snoozeIntent = new Intent(appCtx, MrTFAGAlarmActionReceiver.class);
                snoozeIntent.setAction(ACTION_SNOOZE_ALARM);
                snoozeIntent.putExtra(EXTRA_NOTIF_ID, notifId);
                snoozeIntent.putExtra(EXTRA_ALARM_ID, alarmId != null ? alarmId : "");
                PendingIntent snoozePi = PendingIntent.getBroadcast(appCtx, notifId + 2, snoozeIntent, piFlags);

                NotificationCompat.Builder builder = new NotificationCompat.Builder(appCtx, channelId)
                    .setContentTitle(title != null ? title : "MrTFAG Alerts")
                    .setContentText(body != null ? body : "هشدار قیمت فعال شد")
                    .setTicker(title != null ? title : "MrTFAG Alerts")
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : "هشدار قیمت فعال شد"))
                    .setSmallIcon(R.drawable.ic_stat_mrtfag)
                    .setLargeIcon(BitmapFactory.decodeResource(appCtx.getResources(), R.mipmap.ic_launcher))
                    .setCategory(NotificationCompat.CATEGORY_ALARM)
                    .setPriority(NotificationCompat.PRIORITY_MAX)
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                    .setAutoCancel(true)
                    .setOnlyAlertOnce(false)
                    .setContentIntent(fullScreenPi)
                    .setFullScreenIntent(fullScreenPi, true)
                    .addAction(0, "قطع زنگ", stopPi);

                if (alarmId != null && !alarmId.isEmpty() && !isTest) {
                    builder.addAction(0, "سکوت ۵ دقیقه", snoozePi);
                }
                if (vibrate) {
                    builder.setVibrate(new long[]{0, 350, 180, 350, 180, 500});
                }

                NotificationManager nm = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm == null) {
                    postError = "سرویس اعلان اندروید در دسترس نیست.";
                } else {
                    Notification notif = builder.build();
                    notif.flags |= Notification.FLAG_INSISTENT;
                    nm.notify(notifId, notif);
                }
            } catch (Exception e) {
                postError = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
            }
        }

        // Start native looping alarm player (guaranteed sound even if notification channel is muted on OEM ROMs)
        if (playSound) {
            // If channel notification succeeded and has sound enabled, start looping ring right after the 2.3s channel tone finishes to prevent overlapping audio;
            // on test button or if notification failed, play immediately so user hears it at 0ms.
            long delayMs = (postError == null && !isTest) ? 2300L : 0L;
            MrTFAGAlarmPlayer.playAlarm(appCtx, safeSoundId, !isTest, vibrate, isTest, delayMs);
        } else if (vibrate) {
            MrTFAGAlarmPlayer.playAlarm(appCtx, safeSoundId, false, true, true, 0L);
        }

        if (openFullScreenNow) {
            try {
                Intent directIntent = new Intent(appCtx, AlarmAlertActivity.class);
                directIntent.addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP
                );
                directIntent.putExtra(EXTRA_ALARM_ID, alarmId != null ? alarmId : "");
                directIntent.putExtra(EXTRA_NOTIF_ID, notifId);
                directIntent.putExtra(EXTRA_TITLE, title != null ? title : "MrTFAG Alerts");
                directIntent.putExtra(EXTRA_BODY, body != null ? body : "هشدار قیمت فعال شد");
                directIntent.putExtra(EXTRA_EXCHANGE, exchangeName != null ? exchangeName : "");
                directIntent.putExtra(EXTRA_SYMBOL, displaySymbol != null ? displaySymbol : "");
                directIntent.putExtra(EXTRA_NOTE, note != null ? note : "");
                directIntent.putExtra(EXTRA_SOUND_ID, safeSoundId);
                directIntent.putExtra(EXTRA_VIBRATE, vibrate);
                directIntent.putExtra(EXTRA_PLAY_SOUND, playSound);
                directIntent.putExtra(EXTRA_IS_TEST, isTest);
                appCtx.startActivity(directIntent);
            } catch (Exception ignored) {
                // Background activity launches on Android 10+ rely on fullScreenIntent above
            }
        }

        return postError;
    }

    public static void cancelNotification(Context ctx, int notifId) {
        if (notifId <= 0) return;
        try {
            NotificationManager nm = (NotificationManager) ctx.getApplicationContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(notifId);
            }
        } catch (Exception ignored) {
        }
    }
}
