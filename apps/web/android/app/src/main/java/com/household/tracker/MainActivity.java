package com.household.tracker;

import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.view.Window;
import androidx.core.view.WindowCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(HouseholdNativePlugin.class);
        super.onCreate(savedInstanceState);

        // Match cosmic dark theme (#090a19) for system bars
        Window window = getWindow();
        if (window != null) {
            window.setStatusBarColor(Color.parseColor("#090a19"));
            window.setNavigationBarColor(Color.parseColor("#090a19"));
            WindowCompat.getInsetsController(window, window.getDecorView())
                .setAppearanceLightStatusBars(false);
            WindowCompat.getInsetsController(window, window.getDecorView())
                .setAppearanceLightNavigationBars(false);
        }

        handleNotificationIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleNotificationIntent(intent);
    }

    private void handleNotificationIntent(Intent intent) {
        if (intent == null) return;
        String route = intent.getStringExtra("target_route");
        if (route != null && !route.isEmpty()) {
            HouseholdNativePlugin.setOrEmitRoute(route);
            intent.removeExtra("target_route");
        }
    }
}
