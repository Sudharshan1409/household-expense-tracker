"use server";

import { db, TABLE_NAME } from "@/lib/db";
import { verifyToken, verifyHouseholdMember } from "@/lib/auth-server";
import {
  QueryCommand,
  GetCommand,
  PutCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import { getMonthlySummaryOp, getMonthlySummaryUpdateOps } from "@/lib/summary";
import { normalizeTags, computeSplits } from "@/lib/finance";
import { deleteReceiptObjectBestEffort } from "@/lib/s3-cleanup";
import { createHouseholdNotifications, checkAndEmitBudgetAlert } from "@/lib/notifications-server";
import { getISTMonthKey, formatINR } from "@/lib/format";
import crypto from "node:crypto";

export interface TransactionInput {
  amount: number;
  description: string;
  category: string;
  isShared: boolean;
  splitType?: "EQUAL" | "PERCENTAGE" | "EXACT" | "NONE";
  splits?: Record<string, number>;
  date: string;
  transactionType?: "EXPENSE" | "INCOME";
  paidBy?: string;
  receiptUrl?: string;
  tags?: string[];
  linkedDebtId?: string;
  eventId?: string;
}

async function ensureTagsInMetadata(householdId: string, tags: string[]) {
  if (tags.length === 0) return;
  try {
    const metaRes = await db.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: { PK: `HOUSEHOLD#${householdId}`, SK: "METADATA" },
        ConsistentRead: true,
      })
    );
    if (!metaRes.Item) return;
    const currentTags: string[] = metaRes.Item.tags || [];
    const merged = Array.from(new Set([...currentTags, ...tags]));
    if (merged.length !== currentTags.length) {
      await db.send(
        new PutCommand({
          TableName: TABLE_NAME,
          Item: {
            ...metaRes.Item,
            tags: merged,
            updatedAt: new Date().toISOString(),
          },
        })
      );
    }
  } catch (err) {
    console.error("Failed to sync metadata tags:", err);
  }
}

