"use server";

import { db, TABLE_NAME } from "@/lib/db";
import { verifyToken, verifyHouseholdMember } from "@/lib/auth-server";
import {
  QueryCommand,
  GetCommand,
  PutCommand,
  UpdateCommand,
  DeleteCommand,
  BatchWriteCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import type { HouseholdEvent, EventStatus } from "@/lib/events";
import { normalizeTags } from "@/lib/finance";
import { createHouseholdNotifications } from "@/lib/notifications-server";
import crypto from "node:crypto";

export interface EventInput {
  name: string;
  emoji?: string;
  color?: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  budget?: number;
  status?: EventStatus;
  excludeFromMonthlyBudget?: boolean;
}

export async function getEvents(idToken: string, householdId: string): Promise<HouseholdEvent[]> {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const response = await db.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :skPrefix)",
      ExpressionAttributeValues: {
        ":pk": `HOUSEHOLD#${householdId}`,
        ":skPrefix": "EVENT#",
      },
    })
  );

  const items = (response.Items || []) as HouseholdEvent[];
  items.sort((a, b) => {
    if (a.status !== b.status) return a.status === "ACTIVE" ? -1 : 1;
    const dateA = a.startDate || a.createdAt || "";
    const dateB = b.startDate || b.createdAt || "";
    return dateB.localeCompare(dateA);
  });
  return items;
}

export async function createEvent(
  idToken: string,
  householdId: string,
  data: EventInput
): Promise<HouseholdEvent> {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const name = data.name.trim();
  if (!name) throw new Error("Event name is required");
  if (data.startDate && data.endDate && data.endDate < data.startDate) {
    throw new Error("End date cannot be before start date");
  }

  const eventId = crypto.randomUUID();
  const now = new Date().toISOString();

  const item: Record<string, any> = {
    PK: `HOUSEHOLD#${householdId}`,
    SK: `EVENT#${eventId}`,
    id: eventId,
    householdId,
    name,
    emoji: data.emoji || "🎉",
    color: data.color || "#3b82f6",
    status: data.status || "ACTIVE",
    excludeFromMonthlyBudget: Boolean(data.excludeFromMonthlyBudget),
    createdBy: user.userId,
    createdAt: now,
    updatedAt: now,
  };
  if (data.description?.trim()) item.description = data.description.trim();
  if (data.startDate) item.startDate = data.startDate;
  if (data.endDate) item.endDate = data.endDate;
  if (typeof data.budget === "number" && data.budget > 0) item.budget = data.budget;

  await db.send(new PutCommand({ TableName: TABLE_NAME, Item: item }));
  const actorName = user.name || user.email?.split("@")[0] || "Someone";
  await createHouseholdNotifications(householdId, {
    type: "EVENT_CREATED",
    title: `${actorName} created event "${name}"`,
    body: item.budget ? `Budget: ₹${Math.round(item.budget).toLocaleString("en-IN")}` : "Tap to view or add expenses.",
    route: "/tags",
    actorUserId: user.userId,
    actorName,
  });
  return item as HouseholdEvent;
}

export async function updateEvent(
  idToken: string,
  householdId: string,
  eventId: string,
  data: Partial<EventInput>
): Promise<HouseholdEvent> {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const existingRes = await db.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { PK: `HOUSEHOLD#${householdId}`, SK: `EVENT#${eventId}` },
      ConsistentRead: true,
    })
  );
  if (!existingRes.Item) throw new Error("Event not found");

  const existing = existingRes.Item;
  const startDate = data.startDate !== undefined ? data.startDate : existing.startDate;
  const endDate = data.endDate !== undefined ? data.endDate : existing.endDate;
  if (startDate && endDate && endDate < startDate) {
    throw new Error("End date cannot be before start date");
  }

  const updated: Record<string, any> = {
    ...existing,
    name: data.name !== undefined ? data.name.trim() : existing.name,
    emoji: data.emoji !== undefined ? data.emoji : existing.emoji,
    color: data.color !== undefined ? data.color : existing.color,
    status: data.status !== undefined ? data.status : existing.status,
    excludeFromMonthlyBudget:
      data.excludeFromMonthlyBudget !== undefined
        ? Boolean(data.excludeFromMonthlyBudget)
        : Boolean(existing.excludeFromMonthlyBudget),
    updatedAt: new Date().toISOString(),
  };

  if (!updated.name) throw new Error("Event name is required");

  if (data.description !== undefined) {
    if (data.description.trim()) updated.description = data.description.trim();
    else delete updated.description;
  }
  if (data.startDate !== undefined) {
    if (data.startDate) updated.startDate = data.startDate;
    else delete updated.startDate;
  }
  if (data.endDate !== undefined) {
    if (data.endDate) updated.endDate = data.endDate;
    else delete updated.endDate;
  }
  if (data.budget !== undefined) {
    if (typeof data.budget === "number" && data.budget > 0) updated.budget = data.budget;
    else delete updated.budget;
  }

  await db.send(new PutCommand({ TableName: TABLE_NAME, Item: updated }));
  if (data.status === "COMPLETED" && existing.status !== "COMPLETED") {
    const actorName = user.name || user.email?.split("@")[0] || "Someone";
    await createHouseholdNotifications(householdId, {
      type: "EVENT_COMPLETED",
      title: `Event completed: ${updated.name}`,
      body: `${actorName} marked "${updated.name}" as completed.`,
      route: "/tags",
      actorUserId: user.userId,
      actorName,
    });
  }
  return updated as HouseholdEvent;
}

