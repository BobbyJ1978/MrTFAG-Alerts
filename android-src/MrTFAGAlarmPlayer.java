package com.mrtfag.alerts;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.MediaPlayer;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;

public final class MrTFAGAlarmPlayer {
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static final long MAX_ALARM_DURATION_MS = 60_000L;
    private static final long PREVIEW_DURATION_MS = 4_000L;

    private static MediaPlayer activeMediaPlayer;
    private static Ringtone activeRingtone;
    private static AudioFocusRequest activeFocusRequest;
    private static PowerManager.WakeLock screenWakeLock;
    private static Vibrator activeVibrator;
    private static volatile boolean audioTrackStopRequested = false;
    private static volatile boolean currentlyRinging = false;
    private static volatile String lastMethod = "none";
    private static volatile String lastError = "";
    private static Runnable scheduledStop;
    private static Runnable scheduledStart;
    private static Context appContextRef;

    private MrTFAGAlarmPlayer() {}

    public static String getLastMethod() {
        return lastMethod;
    }

    public static String getLastError() {
        return lastError;
    }

    public static boolean isRinging() {
        return currentlyRinging;
    }

    public static int resolveRawSoundRes(String soundId) {
        if ("digital".equals(soundId)) return R.raw.alarm_digital;
        if ("ascending".equals(soundId)) return R.raw.alarm_ascending;
        if ("pulse".equals(soundId)) return R.raw.alarm_pulse;
        return R.raw.alarm_chime;
    }

    public static Uri resolveRawSoundUri(Context ctx, String soundId) {
        int rawId = resolveRawSoundRes(soundId);
        return Uri.parse("android.resource://" + ctx.getPackageName() + "/" + rawId);
    }

    public static int pickBestAudioUsage(AudioManager am, boolean isPreview) {
        if (am == null) return isPreview ? AudioAttributes.USAGE_MEDIA : AudioAttributes.USAGE_ALARM;
        try {
            int alarmVol = am.getStreamVolume(AudioManager.STREAM_ALARM);
            int alarmMax = Math.max(1, am.getStreamMaxVolume(AudioManager.STREAM_ALARM));
            int musicVol = am.getStreamVolume(AudioManager.STREAM_MUSIC);
            int musicMax = Math.max(1, am.getStreamMaxVolume(AudioManager.STREAM_MUSIC));
            int ringVol = am.getStreamVolume(AudioManager.STREAM_RING);

            float alarmRatio = (float) alarmVol / alarmMax;
            float musicRatio = (float) musicVol / musicMax;

            if (isPreview) {
                if (musicVol > 0) return AudioAttributes.USAGE_MEDIA;
                if (alarmVol > 0) return AudioAttributes.USAGE_ALARM;
                if (ringVol > 0) return AudioAttributes.USAGE_NOTIFICATION_RINGTONE;
                return AudioAttributes.USAGE_MEDIA;
            }

            if (alarmVol > 0 && alarmRatio >= 0.15f) {
                return AudioAttributes.USAGE_ALARM;
            }
            if (musicVol > 0 && musicRatio >= 0.1f) {
                return AudioAttributes.USAGE_MEDIA;
            }
            if (alarmVol > 0) return AudioAttributes.USAGE_ALARM;
            if (musicVol > 0) return AudioAttributes.USAGE_MEDIA;
            if (ringVol > 0) return AudioAttributes.USAGE_NOTIFICATION_RINGTONE;
        } catch (Exception ignored) {
        }
        return isPreview ? AudioAttributes.USAGE_MEDIA : AudioAttributes.USAGE_ALARM;
    }

