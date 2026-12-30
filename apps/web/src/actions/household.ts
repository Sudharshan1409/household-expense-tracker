"use server";

import { db, TABLE_NAME } from "@/lib/db";
import { verifyToken, verifyHouseholdMember, verifyHouseholdRole } from "@/lib/auth-server";
import {
  QueryCommand,
  PutCommand,
  DeleteCommand,
  GetCommand,
  UpdateCommand,
  BatchWriteCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import { deleteReceiptObjectsBestEffort } from "@/lib/s3-cleanup";
import { createHouseholdNotifications } from "@/lib/notifications-server";
import crypto from "node:crypto";

/**
 * Check if the user belongs to any household.
 */
export async function getUserHouseholds(idToken: string) {
  try {
    const user = await verifyToken(idToken);

    const command = new QueryCommand({
      TableName: TABLE_NAME,
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :pk",
      ExpressionAttributeValues: {
        ":pk": `USER#${user.userId}`,
      },
    });

    const response = await db.send(command);
    return response.Items || [];
  } catch (err: any) {
    console.error("getUserHouseholds error:", err);
    if (err.message?.startsWith("Unauthorized")) {
      return { error: "Unauthorized", details: err.message } as any;
    }
    return { error: "Database error", details: err.message } as any;
  }
}

/**
 * Lightweight invite preview for authenticated non-members.
 * Returns only the household name — never leaks budgets, members, tags, or debts.
 */
export async function getHouseholdInviteInfo(idToken: string, householdId: string) {
  await verifyToken(idToken);

  const res = await db.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: {
        PK: `HOUSEHOLD#${householdId}`,
        SK: "METADATA",
      },
      ProjectionExpression: "id, #n",
      ExpressionAttributeNames: { "#n": "name" },
    })
  );

  if (!res.Item) return null;
  return { id: res.Item.id, name: res.Item.name };
}

/**
 * Fetch Household metadata by ID (Members only).
 */
export async function getHousehold(idToken: string, householdId: string) {
  try {
    const user = await verifyToken(idToken);
    await verifyHouseholdMember(user.userId, householdId);

    const response = await db.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: "PK = :pk AND SK = :sk",
        ExpressionAttributeValues: {
          ":pk": `HOUSEHOLD#${householdId}`,
          ":sk": `METADATA`,
        },
        ConsistentRead: true,
      })
    );

    const metadata = response.Items?.[0] || null;
    if (!metadata) return null;

    const membersResponse = await db.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :skPrefix)",
        ExpressionAttributeValues: {
          ":pk": `HOUSEHOLD#${householdId}`,
          ":skPrefix": `MEMBER#`,
        },
      })
    );
    const members = membersResponse.Items || [];

    const totalBudget = members.reduce((sum, member) => sum + (member.budget || 0), 0);

    const overallIncreases: Record<string, number> = {};
    const allIncreaseMonths = new Set<string>();
    members.forEach((m) => {
      if (m.budgetIncreases) {
        Object.keys(m.budgetIncreases).forEach((month) => allIncreaseMonths.add(month));
      }
    });

    allIncreaseMonths.forEach((month) => {
      let sum = 0;
      members.forEach((m) => {
        sum += m.budgetIncreases?.[month] ?? 0;
      });
      overallIncreases[month] = sum;
    });

    metadata.monthlyBudget = totalBudget;
    metadata.overallBudgetIncreases = overallIncreases;

    return metadata;
  } catch (err) {
    return { error: "Unauthorized" } as any;
  }
}

/**
 * Create a new household and assign the user as the OWNER.
 */
export async function createHousehold(idToken: string, name: string, budget: number) {
  const user = await verifyToken(idToken);
  const householdId = crypto.randomUUID();
  const inviteCode = crypto.randomBytes(4).toString("hex").toUpperCase();
  const now = new Date().toISOString();

  await db.send(
    new TransactWriteCommand({
      TransactItems: [
        {
          Put: {
            TableName: TABLE_NAME,
            Item: {
              PK: `HOUSEHOLD#${householdId}`,
              SK: `METADATA`,
              id: householdId,
              name,
              inviteCode,
              currency: "INR",
              createdAt: now,
              updatedAt: now,
            },
          },
        },
        {
          Put: {
            TableName: TABLE_NAME,
            Item: {
              PK: `HOUSEHOLD#${householdId}`,
              SK: `MEMBER#${user.userId}`,
              GSI1PK: `USER#${user.userId}`,
              GSI1SK: `HOUSEHOLD#${householdId}`,
              userId: user.userId,
              userName: user.name || user.email,
              householdId,
              role: "OWNER",
              budget,
              joinedAt: now,
            },
          },
        },
      ],
    })
  );

  return householdId;
}

