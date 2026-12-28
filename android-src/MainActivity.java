package com.mrtfag.alerts;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MrTFAGNativePlugin.class);
        super.onCreate(savedInstanceState);
    }

    private void keepWebViewAliveIfMonitoring() {
        if (MrTFAGForegroundService.isRunning()) {
            try {
                if (this.getBridge() != null && this.getBridge().getWebView() != null) {
                    this.getBridge().getWebView().onResume();
                    this.getBridge().getWebView().resumeTimers();
                }
            } catch (Exception ignored) {
            }
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        keepWebViewAliveIfMonitoring();
    }

    @Override
    public void onStop() {
        super.onStop();
        keepWebViewAliveIfMonitoring();
    }
}