export async function createTransaction(
  idToken: string,
  householdId: string,
  data: TransactionInput
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const transactionId = crypto.randomUUID();
  const now = new Date().toISOString();
  const dateIso = data.date || now;
  const cleanTags = normalizeTags(data.tags);
  const transactionType = data.transactionType || "EXPENSE";
  const isShared = Boolean(data.isShared);
  const paidBy = data.paidBy || user.userId;
  const finalSplits = computeSplits(
    {
      amount: data.amount,
      isShared,
      splitType: data.splitType,
      splits: data.splits,
      paidBy,
    },
    user.userId
  );

  const transactionItem: Record<string, any> = {
    PK: `HOUSEHOLD#${householdId}`,
    SK: `TRANSACTION#${dateIso}#${transactionId}`,
    id: transactionId,
    householdId,
    createdBy: user.userId,
    paidBy,
    amount: Number(data.amount),
    description: data.description.trim(),
    category: transactionType === "INCOME" ? "Income" : data.category,
    isShared,
    splitType: isShared ? data.splitType || "EQUAL" : "NONE",
    splits: finalSplits,
    date: dateIso,
    transactionType,
    tags: cleanTags,
    createdAt: now,
  };
  if (data.receiptUrl) transactionItem.receiptUrl = data.receiptUrl;
  if (data.linkedDebtId) transactionItem.linkedDebtId = data.linkedDebtId;
  if (data.eventId) transactionItem.eventId = data.eventId;

  const transactItems: any[] = [
    {
      Put: {
        TableName: TABLE_NAME,
        Item: transactionItem,
      },
    },
  ];

  for (const tag of cleanTags) {
    transactItems.push({
      Put: {
        TableName: TABLE_NAME,
        Item: {
          ...transactionItem,
          PK: `HOUSEHOLD#${householdId}#TAG#${tag}`,
        },
      },
    });
  }

  if (data.eventId) {
    transactItems.push({
      Put: {
        TableName: TABLE_NAME,
        Item: {
          ...transactionItem,
          PK: `HOUSEHOLD#${householdId}#EVENT#${data.eventId}`,
        },
      },
    });
  }

  const summaryOp = await getMonthlySummaryOp(householdId, transactionItem, "ADD");
  transactItems.push(summaryOp);

  await db.send(new TransactWriteCommand({ TransactItems: transactItems }));
  await ensureTagsInMetadata(householdId, cleanTags);

  // Best-effort notifications to other household members + budget threshold check
  const actorName = user.name || user.email?.split("@")[0] || "Someone";
  const verb = transactionType === "INCOME" ? "added income" : "added";
  await createHouseholdNotifications(householdId, {
    type: "TX_CREATED",
    title: `${actorName} ${verb} ${formatINR(Number(data.amount))}`,
    body: `${transactionItem.description} • ${transactionItem.category}${isShared ? " (shared)" : ""}`,
    route: "/transactions",
    actorUserId: user.userId,
    actorName,
    meta: { transactionId, amount: Number(data.amount), category: transactionItem.category },
  });

  if (transactionType === "EXPENSE") {
    try {
      const monthKey = getISTMonthKey(dateIso);
      const [metaRes, membersRes] = await Promise.all([
        db.send(
          new GetCommand({
            TableName: TABLE_NAME,
            Key: { PK: `HOUSEHOLD#${householdId}`, SK: "METADATA" },
          })
        ),
        db.send(
          new QueryCommand({
            TableName: TABLE_NAME,
            KeyConditionExpression: "PK = :pk AND begins_with(SK, :skPrefix)",
            ExpressionAttributeValues: { ":pk": `HOUSEHOLD#${householdId}`, ":skPrefix": "MEMBER#" },
          })
        ),
      ]);
      const members = membersRes.Items || [];
      const overallBudget = members.reduce(
        (sum: number, m: any) =>
          sum + Number(m.budget || 0) + Number(m.budgetIncreases?.[monthKey] || 0),
        0
      );
      if (metaRes.Item && overallBudget > 0) {
        const fixedSet = new Set<string>(metaRes.Item.fixedCategories || []);
        const [yStr, mStr] = monthKey.split("-");
        const y = parseInt(yStr, 10);
        const m = parseInt(mStr, 10) - 1;
        const startIso = new Date(Date.UTC(y, m, 1, 0, 0, 0) - 5.5 * 60 * 60 * 1000).toISOString();
        const endIso = new Date(Date.UTC(y, m + 1, 1, 0, 0, 0) - 5.5 * 60 * 60 * 1000).toISOString();
        const txRes = await db.send(
          new QueryCommand({
            TableName: TABLE_NAME,
            KeyConditionExpression: "PK = :pk AND SK BETWEEN :start AND :end",
            ExpressionAttributeValues: {
              ":pk": `HOUSEHOLD#${householdId}`,
              ":start": `TRANSACTION#${startIso}`,
              ":end": `TRANSACTION#${endIso}`,
            },
            ProjectionExpression: "amount, category, transactionType",
          })
        );
        const totalVariableSpend = (txRes.Items || []).reduce((sum: number, tx: any) => {
          if (tx.transactionType === "INCOME") return sum;
          if (fixedSet.has(tx.category)) return sum;
          return sum + Number(tx.amount || 0);
        }, 0);
        if (totalVariableSpend > 0) {
          await checkAndEmitBudgetAlert(householdId, monthKey, totalVariableSpend, overallBudget);
        }
      }
    } catch (err) {
      console.error("Post-create budget alert check failed:", err);
    }
  }

  return transactionId;
}

/**
 * Atomically edits an existing transaction:
 * - Updates PK/SK if date changed (Delete old SK, Put new SK)
 * - Syncs all #TAG# partition items (removes old/deleted tags, writes updated tags)
 * - Updates MONTHLY_SUMMARY in IST (1 Put if same month, 2 Puts if month changed)
 * - Ensures any newly added tags exist in household METADATA
 */
