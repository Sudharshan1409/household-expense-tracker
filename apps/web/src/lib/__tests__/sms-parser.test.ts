import test from "node:test";
import assert from "node:assert/strict";
import { parseFinancialMessage } from "../sms-parser.ts";

const cats = [
  "Groceries",
  "Dining Out",
  "Transportation",
  "Shopping",
  "Utilities",
  "Subscriptions",
  "Healthcare",
  "Other",
];

test("parses HDFC UPI debit SMS with merchant and account hint", () => {
  const msg = "Rs.450.00 debited from A/c **1234 to SWIGGY on 30-12-26 via UPI Ref No 636475869701. Avl Bal Rs 12,340.00 -HDFC Bank";
  const parsed = parseFinancialMessage(msg, { senderOrApp: "VK-HDFCBK", availableCategories: cats });
  assert.ok(parsed);
  assert.equal(parsed.transactionType, "EXPENSE");
  assert.equal(parsed.amount, 450);
  assert.equal(parsed.merchant, "SWIGGY");
  assert.equal(parsed.category, "Dining Out");
  assert.equal(parsed.source, "HDFC");
  assert.equal(parsed.accountHint, "XX1234");
  assert.equal(parsed.referenceId, "636475869701");
});

test("parses Indian comma-formatted credit card spend", () => {
  const msg = "Your ICICI Bank Credit Card XX4321 has been used for a transaction of INR 1,25,499.50 at AMAZON INDIA on 30-12-26.";
  const parsed = parseFinancialMessage(msg, { availableCategories: cats });
  assert.ok(parsed);
  assert.equal(parsed.transactionType, "EXPENSE");
  assert.equal(parsed.amount, 125499.5);
  assert.equal(parsed.source, "ICICI");
  assert.equal(parsed.accountHint, "XX4321");
  assert.equal(parsed.category, "Shopping");
});

test("parses GPay / PhonePe notification format", () => {
  const msg = "You paid ₹180 to Uber India via Google Pay";
  const parsed = parseFinancialMessage(msg, { senderOrApp: "GPay", availableCategories: cats });
  assert.ok(parsed);
  assert.equal(parsed.transactionType, "EXPENSE");
  assert.equal(parsed.amount, 180);
  assert.equal(parsed.merchant, "Uber India");
  assert.equal(parsed.category, "Transportation");
  assert.equal(parsed.source, "GPay");
});

test("parses bank credit / refund SMS as INCOME", () => {
  const msg = "INR 1,200.00 credited to your A/c XX9876 from RAZORPAY REFUND. Ref 9988776655.";
  const parsed = parseFinancialMessage(msg, { availableCategories: cats });
  assert.ok(parsed);
  assert.equal(parsed.transactionType, "INCOME");
  assert.equal(parsed.amount, 1200);
  assert.equal(parsed.category, "Income");
});

test("ignores OTP, promo spam, failed txns, and due reminders", () => {
  assert.equal(parseFinancialMessage("Your OTP for Rs.500 txn is 483920. Do not share."), null);
  assert.equal(parseFinancialMessage("Pre-approved instant loan of Rs.5,00,000! Apply now."), null);
  assert.equal(parseFinancialMessage("Payment of Rs.299 to Netflix failed due to insufficient funds."), null);
  assert.equal(parseFinancialMessage("Reminder: Credit card bill of Rs.14,200 payment due on 05-01-27."), null);
  assert.equal(parseFinancialMessage("UPI autopay mandate created for Rs.649 monthly."), null);
});

test("produces identical dedupeKey within same 3-minute window", () => {
  const t1 = Date.UTC(2026, 11, 30, 6, 0, 10);
  const t2 = Date.UTC(2026, 11, 30, 6, 1, 40);
  const a = parseFinancialMessage("Rs 320 debited to Zomato via UPI", { timestampMs: t1 });
  const b = parseFinancialMessage("Paid ₹320 to zomato", { timestampMs: t2 });
  assert.ok(a && b);
  assert.equal(a.dedupeKey, b.dedupeKey);
});
