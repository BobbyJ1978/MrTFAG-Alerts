package com.mrtfag.alerts;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;

public class MrTFAGBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
                && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            return;
        }
        int activeCount = MrTFAGAlarmStore.countEnabledAlarms(context);
        if (activeCount <= 0) return;

        int intervalSec = MrTFAGAlarmStore.getConfiguredIntervalSec(context);
        Intent svcIntent = new Intent(context, MrTFAGForegroundService.class);
        svcIntent.putExtra(MrTFAGForegroundService.EXTRA_INTERVAL_SEC, intervalSec);
        svcIntent.putExtra(MrTFAGForegroundService.EXTRA_ACTIVE_COUNT, activeCount);
        try {
            ContextCompat.startForegroundService(context, svcIntent);
        } catch (Exception ignored) {
        }
    }
}
