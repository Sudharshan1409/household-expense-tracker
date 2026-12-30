package com.household.tracker;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.UUID;

/**
 * Thread-safe SharedPreferences store for captured SMS / notification transaction drafts.
 * Deduplicates across SMS + push notification within a 3-minute window.
 */
public final class CapturedTransactionStore {

    private static final String PREFS_NAME = "household_tracker_capture_prefs";
    private static final String KEY_ITEMS = "captured_items_json";
    private static final String KEY_ENABLED = "auto_capture_enabled";
    private static final int MAX_ITEMS = 150;
    private static final Object LOCK = new Object();

    private CapturedTransactionStore() {}

    public static boolean isEnabled(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(KEY_ENABLED, true);
    }

    public static void setEnabled(Context context, boolean enabled) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean(KEY_ENABLED, enabled).apply();
    }

    public static JSONArray getAll(Context context) {
        synchronized (LOCK) {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_ITEMS, "[]");
            try {
                return new JSONArray(raw);
            } catch (JSONException e) {
                return new JSONArray();
            }
        }
    }

    /**
     * Inserts a parsed transaction if not already queued with the same dedupeKey.
     * Returns the inserted JSONObject, or null if skipped as duplicate.
     */
    public static JSONObject addIfUnique(
        Context context,
        String rawText,
        String senderOrApp,
        String sourceType,
        long timestampMs,
        IndianTransactionParser.Parsed parsed
    ) {
        synchronized (LOCK) {
            JSONArray existing = getAll(context);
            long roundedAmt = Math.round(parsed.amount);
            for (int i = 0; i < existing.length(); i++) {
                JSONObject it = existing.optJSONObject(i);
                if (it == null) continue;
                String key = it.optString("dedupeKey", "");
                if (parsed.dedupeKey.equals(key)) return null;
                // Secondary fuzzy check: same type + same rounded amount within 3 min
                if (parsed.transactionType.equals(it.optString("transactionType"))
                    && roundedAmt == Math.round(it.optDouble("amount", -1))
                    && Math.abs(timestampMs - it.optLong("timestampMs", 0)) <= 3L * 60L * 1000L) {
                    return null;
                }
            }

            JSONObject obj = new JSONObject();
            try {
                obj.put("id", UUID.randomUUID().toString());
                obj.put("rawText", rawText.length() > 500 ? rawText.substring(0, 500) : rawText);
                obj.put("senderOrApp", senderOrApp == null ? "" : senderOrApp);
                obj.put("sourceType", sourceType);
                obj.put("amount", parsed.amount);
                obj.put("transactionType", parsed.transactionType);
                if (parsed.merchant != null) obj.put("merchant", parsed.merchant);
                if (parsed.source != null) obj.put("source", parsed.source);
                if (parsed.accountHint != null) obj.put("accountHint", parsed.accountHint);
                if (parsed.referenceId != null) obj.put("referenceId", parsed.referenceId);
                obj.put("timestampMs", timestampMs);
                obj.put("dedupeKey", parsed.dedupeKey);
            } catch (JSONException e) {
                return null;
            }

            JSONArray next = new JSONArray();
            boolean inserted = false;
            for (int i = 0; i < existing.length() && next.length() < MAX_ITEMS; i++) {
                JSONObject it = existing.optJSONObject(i);
                if (it == null) continue;
                if (!inserted && timestampMs >= it.optLong("timestampMs", 0)) {
                    next.put(obj);
                    inserted = true;
                }
                if (next.length() < MAX_ITEMS) {
                    next.put(it);
                }
            }
            if (!inserted && next.length() < MAX_ITEMS) {
                next.put(obj);
            }

            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putString(KEY_ITEMS, next.toString()).apply();
            return obj;
        }
    }

    public static boolean remove(Context context, String id) {
        synchronized (LOCK) {
            JSONArray existing = getAll(context);
            JSONArray next = new JSONArray();
            boolean removed = false;
            for (int i = 0; i < existing.length(); i++) {
                JSONObject it = existing.optJSONObject(i);
                if (it == null) continue;
                if (id != null && id.equals(it.optString("id"))) {
                    removed = true;
                } else {
                    next.put(it);
                }
            }
            if (removed) {
                SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                prefs.edit().putString(KEY_ITEMS, next.toString()).apply();
            }
            return removed;
        }
    }

    public static void clear(Context context) {
        synchronized (LOCK) {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putString(KEY_ITEMS, "[]").apply();
        }
    }
}