/**
 * Leave a household (remove membership).
 */
export async function leaveHousehold(idToken: string, householdId: string) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  await db.send(
    new DeleteCommand({
      TableName: TABLE_NAME,
      Key: {
        PK: `HOUSEHOLD#${householdId}`,
        SK: `MEMBER#${user.userId}`,
      },
    })
  );

  return true;
}

async function batchDeleteKeys(keys: Array<{ PK: string; SK: string }>) {
  const CHUNK_SIZE = 25;
  for (let i = 0; i < keys.length; i += CHUNK_SIZE) {
    const batch = keys.slice(i, i + CHUNK_SIZE).map((Key) => ({
      DeleteRequest: { Key },
    }));
    await db.send(
      new BatchWriteCommand({
        RequestItems: {
          [TABLE_NAME]: batch,
        },
      })
    );
  }
}

async function queryAllPartitionKeys(pk: string): Promise<Array<{ PK: string; SK: string; receiptUrl?: string }>> {
  const keys: Array<{ PK: string; SK: string; receiptUrl?: string }> = [];
  let lastKey: any = undefined;
  do {
    const res = await db.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: "PK = :pk",
        ExpressionAttributeValues: { ":pk": pk },
        ProjectionExpression: "PK, SK, receiptUrl",
        ExclusiveStartKey: lastKey,
      })
    );
    for (const item of res.Items || []) {
      keys.push({ PK: item.PK, SK: item.SK, receiptUrl: item.receiptUrl });
    }
    lastKey = res.LastEvaluatedKey;
  } while (lastKey);
  return keys;
}

/**
 * Delete a household completely including all tag/event-partition items and S3 receipts (Owner only).
 */
export async function deleteHousehold(idToken: string, householdId: string) {
  const user = await verifyToken(idToken);
  await verifyHouseholdRole(user.userId, householdId, ["OWNER"]);

  // Grab metadata tags first so we can clean up #TAG# partitions too
  const metaRes = await db.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { PK: `HOUSEHOLD#${householdId}`, SK: "METADATA" },
    })
  );
  const tags: string[] = metaRes.Item?.tags || [];

  const mainKeys = await queryAllPartitionKeys(`HOUSEHOLD#${householdId}`);
  const receiptUrls = mainKeys
    .map((k) => k.receiptUrl)
    .filter((u): u is string => Boolean(u));
  const eventIds = mainKeys
    .filter((k) => k.SK.startsWith("EVENT#"))
    .map((k) => k.SK.slice("EVENT#".length));

  const tagKeyLists = await Promise.all(
    tags.map((tag) => queryAllPartitionKeys(`HOUSEHOLD#${householdId}#TAG#${tag}`))
  );
  const eventKeyLists = await Promise.all(
    eventIds.map((eventId) => queryAllPartitionKeys(`HOUSEHOLD#${householdId}#EVENT#${eventId}`))
  );

  const allKeys = [...mainKeys, ...tagKeyLists.flat(), ...eventKeyLists.flat()].map(
    ({ PK, SK }) => ({ PK, SK })
  );
  if (allKeys.length > 0) {
    await batchDeleteKeys(allKeys);
  }
  if (receiptUrls.length > 0) {
    await deleteReceiptObjectsBestEffort(receiptUrls, householdId);
  }

  return true;
}

/**
 * Join a household via invite link.
 */
export async function joinHousehold(idToken: string, householdId: string, budget: number) {
  const user = await verifyToken(idToken);
  const now = new Date().toISOString();

  const householdMeta = await db.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { PK: `HOUSEHOLD#${householdId}`, SK: "METADATA" },
    })
  );

  if (!householdMeta.Item) {
    throw new Error("Invalid invite link: Household does not exist");
  }

  const existingMember = await db.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: {
        PK: `HOUSEHOLD#${householdId}`,
        SK: `MEMBER#${user.userId}`,
      },
    })
  );

  if (existingMember.Item) {
    throw new Error("You are already a member of this household.");
  }

  await db.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: {
        PK: `HOUSEHOLD#${householdId}`,
        SK: `MEMBER#${user.userId}`,
        GSI1PK: `USER#${user.userId}`,
        GSI1SK: `HOUSEHOLD#${householdId}`,
        userId: user.userId,
        userName: user.name || user.email,
        householdId,
        role: "MEMBER",
        budget,
        joinedAt: now,
      },
    })
  );

  const actorName = user.name || user.email?.split("@")[0] || "A new member";
  await createHouseholdNotifications(householdId, {
    type: "MEMBER_JOINED",
    title: `${actorName} joined ${householdMeta.Item.name || "the household"}`,
    body: "You can now share expenses, events, and budgets together.",
    route: "/households",
    actorUserId: user.userId,
    actorName,
  });

  return true;
}