export async function updateTransaction(
  idToken: string,
  householdId: string,
  oldSk: string,
  data: TransactionInput
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const existingRes = await db.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: {
        PK: `HOUSEHOLD#${householdId}`,
        SK: oldSk,
      },
      ConsistentRead: true,
    })
  );

  const existing = existingRes.Item;
  if (!existing) {
    throw new Error("Transaction not found");
  }

  const now = new Date().toISOString();
  const transactionId = existing.id;
  const newDateIso = data.date || existing.date || existing.createdAt || now;
  const newSk = `TRANSACTION#${newDateIso}#${transactionId}`;
  const skChanged = newSk !== oldSk;

  const oldTags = normalizeTags(existing.tags);
  const newTags = normalizeTags(data.tags);
  const transactionType = data.transactionType || existing.transactionType || "EXPENSE";
  const isShared = Boolean(data.isShared);
  const paidBy = data.paidBy || existing.paidBy || user.userId;
  const finalSplits = computeSplits(
    {
      amount: data.amount,
      isShared,
      splitType: data.splitType,
      splits: data.splits,
      paidBy,
    },
    paidBy
  );

  const updatedItem: Record<string, any> = {
    ...existing,
    PK: `HOUSEHOLD#${householdId}`,
    SK: newSk,
    id: transactionId,
    householdId,
    paidBy,
    amount: Number(data.amount),
    description: data.description.trim(),
    category: transactionType === "INCOME" ? "Income" : data.category,
    isShared,
    splitType: isShared ? data.splitType || "EQUAL" : "NONE",
    splits: finalSplits,
    date: newDateIso,
    transactionType,
    tags: newTags,
    updatedAt: now,
  };

  if (data.receiptUrl !== undefined) {
    if (data.receiptUrl) updatedItem.receiptUrl = data.receiptUrl;
    else delete updatedItem.receiptUrl;
  }

  const oldEventId: string | undefined = existing.eventId || undefined;
  const newEventId: string | undefined =
    data.eventId !== undefined ? (data.eventId || undefined) : oldEventId;

  if (data.linkedDebtId) {
    updatedItem.linkedDebtId = data.linkedDebtId;
  } else {
    delete updatedItem.linkedDebtId;
  }

  if (newEventId) {
    updatedItem.eventId = newEventId;
  } else {
    delete updatedItem.eventId;
  }

  const transactItems: any[] = [];

  // 1. Main transaction record
  if (skChanged) {
    transactItems.push({
      Delete: {
        TableName: TABLE_NAME,
        Key: { PK: `HOUSEHOLD#${householdId}`, SK: oldSk },
      },
    });
  }
  transactItems.push({
    Put: {
      TableName: TABLE_NAME,
      Item: updatedItem,
    },
  });

  // 2. Tag partition copies
  if (skChanged) {
    // Delete all old tag pointers at oldSk, write all new tag pointers at newSk
    for (const tag of oldTags) {
      transactItems.push({
        Delete: {
          TableName: TABLE_NAME,
          Key: { PK: `HOUSEHOLD#${householdId}#TAG#${tag}`, SK: oldSk },
        },
      });
    }
    for (const tag of newTags) {
      transactItems.push({
        Put: {
          TableName: TABLE_NAME,
          Item: { ...updatedItem, PK: `HOUSEHOLD#${householdId}#TAG#${tag}` },
        },
      });
    }
  } else {
    const newTagSet = new Set(newTags);
    for (const tag of oldTags) {
      if (!newTagSet.has(tag)) {
        transactItems.push({
          Delete: {
            TableName: TABLE_NAME,
            Key: { PK: `HOUSEHOLD#${householdId}#TAG#${tag}`, SK: oldSk },
          },
        });
      }
    }
    for (const tag of newTags) {
      transactItems.push({
        Put: {
          TableName: TABLE_NAME,
          Item: { ...updatedItem, PK: `HOUSEHOLD#${householdId}#TAG#${tag}` },
        },
      });
    }
  }

  // 2b. Event partition copy
  if (oldEventId && (skChanged || oldEventId !== newEventId)) {
    transactItems.push({
      Delete: {
        TableName: TABLE_NAME,
        Key: { PK: `HOUSEHOLD#${householdId}#EVENT#${oldEventId}`, SK: oldSk },
      },
    });
  }
  if (newEventId) {
    transactItems.push({
      Put: {
        TableName: TABLE_NAME,
        Item: { ...updatedItem, PK: `HOUSEHOLD#${householdId}#EVENT#${newEventId}` },
      },
    });
  }

  // 3. Monthly summaries (1 op if same IST month, 2 ops if month changed)
  const summaryOps = await getMonthlySummaryUpdateOps(householdId, existing, updatedItem);
  transactItems.push(...summaryOps);

  await db.send(new TransactWriteCommand({ TransactItems: transactItems }));
  await ensureTagsInMetadata(householdId, newTags);

  const actorName = user.name || user.email?.split("@")[0] || "Someone";
  const oldAmt = Number(existing.amount || 0);
  const newAmt = Number(data.amount);
  const amtNote = oldAmt !== newAmt ? ` (${formatINR(oldAmt)} → ${formatINR(newAmt)})` : ` (${formatINR(newAmt)})`;
  await createHouseholdNotifications(householdId, {
    type: "TX_UPDATED",
    title: `${actorName} edited a transaction`,
    body: `${updatedItem.description}${amtNote}`,
    route: "/transactions",
    actorUserId: user.userId,
    actorName,
    meta: { transactionId, amount: newAmt },
  });

  return updatedItem;
}

