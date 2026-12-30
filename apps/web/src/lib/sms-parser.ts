export interface ParsedCapturedTransaction {
  amount: number;
  transactionType: "EXPENSE" | "INCOME";
  description: string;
  merchant?: string;
  category?: string;
  source?: string; // e.g., "HDFC", "GPay", "PhonePe", "SMS"
  accountHint?: string; // e.g., "XX1234"
  referenceId?: string;
  dateIso: string;
  dedupeKey: string;
  rawText: string;
}

const IGNORE_PATTERNS: RegExp[] = [
  /\b(otp|one[\s-]?time[\s-]?password|verification\s+code|login\s+code|security\s+code|secret\s+code)\b/i,
  /\b(pre[\s-]?approved|apply\s+now|instant\s+loan|credit\s+limit\s+increase|upgrade\s+your\s+card|flat\s+\d+%?\s*off|get\s+up\s*to)\b/i,
  /\b(mandate\s+(created|registered|modified|scheduled)|autopay\s+(set\s+up|registered)|will\s+be\s+debited\s+on)\b/i,
  /\b(failed|declined|unsuccessful|could\s+not\s+be\s+processed|rejected)\b/i,
  /\b(is\s+your\s+due|payment\s+due\s+on|bill\s+generated|statement\s+generated|minimum\s+due)\b/i,
];

const DEBIT_PATTERN =
  /\b(debited|spent|paid|sent|withdrawn|deducted|purchased|purchase\s+of|charged|dr\.?|transferred\s+to|payment\s+of|txn\s+of|transaction\s+of|used\s+for)\b/i;

const CREDIT_PATTERN =
  /\b(credited|received|deposited|refund(?:ed)?|cashback\s+(?:of|credited|received)|cr\.?|added\s+to|reversed\s+to)\b/i;

