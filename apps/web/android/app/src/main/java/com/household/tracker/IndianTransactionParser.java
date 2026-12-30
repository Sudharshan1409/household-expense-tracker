package com.household.tracker;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Lightweight on-device parser mirroring apps/web/src/lib/sms-parser.ts.
 * Filters OTPs, promos, failed alerts, and due reminders; extracts amount, type,
 * merchant, bank/app source, account hint, and 3-minute dedupe key.
 */
public final class IndianTransactionParser {

    public static class Parsed {
        public double amount;
        public String transactionType; // "EXPENSE" | "INCOME"
        public String merchant;
        public String source;
        public String accountHint;
        public String referenceId;
        public String dedupeKey;
    }

    private static final Pattern[] IGNORE_PATTERNS = new Pattern[] {
        Pattern.compile("\\b(otp|one[\\s-]?time[\\s-]?password|verification\\s+code|login\\s+code|security\\s+code|secret\\s+code)\\b", Pattern.CASE_INSENSITIVE),
        Pattern.compile("\\b(pre[\\s-]?approved|apply\\s+now|instant\\s+loan|credit\\s+limit\\s+increase|upgrade\\s+your\\s+card|flat\\s+\\d+%?\\s*off|get\\s+up\\s*to)\\b", Pattern.CASE_INSENSITIVE),
        Pattern.compile("\\b(mandate\\s+(created|registered|modified|scheduled)|autopay\\s+(set\\s+up|registered)|will\\s+be\\s+debited\\s+on)\\b", Pattern.CASE_INSENSITIVE),
        Pattern.compile("\\b(failed|declined|unsuccessful|could\\s+not\\s+be\\s+processed|rejected)\\b", Pattern.CASE_INSENSITIVE),
        Pattern.compile("\\b(is\\s+your\\s+due|payment\\s+due\\s+on|bill\\s+generated|statement\\s+generated|minimum\\s+due)\\b", Pattern.CASE_INSENSITIVE)
    };

