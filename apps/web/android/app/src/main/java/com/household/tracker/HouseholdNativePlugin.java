package com.household.tracker;

import android.Manifest;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.text.TextUtils;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONArray;
import org.json.JSONObject;
import java.lang.ref.WeakReference;

@CapacitorPlugin(
    name = "HouseholdNative",
    permissions = {
        @Permission(
            alias = "sms",
            strings = { Manifest.permission.RECEIVE_SMS, Manifest.permission.READ_SMS }
        ),
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class HouseholdNativePlugin extends Plugin {

    private static WeakReference<HouseholdNativePlugin> instanceRef = new WeakReference<>(null);
    private static String pendingRoute = null;

    @Override
    public void load() {
        super.load();
        instanceRef = new WeakReference<>(this);
        NotificationHelper.ensureChannels(getContext());
    }

    public static void emitCaptureAdded(JSONObject item) {
        HouseholdNativePlugin plugin = instanceRef.get();
        if (plugin == null) return;
        try {
            JSObject payload = JSObject.fromJSONObject(item);
            plugin.notifyListeners("captureAdded", payload);
        } catch (Exception ignored) {}
    }

    public static void setOrEmitRoute(String route) {
        if (route == null || route.isEmpty()) return;
        HouseholdNativePlugin plugin = instanceRef.get();
        if (plugin != null && plugin.hasListeners("navigateToRoute")) {
            JSObject payload = new JSObject();
            payload.put("route", route);
            plugin.notifyListeners("navigateToRoute", payload);
        } else {
            pendingRoute = route;
        }
    }

    private boolean isNotificationListenerEnabled(Context context) {
        String pkgName = context.getPackageName();
        String flat = Settings.Secure.getString(context.getContentResolver(), "enabled_notification_listeners");
        if (TextUtils.isEmpty(flat)) return false;
        for (String name : flat.split(":")) {
            ComponentName cn = ComponentName.unflattenFromString(name);
            if (cn != null && TextUtils.equals(pkgName, cn.getPackageName())) {
                return true;
            }
        }
        return false;
    }

    @PluginMethod
    public void getPermissionStatus(PluginCall call) {
        Context ctx = getContext();
        boolean smsGranted = ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED
            && ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED;
        boolean postNotifGranted = NotificationHelper.canPostNotifications(ctx);
        boolean listenerGranted = isNotificationListenerEnabled(ctx);

        JSObject ret = new JSObject();
        ret.put("isAndroid", true);
        ret.put("smsGranted", smsGranted);
        ret.put("notificationListenerGranted", listenerGranted);
        ret.put("postNotificationsGranted", postNotifGranted);
        ret.put("autoCaptureEnabled", CapturedTransactionStore.isEnabled(ctx));
        call.resolve(ret);
    }

    @PluginMethod
    public void requestSmsPermission(PluginCall call) {
        if (getPermissionState("sms") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("sms", call, "smsPermissionCallback");
    }

    @PermissionCallback
    private void smsPermissionCallback(PluginCall call) {
        boolean granted = getPermissionState("sms") == PermissionState.GRANTED;
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || NotificationHelper.canPostNotifications(getContext())) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", NotificationHelper.canPostNotifications(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void openNotificationListenerSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void setAutoCaptureEnabled(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", true);
        CapturedTransactionStore.setEnabled(getContext(), enabled);
        JSObject ret = new JSObject();
        ret.put("enabled", enabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void getCapturedTransactions(PluginCall call) {
        JSONArray items = CapturedTransactionStore.getAll(getContext());
        JSObject ret = new JSObject();
        try {
            ret.put("items", new JSArray(items.toString()));
        } catch (Exception e) {
            ret.put("items", new JSArray());
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void removeCapturedTransaction(PluginCall call) {
        String id = call.getString("id", "");
        boolean removed = CapturedTransactionStore.remove(getContext(), id);
        JSObject ret = new JSObject();
        ret.put("removed", removed);
        call.resolve(ret);
    }

    @PluginMethod
    public void clearCapturedTransactions(PluginCall call) {
        CapturedTransactionStore.clear(getContext());
        call.resolve();
    }

    @PluginMethod
    public void scanRecentSms(PluginCall call) {
        Context ctx = getContext();
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_SMS) != PackageManager.PERMISSION_GRANTED) {
            call.reject("SMS permission not granted");
            return;
        }
        int days = Math.max(1, Math.min(90, call.getInt("days", 7)));
        long cutoffMs = System.currentTimeMillis() - (days * 24L * 60L * 60L * 1000L);
        int added = 0;

        Cursor cursor = null;
        try {
            Uri uri = Uri.parse("content://sms/inbox");
            cursor = ctx.getContentResolver().query(
                uri,
                new String[] { "address", "body", "date" },
                "date >= ?",
                new String[] { String.valueOf(cutoffMs) },
                "date DESC"
            );
            if (cursor != null) {
                int scanned = 0;
                while (cursor.moveToNext() && scanned < 300) {
                    scanned++;
                    String address = cursor.getString(0);
                    String body = cursor.getString(1);
                    long dateMs = cursor.getLong(2);
                    IndianTransactionParser.Parsed parsed = IndianTransactionParser.parse(body, address, dateMs);
                    if (parsed == null) continue;
                    JSONObject saved = CapturedTransactionStore.addIfUnique(
                        ctx,
                        body,
                        address,
                        "SMS",
                        dateMs,
                        parsed
                    );
                    if (saved != null) added++;
                }
            }
        } catch (Exception e) {
            call.reject("Failed to scan SMS inbox: " + e.getMessage());
            return;
        } finally {
            if (cursor != null) cursor.close();
        }

        JSObject ret = new JSObject();
        ret.put("added", added);
        try {
            ret.put("items", new JSArray(CapturedTransactionStore.getAll(ctx).toString()));
        } catch (Exception e) {
            ret.put("items", new JSArray());
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void showLocalNotification(PluginCall call) {
        int id = call.getInt("id", (int) (System.currentTimeMillis() % 100000));
        String title = call.getString("title", "Household Tracker");
        String body = call.getString("body", "");
        String route = call.getString("route", "/notifications");
        String channel = call.getString("channel", NotificationHelper.CHANNEL_HOUSEHOLD);
        NotificationHelper.show(getContext(), id, title, body, route, channel);
        call.resolve();
    }

    @PluginMethod
    public void consumePendingRoute(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("route", pendingRoute);
        pendingRoute = null;
        call.resolve(ret);
    }
}
