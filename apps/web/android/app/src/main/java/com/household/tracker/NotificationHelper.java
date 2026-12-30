package com.household.tracker;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/**
 * Helper to create notification channels and post native Android status-bar notifications
 * with deep-link routes back into the Capacitor WebView.
 */
public final class NotificationHelper {

    public static final String CHANNEL_CAPTURED = "captured_tx";
    public static final String CHANNEL_HOUSEHOLD = "household_alerts";

    private NotificationHelper() {}

    public static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        NotificationChannel captured = new NotificationChannel(
            CHANNEL_CAPTURED,
            "Auto-Captured Transactions",
            NotificationManager.IMPORTANCE_HIGH
        );
        captured.setDescription("Alerts when a bank SMS or UPI payment notification is captured for review.");
        nm.createNotificationChannel(captured);

        NotificationChannel household = new NotificationChannel(
            CHANNEL_HOUSEHOLD,
            "Household & Bill Alerts",
            NotificationManager.IMPORTANCE_HIGH
        );
        household.setDescription("Notifications for household transactions, budget alerts, and due/overdue bills.");
        nm.createNotificationChannel(household);
    }

    public static boolean canPostNotifications(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    public static void show(Context context, int id, String title, String body, String route, String channelId) {
        ensureChannels(context);
        if (!canPostNotifications(context)) return;

        String resolvedChannel = CHANNEL_CAPTURED.equals(channelId) ? CHANNEL_CAPTURED : CHANNEL_HOUSEHOLD;

        Intent intent = new Intent(context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (route != null && !route.isEmpty()) {
            intent.putExtra("target_route", route);
        }

        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
        }

        PendingIntent pendingIntent = PendingIntent.getActivity(context, id, intent, pendingFlags);

        Bitmap largeIcon = null;
        try {
            largeIcon = BitmapFactory.decodeResource(context.getResources(), R.mipmap.ic_launcher);
        } catch (Exception ignored) {}

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, resolvedChannel)
            .setSmallIcon(R.drawable.ic_stat_fundtrack)
            .setColor(Color.parseColor("#22d3ee"))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent);

        if (largeIcon != null) {
            builder.setLargeIcon(largeIcon);
        }

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(id, builder.build());
        }
    }
}
