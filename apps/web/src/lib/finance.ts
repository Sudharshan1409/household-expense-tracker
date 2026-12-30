export interface SplitComputationInput {
  amount: number;
  isShared: boolean;
  splitType?: "EQUAL" | "PERCENTAGE" | "EXACT" | "NONE";
  splits?: Record<string, number>;
  paidBy?: string;
}

export function normalizeTags(tags?: string[]): string[] {
  if (!tags || tags.length === 0) return [];
  return Array.from(
    new Set(
      tags
        .map((t) => (t.startsWith("#") ? t.substring(1) : t).trim())
        .filter(Boolean)
    )
  );
}

/**
 * Pure split calculation helper shared between server actions and unit tests.
 */
export function computeSplits(
  data: SplitComputationInput,
  fallbackUserId: string
): Record<string, number> {
  const paidBy = data.paidBy || fallbackUserId;
  const amount = Number(data.amount);

  if (!data.isShared) {
    return { [paidBy]: amount };
  }

  const rawSplits = data.splits || {};
  const userIds = Object.keys(rawSplits);

  if (data.splitType === "EQUAL" && userIds.length > 0) {
    const finalSplits: Record<string, number> = {};
    const amountPerPerson = Number((amount / userIds.length).toFixed(2));
    userIds.forEach((id) => {
      finalSplits[id] = amountPerPerson;
    });
    const sum = Number((amountPerPerson * userIds.length).toFixed(2));
    if (sum !== amount) {
      finalSplits[userIds[0]] = Number((finalSplits[userIds[0]] + (amount - sum)).toFixed(2));
    }
    return finalSplits;
  }

  if (data.splitType === "PERCENTAGE" && userIds.length > 0) {
    const finalSplits: Record<string, number> = {};
    userIds.forEach((id) => {
      finalSplits[id] = Number(((amount * Number(rawSplits[id] || 0)) / 100).toFixed(2));
    });
    return finalSplits;
  }

  if (data.splitType === "EXACT" && userIds.length > 0) {
    const finalSplits: Record<string, number> = {};
    userIds.forEach((id) => {
      finalSplits[id] = Number(rawSplits[id] || 0);
    });
    return finalSplits;
  }

  return { [paidBy]: amount };
}

export function computeProjectedMonthSpend(
  currentSpend: number,
  currentDay: number,
  daysInMonth: number
): number {
  if (currentDay <= 0 || daysInMonth <= 0 || currentSpend <= 0) return 0;
  return Number(((currentSpend / currentDay) * daysInMonth).toFixed(2));
}

export interface DebtRateChange {
  date: string;
  rate: number;
}

export interface DebtRecord {
  id: string;
  name: string;
  originalBalance: number;
  interestRate: number;
  minimumPayment: number;
  createdAt: string;
  rateChanges?: DebtRateChange[];
}

export interface DebtPaymentTx {
  date?: string;
  createdAt?: string;
  amount: number;
  linkedDebtId?: string;
}

export interface DebtStatus {
  currentBalance: number;
  totalInterestPaid: number;
  totalPrincipalPaid: number;
  accruedInterest: number;
  progress: number;
}

export function getActiveInterestRate(targetDate: Date, debt: DebtRecord): number {
  if (!debt.rateChanges || debt.rateChanges.length === 0) {
    return Number(debt.interestRate || 0);
  }
  const sorted = [...debt.rateChanges].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );
  let activeRate = Number(sorted[0].rate || 0);
  const targetMs = targetDate.getTime();
  for (const change of sorted) {
    if (new Date(change.date).getTime() <= targetMs) {
      activeRate = Number(change.rate || 0);
    }
  }
  return activeRate;
}

export function computeDebtStatus(
  debt: DebtRecord,
  allTransactions: DebtPaymentTx[],
  now: Date = new Date()
): DebtStatus {
  const originalBalance = Number(debt.originalBalance || 0);
  const linkedTxs = allTransactions
    .filter((t) => t.linkedDebtId === debt.id)
    .sort(
      (a, b) =>
        new Date(a.date || a.createdAt || 0).getTime() -
        new Date(b.date || b.createdAt || 0).getTime()
    );

  let currentBalance = originalBalance;
  let totalInterestPaid = 0;
  let totalPrincipalPaid = 0;
  let lastDate = new Date(debt.createdAt);

  for (const tx of linkedTxs) {
    const txDate = new Date(tx.date || tx.createdAt || debt.createdAt);
    const monthsDiff = Math.max(
      0,
      (txDate.getFullYear() - lastDate.getFullYear()) * 12 +
        (txDate.getMonth() - lastDate.getMonth())
    );

    const activeRate = getActiveInterestRate(txDate, debt);
    const monthlyRate = activeRate / 100 / 12;
    const interestCharge = currentBalance * monthlyRate * monthsDiff;
    currentBalance += interestCharge;

    const payment = Number(tx.amount || 0);
    const interestPortion = Math.min(interestCharge, payment);
    const principalPortion = payment - interestPortion;

    totalInterestPaid += interestPortion;
    totalPrincipalPaid += principalPortion;
    currentBalance -= payment;

    if (txDate.getTime() > lastDate.getTime()) {
      lastDate = txDate;
    }
  }

  let accruedInterest = 0;
  const finalMonthsDiff = Math.max(
    0,
    (now.getFullYear() - lastDate.getFullYear()) * 12 + (now.getMonth() - lastDate.getMonth())
  );
  if (finalMonthsDiff > 0 && currentBalance > 0) {
    const activeRate = getActiveInterestRate(now, debt);
    const monthlyRate = activeRate / 100 / 12;
    const interestCharge = currentBalance * monthlyRate * finalMonthsDiff;
    currentBalance += interestCharge;
    accruedInterest = interestCharge;
  }

  currentBalance = Math.max(0, currentBalance);
  const progress =
    originalBalance > 0
      ? Math.max(0, Math.min(100, ((originalBalance - currentBalance) / originalBalance) * 100))
      : 0;

  return {
    currentBalance,
    totalInterestPaid,
    totalPrincipalPaid,
    accruedInterest,
    progress,
  };
}