    private static final Pattern DEBIT_PATTERN = Pattern.compile(
        "\\b(debited|spent|paid|sent|withdrawn|deducted|purchased|purchase\\s+of|charged|dr\\.?|transferred\\s+to|payment\\s+of|txn\\s+of|transaction\\s+of|used\\s+for)\\b",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern CREDIT_PATTERN = Pattern.compile(
        "\\b(credited|received|deposited|refund(?:ed)?|cashback\\s+(?:of|credited|received)|cr\\.?|added\\s+to|reversed\\s+to)\\b",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern[] AMOUNT_PATTERNS = new Pattern[] {
        Pattern.compile("(?:rs\\.?|inr|₹)\\s*([0-9][0-9,]*(?:\\.[0-9]{1,2})?)", Pattern.CASE_INSENSITIVE),
        Pattern.compile("([0-9][0-9,]*(?:\\.[0-9]{1,2})?)\\s*(?:rs\\.?|inr|₹)", Pattern.CASE_INSENSITIVE),
        Pattern.compile("(?:debited|credited|spent|paid|sent|received)\\s+(?:by\\s+|for\\s+|of\\s+|with\\s+)?([0-9][0-9,]*(?:\\.[0-9]{1,2})?)", Pattern.CASE_INSENSITIVE)
    };

    private static final Pattern UPI_SLASH = Pattern.compile("\\bUPI/\\d{6,}/([A-Za-z0-9 &.'_-]{2,40})", Pattern.CASE_INSENSITIVE);
    private static final Pattern[] EXPENSE_MERCHANT_PATTERNS = new Pattern[] {
        Pattern.compile("\\b(?:paid\\s+to|sent\\s+to|transferred\\s+to|spent\\s+at|purchase\\s+at|debited\\s+towards|to\\s+vpa|info:\\s*(?:upi/)?)\\s*([A-Za-z0-9@._&' -]{2,50})", Pattern.CASE_INSENSITIVE),
        Pattern.compile("\\bat\\s+([A-Za-z0-9._&' -]{2,45})", Pattern.CASE_INSENSITIVE),
        Pattern.compile("\\bto\\s+([A-Za-z0-9@._&' -]{2,45})", Pattern.CASE_INSENSITIVE)
    };
    private static final Pattern[] INCOME_MERCHANT_PATTERNS = new Pattern[] {
        Pattern.compile("\\breceived\\s+from\\s+([A-Za-z0-9@._&' -]{2,50})", Pattern.CASE_INSENSITIVE),
        Pattern.compile("\\bfrom\\s+([A-Za-z0-9@._&' -]{2,45})", Pattern.CASE_INSENSITIVE),
        Pattern.compile("\\brefund\\s+(?:from|for)\\s+([A-Za-z0-9._&' -]{2,45})", Pattern.CASE_INSENSITIVE)
    };

    private static final Pattern ACCOUNT_PATTERN = Pattern.compile(
        "(?:a/c|ac|acct|account|card)\\s*(?:no\\.?|ending\\s+(?:with|in)|xx+|\\*+)?\\s*([x*]*\\d{3,4})",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern REF_PATTERN = Pattern.compile(
        "\\b(?:utr|rrn|upi\\s*ref|ref(?:\\s*no\\.?)?)[:\\s#-]*([A-Za-z0-9]{8,22})",
        Pattern.CASE_INSENSITIVE
    );

    private static final String[][] BANK_HINTS = new String[][] {
        {"hdfc", "HDFC"}, {"icici", "ICICI"}, {"state bank", "SBI"}, {"sbi", "SBI"},
        {"axis", "Axis"}, {"kotak", "Kotak"}, {"idfc", "IDFC"}, {"indusind", "IndusInd"},
        {"yes bank", "Yes Bank"}, {"yesbank", "Yes Bank"}, {"bank of baroda", "BOB"},
        {"bob", "BOB"}, {"pnb", "PNB"}, {"canara", "Canara"}, {"federal", "Federal"},
        {"jupiter", "Jupiter"}, {"onecard", "OneCard"}, {"slice", "Slice"},
        {"gpay", "GPay"}, {"google pay", "GPay"}, {"phonepe", "PhonePe"},
        {"paytm", "Paytm"}, {"amazon pay", "Amazon Pay"}, {"cred", "CRED"}, {"bhim", "BHIM"}
    };

    private IndianTransactionParser() {}

    public static Parsed parse(String rawText, String senderOrApp, long timestampMs) {
        if (rawText == null) return null;
        String text = rawText.replaceAll("\\s+", " ").trim();
        if (text.length() < 10) return null;

        for (Pattern p : IGNORE_PATTERNS) {
            if (p.matcher(text).find()) return null;
        }

        Matcher debit = DEBIT_PATTERN.matcher(text);
        Matcher credit = CREDIT_PATTERN.matcher(text);
        boolean hasDebit = debit.find();
        boolean hasCredit = credit.find();
        if (!hasDebit && !hasCredit) return null;

        String type;
        if (hasDebit && hasCredit) {
            type = debit.start() <= credit.start() ? "EXPENSE" : "INCOME";
        } else {
            type = hasCredit ? "INCOME" : "EXPENSE";
        }

        double amount = 0;
        for (Pattern p : AMOUNT_PATTERNS) {
            Matcher m = p.matcher(text);
            if (m.find()) {
                try {
                    double v = Double.parseDouble(m.group(1).replace(",", ""));
                    if (v > 0 && v < 100_000_000d) {
                        amount = v;
                        break;
                    }
                } catch (NumberFormatException ignored) {}
            }
        }
        if (amount <= 0) return null;

        Parsed out = new Parsed();
        out.amount = amount;
        out.transactionType = type;
        out.merchant = extractMerchant(text, type);
        out.source = detectSource(text, senderOrApp);
        out.accountHint = extractAccountHint(text);
        out.referenceId = extractRef(text);

        long bucket3Min = timestampMs / (3L * 60L * 1000L);
        String normMerch = out.merchant == null ? "" : out.merchant.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
        if (normMerch.length() > 12) normMerch = normMerch.substring(0, 12);
        out.dedupeKey = type + ":" + Math.round(amount) + ":" + bucket3Min + ":" + normMerch;
        return out;
    }

    private static String cleanMerchant(String raw) {
        String s = raw
            .replaceAll("(?i)\\b(on|via|using|from|ref(?:erence)?|upi|avl|avail(?:able)?|bal(?:ance)?|not\\s+you|info|if\\s+not|call)\\b.*$", "")
            .replaceAll("[-:;.,/|()]+$", "")
            .replaceAll("^[-:;.,/|()]+", "")
            .replaceAll("\\s{2,}", " ")
            .trim();
        if (s.length() > 48) s = s.substring(0, 48).trim();
        return s;
    }

    private static String extractMerchant(String text, String type) {
        Matcher slash = UPI_SLASH.matcher(text);
        if (slash.find()) {
            String cleaned = cleanMerchant(slash.group(1));
            if (cleaned.length() >= 2) return cleaned;
        }
        Pattern[] patterns = "EXPENSE".equals(type) ? EXPENSE_MERCHANT_PATTERNS : INCOME_MERCHANT_PATTERNS;
        for (Pattern p : patterns) {
            Matcher m = p.matcher(text);
            if (m.find()) {
                String cleaned = cleanMerchant(m.group(1));
                if (cleaned.length() >= 2 && !cleaned.matches("(?i)^(rs|inr|a/c|ac|account|your|card|bank|upi|\\d+)$")) {
                    return cleaned;
                }
            }
        }
        return null;
    }

    private static String detectSource(String text, String senderOrApp) {
        String combined = ((senderOrApp == null ? "" : senderOrApp) + " " + text).toLowerCase(Locale.ROOT);
        for (String[] pair : BANK_HINTS) {
            if (combined.contains(pair[0])) return pair[1];
        }
        if (senderOrApp != null && senderOrApp.trim().length() > 0 && senderOrApp.trim().length() <= 16) {
            return senderOrApp.trim();
        }
        return null;
    }

    private static String extractAccountHint(String text) {
        Matcher m = ACCOUNT_PATTERN.matcher(text);
        if (m.find()) {
            String digits = m.group(1).replaceAll("\\D", "");
            if (digits.length() > 4) digits = digits.substring(digits.length() - 4);
            if (digits.length() >= 3) return "XX" + digits;
        }
        return null;
    }

    private static String extractRef(String text) {
        Matcher m = REF_PATTERN.matcher(text);
        return m.find() ? m.group(1) : null;
    }
}