export async function getRecentTransactions(
  idToken: string,
  householdId: string,
  limit = 100,
  monthYYYYMM?: string
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  let keyCondition = "PK = :pk AND begins_with(SK, :skPrefix)";
  let expressionValues: any = {
    ":pk": `HOUSEHOLD#${householdId}`,
    ":skPrefix": `TRANSACTION#`,
  };

  if (monthYYYYMM) {
    const [yearStr, monthStr] = monthYYYYMM.split("-");
    const year = parseInt(yearStr, 10);
    const month = parseInt(monthStr, 10) - 1; // 0-indexed

    // IST is UTC+5:30 -> subtract 5h30m from UTC midnight
    const startIso = new Date(Date.UTC(year, month, 1, 0, 0, 0) - 5.5 * 60 * 60 * 1000).toISOString();
    const endIso = new Date(Date.UTC(year, month + 1, 1, 0, 0, 0) - 5.5 * 60 * 60 * 1000).toISOString();

    keyCondition = "PK = :pk AND SK BETWEEN :start AND :end";
    expressionValues = {
      ":pk": `HOUSEHOLD#${householdId}`,
      ":start": `TRANSACTION#${startIso}`,
      ":end": `TRANSACTION#${endIso}`,
    };
  }

  let items: any[] = [];
  let lastEvaluatedKey: any = undefined;

  do {
    const command = new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: keyCondition,
      ExpressionAttributeValues: expressionValues,
      ScanIndexForward: false,
      Limit: limit,
      ExclusiveStartKey: lastEvaluatedKey,
    });

    const response = await db.send(command);
    items = items.concat(response.Items || []);
    lastEvaluatedKey = response.LastEvaluatedKey;
  } while (lastEvaluatedKey && items.length < limit);

  items = items.slice(0, limit);

  items.sort((a, b) => {
    const dateA = new Date(a.date || a.createdAt).getTime();
    const dateB = new Date(b.date || b.createdAt).getTime();
    if (dateA !== dateB) return dateB - dateA;
    return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
  });

  return items;
}

export async function deleteTransaction(idToken: string, householdId: string, sk: string) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const existing = await db.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: {
        PK: `HOUSEHOLD#${householdId}`,
        SK: sk,
      },
      ConsistentRead: true,
    })
  );

  if (!existing.Item) return true;

  const tags = normalizeTags(existing.Item.tags);
  const transactItems: any[] = [
    {
      Delete: {
        TableName: TABLE_NAME,
        Key: {
          PK: `HOUSEHOLD#${householdId}`,
          SK: sk,
        },
      },
    },
  ];

  for (const tag of tags) {
    transactItems.push({
      Delete: {
        TableName: TABLE_NAME,
        Key: {
          PK: `HOUSEHOLD#${householdId}#TAG#${tag}`,
          SK: sk,
        },
      },
    });
  }

  if (existing.Item.eventId) {
    transactItems.push({
      Delete: {
        TableName: TABLE_NAME,
        Key: {
          PK: `HOUSEHOLD#${householdId}#EVENT#${existing.Item.eventId}`,
          SK: sk,
        },
      },
    });
  }

  const summaryOp = await getMonthlySummaryOp(householdId, existing.Item, "REMOVE");
  transactItems.push(summaryOp);

  await db.send(new TransactWriteCommand({ TransactItems: transactItems }));
  if (existing.Item.receiptUrl) {
    await deleteReceiptObjectBestEffort(existing.Item.receiptUrl, householdId);
  }
  const actorName = user.name || user.email?.split("@")[0] || "Someone";
  await createHouseholdNotifications(householdId, {
    type: "TX_DELETED",
    title: `${actorName} deleted a transaction`,
    body: `${existing.Item.description || "Transaction"} (${formatINR(Number(existing.Item.amount || 0))})`,
    route: "/transactions",
    actorUserId: user.userId,
    actorName,
  });
  return true;
}