export interface RecurringBillLike {
  id?: string;
  description?: string;
  amount?: number;
  transactionType?: string;
  dueDay?: number;
  lastPaidMonth?: string;
}

export interface UpcomingBillEntry {
  templateId?: string;
  description: string;
  amount: number;
  dueDay: number;
  daysUntil: number;
  dateKey: string;
  label: string;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function getUpcomingBills(
  templates: RecurringBillLike[],
  now: Date = new Date(),
  withinDays = 7
): UpcomingBillEntry[] {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const baseYear = ist.getUTCFullYear();
  const baseMonth = ist.getUTCMonth();
  const baseDay = ist.getUTCDate();

  const entries: UpcomingBillEntry[] = [];

  for (let offset = 0; offset < withinDays; offset++) {
    const target = new Date(Date.UTC(baseYear, baseMonth, baseDay + offset));
    const y = target.getUTCFullYear();
    const m = target.getUTCMonth();
    const d = target.getUTCDate();
    const monthKey = `${y}-${String(m + 1).padStart(2, "0")}`;
    const dateKey = `${monthKey}-${String(d).padStart(2, "0")}`;
    const daysInTargetMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const label =
      offset === 0
        ? "Today"
        : offset === 1
          ? "Tomorrow"
          : `${DAY_LABELS[target.getUTCDay()]} ${d}`;

    for (const tpl of templates) {
      if (tpl.transactionType === "INCOME") continue;
      if (!tpl.dueDay || tpl.dueDay < 1 || tpl.dueDay > 31) continue;
      if (tpl.lastPaidMonth === monthKey) continue;
      const effectiveDueDay = Math.min(tpl.dueDay, daysInTargetMonth);
      if (effectiveDueDay !== d) continue;

      entries.push({
        templateId: tpl.id,
        description: tpl.description || "Bill",
        amount: Number(tpl.amount || 0),
        dueDay: tpl.dueDay,
        daysUntil: offset,
        dateKey,
        label,
      });
    }
  }

  return entries;
}

export function buildUpcomingBillsDailySeries(
  templates: RecurringBillLike[],
  now: Date = new Date(),
  withinDays = 7
): Array<{ dateKey: string; label: string; amount: number; count: number; names: string[] }> {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const baseYear = ist.getUTCFullYear();
  const baseMonth = ist.getUTCMonth();
  const baseDay = ist.getUTCDate();

  const upcoming = getUpcomingBills(templates, now, withinDays);
  const byDate = new Map<string, UpcomingBillEntry[]>();
  for (const item of upcoming) {
    const list = byDate.get(item.dateKey) || [];
    list.push(item);
    byDate.set(item.dateKey, list);
  }

  const series: Array<{ dateKey: string; label: string; amount: number; count: number; names: string[] }> = [];
  for (let offset = 0; offset < withinDays; offset++) {
    const target = new Date(Date.UTC(baseYear, baseMonth, baseDay + offset));
    const y = target.getUTCFullYear();
    const m = target.getUTCMonth();
    const d = target.getUTCDate();
    const dateKey = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const label = offset === 0 ? "Today" : offset === 1 ? "Tmrw" : `${DAY_LABELS[target.getUTCDay()]} ${d}`;
    const list = byDate.get(dateKey) || [];
    series.push({
      dateKey,
      label,
      amount: list.reduce((s, x) => s + x.amount, 0),
      count: list.length,
      names: list.map((x) => x.description),
    });
  }
  return series;
}

export interface OverdueBillEntry {
  templateId?: string;
  description: string;
  amount: number;
  dueDay: number;
  effectiveDueDay: number;
  daysOverdue: number;
  monthKey: string;
}

/**
 * Returns unpaid expense templates whose dueDay already passed earlier in the current IST month.
 */
export function getOverdueBills(
  templates: RecurringBillLike[],
  now: Date = new Date()
): OverdueBillEntry[] {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth();
  const todayDay = ist.getUTCDate();
  const monthKey = `${year}-${String(month + 1).padStart(2, "0")}`;
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

  const overdue: OverdueBillEntry[] = [];
  for (const tpl of templates) {
    if (tpl.transactionType === "INCOME") continue;
    if (!tpl.dueDay || tpl.dueDay < 1 || tpl.dueDay > 31) continue;
    if (tpl.lastPaidMonth === monthKey) continue;
    const effectiveDueDay = Math.min(tpl.dueDay, daysInMonth);
    if (effectiveDueDay < todayDay) {
      overdue.push({
        templateId: tpl.id,
        description: tpl.description || "Bill",
        amount: Number(tpl.amount || 0),
        dueDay: tpl.dueDay,
        effectiveDueDay,
        daysOverdue: todayDay - effectiveDueDay,
        monthKey,
      });
    }
  }

  return overdue.sort((a, b) => b.daysOverdue - a.daysOverdue);
}