export async function getTransactionsByEvent(
  idToken: string,
  householdId: string,
  eventId: string
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  let items: any[] = [];
  let lastEvaluatedKey: any = undefined;

  do {
    const response = await db.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :skPrefix)",
        ExpressionAttributeValues: {
          ":pk": `HOUSEHOLD#${householdId}#EVENT#${eventId}`,
          ":skPrefix": "TRANSACTION#",
        },
        ScanIndexForward: false,
        ExclusiveStartKey: lastEvaluatedKey,
      })
    );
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

async function batchDeleteEventKeys(keys: Array<{ PK: string; SK: string }>) {
  const CHUNK_SIZE = 25;
  for (let i = 0; i < keys.length; i += CHUNK_SIZE) {
    await db.send(
      new BatchWriteCommand({
        RequestItems: {
          [TABLE_NAME]: keys.slice(i, i + CHUNK_SIZE).map((Key) => ({ DeleteRequest: { Key } })),
        },
      })
    );
  }
}

/**
 * Deletes an event and cleanly unlinks all its transactions (never deletes the transactions themselves).
 */
export async function deleteEvent(idToken: string, householdId: string, eventId: string) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const eventTxs = await getTransactionsByEvent(idToken, householdId, eventId);
  const indexKeysToDelete: Array<{ PK: string; SK: string }> = [];

  for (const tx of eventTxs) {
    indexKeysToDelete.push({ PK: `HOUSEHOLD#${householdId}#EVENT#${eventId}`, SK: tx.SK });

    const mainRes = await db.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: { PK: `HOUSEHOLD#${householdId}`, SK: tx.SK },
        ConsistentRead: true,
      })
    );
    if (!mainRes.Item || mainRes.Item.eventId !== eventId) continue;

    const updatedMain = { ...mainRes.Item };
    delete updatedMain.eventId;

    const tags = normalizeTags(updatedMain.tags);
    const transactItems: any[] = [{ Put: { TableName: TABLE_NAME, Item: updatedMain } }];
    for (const tag of tags) {
      transactItems.push({
        Put: {
          TableName: TABLE_NAME,
          Item: { ...updatedMain, PK: `HOUSEHOLD#${householdId}#TAG#${tag}` },
        },
      });
    }
    await db.send(new TransactWriteCommand({ TransactItems: transactItems }));
  }

  if (indexKeysToDelete.length > 0) {
    await batchDeleteEventKeys(indexKeysToDelete);
  }

  await db.send(
    new DeleteCommand({
      TableName: TABLE_NAME,
      Key: { PK: `HOUSEHOLD#${householdId}`, SK: `EVENT#${eventId}` },
    })
  );

  return true;
}

export interface EventSpendSummary {
  totalExpense: number;
  totalIncome: number;
  byMemberExpense: Record<string, number>;
  byMemberIncome: Record<string, number>;
  count: number;
}

/**
 * Fetches lightweight spend/income aggregates for all events in parallel
 * so event list cards can display totals and budget bars without N+1 client requests.
 */
export async function getEventSpendSummaries(
  idToken: string,
  householdId: string
): Promise<Record<string, EventSpendSummary>> {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const eventRes = await db.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :skPrefix)",
      ExpressionAttributeValues: {
        ":pk": `HOUSEHOLD#${householdId}`,
        ":skPrefix": "EVENT#",
      },
      ProjectionExpression: "id",
    })
  );

  const eventIds: string[] = (eventRes.Items || [])
    .map((item: any) => item.id)
    .filter((id: any): id is string => typeof id === "string" && id.length > 0);

  const summaries: Record<string, EventSpendSummary> = {};

  await Promise.all(
    eventIds.map(async (eventId) => {
      const summary: EventSpendSummary = {
        totalExpense: 0,
        totalIncome: 0,
        byMemberExpense: {},
        byMemberIncome: {},
        count: 0,
      };
      let lastKey: any = undefined;
      do {
        const res = await db.send(
          new QueryCommand({
            TableName: TABLE_NAME,
            KeyConditionExpression: "PK = :pk AND begins_with(SK, :skPrefix)",
            ExpressionAttributeValues: {
              ":pk": `HOUSEHOLD#${householdId}#EVENT#${eventId}`,
              ":skPrefix": "TRANSACTION#",
            },
            ProjectionExpression: "amount, transactionType, isShared, splits, paidBy",
            ExclusiveStartKey: lastKey,
          })
        );
        for (const tx of res.Items || []) {
          const amount = Number(tx.amount || 0);
          summary.count += 1;
          if (tx.transactionType === "INCOME") {
            summary.totalIncome += amount;
            if (tx.isShared && tx.splits) {
              for (const [uid, val] of Object.entries(tx.splits)) {
                summary.byMemberIncome[uid] = (summary.byMemberIncome[uid] || 0) + Number(val ?? 0);
              }
            } else if (tx.paidBy) {
              summary.byMemberIncome[tx.paidBy] = (summary.byMemberIncome[tx.paidBy] || 0) + amount;
            }
          } else {
            summary.totalExpense += amount;
            if (tx.isShared && tx.splits) {
              for (const [uid, val] of Object.entries(tx.splits)) {
                summary.byMemberExpense[uid] = (summary.byMemberExpense[uid] || 0) + Number(val ?? 0);
              }
            } else if (tx.paidBy) {
              summary.byMemberExpense[tx.paidBy] = (summary.byMemberExpense[tx.paidBy] || 0) + amount;
            }
          }
        }
        lastKey = res.LastEvaluatedKey;
      } while (lastKey);

      summaries[eventId] = summary;
    })
  );

  return summaries;
}