/**
 * Fetch all members of a household (Members only).
 */
export async function getHouseholdMembers(idToken: string, householdId: string) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const response = await db.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :skPrefix)",
      ExpressionAttributeValues: {
        ":pk": `HOUSEHOLD#${householdId}`,
        ":skPrefix": `MEMBER#`,
      },
    })
  );

  return response.Items || [];
}

/**
 * Update household name (Owner or Admin only).
 */
export async function updateHouseholdSettings(
  idToken: string,
  householdId: string,
  settings: { name: string }
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdRole(user.userId, householdId, ["OWNER", "ADMIN"]);

  await db.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: {
        PK: `HOUSEHOLD#${householdId}`,
        SK: `METADATA`,
      },
      UpdateExpression: "SET #n = :name, updatedAt = :updatedAt",
      ExpressionAttributeNames: { "#n": "name" },
      ExpressionAttributeValues: {
        ":name": settings.name,
        ":updatedAt": new Date().toISOString(),
      },
    })
  );

  return true;
}

/**
 * Update household categories and fixedCategories atomically (Owner or Admin).
 */
export async function updateHouseholdCategoryConfig(
  idToken: string,
  householdId: string,
  config: { categories: string[]; fixedCategories: string[] }
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdRole(user.userId, householdId, ["OWNER", "ADMIN"]);

  await db.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: {
        PK: `HOUSEHOLD#${householdId}`,
        SK: `METADATA`,
      },
      UpdateExpression:
        "SET categories = :categories, fixedCategories = :fixedCategories, updatedAt = :updatedAt",
      ExpressionAttributeValues: {
        ":categories": config.categories,
        ":fixedCategories": config.fixedCategories,
        ":updatedAt": new Date().toISOString(),
      },
    })
  );

  return true;
}

export async function updateHouseholdCategories(
  idToken: string,
  householdId: string,
  categories: string[]
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdRole(user.userId, householdId, ["OWNER", "ADMIN"]);

  await db.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { PK: `HOUSEHOLD#${householdId}`, SK: "METADATA" },
      UpdateExpression: "SET categories = :categories, updatedAt = :updatedAt",
      ExpressionAttributeValues: {
        ":categories": categories,
        ":updatedAt": new Date().toISOString(),
      },
    })
  );

  return true;
}

export async function updateHouseholdFixedCategories(
  idToken: string,
  householdId: string,
  fixedCategories: string[]
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdRole(user.userId, householdId, ["OWNER", "ADMIN"]);

  await db.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { PK: `HOUSEHOLD#${householdId}`, SK: "METADATA" },
      UpdateExpression: "SET fixedCategories = :fixedCategories, updatedAt = :updatedAt",
      ExpressionAttributeValues: {
        ":fixedCategories": fixedCategories,
        ":updatedAt": new Date().toISOString(),
      },
    })
  );

  return true;
}

/**
 * Remove a member from a household (Owner only).
 */
export async function removeMember(idToken: string, householdId: string, targetUserId: string) {
  const user = await verifyToken(idToken);
  await verifyHouseholdRole(user.userId, householdId, ["OWNER"]);

  await db.send(
    new DeleteCommand({
      TableName: TABLE_NAME,
      Key: {
        PK: `HOUSEHOLD#${householdId}`,
        SK: `MEMBER#${targetUserId}`,
      },
    })
  );

  return true;
}

/**
 * Change a member's role without overwriting profile/budget fields (Owner only).
 */
export async function changeMemberRole(
  idToken: string,
  householdId: string,
  targetUserId: string,
  newRole: "OWNER" | "ADMIN" | "MEMBER"
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdRole(user.userId, householdId, ["OWNER"]);

  await db.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: {
        PK: `HOUSEHOLD#${householdId}`,
        SK: `MEMBER#${targetUserId}`,
      },
      UpdateExpression: "SET #r = :role",
      ExpressionAttributeNames: { "#r": "role" },
      ExpressionAttributeValues: { ":role": newRole },
      ConditionExpression: "attribute_exists(PK)",
    })
  );

  return true;
}

/**
 * Update personal budget for the user in a household.
 */
export async function updateMemberBudget(idToken: string, householdId: string, budget: number) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  await db.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: {
        PK: `HOUSEHOLD#${householdId}`,
        SK: `MEMBER#${user.userId}`,
      },
      UpdateExpression: "SET budget = :budget",
      ExpressionAttributeValues: { ":budget": budget },
    })
  );

  return true;
}

