package com.mrtfag.alerts;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class MrTFAGAlarmActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();
        int notifId = intent.getIntExtra(MrTFAGAlarmStore.EXTRA_NOTIF_ID, -1);
        String alarmId = intent.getStringExtra(MrTFAGAlarmStore.EXTRA_ALARM_ID);

        MrTFAGAlarmPlayer.stop();
        MrTFAGAlarmStore.cancelNotification(context, notifId);

        if (MrTFAGAlarmStore.ACTION_SNOOZE_ALARM.equals(action) && alarmId != null && !alarmId.isEmpty()) {
            MrTFAGAlarmStore.markAlarmSnoozed(context, alarmId, 5);
        }
    }
}
