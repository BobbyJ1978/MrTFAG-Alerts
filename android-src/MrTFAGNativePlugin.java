package com.mrtfag.alerts;

import android.Manifest;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;

@CapacitorPlugin(
    name = "MrTFAGNative",
    permissions = {
        @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications")
    }
)
public class MrTFAGNativePlugin extends Plugin {
    private static volatile MrTFAGNativePlugin activeInstance;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    @Override
    public void load() {
        super.load();
        activeInstance = this;
        MrTFAGAlarmStore.ensureAllAlarmChannels(getContext());
    }

    @Override
    protected void handleOnDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.handleOnDestroy();
    }

    public static void dispatchBackgroundTick() {
        MrTFAGNativePlugin inst = activeInstance;
        if (inst == null) return;
        try {
            if (inst.getBridge() != null && inst.getBridge().getWebView() != null) {
                inst.getBridge().getWebView().onResume();
                inst.getBridge().getWebView().resumeTimers();
            }
        } catch (Exception ignored) {
        }
        try {
            JSObject payload = new JSObject();
            payload.put("timestamp", System.currentTimeMillis());
            inst.notifyListeners("backgroundTick", payload);
        } catch (Exception ignored) {
        }
    }

    public static void dispatchNativeAlarmEvent() {
        MrTFAGNativePlugin inst = activeInstance;
        if (inst == null) return;
        try {
            JSObject payload = new JSObject();
            payload.put("timestamp", System.currentTimeMillis());
            inst.notifyListeners("nativeAlarmEvent", payload);
        } catch (Exception ignored) {
        }
    }

    @PluginMethod
    public void syncMonitorConfig(PluginCall call) {
        String configJson = call.getString("configJson", "");
        boolean shouldRun = call.getBoolean("shouldRun", false);
        int intervalSec = call.getInt("intervalSec", 15);
        int activeCount = call.getInt("activeCount", 0);

        Context ctx = getContext();
        if (configJson != null && !configJson.isEmpty()) {
            MrTFAGAlarmStore.saveMonitorConfig(ctx, configJson);
        }

        boolean serviceStarted = false;
        String startError = null;
        try {
            Intent intent = new Intent(ctx, MrTFAGForegroundService.class);
            if (shouldRun && activeCount > 0) {
                intent.putExtra(MrTFAGForegroundService.EXTRA_INTERVAL_SEC, intervalSec);
                intent.putExtra(MrTFAGForegroundService.EXTRA_ACTIVE_COUNT, activeCount);
                ContextCompat.startForegroundService(ctx, intent);
                serviceStarted = true;
            } else {
                ctx.stopService(intent);
            }
        } catch (Exception e) {
            startError = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
        }

        JSObject ret = new JSObject();
        ret.put("ok", startError == null);
        ret.put("running", serviceStarted);
        if (startError != null) {
            ret.put("error", startError);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void pullNativeEvents(PluginCall call) {
        JSONArray events = MrTFAGAlarmStore.pullPendingEvents(getContext());
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("eventsJson", events.toString());
        call.resolve(ret);
    }

    @PluginMethod
    public void startMonitorService(PluginCall call) {
        int intervalSec = call.getInt("intervalSec", 15);
        int activeCount = call.getInt("activeCount", 1);

        Context ctx = getContext();
        try {
            Intent intent = new Intent(ctx, MrTFAGForegroundService.class);
            intent.putExtra(MrTFAGForegroundService.EXTRA_INTERVAL_SEC, intervalSec);
            intent.putExtra(MrTFAGForegroundService.EXTRA_ACTIVE_COUNT, activeCount);
            ContextCompat.startForegroundService(ctx, intent);
            JSObject ret = new JSObject();
            ret.put("running", true);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("running", false);
            ret.put("error", e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
            call.resolve(ret);
        }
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
        String alarmId = call.getString("alarmId", "");
        String title = call.getString("title", "MrTFAG Alerts");
        String body = call.getString("body", "هشدار قیمت فعال شد");
        String exchangeName = call.getString("exchangeName", "");
        String displaySymbol = call.getString("displaySymbol", "");
        String note = call.getString("note", "");
        String tag = call.getString("tag", "mrtfag-alarm");
        String soundId = call.getString("soundId", "chime");
        boolean vibrate = call.getBoolean("vibrate", true);
        boolean playAlarmSound = call.getBoolean("playAlarmSound", true);
        boolean openFullScreen = call.getBoolean("openFullScreen", true);

        Context ctx = getContext();
        String postError = MrTFAGAlarmStore.postAlarmNotificationAndRing(
            ctx,
            alarmId,
            title,
            body,
            exchangeName,
            displaySymbol,
            note,
            tag,
            soundId,
            vibrate,
            playAlarmSound,
            openFullScreen,
            false
        );

        JSObject ret = new JSObject();
        ret.put("ok", postError == null);
        ret.put("posted", postError == null);
        ret.put("notificationGranted", MrTFAGAlarmStore.hasNotificationPermission(ctx));
        ret.put("fullScreenIntentAllowed", MrTFAGAlarmStore.canUseFullScreenIntent(ctx));
        ret.put("audioMethod", MrTFAGAlarmPlayer.getLastMethod());
        if (!MrTFAGAlarmPlayer.getLastError().isEmpty()) {
            ret.put("audioError", MrTFAGAlarmPlayer.getLastError());
        }
        if (postError != null) {
            ret.put("postError", postError);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void testAlarmSound(PluginCall call) {
        String soundId = call.getString("soundId", "chime");
        boolean vibrate = call.getBoolean("vibrate", true);
        boolean openFullScreen = call.getBoolean("openFullScreen", false);

        Context ctx = getContext();
        String postError = MrTFAGAlarmStore.postAlarmNotificationAndRing(
            ctx,
            "",
            "تست آلارم MrTFAG Alerts",
            "صدای زنگ، لرزش و نمایش اعلان روی صفحه قفل آزمایش شد.",
            "MrTFAG Test",
            "BTC/USDT",
            "اگر این پنجره را می‌بینید و صدا می‌شنوید، آلارم آماده است.",
            "mrtfag-sound-test",
            soundId,
            vibrate,
            true,
            openFullScreen,
            true
        );

        AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        int musicVol = 0;
        int alarmVol = 0;
        int ringVol = 0;
        if (am != null) {
            try {
                musicVol = am.getStreamVolume(AudioManager.STREAM_MUSIC);
                alarmVol = am.getStreamVolume(AudioManager.STREAM_ALARM);
                ringVol = am.getStreamVolume(AudioManager.STREAM_RING);
            } catch (Exception ignored) {
            }
        }
        final int finalMusicVol = musicVol;
        final int finalAlarmVol = alarmVol;
        final int finalRingVol = ringVol;
        final int channelImportance = MrTFAGAlarmStore.getChannelImportance(ctx, soundId, true);

        mainHandler.postDelayed(() -> {
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("posted", postError == null);
            if (postError != null) {
                ret.put("postError", postError);
            }
            ret.put("notificationGranted", MrTFAGAlarmStore.hasNotificationPermission(ctx));
            ret.put("fullScreenIntentAllowed", MrTFAGAlarmStore.canUseFullScreenIntent(ctx));
            ret.put("channelImportance", channelImportance);
            ret.put("musicVol", finalMusicVol);
            ret.put("alarmVol", finalAlarmVol);
            ret.put("ringVol", finalRingVol);
            ret.put("audioMethod", MrTFAGAlarmPlayer.getLastMethod());
            if (!MrTFAGAlarmPlayer.getLastError().isEmpty()) {
                ret.put("audioError", MrTFAGAlarmPlayer.getLastError());
            }
            call.resolve(ret);
        }, 350);
    }

    @PluginMethod
    public void previewSound(PluginCall call) {
        String soundId = call.getString("soundId", "chime");
        MrTFAGAlarmPlayer.playPreview(getContext(), soundId);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("audioMethod", MrTFAGAlarmPlayer.getLastMethod());
        call.resolve(ret);
    }

    @PluginMethod
    public void stopAlarmSound(PluginCall call) {
        MrTFAGAlarmPlayer.stop();
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void exportBackupJson(PluginCall call) {
        String rawName = call.getString("filename", "mrtfag-alerts-backup.json");
        String json = call.getString("json", "");
        if (json == null || json.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("error", "محتوای پشتیبان خالی است.");
            call.resolve(ret);
            return;
        }

        String safeName = rawName.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (safeName.isEmpty() || safeName.startsWith(".")) {
            safeName = "mrtfag-alerts-backup.json";
        }
        if (!safeName.toLowerCase(Locale.US).endsWith(".json")) {
            safeName = safeName + ".json";
        }

        Context ctx = getContext();
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        boolean savedToDownloads = false;
        boolean shareOpened = false;

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = ctx.getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                values.put(MediaStore.Downloads.MIME_TYPE, "application/json");
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                values.put(MediaStore.Downloads.IS_PENDING, 1);

                Uri itemUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (itemUri != null) {
                    try (OutputStream out = resolver.openOutputStream(itemUri)) {
                        if (out != null) {
                            out.write(bytes);
                            out.flush();
                            savedToDownloads = true;
                        }
                    }
                    values.clear();
                    values.put(MediaStore.Downloads.IS_PENDING, 0);
                    resolver.update(itemUri, values, null, null);
                }
            }
        } catch (Exception ignored) {
        }

        try {
            File backupsDir = new File(ctx.getFilesDir(), "backups");
            if (!backupsDir.exists()) {
                backupsDir.mkdirs();
            }
            File outFile = new File(backupsDir, safeName);
            String canonicalDir = backupsDir.getCanonicalPath() + File.separator;
            if (!outFile.getCanonicalPath().startsWith(canonicalDir)) {
                throw new SecurityException("Invalid backup output path");
            }
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(bytes);
                fos.flush();
            }

            Uri shareUri = FileProvider.getUriForFile(
                ctx,
                ctx.getPackageName() + ".updateprovider",
                outFile
            );
            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            sendIntent.setType("application/json");
            sendIntent.putExtra(Intent.EXTRA_STREAM, shareUri);
            sendIntent.putExtra(Intent.EXTRA_SUBJECT, safeName);
            sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(sendIntent, "ذخیره یا ارسال فایل پشتیبان");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(chooser);
            shareOpened = true;
        } catch (Exception ignored) {
        }

        JSObject ret = new JSObject();
        ret.put("ok", savedToDownloads || shareOpened);
        ret.put("savedToDownloads", savedToDownloads);
        ret.put("shareOpened", shareOpened);
        ret.put("filename", safeName);
        if (!savedToDownloads && !shareOpened) {
            ret.put("error", "امکان ذخیره فایل پشتیبان روی گوشی وجود نداشت.");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void getNativeStatus(PluginCall call) {
        Context ctx = getContext();
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        boolean ignoringBattery = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
            || (pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName()));

        JSObject ret = new JSObject();
        ret.put("serviceRunning", MrTFAGForegroundService.isRunning());
        ret.put("ignoringBatteryOptimizations", ignoringBattery);
        ret.put("notificationPermissionGranted", MrTFAGAlarmStore.hasNotificationPermission(ctx));
        ret.put("fullScreenIntentAllowed", MrTFAGAlarmStore.canUseFullScreenIntent(ctx));
        ret.put("lastNativeCycleAt", MrTFAGAlarmStore.getLastCycleAt(ctx));
        ret.put("lastNativeError", MrTFAGAlarmStore.getLastNativeError(ctx));
        ret.put("androidSdk", Build.VERSION.SDK_INT);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT < 33 || MrTFAGAlarmStore.hasNotificationPermission(ctx)) {
            JSObject ret = new JSObject();
            ret.put("granted", MrTFAGAlarmStore.hasNotificationPermission(ctx));
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsPermCallback");
    }

    @PermissionCallback
    public void notificationsPermCallback(PluginCall call) {
        boolean granted = MrTFAGAlarmStore.hasNotificationPermission(getContext());
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        ret.put("needsSettings", !granted);
        call.resolve(ret);
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        Context ctx = getContext();
        boolean opened = false;
        try {
            Intent intent = new Intent();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, ctx.getPackageName());
            } else {
                intent.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.parse("package:" + ctx.getPackageName()));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            opened = true;
        } catch (Exception ignored) {
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    @PluginMethod
    public void openFullScreenIntentSettings(PluginCall call) {
        Context ctx = getContext();
        boolean opened = false;
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                Intent intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT);
                intent.setData(Uri.parse("package:" + ctx.getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
                opened = true;
            }
        } catch (Exception ignored) {
        }
        if (!opened) {
            try {
                Intent fallback = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                fallback.putExtra(Settings.EXTRA_APP_PACKAGE, ctx.getPackageName());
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

    @PluginMethod
    public void getAppVersion(PluginCall call) {
        Context ctx = getContext();
        String versionName = "1.1.0";
        long versionCode = 1L;
        try {
            PackageInfo pInfo = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            if (pInfo.versionName != null) {
                versionName = pInfo.versionName;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                versionCode = pInfo.getLongVersionCode();
            } else {
                versionCode = pInfo.versionCode;
            }
        } catch (Exception ignored) {
        }
        JSObject ret = new JSObject();
        ret.put("versionName", versionName);
        ret.put("versionCode", versionCode);
        ret.put("packageName", ctx.getPackageName());
        call.resolve(ret);
    }

    private boolean isAllowedGitHubHost(String host) {
        if (host == null) return false;
        String lower = host.toLowerCase(Locale.US);
        return "github.com".equals(lower)
            || "objects.githubusercontent.com".equals(lower)
            || "release-assets.githubusercontent.com".equals(lower)
            || lower.endsWith(".githubusercontent.com");
    }

    private boolean isValidInitialApkUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return false;
        try {
            URL parsed = new URL(rawUrl.trim());
            if (!"https".equalsIgnoreCase(parsed.getProtocol())) return false;
            String host = parsed.getHost() == null ? "" : parsed.getHost().toLowerCase(Locale.US);
            String path = parsed.getPath() == null ? "" : parsed.getPath().toLowerCase(Locale.US);
            return "github.com".equals(host)
                && path.startsWith("/bobbyj1978/mrtfag-alerts/releases/download/")
                && path.endsWith(".apk");
        } catch (Exception e) {
            return false;
        }
    }

    @PluginMethod
    public void downloadAndInstallUpdate(PluginCall call) {
        String apkUrl = call.getString("apkUrl", "");
        if (!isValidInitialApkUrl(apkUrl)) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("error", "آدرس فایل APK متعلق به مخزن رسمی GitHub نیست.");
            call.resolve(ret);
            return;
        }

        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !ctx.getPackageManager().canRequestPackageInstalls()) {
            try {
                Intent permIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                permIntent.setData(Uri.parse("package:" + ctx.getPackageName()));
                permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(permIntent);
            } catch (Exception ignored) {
            }
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("needsInstallPermission", true);
            ret.put("error", "ابتدا مجوز نصب برنامه از این منبع را فعال کنید و دوباره دکمه بروزرسانی را بزنید.");
            call.resolve(ret);
            return;
        }

        new Thread(() -> {
            File outFile = null;
            HttpURLConnection conn = null;
            try {
                File updatesDir = new File(ctx.getFilesDir(), "updates");
                if (!updatesDir.exists()) {
                    updatesDir.mkdirs();
                }
                outFile = new File(updatesDir, "MrTFAG-Alerts-update.apk");
                String canonicalDir = updatesDir.getCanonicalPath() + File.separator;
                if (!outFile.getCanonicalPath().startsWith(canonicalDir)) {
                    throw new SecurityException("Invalid output path");
                }
                if (outFile.exists()) {
                    outFile.delete();
                }

                String currentUrl = apkUrl.trim();
                for (int hop = 0; hop < 6; hop++) {
                    URL url = new URL(currentUrl);
                    if (!"https".equalsIgnoreCase(url.getProtocol()) || !isAllowedGitHubHost(url.getHost())) {
                        throw new SecurityException("Redirected to untrusted host");
                    }
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(60000);
                    conn.setRequestProperty("User-Agent", "MrTFAG-Alerts-Updater");
                    conn.setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream");
                    conn.setRequestProperty("Accept-Encoding", "identity");
                    int code = conn.getResponseCode();
                    if (code == HttpURLConnection.HTTP_MOVED_PERM
                            || code == HttpURLConnection.HTTP_MOVED_TEMP
                            || code == HttpURLConnection.HTTP_SEE_OTHER
                            || code == 307
                            || code == 308) {
                        String location = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (location == null || location.isEmpty()) {
                            throw new IllegalStateException("Empty redirect location");
                        }
                        URL next = new URL(url, location);
                        currentUrl = next.toString();
                        continue;
                    }
                    if (code < 200 || code >= 300) {
                        throw new IllegalStateException("HTTP " + code);
                    }
                    break;
                }

                if (conn == null) {
                    throw new IllegalStateException("Too many redirects");
                }

                long maxBytes = 120L * 1024L * 1024L;
                long contentLen = conn.getContentLengthLong();
                if (contentLen > maxBytes) {
                    throw new IllegalStateException("APK exceeds maximum size limit");
                }

                byte[] header = new byte[4];
                int headerLen = 0;
                long totalBytes = 0L;
                try (InputStream in = conn.getInputStream();
                     FileOutputStream out = new FileOutputStream(outFile)) {
                    byte[] buf = new byte[16384];
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        if (headerLen < 4) {
                            int copy = Math.min(4 - headerLen, read);
                            System.arraycopy(buf, 0, header, headerLen, copy);
                            headerLen += copy;
                        }
                        totalBytes += read;
                        if (totalBytes > maxBytes) {
                            throw new IllegalStateException("APK exceeds maximum size limit");
                        }
                        out.write(buf, 0, read);
                    }
                    out.flush();
                }

                if (contentLen > 0 && totalBytes != contentLen) {
                    throw new IllegalStateException("دانلود فایل کامل نشد (" + totalBytes + " از " + contentLen + " بایت). دوباره تلاش کنید.");
                }

                if (totalBytes < 100000L || headerLen < 2 || header[0] != 'P' || header[1] != 'K') {
                    throw new IllegalStateException("فایل دریافتی یک APK معتبر نیست.");
                }

                PackageInfo archiveInfo = ctx.getPackageManager().getPackageArchiveInfo(outFile.getAbsolutePath(), 0);
                if (archiveInfo == null) {
                    throw new IllegalStateException("فایل دانلودشده سالم نیست یا ناقص است. لطفاً دوباره امتحان کنید.");
                }
                if (archiveInfo.packageName != null && !ctx.getPackageName().equals(archiveInfo.packageName)) {
                    throw new IllegalStateException("شناسه بسته دانلودشده با این برنامه مطابقت ندارد.");
                }

                final File readyApk = outFile;
                installApkWithPackageInstaller(ctx, readyApk, call);
            } catch (Exception e) {
                if (outFile != null && outFile.exists()) {
                    outFile.delete();
                }
                mainHandler.post(() -> {
                    JSObject ret = new JSObject();
                    ret.put("ok", false);
                    ret.put("error", "خطا در دانلود فایل آپدیت: " + e.getMessage());
                    call.resolve(ret);
                });
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        }).start();
    }

    private void installApkWithPackageInstaller(Context ctx, File apkFile, PluginCall call) {
        Context appCtx = ctx.getApplicationContext();
        PackageInstaller.Session session = null;
        try {
            PackageInstaller packageInstaller = appCtx.getPackageManager().getPackageInstaller();
            PackageInstaller.SessionParams params =
                new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            params.setAppPackageName(appCtx.getPackageName());
            params.setSize(apkFile.length());

            int sessionId = packageInstaller.createSession(params);
            session = packageInstaller.openSession(sessionId);

            try (InputStream in = new FileInputStream(apkFile);
                 OutputStream out = session.openWrite("MrTFAG-Alerts.apk", 0, apkFile.length())) {
                byte[] buf = new byte[16384];
                int read;
                while ((read = in.read(buf)) != -1) {
                    out.write(buf, 0, read);
                }
                session.fsync(out);
            }

            final String action = appCtx.getPackageName() + ".ACTION_INSTALL_COMMIT_" + sessionId;
            final AtomicBoolean settled = new AtomicBoolean(false);

            BroadcastReceiver receiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
                    String statusMsg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);

                    if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                        Intent confirmIntent;
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            confirmIntent = intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class);
                        } else {
                            @SuppressWarnings("deprecation")
                            Intent legacyIntent = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                            confirmIntent = legacyIntent;
                        }
                        if (confirmIntent != null) {
                            confirmIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            try {
                                if (getActivity() != null) {
                                    getActivity().startActivity(confirmIntent);
                                } else {
                                    appCtx.startActivity(confirmIntent);
                                }
                                try {
                                    appCtx.unregisterReceiver(this);
                                } catch (Exception ignored) {
                                }
                                if (settled.compareAndSet(false, true)) {
                                    JSObject ret = new JSObject();
                                    ret.put("ok", true);
                                    call.resolve(ret);
                                }
                                return;
                            } catch (Exception ignored) {
                            }
                        }
                    }

                    try {
                        appCtx.unregisterReceiver(this);
                    } catch (Exception ignored) {
                    }

                    if (!settled.compareAndSet(false, true)) {
                        return;
                    }

                    if (status == PackageInstaller.STATUS_SUCCESS) {
                        JSObject ret = new JSObject();
                        ret.put("ok", true);
                        call.resolve(ret);
                    } else {
                        String err = "نصب نسخه جدید انجام نشد.";
                        if (status == PackageInstaller.STATUS_FAILURE_CONFLICT) {
                            err = "امضای نسخه فعلی روی گوشی با این نسخه تفاوت دارد؛ لطفاً این بار نسخه قدیمی را پاک کرده و فایل جدید را از گیت‌هاب نصب کنید.";
                        } else if (status == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE) {
                            err = "شماره نسخه جدید باید بالاتر از نسخه فعلی باشد.";
                        } else if (statusMsg != null && !statusMsg.isEmpty()) {
                            err = "خطای نصب‌کننده اندروید: " + statusMsg;
                        }
                        JSObject ret = new JSObject();
                        ret.put("ok", false);
                        ret.put("error", err);
                        call.resolve(ret);
                    }
                }
            };

            IntentFilter filter = new IntentFilter(action);
            if (Build.VERSION.SDK_INT >= 33) {
                appCtx.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                appCtx.registerReceiver(receiver, filter);
            }

            Intent callbackIntent = new Intent(action);
            callbackIntent.setPackage(appCtx.getPackageName());
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                piFlags |= PendingIntent.FLAG_MUTABLE;
            }
            PendingIntent pendingIntent = PendingIntent.getBroadcast(appCtx, sessionId, callbackIntent, piFlags);
            session.commit(pendingIntent.getIntentSender());
            session.close();
            session = null;

            mainHandler.postDelayed(() -> {
                if (settled.compareAndSet(false, true)) {
                    try {
                        appCtx.unregisterReceiver(receiver);
                    } catch (Exception ignored) {
                    }
                    JSObject ret = new JSObject();
                    ret.put("ok", true);
                    call.resolve(ret);
                }
            }, 15000);
        } catch (Exception sessionErr) {
            if (session != null) {
                try {
                    session.abandon();
                } catch (Exception ignored) {
                }
            }
            mainHandler.post(() -> launchFileProviderInstallerFallback(ctx, apkFile, call));
        }
    }

    private void launchFileProviderInstallerFallback(Context ctx, File readyApk, PluginCall call) {
        try {
            Uri apkUri = FileProvider.getUriForFile(
                ctx,
                ctx.getPackageName() + ".updateprovider",
                readyApk
            );
            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(installIntent);

            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("error", "خطا در اجرای نصب‌کننده اندروید: " + e.getMessage());
            call.resolve(ret);
        }
    }
}