export async function getTransactionsFromDate(
  idToken: string,
  householdId: string,
  startDateIso: string
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  let items: any[] = [];
  let lastEvaluatedKey: any = undefined;

  do {
    const command = new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND SK >= :start",
      ExpressionAttributeValues: {
        ":pk": `HOUSEHOLD#${householdId}`,
        ":start": `TRANSACTION#${startDateIso}`,
      },
      ScanIndexForward: false,
      ExclusiveStartKey: lastEvaluatedKey,
    });

    const response = await db.send(command);
    items = items.concat(response.Items || []);
    lastEvaluatedKey = response.LastEvaluatedKey;
  } while (lastEvaluatedKey);

  items.sort((a, b) => {
    const dateA = new Date(a.date || a.createdAt).getTime();
    const dateB = new Date(b.date || b.createdAt).getTime();
    if (dateA !== dateB) return dateB - dateA;
    return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
  });

  return items;
}

export async function updateTransactionTags(
  idToken: string,
  householdId: string,
  sk: string,
  tags: string[]
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const existing = await db.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: {
        PK: `HOUSEHOLD#${householdId}`,
        SK: sk,
      },
      ConsistentRead: true,
    })
  );
  if (!existing.Item) throw new Error("Transaction not found");

  const oldTags = normalizeTags(existing.Item.tags);
  const newTags = normalizeTags(tags);
  const newTagSet = new Set(newTags);

  const updatedItem = {
    ...existing.Item,
    tags: newTags,
  };

  const transactItems: any[] = [
    {
      Put: {
        TableName: TABLE_NAME,
        Item: updatedItem,
      },
    },
  ];

  for (const tag of oldTags) {
    if (!newTagSet.has(tag)) {
      transactItems.push({
        Delete: {
          TableName: TABLE_NAME,
          Key: {
            PK: `HOUSEHOLD#${householdId}#TAG#${tag}`,
            SK: sk,
          },
        },
      });
    }
  }

  for (const tag of newTags) {
    transactItems.push({
      Put: {
        TableName: TABLE_NAME,
        Item: {
          ...updatedItem,
          PK: `HOUSEHOLD#${householdId}#TAG#${tag}`,
        },
      },
    });
  }

  if (existing.Item.eventId) {
    transactItems.push({
      Put: {
        TableName: TABLE_NAME,
        Item: {
          ...updatedItem,
          PK: `HOUSEHOLD#${householdId}#EVENT#${existing.Item.eventId}`,
        },
      },
    });
  }

  await db.send(new TransactWriteCommand({ TransactItems: transactItems }));
  await ensureTagsInMetadata(householdId, newTags);

  return true;
}

export async function getTransactionsByTag(
  idToken: string,
  householdId: string,
  tag: string
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  let items: any[] = [];
  let lastEvaluatedKey: any = undefined;

  do {
    const command = new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :skPrefix)",
      ExpressionAttributeValues: {
        ":pk": `HOUSEHOLD#${householdId}#TAG#${tag}`,
        ":skPrefix": `TRANSACTION#`,
      },
      ScanIndexForward: false,
      ExclusiveStartKey: lastEvaluatedKey,
    });

    const response = await db.send(command);
    items = items.concat(response.Items || []);
    lastEvaluatedKey = response.LastEvaluatedKey;
  } while (lastEvaluatedKey);

  return items;
}

