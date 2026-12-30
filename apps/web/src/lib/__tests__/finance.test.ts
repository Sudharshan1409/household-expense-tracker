import test from "node:test";
import assert from "node:assert/strict";
import {
  computeSplits,
  normalizeTags,
  computeProjectedMonthSpend,
  getActiveInterestRate,
  computeDebtStatus,
  getUpcomingBills,
  buildUpcomingBillsDailySeries,
  getOverdueBills,
} from "../finance.ts";
import { getISTMonthKey, escapeCSVField } from "../format.ts";

test("normalizeTags trims, strips #, deduplicates, removes blanks", () => {
  assert.deepEqual(
    normalizeTags(["#food", " food ", "", "#Travel", "Travel", "  "]),
    ["food", "Travel"]
  );
  assert.deepEqual(normalizeTags(undefined), []);
});

test("computeSplits handles personal (non-shared) expense", () => {
  const res = computeSplits({ amount: 500, isShared: false, paidBy: "u1" }, "u2");
  assert.deepEqual(res, { u1: 500 });
});

test("computeSplits handles EQUAL split with rounding remainder", () => {
  const res = computeSplits(
    { amount: 100, isShared: true, splitType: "EQUAL", splits: { u1: 0, u2: 0, u3: 0 } },
    "u1"
  );
  assert.equal(res.u1, 33.34);
  assert.equal(res.u2, 33.33);
  assert.equal(res.u3, 33.33);
  const sum = Number((res.u1 + res.u2 + res.u3).toFixed(2));
  assert.equal(sum, 100);
});

test("computeSplits handles PERCENTAGE split", () => {
  const res = computeSplits(
    { amount: 1000, isShared: true, splitType: "PERCENTAGE", splits: { u1: 60, u2: 40 } },
    "u1"
  );
  assert.deepEqual(res, { u1: 600, u2: 400 });
});

test("computeSplits handles EXACT split", () => {
  const res = computeSplits(
    { amount: 750, isShared: true, splitType: "EXACT", splits: { u1: 500, u2: 250 } },
    "u1"
  );
  assert.deepEqual(res, { u1: 500, u2: 250 });
});

test("getISTMonthKey handles UTC->IST midnight boundary correctly", () => {
  // 2026-11-30T19:00:00.000Z is 2026-12-01 00:30:00 IST -> MUST be 2026-12!
  assert.equal(getISTMonthKey("2026-11-30T19:00:00.000Z"), "2026-12");
  // 2026-11-30T18:00:00.000Z is 2026-11-30 23:30:00 IST -> MUST be 2026-11!
  assert.equal(getISTMonthKey("2026-11-30T18:00:00.000Z"), "2026-11");
});

test("escapeCSVField escapes quotes properly", () => {
  assert.equal(escapeCSVField('Lunch, "Team"'), '"Lunch, ""Team"""');
  assert.equal(escapeCSVField(null), '""');
});

test("computeProjectedMonthSpend projects linear pace", () => {
  assert.equal(computeProjectedMonthSpend(15000, 15, 30), 30000);
  assert.equal(computeProjectedMonthSpend(0, 10, 30), 0);
  assert.equal(computeProjectedMonthSpend(500, 0, 30), 0);
});

test("getActiveInterestRate respects rate change history even when unsorted", () => {
  const debt = {
    id: "d1",
    name: "Home Loan",
    originalBalance: 100000,
    interestRate: 9,
    minimumPayment: 5000,
    createdAt: "2026-01-01T00:00:00.000Z",
    rateChanges: [
      { date: "2026-06-01T00:00:00.000Z", rate: 9 },
      { date: "2026-01-01T00:00:00.000Z", rate: 12 },
    ],
  };
  assert.equal(getActiveInterestRate(new Date("2026-03-15T00:00:00.000Z"), debt), 12);
  assert.equal(getActiveInterestRate(new Date("2026-07-01T00:00:00.000Z"), debt), 9);
});

