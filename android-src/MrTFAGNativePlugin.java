package com.mrtfag.alerts;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.media.ToneGenerator;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "MrTFAGNative",
    permissions = {
        @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications")
    }
)
public class MrTFAGNativePlugin extends Plugin {
    private static final String ALARM_CHANNEL_ID = "mrtfag_price_alarms_v2";
    private static volatile MrTFAGNativePlugin activeInstance;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private MediaPlayer activeMediaPlayer;

    @Override
    public void load() {
        super.load();
        activeInstance = this;
        ensureAlarmChannel();
    }

    @Override
    protected void handleOnDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        releaseMediaPlayer();
        super.handleOnDestroy();
    }

    public static void dispatchBackgroundTick() {
        MrTFAGNativePlugin inst = activeInstance;
        if (inst == null) return;
        try {
            JSObject payload = new JSObject();
            payload.put("timestamp", System.currentTimeMillis());
            inst.notifyListeners("backgroundTick", payload);
        } catch (Exception ignored) {
        }
    }

    @PluginMethod
    public void startMonitorService(PluginCall call) {
        int intervalSec = call.getInt("intervalSec", 15);
        int activeCount = call.getInt("activeCount", 1);

        Context ctx = getContext();
        Intent intent = new Intent(ctx, MrTFAGForegroundService.class);
        intent.putExtra(MrTFAGForegroundService.EXTRA_INTERVAL_SEC, intervalSec);
        intent.putExtra(MrTFAGForegroundService.EXTRA_ACTIVE_COUNT, activeCount);

        ContextCompat.startForegroundService(ctx, intent);

        JSObject ret = new JSObject();
        ret.put("running", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopMonitorService(PluginCall call) {
        Context ctx = getContext();
        Intent intent = new Intent(ctx, MrTFAGForegroundService.class);
        ctx.stopService(intent);

        JSObject ret = new JSObject();
        ret.put("running", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void fireAlarmNotification(PluginCall call) {
        String title = call.getString("title", "MrTFAG Alerts");
        String body = call.getString("body", "هشدار قیمت فعال شد");
        String tag = call.getString("tag", "mrtfag-alarm");
        boolean vibrate = call.getBoolean("vibrate", true);
        boolean playAlarmSound = call.getBoolean("playAlarmSound", true);

        postLockScreenNotification(title, body, tag);

        if (playAlarmSound) {
            playNativeAlarmTone();
        }
        if (vibrate) {
            triggerNativeVibration();
        }

        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void testAlarmSound(PluginCall call) {
        boolean vibrate = call.getBoolean("vibrate", true);
        postLockScreenNotification(
            "تست آلارم MrTFAG Alerts",
            "صدای زنگ، لرزش و نمایش اعلان روی صفحه قفل آماده است.",
            "mrtfag-sound-test"
        );
        playNativeAlarmTone();
        if (vibrate) {
            triggerNativeVibration();
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getNativeStatus(PluginCall call) {
        Context ctx = getContext();
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        boolean ignoringBattery = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
            || (pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName()));

        boolean notifGranted = hasNotificationPermission();

        JSObject ret = new JSObject();
        ret.put("serviceRunning", MrTFAGForegroundService.isRunning());
        ret.put("ignoringBatteryOptimizations", ignoringBattery);
        ret.put("notificationPermissionGranted", notifGranted);
        ret.put("androidSdk", Build.VERSION.SDK_INT);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", hasNotificationPermission());
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsPermCallback");
    }

    @PermissionCallback
    public void notificationsPermCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", hasNotificationPermission());
        call.resolve(ret);
    }

    @PluginMethod
    public void requestBatteryOptimizationExemption(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            JSObject ret = new JSObject();
            ret.put("opened", false);
            call.resolve(ret);
            return;
        }
        Context ctx = getContext();
        boolean opened = false;
        try {
            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(Uri.parse("package:" + ctx.getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            opened = true;
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(fallback);
                opened = true;
            } catch (Exception ignored) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    private boolean hasNotificationPermission() {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= 33) {
            return ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
        }
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && nm != null) {
            return nm.areNotificationsEnabled();
        }
        return true;
    }

    private void ensureAlarmChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                ALARM_CHANNEL_ID,
                "آلارم‌های فوری قیمت MrTFAG Alerts",
                NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("نمایش و زنگ هشدار قیمتی روی صفحه قفل گوشی");
            channel.enableVibration(true);
            channel.setVibrationPattern(new long[]{0, 300, 150, 300, 150, 450});
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            channel.setBypassDnd(true);

            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
            Uri alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            if (alarmUri != null) {
                channel.setSound(alarmUri, attrs);
            }

            NotificationManager manager = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private void postLockScreenNotification(String title, String body, String tag) {
        try {
            ensureAlarmChannel();
            Context ctx = getContext();
            Intent openIntent = new Intent(ctx, MainActivity.class);
            openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                piFlags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent pendingIntent = PendingIntent.getActivity(ctx, 1, openIntent, piFlags);

            Notification notification = new NotificationCompat.Builder(ctx, ALARM_CHANNEL_ID)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setSmallIcon(R.mipmap.ic_launcher)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setAutoCancel(true)
                .setContentIntent(pendingIntent)
                .build();

            NotificationManager manager = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                int id = (tag != null ? Math.abs(tag.hashCode()) : 2001) % 50000 + 2000;
                manager.notify(id, notification);
            }
        } catch (Exception ignored) {
        }
    }

    private synchronized void releaseMediaPlayer() {
        try {
            if (activeMediaPlayer != null) {
                if (activeMediaPlayer.isPlaying()) {
                    activeMediaPlayer.stop();
                }
                activeMediaPlayer.release();
                activeMediaPlayer = null;
            }
        } catch (Exception ignored) {
            activeMediaPlayer = null;
        }
    }

    private void playNativeAlarmTone() {
        mainHandler.post(() -> {
            releaseMediaPlayer();
            try {
                Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
                if (soundUri == null) {
                    soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                }
                if (soundUri != null) {
                    MediaPlayer mp = new MediaPlayer();
                    mp.setAudioAttributes(
                        new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ALARM)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build()
                    );
                    mp.setDataSource(getContext(), soundUri);
                    mp.setLooping(false);
                    mp.setOnCompletionListener(player -> releaseMediaPlayer());
                    mp.prepare();
                    mp.start();
                    activeMediaPlayer = mp;
                    mainHandler.postDelayed(this::releaseMediaPlayer, 4500);
                    return;
                }
            } catch (Exception ignored) {
                releaseMediaPlayer();
            }

            try {
                ToneGenerator tg = new ToneGenerator(AudioManager.STREAM_ALARM, 95);
                tg.startTone(ToneGenerator.TONE_CDMA_ALERT_CALL_GUARD, 900);
                mainHandler.postDelayed(tg::release, 1100);
            } catch (Exception ignored) {
            }
        });
    }

    private void triggerNativeVibration() {
        try {
            long[] pattern = new long[]{0, 300, 150, 300, 150, 450};
            Context ctx = getContext();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                if (vm != null) {
                    vm.getDefaultVibrator().vibrate(VibrationEffect.createWaveform(pattern, -1));
                }
            } else {
                Vibrator v = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
                if (v != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        v.vibrate(VibrationEffect.createWaveform(pattern, -1));
                    } else {
                        v.vibrate(pattern, -1);
                    }
                }
            }
        } catch (Exception ignored) {
        }
    }
}