    @SuppressWarnings("deprecation")
    public static void wakeScreenBriefly(Context ctx) {
        try {
            PowerManager pm = (PowerManager) ctx.getApplicationContext().getSystemService(Context.POWER_SERVICE);
            if (pm == null) return;
            if (screenWakeLock != null && screenWakeLock.isHeld()) {
                screenWakeLock.release();
            }
            screenWakeLock = pm.newWakeLock(
                PowerManager.SCREEN_BRIGHT_WAKE_LOCK
                    | PowerManager.ACQUIRE_CAUSES_WAKEUP
                    | PowerManager.ON_AFTER_RELEASE,
                "MrTFAGAlerts::AlarmScreenWakeLock"
            );
            screenWakeLock.setReferenceCounted(false);
            screenWakeLock.acquire(8_000L);
        } catch (Exception e) {
            try {
                PowerManager pm = (PowerManager) ctx.getApplicationContext().getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    screenWakeLock = pm.newWakeLock(
                        PowerManager.PARTIAL_WAKE_LOCK,
                        "MrTFAGAlerts::AlarmAudioWakeLock"
                    );
                    screenWakeLock.setReferenceCounted(false);
                    screenWakeLock.acquire(15_000L);
                }
            } catch (Exception ignored) {
            }
        }
    }

    public static void playAlarm(
        Context ctx,
        String soundId,
        boolean looping,
        boolean vibrate,
        boolean isPreview,
        long delayMs
    ) {
        final Context appCtx = ctx.getApplicationContext();
        appContextRef = appCtx;
        final String chosenSound = soundId == null || soundId.isEmpty() ? "chime" : soundId;

        MAIN_HANDLER.post(() -> {
            stopInternal();
            currentlyRinging = !isPreview;
            lastError = "";

            if (!isPreview) {
                wakeScreenBriefly(appCtx);
            }
            if (vibrate) {
                startVibration(appCtx, looping && !isPreview);
            }

            Runnable startPlayback = () -> beginPlayback(appCtx, chosenSound, looping && !isPreview, isPreview);
            if (delayMs > 0) {
                scheduledStart = startPlayback;
                MAIN_HANDLER.postDelayed(startPlayback, delayMs);
            } else {
                startPlayback.run();
            }

            long maxMs = isPreview ? PREVIEW_DURATION_MS : MAX_ALARM_DURATION_MS;
            scheduledStop = MrTFAGAlarmPlayer::stop;
            MAIN_HANDLER.postDelayed(scheduledStop, maxMs + Math.max(0L, delayMs));
        });
    }

    public static void playPreview(Context ctx, String soundId) {
        playAlarm(ctx, soundId, false, false, true, 0L);
    }

    public static void stop() {
        MAIN_HANDLER.post(MrTFAGAlarmPlayer::stopInternal);
    }

    private static synchronized void stopInternal() {
        currentlyRinging = false;
        audioTrackStopRequested = true;

        if (scheduledStart != null) {
            MAIN_HANDLER.removeCallbacks(scheduledStart);
            scheduledStart = null;
        }
        if (scheduledStop != null) {
            MAIN_HANDLER.removeCallbacks(scheduledStop);
            scheduledStop = null;
        }

        if (activeMediaPlayer != null) {
            try {
                if (activeMediaPlayer.isPlaying()) {
                    activeMediaPlayer.stop();
                }
            } catch (Exception ignored) {
            }
            try {
                activeMediaPlayer.release();
            } catch (Exception ignored) {
            }
            activeMediaPlayer = null;
        }

        if (activeRingtone != null) {
            try {
                if (activeRingtone.isPlaying()) {
                    activeRingtone.stop();
                }
            } catch (Exception ignored) {
            }
            activeRingtone = null;
        }

        if (activeVibrator != null) {
            try {
                activeVibrator.cancel();
            } catch (Exception ignored) {
            }
            activeVibrator = null;
        }

        if (appContextRef != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && activeFocusRequest != null) {
            try {
                AudioManager am = (AudioManager) appContextRef.getSystemService(Context.AUDIO_SERVICE);
                if (am != null) {
                    am.abandonAudioFocusRequest(activeFocusRequest);
                }
            } catch (Exception ignored) {
            }
            activeFocusRequest = null;
        }
    }

    private static void beginPlayback(Context appCtx, String soundId, boolean looping, boolean isPreview) {
        AudioManager am = (AudioManager) appCtx.getSystemService(Context.AUDIO_SERVICE);
        int primaryUsage = pickBestAudioUsage(am, isPreview);
        AudioAttributes attrs = buildAudioAttributes(primaryUsage);
        requestFocus(am, attrs);

        int rawId = resolveRawSoundRes(soundId);

        // Tier 1: Direct AssetFileDescriptor from res/raw
        if (tryPlayRawFd(appCtx, rawId, attrs, looping)) {
            lastMethod = "wav-fd";
            return;
        }

        // Tier 2: Copy res/raw InputStream to cache file and play via MediaPlayer
        if (tryPlayRawCacheFile(appCtx, soundId, rawId, attrs, looping)) {
            lastMethod = "wav-file";
            return;
        }

        // Tier 2b: Retry on USAGE_MEDIA if primaryUsage was USAGE_ALARM
        if (primaryUsage != AudioAttributes.USAGE_MEDIA) {
            AudioAttributes mediaAttrs = buildAudioAttributes(AudioAttributes.USAGE_MEDIA);
            if (tryPlayRawCacheFile(appCtx, soundId, rawId, mediaAttrs, looping)) {
                lastMethod = "wav-file-media";
                return;
            }
        }

        // Tier 3: System alarm / ringtone / notification ringtone
        if (tryPlaySystemRingtone(appCtx, attrs, looping)) {
            lastMethod = "ringtone";
            return;
        }

        // Tier 4: Synthesized PCM AudioTrack fallback
        AudioAttributes fallbackAttrs = (primaryUsage == AudioAttributes.USAGE_ALARM && am != null && am.getStreamVolume(AudioManager.STREAM_ALARM) == 0)
            ? buildAudioAttributes(AudioAttributes.USAGE_MEDIA)
            : attrs;
        playFallbackAudioTrack(fallbackAttrs, looping);
        lastMethod = "audiotrack";
    }

    private static AudioAttributes buildAudioAttributes(int usage) {
        return new AudioAttributes.Builder()
            .setUsage(usage)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
    }

    private static void requestFocus(AudioManager am, AudioAttributes attrs) {
        if (am == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            activeFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(attrs)
                .build();
            am.requestAudioFocus(activeFocusRequest);
        } catch (Exception e) {
            lastError = "focus:" + e.getMessage();
        }
    }

    private static boolean tryPlayRawFd(Context appCtx, int rawId, AudioAttributes attrs, boolean looping) {
        AssetFileDescriptor afd = null;
        MediaPlayer mp = null;
        try {
            afd = appCtx.getResources().openRawResourceFd(rawId);
            if (afd == null) {
                lastError = "openRawResourceFd returned null";
                return false;
            }
            mp = new MediaPlayer();
            mp.setAudioAttributes(attrs);
            mp.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
            mp.setLooping(looping);
            mp.setVolume(1.0f, 1.0f);
            mp.setOnCompletionListener(player -> {
                if (!looping) {
                    stopInternal();
                }
            });
            mp.setOnErrorListener((player, what, extra) -> {
                lastError = "mp-fd-err:" + what + "/" + extra;
                stopInternal();
                playFallbackAudioTrack(buildAudioAttributes(AudioAttributes.USAGE_MEDIA), looping);
                return true;
            });
            mp.prepare();
            mp.start();
            activeMediaPlayer = mp;
            return true;
        } catch (Exception e) {
            lastError = "fd:" + (e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
            if (mp != null) {
                try {
                    mp.release();
                } catch (Exception ignored) {
                }
            }
            return false;
        } finally {
            if (afd != null) {
                try {
                    afd.close();
                } catch (Exception ignored) {
                }
            }
        }
    }

    private static boolean tryPlayRawCacheFile(
        Context appCtx,
        String soundId,
        int rawId,
        AudioAttributes attrs,
        boolean looping
    ) {
        MediaPlayer mp = null;
        try {
            File dir = new File(appCtx.getCacheDir(), "mrtfag_sounds");
            if (!dir.exists()) {
                dir.mkdirs();
            }
            String safeId = soundId.replaceAll("[^a-zA-Z0-9_-]", "");
            if (safeId.isEmpty()) safeId = "chime";
            File wavFile = new File(dir, "alarm_" + safeId + ".wav");
            if (!wavFile.exists() || wavFile.length() < 1024L) {
                try (InputStream in = appCtx.getResources().openRawResource(rawId);
                     FileOutputStream out = new FileOutputStream(wavFile)) {
                    byte[] buf = new byte[8192];
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        out.write(buf, 0, read);
                    }
                    out.flush();
                }
            }
            mp = new MediaPlayer();
            mp.setAudioAttributes(attrs);
            mp.setDataSource(wavFile.getAbsolutePath());
            mp.setLooping(looping);
            mp.setVolume(1.0f, 1.0f);
            mp.setOnCompletionListener(player -> {
                if (!looping) {
                    stopInternal();
                }
            });
            mp.setOnErrorListener((player, what, extra) -> {
                lastError = "mp-file-err:" + what + "/" + extra;
                stopInternal();
                playFallbackAudioTrack(buildAudioAttributes(AudioAttributes.USAGE_MEDIA), looping);
                return true;
            });
            mp.prepare();
            mp.start();
            activeMediaPlayer = mp;
            return true;
        } catch (Exception e) {
            lastError = "file:" + (e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
            if (mp != null) {
                try {
                    mp.release();
                } catch (Exception ignored) {
                }
            }
            return false;
        }
    }

    private static boolean tryPlaySystemRingtone(Context appCtx, AudioAttributes attrs, boolean looping) {
        int[] types = new int[]{
            RingtoneManager.TYPE_ALARM,
            RingtoneManager.TYPE_RINGTONE,
            RingtoneManager.TYPE_NOTIFICATION
        };
        for (int type : types) {
            try {
                Uri uri = RingtoneManager.getDefaultUri(type);
                if (uri == null) continue;
                Ringtone rt = RingtoneManager.getRingtone(appCtx, uri);
                if (rt == null) continue;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    rt.setAudioAttributes(attrs);
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    rt.setLooping(looping);
                }
                rt.play();
                activeRingtone = rt;
                return true;
            } catch (Exception e) {
                lastError = "rt:" + e.getMessage();
            }
        }
        return false;
    }

    private static void playFallbackAudioTrack(AudioAttributes attrs, boolean looping) {
        audioTrackStopRequested = false;
        new Thread(() -> {
            AudioTrack track = null;
            try {
                int sampleRate = 22050;
                int totalSamples = (int) (sampleRate * 1.4);
                short[] pcm = new short[totalSamples];
                for (int i = 0; i < totalSamples; i++) {
                    double t = (double) i / sampleRate;
                    double freq = t < 0.35 ? 880.0 : (t < 0.70 ? 1174.66 : (t < 1.05 ? 1567.98 : 1174.66));
                    pcm[i] = (short) (Math.sin(2.0 * Math.PI * freq * t) * 0.9 * 31000);
                }
                AudioFormat format = new AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(sampleRate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build();
                int bufBytes = pcm.length * 2;
                track = new AudioTrack(
                    attrs,
                    format,
                    bufBytes,
                    AudioTrack.MODE_STATIC,
                    AudioManager.AUDIO_SESSION_ID_GENERATE
                );
                track.write(pcm, 0, pcm.length);
                if (looping) {
                    track.setLoopPoints(0, pcm.length, 40);
                }
                track.play();
                long deadline = System.currentTimeMillis() + (looping ? MAX_ALARM_DURATION_MS : 1800L);
                while (!audioTrackStopRequested && System.currentTimeMillis() < deadline) {
                    Thread.sleep(150);
                }
            } catch (Exception e) {
                lastError = "track:" + (e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
            } finally {
                if (track != null) {
                    try {
                        track.stop();
                        track.release();
                    } catch (Exception ignored) {
                    }
                }
            }
        }).start();
    }

    @SuppressWarnings("deprecation")
    private static void startVibration(Context appCtx, boolean repeat) {
        try {
            long[] pattern = repeat
                ? new long[]{0, 450, 220, 450, 220, 650, 600}
                : new long[]{0, 260, 140, 260, 140, 380};
            int repeatIdx = repeat ? 0 : -1;
            Vibrator v = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) appCtx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                if (vm != null) {
                    v = vm.getDefaultVibrator();
                }
            } else {
                v = (Vibrator) appCtx.getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (v != null && v.hasVibrator()) {
                activeVibrator = v;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    v.vibrate(VibrationEffect.createWaveform(pattern, repeatIdx));
                } else {
                    v.vibrate(pattern, repeatIdx);
                }
            }
        } catch (Exception e) {
            lastError = lastError.isEmpty() ? ("vib:" + e.getMessage()) : lastError;
        }
    }
}
