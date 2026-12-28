package com.mrtfag.alerts;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MrTFAGNativePlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onPause() {
        super.onPause();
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
}
