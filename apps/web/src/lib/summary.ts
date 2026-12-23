import { db, TABLE_NAME } from "./db";
import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { getISTMonthKey } from "./format";

export interface MonthlySummaryItem {
  PK: string;
  SK: string;
  type: "MONTHLY_SUMMARY";
  month: string;
  users: Record<string, { income: number; spend: number }>;
}

function applyTransactionToSummary(
  summary: MonthlySummaryItem,
  transaction: any,
  multiplier: 1 | -1
) {
  const isIncome = transaction.transactionType === "INCOME";
  const splits = transaction.splits || {};
  const splitKeys = Object.keys(splits);

  if (splitKeys.length > 0) {
    for (const [uid, rawAmt] of Object.entries(splits)) {
      const amt = Number(rawAmt || 0);
      if (!summary.users[uid]) summary.users[uid] = { income: 0, spend: 0 };
      if (isIncome) {
        summary.users[uid].income = Number((summary.users[uid].income + amt * multiplier).toFixed(2));
      } else {
        summary.users[uid].spend = Number((summary.users[uid].spend + amt * multiplier).toFixed(2));
      }
    }
  } else {
    const uid = transaction.paidBy || transaction.createdBy;
    if (!uid) return;
    const amt = Number(transaction.amount || 0);
    if (!summary.users[uid]) summary.users[uid] = { income: 0, spend: 0 };
    if (isIncome) {
      summary.users[uid].income = Number((summary.users[uid].income + amt * multiplier).toFixed(2));
    } else {
      summary.users[uid].spend = Number((summary.users[uid].spend + amt * multiplier).toFixed(2));
    }
  }

  // Clamp tiny floating point residuals to 0
  for (const uid of Object.keys(summary.users)) {
    if (summary.users[uid].income < 0.01) summary.users[uid].income = 0;
    if (summary.users[uid].spend < 0.01) summary.users[uid].spend = 0;
  }
}

async function loadSummary(householdId: string, monthKey: string): Promise<MonthlySummaryItem> {
  const existing = await db.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: {
        PK: `HOUSEHOLD#${householdId}`,
        SK: `MONTHLY_SUMMARY#${monthKey}`,
      },
      ConsistentRead: true,
    })
  );

  if (existing.Item) {
    return {
      ...(existing.Item as MonthlySummaryItem),
      users: JSON.parse(JSON.stringify(existing.Item.users || {})),
    };
  }

  return {
    PK: `HOUSEHOLD#${householdId}`,
    SK: `MONTHLY_SUMMARY#${monthKey}`,
    type: "MONTHLY_SUMMARY",
    month: monthKey,
    users: {},
  };
}

export async function getMonthlySummaryOp(
  householdId: string,
  transaction: any,
  operation: "ADD" | "REMOVE"
) {
  const monthKey = getISTMonthKey(transaction.date || transaction.createdAt);
  const summary = await loadSummary(householdId, monthKey);
  applyTransactionToSummary(summary, transaction, operation === "ADD" ? 1 : -1);

  return {
    Put: {
      TableName: TABLE_NAME,
      Item: summary,
    },
  };
}

/**
 * Generates 1 or 2 Put operations for updating a transaction atomically inside
 * TransactWriteCommand (1 op if same IST month, 2 ops if month changed).
 */
export async function getMonthlySummaryUpdateOps(
  householdId: string,
  oldTransaction: any,
  newTransaction: any
) {
  const oldMonthKey = getISTMonthKey(oldTransaction.date || oldTransaction.createdAt);
  const newMonthKey = getISTMonthKey(newTransaction.date || newTransaction.createdAt);

  if (oldMonthKey === newMonthKey) {
    const summary = await loadSummary(householdId, oldMonthKey);
    applyTransactionToSummary(summary, oldTransaction, -1);
    applyTransactionToSummary(summary, newTransaction, 1);
    return [
      {
        Put: {
          TableName: TABLE_NAME,
          Item: summary,
        },
      },
    ];
  }

  const [oldSummary, newSummary] = await Promise.all([
    loadSummary(householdId, oldMonthKey),
    loadSummary(householdId, newMonthKey),
  ]);

  applyTransactionToSummary(oldSummary, oldTransaction, -1);
  applyTransactionToSummary(newSummary, newTransaction, 1);

  return [
    { Put: { TableName: TABLE_NAME, Item: oldSummary } },
    { Put: { TableName: TABLE_NAME, Item: newSummary } },
  ];
}
