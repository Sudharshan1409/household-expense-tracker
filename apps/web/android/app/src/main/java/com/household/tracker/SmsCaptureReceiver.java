package com.household.tracker;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.provider.Telephony;
import android.telephony.SmsMessage;
import org.json.JSONObject;
import java.text.NumberFormat;
import java.util.Locale;

/**
 * Listens for incoming Indian bank/UPI/credit-card SMS messages even when the app is closed,
 * parses them on-device, queues unique drafts, and posts a native notification opening /capture.
 */
public class SmsCaptureReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction())) {
            return;
        }
        if (!CapturedTransactionStore.isEnabled(context)) return;

        SmsMessage[] messages = Telephony.Sms.Intents.getMessagesFromIntent(intent);
        if (messages == null || messages.length == 0) return;

        StringBuilder bodyBuilder = new StringBuilder();
        String sender = "";
        long timestampMs = System.currentTimeMillis();

        for (SmsMessage msg : messages) {
            if (msg == null) continue;
            if (sender.isEmpty() && msg.getOriginatingAddress() != null) {
                sender = msg.getOriginatingAddress();
            }
            if (msg.getMessageBody() != null) {
                bodyBuilder.append(msg.getMessageBody());
            }
            if (msg.getTimestampMillis() > 0) {
                timestampMs = msg.getTimestampMillis();
            }
        }

        String body = bodyBuilder.toString().trim();
        IndianTransactionParser.Parsed parsed = IndianTransactionParser.parse(body, sender, timestampMs);
        if (parsed == null) return;

        JSONObject saved = CapturedTransactionStore.addIfUnique(
            context,
            body,
            sender,
            "SMS",
            timestampMs,
            parsed
        );
        if (saved == null) return;

        HouseholdNativePlugin.emitCaptureAdded(saved);

        String formattedAmt = NumberFormat.getNumberInstance(new Locale("en", "IN")).format(parsed.amount);
        String verb = "INCOME".equals(parsed.transactionType) ? "Received" : "Spent";
        String label = parsed.merchant != null ? parsed.merchant : (parsed.source != null ? parsed.source : "Bank SMS");
        int notifId = (int) (Math.abs(timestampMs % 100000) + 20000);
        NotificationHelper.show(
            context,
            notifId,
            verb + " ₹" + formattedAmt + " • Tap to review",
            label + " (captured from SMS)",
            "/capture",
            NotificationHelper.CHANNEL_CAPTURED
        );
    }
}