test("computeDebtStatus amortizes payments with interest and clamps at 0", () => {
  const debt = {
    id: "d1",
    name: "Car Loan",
    originalBalance: 100000,
    interestRate: 12, // 1% per month
    minimumPayment: 10000,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  const status = computeDebtStatus(
    debt,
    [{ linkedDebtId: "d1", date: "2026-02-01T00:00:00.000Z", amount: 11000 }],
    new Date("2026-02-15T00:00:00.000Z")
  );
  // After 1 month: 100000 + 1000 interest - 11000 payment = 90000
  assert.equal(status.currentBalance, 90000);
  assert.equal(status.totalInterestPaid, 1000);
  assert.equal(status.totalPrincipalPaid, 10000);
  assert.equal(status.accruedInterest, 0);
  assert.equal(status.progress, 10);

  // Overpayment clamps cleanly to 0 balance with no negative accrued interest
  const paidOff = computeDebtStatus(
    debt,
    [{ linkedDebtId: "d1", date: "2026-02-01T00:00:00.000Z", amount: 200000 }],
    new Date("2026-05-01T00:00:00.000Z")
  );
  assert.equal(paidOff.currentBalance, 0);
  assert.equal(paidOff.accruedInterest, 0);
  assert.equal(paidOff.progress, 100);
});

test("getUpcomingBills handles month rollover, paid skip, and short-month clamping", () => {
  // 2026-12-30T10:00:00Z is 2026-12-30 15:30 IST
  const now = new Date("2026-12-30T10:00:00.000Z");
  const templates = [
    { id: "1", description: "Internet", amount: 999, transactionType: "EXPENSE", dueDay: 30 },
    { id: "2", description: "Rent", amount: 20000, transactionType: "EXPENSE", dueDay: 2, lastPaidMonth: "2026-12" },
    { id: "3", description: "Already Paid", amount: 500, transactionType: "EXPENSE", dueDay: 31, lastPaidMonth: "2026-12" },
    { id: "4", description: "Salary", amount: 50000, transactionType: "INCOME", dueDay: 1 },
  ];
  const upcoming = getUpcomingBills(templates, now, 7);
  assert.equal(upcoming.length, 2);
  assert.equal(upcoming[0].description, "Internet");
  assert.equal(upcoming[0].daysUntil, 0);
  assert.equal(upcoming[1].description, "Rent");
  assert.equal(upcoming[1].dateKey, "2027-01-02");
  assert.equal(upcoming[1].daysUntil, 3);

  const series = buildUpcomingBillsDailySeries(templates, now, 7);
  assert.equal(series.length, 7);
  assert.equal(series[0].amount, 999);
  assert.equal(series[3].amount, 20000);
});

test("getOverdueBills returns only unpaid past-due expense templates in current IST month", () => {
  // 2026-12-15T10:00:00Z is 2026-12-15 15:30 IST
  const now = new Date("2026-12-15T10:00:00.000Z");
  const templates = [
    { id: "1", description: "Rent", amount: 20000, transactionType: "EXPENSE", dueDay: 5 },
    { id: "2", description: "WiFi", amount: 999, transactionType: "EXPENSE", dueDay: 12, lastPaidMonth: "2026-11" },
    { id: "3", description: "Paid Bill", amount: 500, transactionType: "EXPENSE", dueDay: 3, lastPaidMonth: "2026-12" },
    { id: "4", description: "Due Today", amount: 1200, transactionType: "EXPENSE", dueDay: 15 },
    { id: "5", description: "Future", amount: 300, transactionType: "EXPENSE", dueDay: 20 },
    { id: "6", description: "Salary", amount: 50000, transactionType: "INCOME", dueDay: 1 },
  ];
  const overdue = getOverdueBills(templates, now);
  assert.equal(overdue.length, 2);
  assert.equal(overdue[0].description, "Rent");
  assert.equal(overdue[0].daysOverdue, 10);
  assert.equal(overdue[1].description, "WiFi");
  assert.equal(overdue[1].daysOverdue, 3);
});

test("notification preference helpers merge defaults and filter types", async () => {
  const { mergeNotificationPreferences, isNotificationTypeEnabled } = await import(
    "../notification-prefs.ts"
  );
  const prefs = mergeNotificationPreferences({ txDeleted: false, billDue: false });
  assert.equal(prefs.txCreated, true);
  assert.equal(prefs.txDeleted, false);
  assert.equal(prefs.billDue, false);
  assert.equal(isNotificationTypeEnabled(prefs, "TX_CREATED"), true);
  assert.equal(isNotificationTypeEnabled(prefs, "TX_DELETED"), false);
  assert.equal(isNotificationTypeEnabled(prefs, "BILL_DUE"), false);
  assert.equal(isNotificationTypeEnabled(prefs, "EVENT_COMPLETED"), true);
});
