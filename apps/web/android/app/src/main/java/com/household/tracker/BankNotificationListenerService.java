package com.household.tracker;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import org.json.JSONObject;
import java.text.NumberFormat;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Listens for UPI & Indian banking app push notifications (GPay, PhonePe, Paytm, CRED, banks)
 * when SMS alerts are delayed or absent.
 */
public class BankNotificationListenerService extends NotificationListenerService {

    private static final Set<String> WATCHED_PACKAGES = new HashSet<>(Arrays.asList(
        "com.google.android.apps.nbu.paisa.user", // Google Pay (GPay India)
        "com.phonepe.app",                         // PhonePe
        "net.one97.paytm",                         // Paytm
        "in.amazon.mShop.android.shopping",        // Amazon Pay
        "com.dreamplug.androidapp",                // CRED
        "in.org.npci.upiapp",                      // BHIM
        "com.snapwork.hdfc",                       // HDFC MobileBanking
        "com.csam.icici.bank.imobile",             // ICICI iMobile
        "com.sbi.lotusintouch",                    // SBI YONO
        "com.axis.mobile",                         // Axis Mobile
        "com.msf.kbank.mobile",                    // Kotak 811
        "com.idfcfirstbank.optimus",               // IDFC First
        "com.indusind.indie",                      // IndusInd Indie
        "money.jupiter",                           // Jupiter
        "com.epifi.paisa",                         // Fi Money
        "com.onecard.app",                         // OneCard
        "indwin.c3.shareapp",                      // Slice
        "money.super.payments",                    // Super.money
        "com.naviapp"                              // Navi UPI
    ));

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        if (!CapturedTransactionStore.isEnabled(this)) return;

        String pkg = sbn.getPackageName();
        if (pkg == null || pkg.equals(getPackageName())) return;
        if (!WATCHED_PACKAGES.contains(pkg)) return;

        Notification notification = sbn.getNotification();
        if (notification == null || notification.extras == null) return;

        Bundle extras = notification.extras;
        CharSequence titleCs = extras.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence textCs = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
        if (textCs == null || textCs.length() == 0) {
            textCs = extras.getCharSequence(Notification.EXTRA_TEXT);
        }

        String title = titleCs == null ? "" : titleCs.toString().trim();
        String text = textCs == null ? "" : textCs.toString().trim();
        String combined = (title + " " + text).trim();
        if (combined.length() < 10) return;

        String appLabel = friendlyAppLabel(pkg);
        long timestampMs = sbn.getPostTime() > 0 ? sbn.getPostTime() : System.currentTimeMillis();

        IndianTransactionParser.Parsed parsed = IndianTransactionParser.parse(combined, appLabel, timestampMs);
        if (parsed == null) return;

        JSONObject saved = CapturedTransactionStore.addIfUnique(
            this,
            combined,
            appLabel,
            "NOTIFICATION",
            timestampMs,
            parsed
        );
        if (saved == null) return;

        HouseholdNativePlugin.emitCaptureAdded(saved);

        String formattedAmt = NumberFormat.getNumberInstance(new Locale("en", "IN")).format(parsed.amount);
        String verb = "INCOME".equals(parsed.transactionType) ? "Received" : "Spent";
        String label = parsed.merchant != null ? parsed.merchant : appLabel;
        int notifId = (int) (Math.abs(timestampMs % 100000) + 30000);
        NotificationHelper.show(
            this,
            notifId,
            verb + " ₹" + formattedAmt + " • Tap to review",
            label + " (captured from " + appLabel + ")",
            "/capture",
            NotificationHelper.CHANNEL_CAPTURED
        );
    }

    private String friendlyAppLabel(String pkg) {
        if (pkg.contains("paisa.user")) return "GPay";
        if (pkg.contains("phonepe")) return "PhonePe";
        if (pkg.contains("paytm")) return "Paytm";
        if (pkg.contains("amazon")) return "Amazon Pay";
        if (pkg.contains("dreamplug")) return "CRED";
        if (pkg.contains("npci.upiapp")) return "BHIM";
        if (pkg.contains("hdfc")) return "HDFC";
        if (pkg.contains("icici")) return "ICICI";
        if (pkg.contains("sbi")) return "SBI";
        if (pkg.contains("axis")) return "Axis";
        if (pkg.contains("kbank")) return "Kotak";
        if (pkg.contains("idfc")) return "IDFC";
        if (pkg.contains("indusind")) return "IndusInd";
        if (pkg.contains("jupiter")) return "Jupiter";
        if (pkg.contains("epifi")) return "Fi";
        if (pkg.contains("onecard")) return "OneCard";
        if (pkg.contains("indwin")) return "Slice";
        if (pkg.contains("super.payments")) return "Super.money";
        if (pkg.contains("navi")) return "Navi";
        return "UPI";
    }
}
