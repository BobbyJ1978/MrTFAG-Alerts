package com.mrtfag.alerts;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

public class AlarmAlertActivity extends Activity {
    private String alarmId = "";
    private int notifId = -1;
    private boolean isTest = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        configureLockScreenWindow();
        readIntentExtras(getIntent());
        buildUi(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        readIntentExtras(intent);
        buildUi(intent);
    }

    private void readIntentExtras(Intent intent) {
        if (intent == null) return;
        alarmId = intent.getStringExtra(MrTFAGAlarmStore.EXTRA_ALARM_ID);
        if (alarmId == null) alarmId = "";
        notifId = intent.getIntExtra(MrTFAGAlarmStore.EXTRA_NOTIF_ID, -1);
        isTest = intent.getBooleanExtra(MrTFAGAlarmStore.EXTRA_IS_TEST, false);
    }

    @SuppressWarnings("deprecation")
    private void configureLockScreenWindow() {
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
            KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
            if (km != null) {
                km.requestDismissKeyguard(this, null);
            }
            w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else {
            w.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                    | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                    | WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD
                    | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            );
        }
        w.setStatusBarColor(Color.parseColor("#0B0E14"));
        w.setNavigationBarColor(Color.parseColor("#0B0E14"));
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            getResources().getDisplayMetrics()
        ));
    }

    private GradientDrawable roundedBox(int fillColor, int strokeColor, int strokeDp, int radiusDp) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fillColor);
        d.setCornerRadius(dp(radiusDp));
        if (strokeDp > 0) {
            d.setStroke(dp(strokeDp), strokeColor);
        }
        return d;
    }

    private void buildUi(Intent intent) {
        String title = intent != null ? intent.getStringExtra(MrTFAGAlarmStore.EXTRA_TITLE) : null;
        String body = intent != null ? intent.getStringExtra(MrTFAGAlarmStore.EXTRA_BODY) : null;
        String exchangeName = intent != null ? intent.getStringExtra(MrTFAGAlarmStore.EXTRA_EXCHANGE) : null;
        String displaySymbol = intent != null ? intent.getStringExtra(MrTFAGAlarmStore.EXTRA_SYMBOL) : null;
        String note = intent != null ? intent.getStringExtra(MrTFAGAlarmStore.EXTRA_NOTE) : null;

        if (title == null || title.isEmpty()) title = "هشدار قیمت فعال شد";
        if (body == null || body.isEmpty()) body = "یکی از آلارم‌های شما به هدف رسید.";

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#0B0E14"));
        root.setPadding(dp(24), dp(36), dp(24), dp(36));
        root.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setBackground(roundedBox(Color.parseColor("#131823"), Color.parseColor("#2563EB"), 1, 24));
        card.setPadding(dp(24), dp(28), dp(24), dp(24));
        LinearLayout.LayoutParams cardLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        root.addView(card, cardLp);

        ImageView icon = new ImageView(this);
        icon.setImageResource(R.mipmap.ic_launcher);
        LinearLayout.LayoutParams iconLp = new LinearLayout.LayoutParams(dp(72), dp(72));
        iconLp.bottomMargin = dp(16);
        card.addView(icon, iconLp);

        TextView badge = new TextView(this);
        badge.setText(isTest ? "تست پنجره آلارم روی صفحه گوشی" : "آلارم قیمت فعال شد");
        badge.setTextColor(Color.parseColor("#60A5FA"));
        badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        badge.setTypeface(null, Typeface.BOLD);
        badge.setGravity(Gravity.CENTER);
        card.addView(badge);

        if (displaySymbol != null && !displaySymbol.isEmpty()) {
            TextView sym = new TextView(this);
            sym.setText(displaySymbol);
            sym.setTextColor(Color.parseColor("#F8FAFC"));
            sym.setTextSize(TypedValue.COMPLEX_UNIT_SP, 28);
            sym.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
            sym.setTextDirection(View.TEXT_DIRECTION_LTR);
            sym.setGravity(Gravity.CENTER);
            LinearLayout.LayoutParams symLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            symLp.topMargin = dp(10);
            card.addView(sym, symLp);
        } else {
            TextView titleView = new TextView(this);
            titleView.setText(title);
            titleView.setTextColor(Color.parseColor("#F8FAFC"));
            titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
            titleView.setTypeface(null, Typeface.BOLD);
            titleView.setGravity(Gravity.CENTER);
            LinearLayout.LayoutParams tLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            tLp.topMargin = dp(10);
            card.addView(titleView, tLp);
        }

        if (exchangeName != null && !exchangeName.isEmpty()) {
            TextView ex = new TextView(this);
            ex.setText(exchangeName);
            ex.setTextColor(Color.parseColor("#94A3B8"));
            ex.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            ex.setGravity(Gravity.CENTER);
            LinearLayout.LayoutParams exLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            exLp.topMargin = dp(4);
            card.addView(ex, exLp);
        }

        LinearLayout msgBox = new LinearLayout(this);
        msgBox.setOrientation(LinearLayout.VERTICAL);
        msgBox.setBackground(roundedBox(Color.parseColor("#0B0E14"), Color.parseColor("#1E293B"), 1, 16));
        msgBox.setPadding(dp(16), dp(14), dp(16), dp(14));
        LinearLayout.LayoutParams msgLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        msgLp.topMargin = dp(20);
        msgLp.bottomMargin = dp(22);

        TextView bodyView = new TextView(this);
        bodyView.setText(body);
        bodyView.setTextColor(Color.parseColor("#E2E8F0"));
        bodyView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        bodyView.setGravity(Gravity.CENTER);
        bodyView.setLineSpacing(dp(4), 1.0f);
        msgBox.addView(bodyView);

        if (note != null && !note.isEmpty()) {
            TextView noteView = new TextView(this);
            noteView.setText("یادداشت: " + note);
            noteView.setTextColor(Color.parseColor("#94A3B8"));
            noteView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            noteView.setGravity(Gravity.CENTER);
            LinearLayout.LayoutParams noteLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            noteLp.topMargin = dp(8);
            msgBox.addView(noteView, noteLp);
        }
        card.addView(msgBox, msgLp);

        Button stopBtn = new Button(this);
        stopBtn.setText("قطع زنگ (متوجه شدم)");
        stopBtn.setAllCaps(false);
        stopBtn.setTextColor(Color.WHITE);
        stopBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        stopBtn.setTypeface(null, Typeface.BOLD);
        stopBtn.setBackground(roundedBox(Color.parseColor("#2563EB"), 0, 0, 14));
        stopBtn.setOnClickListener(v -> {
            MrTFAGAlarmPlayer.stop();
            MrTFAGAlarmStore.cancelNotification(this, notifId);
            finish();
        });
        LinearLayout.LayoutParams stopLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            dp(54)
        );
        card.addView(stopBtn, stopLp);

        if (!isTest && !alarmId.isEmpty()) {
            Button snoozeBtn = new Button(this);
            snoozeBtn.setText("سکوت ۵ دقیقه");
            snoozeBtn.setAllCaps(false);
            snoozeBtn.setTextColor(Color.parseColor("#CBD5E1"));
            snoozeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
            snoozeBtn.setBackground(roundedBox(Color.parseColor("#1E293B"), Color.parseColor("#334155"), 1, 14));
            snoozeBtn.setOnClickListener(v -> {
                MrTFAGAlarmPlayer.stop();
                MrTFAGAlarmStore.markAlarmSnoozed(this, alarmId, 5);
                MrTFAGAlarmStore.cancelNotification(this, notifId);
                finish();
            });
            LinearLayout.LayoutParams snzLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(48)
            );
            snzLp.topMargin = dp(12);
            card.addView(snoozeBtn, snzLp);
        }

        Button openAppBtn = new Button(this);
        openAppBtn.setText("باز کردن برنامه");
        openAppBtn.setAllCaps(false);
        openAppBtn.setTextColor(Color.parseColor("#93C5FD"));
        openAppBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        openAppBtn.setBackgroundColor(Color.TRANSPARENT);
        openAppBtn.setOnClickListener(v -> {
            MrTFAGAlarmPlayer.stop();
            MrTFAGAlarmStore.cancelNotification(this, notifId);
            Intent launch = new Intent(this, MainActivity.class);
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            startActivity(launch);
            finish();
        });
        LinearLayout.LayoutParams openLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            dp(42)
        );
        openLp.topMargin = dp(8);
        card.addView(openAppBtn, openLp);

        setContentView(root);
    }

    @Override
    protected void onDestroy() {
        if (isFinishing()) {
            MrTFAGAlarmPlayer.stop();
        }
        super.onDestroy();
    }
}