export async function removeTagFromHouseholdTransactions(
  idToken: string,
  householdId: string,
  tagToRemove: string
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const txToUpdate = await getTransactionsByTag(idToken, householdId, tagToRemove);

  for (const tx of txToUpdate) {
    const newTags = (tx.tags || []).filter((t: string) => t !== tagToRemove);
    await updateTransactionTags(idToken, householdId, tx.SK, newTags);
  }

  return true;
}

export async function getMonthlySummaries(idToken: string, householdId: string) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const summariesResponse = await db.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :skPrefix)",
      ExpressionAttributeValues: {
        ":pk": `HOUSEHOLD#${householdId}`,
        ":skPrefix": `MONTHLY_SUMMARY#`,
      },
    })
  );

  return summariesResponse.Items || [];
}

/**
 * Updates linkedDebtId on BOTH the main transaction item and all #TAG# copies.
 */
export async function updateTransactionDebtLink(
  idToken: string,
  householdId: string,
  sk: string,
  linkedDebtId?: string
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const existing = await db.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { PK: `HOUSEHOLD#${householdId}`, SK: sk },
      ConsistentRead: true,
    })
  );
  if (!existing.Item) throw new Error("Transaction not found");

  const updatedItem = { ...existing.Item };
  if (linkedDebtId) {
    updatedItem.linkedDebtId = linkedDebtId;
  } else {
    delete updatedItem.linkedDebtId;
  }

  const tags = normalizeTags(existing.Item.tags);
  const transactItems: any[] = [
    { Put: { TableName: TABLE_NAME, Item: updatedItem } },
  ];

  for (const tag of tags) {
    transactItems.push({
      Put: {
        TableName: TABLE_NAME,
        Item: { ...updatedItem, PK: `HOUSEHOLD#${householdId}#TAG#${tag}` },
      },
    });
  }

  if (existing.Item.eventId) {
    transactItems.push({
      Put: {
        TableName: TABLE_NAME,
        Item: { ...updatedItem, PK: `HOUSEHOLD#${householdId}#EVENT#${existing.Item.eventId}` },
      },
    });
  }

  await db.send(new TransactWriteCommand({ TransactItems: transactItems }));
  return true;
}

/**
 * Updates eventId atomically across main transaction item, all #TAG# copies,
 * and old/new #EVENT# index partitions.
 */
export async function updateTransactionEventLink(
  idToken: string,
  householdId: string,
  sk: string,
  eventId?: string
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const existing = await db.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { PK: `HOUSEHOLD#${householdId}`, SK: sk },
      ConsistentRead: true,
    })
  );
  if (!existing.Item) throw new Error("Transaction not found");

  const oldEventId: string | undefined = existing.Item.eventId || undefined;
  const newEventId: string | undefined = eventId || undefined;

  const updatedItem = { ...existing.Item };
  if (newEventId) {
    updatedItem.eventId = newEventId;
  } else {
    delete updatedItem.eventId;
  }

  const tags = normalizeTags(existing.Item.tags);
  const transactItems: any[] = [
    { Put: { TableName: TABLE_NAME, Item: updatedItem } },
  ];

  for (const tag of tags) {
    transactItems.push({
      Put: {
        TableName: TABLE_NAME,
        Item: { ...updatedItem, PK: `HOUSEHOLD#${householdId}#TAG#${tag}` },
      },
    });
  }

  if (oldEventId && oldEventId !== newEventId) {
    transactItems.push({
      Delete: {
        TableName: TABLE_NAME,
        Key: { PK: `HOUSEHOLD#${householdId}#EVENT#${oldEventId}`, SK: sk },
      },
    });
  }

  if (newEventId) {
    transactItems.push({
      Put: {
        TableName: TABLE_NAME,
        Item: { ...updatedItem, PK: `HOUSEHOLD#${householdId}#EVENT#${newEventId}` },
      },
    });
  }

  await db.send(new TransactWriteCommand({ TransactItems: transactItems }));
  return true;
}