/**
 * Set a temporary budget increase for a specific month.
 */
export async function updateMemberBudgetIncrease(
  idToken: string,
  householdId: string,
  increase: number,
  month: string
) {
  const user = await verifyToken(idToken);
  const memberData = await verifyHouseholdMember(user.userId, householdId);

  memberData.budgetIncreases = memberData.budgetIncreases || {};
  memberData.budgetIncreases[month] = increase;

  await db.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: memberData,
    })
  );

  return true;
}

/**
 * Clear a temporary budget increase for a specific month.
 */
export async function clearMemberBudgetIncrease(
  idToken: string,
  householdId: string,
  month: string
) {
  const user = await verifyToken(idToken);
  const memberData = await verifyHouseholdMember(user.userId, householdId);

  if (memberData.budgetIncreases && memberData.budgetIncreases[month] !== undefined) {
    delete memberData.budgetIncreases[month];
    await db.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: memberData,
      })
    );
  }

  return true;
}

/**
 * Update the user's display name within a household.
 */
export async function updateMemberName(idToken: string, householdId: string, userName: string) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  await db.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: {
        PK: `HOUSEHOLD#${householdId}`,
        SK: `MEMBER#${user.userId}`,
      },
      UpdateExpression: "SET userName = :userName",
      ExpressionAttributeValues: { ":userName": userName },
    })
  );

  return true;
}

/**
 * Update individual category-level budgets for a specific member.
 */
export async function updateCategoryBudgets(
  idToken: string,
  householdId: string,
  categoryBudgets: Record<string, number>
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  await db.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: {
        PK: `HOUSEHOLD#${householdId}`,
        SK: `MEMBER#${user.userId}`,
      },
      UpdateExpression: "SET categoryBudgets = :categoryBudgets",
      ExpressionAttributeValues: { ":categoryBudgets": categoryBudgets },
    })
  );

  return true;
}

/**
 * Update savings goals (Any Member).
 */
export async function updateSavingsData(
  idToken: string,
  householdId: string,
  savingsGoals: any[]
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  await db.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: {
        PK: `HOUSEHOLD#${householdId}`,
        SK: `METADATA`,
      },
      UpdateExpression: "SET savingsGoals = :savingsGoals, updatedAt = :updatedAt",
      ExpressionAttributeValues: {
        ":savingsGoals": savingsGoals,
        ":updatedAt": new Date().toISOString(),
      },
    })
  );

  return true;
}

/**
 * Add a new tag to the household metadata (Any Member).
 */
export async function addHouseholdTag(idToken: string, householdId: string, tag: string) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const existing = await db.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { PK: `HOUSEHOLD#${householdId}`, SK: "METADATA" },
      ConsistentRead: true,
    })
  );
  const currentTags: string[] = existing.Item?.tags || [];
  if (currentTags.includes(tag)) return true;

  await db.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { PK: `HOUSEHOLD#${householdId}`, SK: "METADATA" },
      UpdateExpression: "SET tags = :tags, updatedAt = :updatedAt",
      ExpressionAttributeValues: {
        ":tags": [...currentTags, tag],
        ":updatedAt": new Date().toISOString(),
      },
    })
  );

  return true;
}

/**
 * Delete a tag from the household metadata (Owner or Admin).
 */
export async function deleteHouseholdTag(idToken: string, householdId: string, tag: string) {
  const user = await verifyToken(idToken);
  await verifyHouseholdRole(user.userId, householdId, ["OWNER", "ADMIN"]);

  const existing = await db.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { PK: `HOUSEHOLD#${householdId}`, SK: "METADATA" },
      ConsistentRead: true,
    })
  );
  const currentTags: string[] = existing.Item?.tags || [];

  await db.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { PK: `HOUSEHOLD#${householdId}`, SK: "METADATA" },
      UpdateExpression: "SET tags = :tags, updatedAt = :updatedAt",
      ExpressionAttributeValues: {
        ":tags": currentTags.filter((t) => t !== tag),
        ":updatedAt": new Date().toISOString(),
      },
    })
  );

  return true;
}

export async function updateHouseholdDebts(idToken: string, householdId: string, debts: any[]) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  await db.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: {
        PK: `HOUSEHOLD#${householdId}`,
        SK: `METADATA`,
      },
      UpdateExpression: "SET debts = :debts, updatedAt = :updatedAt",
      ExpressionAttributeValues: {
        ":debts": debts,
        ":updatedAt": new Date().toISOString(),
      },
    })
  );

  return true;
}
