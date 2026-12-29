package com.mrtfag.alerts;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

public class MrTFAGForegroundService extends Service {
    public static final String CHANNEL_ID = "mrtfag_monitor_service";
    public static final int NOTIFICATION_ID = 1001;
    public static final String EXTRA_INTERVAL_SEC = "intervalSec";
    public static final String EXTRA_ACTIVE_COUNT = "activeCount";

    private static volatile boolean running = false;

    private ScheduledExecutorService scheduler;
    private Handler mainHandler;
    private PowerManager.WakeLock wakeLock;
    private int currentIntervalSec = 15;
    private int currentActiveCount = 0;

    public static boolean isRunning() {
        return running;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        mainHandler = new Handler(Looper.getMainLooper());
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MrTFAGAlerts::MonitorWakeLock");
            wakeLock.setReferenceCounted(false);
        }
        createServiceChannel();
        MrTFAGAlarmStore.ensureAllAlarmChannels(this);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        int nextInterval = MrTFAGAlarmStore.getConfiguredIntervalSec(this);
        int nextCount = MrTFAGAlarmStore.countEnabledAlarms(this);

        if (intent != null) {
            if (intent.hasExtra(EXTRA_INTERVAL_SEC)) {
                nextInterval = Math.max(10, Math.min(300, intent.getIntExtra(EXTRA_INTERVAL_SEC, nextInterval)));
            }
            if (intent.hasExtra(EXTRA_ACTIVE_COUNT)) {
                nextCount = Math.max(0, intent.getIntExtra(EXTRA_ACTIVE_COUNT, nextCount));
            }
        }

        boolean intervalChanged = nextInterval != currentIntervalSec || scheduler == null;
        currentIntervalSec = nextInterval;
        currentActiveCount = nextCount;
        running = true;

        Notification notification = buildStatusNotification(currentActiveCount);
        startForegroundCompat(notification);
        acquirePartialWakeLock();

        if (intervalChanged) {
            restartScheduler(currentIntervalSec);
        }

        return START_STICKY;
    }

    private void startForegroundCompat(Notification notification) {
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MANIFEST);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void acquirePartialWakeLock() {
        try {
            if (wakeLock != null) {
                wakeLock.acquire(180_000L);
            }
        } catch (Exception ignored) {
        }
    }

    private void restartScheduler(int intervalSec) {
        if (scheduler != null) {
            scheduler.shutdownNow();
            scheduler = null;
        }
        scheduler = Executors.newSingleThreadScheduledExecutor();
        scheduler.scheduleWithFixedDelay(
            () -> {
                acquirePartialWakeLock();
                // 1. Run real native Java exchange polling & alarm alerting (works even when screen is locked or WebView is dead)
                MrTFAGNativeMonitorEngine.runCycle(this);
                // 2. Also nudge WebView if alive so indicator/volume/combo/candleClose alarms keep running
                if (mainHandler != null) {
                    mainHandler.post(MrTFAGNativePlugin::dispatchBackgroundTick);
                }
            },
            2,
            intervalSec,
            TimeUnit.SECONDS
        );
    }

    private void createServiceChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "پایش پس‌زمینه بازار MrTFAG Alerts",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("اپلیکیشن را هنگام قفل بودن صفحه برای بررسی قیمت‌ها بیدار نگه می‌دارد.");
            channel.setShowBadge(false);
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private Notification buildStatusNotification(int activeCount) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = PendingIntent.getActivity(this, 0, openIntent, piFlags);

        String subtitle = activeCount > 0
            ? "پایش زنده مستقل فعال (" + activeCount + " آلارم)"
            : "آماده پایش زنده بازار";

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("MrTFAG Alerts")
            .setContentText(subtitle)
            .setSmallIcon(R.drawable.ic_stat_mrtfag)
            .setLargeIcon(BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher))
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(pendingIntent)
            .build();
    }

    @Override
    public void onDestroy() {
        running = false;
        if (scheduler != null) {
            scheduler.shutdownNow();
            scheduler = null;
        }
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
