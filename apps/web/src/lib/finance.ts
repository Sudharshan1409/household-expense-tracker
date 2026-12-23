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