const AMOUNT_PATTERNS: RegExp[] = [
  /(?:rs\.?|inr|₹)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
  /([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:rs\.?|inr|₹)/i,
  /(?:debited|credited|spent|paid|sent|received)\s+(?:by\s+|for\s+|of\s+|with\s+)?([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
];

const BANK_HINTS: Array<[RegExp, string]> = [
  [/\bhdfc\b/i, "HDFC"],
  [/\bicici\b/i, "ICICI"],
  [/\b(sbi|state\s+bank)\b/i, "SBI"],
  [/\baxis\b/i, "Axis"],
  [/\bkotak\b/i, "Kotak"],
  [/\bidfc\b/i, "IDFC"],
  [/\bindusind\b/i, "IndusInd"],
  [/\byes\s*bank\b/i, "Yes Bank"],
  [/\b(bob|bank\s+of\s+baroda)\b/i, "BOB"],
  [/\bpnb\b/i, "PNB"],
  [/\bcanara\b/i, "Canara"],
  [/\bfederal\b/i, "Federal"],
  [/\bjupiter\b/i, "Jupiter"],
  [/\bonecard\b/i, "OneCard"],
  [/\bslice\b/i, "Slice"],
  [/\b(gpay|google\s*pay)\b/i, "GPay"],
  [/\bphonepe\b/i, "PhonePe"],
  [/\bpaytm\b/i, "Paytm"],
  [/\bamazon\s*pay\b/i, "Amazon Pay"],
  [/\bcred\b/i, "CRED"],
  [/\bbhim\b/i, "BHIM"],
];

const CATEGORY_KEYWORDS: Array<{ match: RegExp; candidates: string[] }> = [
  { match: /\b(swiggy|zomato|eatsure|dominos|mcdonald|kfc|starbucks|cafe|restaurant|dining|biryani|bakery)\b/i, candidates: ["Dining Out", "Food", "Groceries"] },
  { match: /\b(blinkit|zepto|instamart|bigbasket|dmart|more\s+supermarket|reliance\s+fresh|supermarket|grocery|groceries|kirana)\b/i, candidates: ["Groceries", "Food", "Shopping"] },
  { match: /\b(uber|ola|rapido|namma\s*yatri|metro|irctc|redbus|indigo|air\s*india|vistara|petrol|diesel|fuel|hpcl|bpcl|indianoil|shell|fastag|parking|toll)\b/i, candidates: ["Transportation", "Travel", "Fuel"] },
  { match: /\b(amazon|flipkart|myntra|ajio|nykaa|meesho|croma|reliance\s+digital|decathlon|ikea|zara|h&m)\b/i, candidates: ["Shopping", "Other"] },
  { match: /\b(netflix|spotify|prime\s+video|hotstar|jio\s*cinema|youtube\s+premium|apple\.com|icloud|openai|chatgpt|google\s+one|gym|cult\.?fit)\b/i, candidates: ["Subscriptions", "Entertainment"] },
  { match: /\b(bookmyshow|pvr|inox|cinema|movie|concert|steam|playstation|xbox)\b/i, candidates: ["Entertainment", "Subscriptions"] },
  { match: /\b(airtel|jio|vodafone|\bvi\b|bsnl|act\s+fibernet|bescom|tata\s+power|adani\s+electricity|electricity|water\s+bill|broadband|wifi|gas|indane|bharat\s+gas|hp\s+gas)\b/i, candidates: ["Utilities", "Bills", "Maintenance"] },
  { match: /\b(apollo|pharmeasy|1mg|netmeds|medplus|hospital|clinic|pharmacy|diagnostic|labs|dentist|health)\b/i, candidates: ["Healthcare", "Medical"] },
  { match: /\b(rent|nobroker|magicbricks|society|maintenance)\b/i, candidates: ["Rent", "Maintenance", "Utilities"] },
  { match: /\b(emi|loan|bajaj\s+finserv|hdfc\s+loan|icici\s+loan|home\s+loan|car\s+loan)\b/i, candidates: ["Loan", "EMI"] },
  { match: /\b(hotel|airbnb|makemytrip|goibibo|agoda|booking\.com|cleartrip)\b/i, candidates: ["Travel", "Transportation"] },
];

function cleanMerchant(raw: string): string {
  return raw
    .replace(/\b(on|via|using|from|ref(?:erence)?|upi|avl|avail(?:able)?|bal(?:ance)?|not\s+you|info|if\s+not|call)\b.*$/i, "")
    .replace(/[-:;.,/|()]+$/g, "")
    .replace(/^[-:;.,/|()]+/g, "")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 48);
}

function extractMerchant(text: string, type: "EXPENSE" | "INCOME"): string | undefined {
  // UPI slash style: UPI/123456/MERCHANT NAME/BANK
  const upiSlash = text.match(/\bUPI\/\d{6,}\/([A-Za-z0-9 &.'_-]{2,40})/i);
  if (upiSlash?.[1]) {
    const cleaned = cleanMerchant(upiSlash[1]);
    if (cleaned.length >= 2) return cleaned;
  }

  // VPA style: to xyz@okicici
  const patterns =
    type === "EXPENSE"
      ? [
          /\b(?:paid\s+to|sent\s+to|transferred\s+to|spent\s+at|purchase\s+at|debited\s+towards|to\s+vpa|info:\s*(?:upi\/)?)\s*([A-Za-z0-9@._&' -]{2,50})/i,
          /\bat\s+([A-Za-z0-9._&' -]{2,45})/i,
          /\bto\s+([A-Za-z0-9@._&' -]{2,45})/i,
        ]
      : [
          /\breceived\s+from\s+([A-Za-z0-9@._&' -]{2,50})/i,
          /\bfrom\s+([A-Za-z0-9@._&' -]{2,45})/i,
          /\brefund\s+(?:from|for)\s+([A-Za-z0-9._&' -]{2,45})/i,
        ];

  for (const re of patterns) {
    const match = text.match(re);
    if (match?.[1]) {
      const cleaned = cleanMerchant(match[1]);
      if (
        cleaned.length >= 2 &&
        !/^(rs|inr|a\/c|ac|account|your|card|bank|upi|\d+)$/i.test(cleaned)
      ) {
        return cleaned;
      }
    }
  }
  return undefined;
}

function detectSource(text: string, senderOrApp?: string): string | undefined {
  const combined = `${senderOrApp || ""} ${text}`;
  for (const [re, label] of BANK_HINTS) {
    if (re.test(combined)) return label;
  }
  if (senderOrApp && senderOrApp.trim().length > 0 && senderOrApp.trim().length <= 16) {
    return senderOrApp.trim();
  }
  return undefined;
}

function extractAccountHint(text: string): string | undefined {
  const m = text.match(/(?:a\/c|ac|acct|account|card)\s*(?:no\.?|ending\s+(?:with|in)|xx+|\*+)?\s*([x*]*\d{3,4})/i);
  if (m?.[1]) {
    const digits = m[1].replace(/\D/g, "").slice(-4);
    if (digits.length >= 3) return `XX${digits}`;
  }
  return undefined;
}

function extractRef(text: string): string | undefined {
  const m = text.match(/\b(?:utr|rrn|upi\s*ref|ref(?:\s*no\.?)?)[:\s#-]*([A-Za-z0-9]{8,22})/i);
  return m?.[1];
}

export function guessCategory(
  text: string,
  availableCategories: string[],
  type: "EXPENSE" | "INCOME"
): string | undefined {
  if (type === "INCOME") return "Income";
  const lowerMap = new Map(availableCategories.map((c) => [c.toLowerCase(), c]));
  for (const rule of CATEGORY_KEYWORDS) {
    if (rule.match.test(text)) {
      for (const candidate of rule.candidates) {
        const hit = lowerMap.get(candidate.toLowerCase());
        if (hit) return hit;
      }
    }
  }
  return lowerMap.get("other") || availableCategories[0];
}

export function buildCaptureDedupeKey(
  type: "EXPENSE" | "INCOME",
  amount: number,
  timestampMs: number,
  merchant?: string
): string {
  const roundedAmt = Math.round(amount);
  const bucket3Min = Math.floor(timestampMs / (3 * 60 * 1000));
  const normMerchant = (merchant || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12);
  return `${type}:${roundedAmt}:${bucket3Min}:${normMerchant}`;
}

/**
 * Pure parser for Indian bank / credit card / UPI SMS messages and push notifications.
 * Returns null for OTPs, promos, failed txns, due reminders, or messages without an amount.
 */
export function parseFinancialMessage(
  rawText: string,
  options?: {
    senderOrApp?: string;
    timestampMs?: number;
    availableCategories?: string[];
  }
): ParsedCapturedTransaction | null {
  const text = (rawText || "").replace(/\s+/g, " ").trim();
  if (text.length < 10) return null;

  for (const re of IGNORE_PATTERNS) {
    if (re.test(text)) return null;
  }

  const debitMatch = text.match(DEBIT_PATTERN);
  const creditMatch = text.match(CREDIT_PATTERN);
  if (!debitMatch && !creditMatch) return null;

  let transactionType: "EXPENSE" | "INCOME";
  if (debitMatch && creditMatch) {
    // Pick whichever verb appears earliest in the message (e.g. "debited ... cashback later")
    transactionType = (debitMatch.index ?? 0) <= (creditMatch.index ?? 0) ? "EXPENSE" : "INCOME";
  } else {
    transactionType = creditMatch ? "INCOME" : "EXPENSE";
  }

  let amount = 0;
  for (const re of AMOUNT_PATTERNS) {
    const m = text.match(re);
    if (m?.[1]) {
      const parsed = parseFloat(m[1].replace(/,/g, ""));
      if (!Number.isNaN(parsed) && parsed > 0 && parsed < 100_000_000) {
        amount = parsed;
        break;
      }
    }
  }
  if (amount <= 0) return null;

  const merchant = extractMerchant(text, transactionType);
  const source = detectSource(text, options?.senderOrApp);
  const accountHint = extractAccountHint(text);
  const referenceId = extractRef(text);
  const timestampMs = options?.timestampMs || Date.now();
  const category = options?.availableCategories
    ? guessCategory(`${merchant || ""} ${text}`, options.availableCategories, transactionType)
    : undefined;

  const description = merchant
    ? merchant
    : source
      ? `${source} ${transactionType === "INCOME" ? "credit" : "payment"}`
      : transactionType === "INCOME"
        ? "Bank credit"
        : "UPI / Card payment";

  return {
    amount,
    transactionType,
    description,
    merchant,
    category,
    source,
    accountHint,
    referenceId,
    dateIso: new Date(timestampMs).toISOString(),
    dedupeKey: buildCaptureDedupeKey(transactionType, amount, timestampMs, merchant),
    rawText: text.slice(0, 500),
  };
}
