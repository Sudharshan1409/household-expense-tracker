import { db, TABLE_NAME } from "@/lib/db";
import { QueryCommand, BatchWriteCommand, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { isNotificationTypeEnabled } from "@/lib/notification-prefs";
import crypto from "node:crypto";

export type NotificationType =
  | "TX_CREATED"
  | "TX_UPDATED"
  | "TX_DELETED"
  | "EVENT_CREATED"
  | "EVENT_COMPLETED"
  | "BUDGET_ALERT"
  | "BILL_DUE"
  | "BILL_OVERDUE"
  | "MEMBER_JOINED";

export interface NotificationPayload {
  type: NotificationType;
  title: string;
  body: string;
  route?: string;
  actorUserId?: string;
  actorName?: string;
  meta?: Record<string, any>;
}

/**
 * Best-effort notification fan-out to all household members except actorUserId.
 * Never throws so core transaction/event writes cannot be blocked.
 */
export async function createHouseholdNotifications(
  householdId: string,
  payload: NotificationPayload,
  options?: { includeActor?: boolean; targetUserIds?: string[] }
): Promise<void> {
  try {
    const membersRes = await db.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :skPrefix)",
        ExpressionAttributeValues: {
          ":pk": `HOUSEHOLD#${householdId}`,
          ":skPrefix": "MEMBER#",
        },
        ProjectionExpression: "userId, notificationPrefs",
      })
    );

    let recipients = (membersRes.Items || []).filter((m: any) => Boolean(m.userId));

    if (options?.targetUserIds && options.targetUserIds.length > 0) {
      const targetSet = new Set(options.targetUserIds);
      recipients = recipients.filter((m: any) => targetSet.has(m.userId));
    }
    if (!options?.includeActor && payload.actorUserId) {
      recipients = recipients.filter((m: any) => m.userId !== payload.actorUserId);
    }

    const recipientIds = recipients
      .filter((m: any) => isNotificationTypeEnabled(m.notificationPrefs, payload.type))
      .map((m: any) => m.userId as string);

    if (recipientIds.length === 0) return;

    const now = new Date().toISOString();
    const putRequests = recipientIds.map((uid) => {
      const id = crypto.randomUUID();
      return {
        PutRequest: {
          Item: {
            PK: `HOUSEHOLD#${householdId}`,
            SK: `NOTIF#${uid}#${now}#${id}`,
            id,
            householdId,
            userId: uid,
            type: payload.type,
            title: payload.title,
            body: payload.body,
            route: payload.route || "/notifications",
            actorUserId: payload.actorUserId,
            actorName: payload.actorName,
            meta: payload.meta,
            read: false,
            createdAt: now,
          },
        },
      };
    });

    const CHUNK = 25;
    for (let i = 0; i < putRequests.length; i += CHUNK) {
      await db.send(
        new BatchWriteCommand({
          RequestItems: { [TABLE_NAME]: putRequests.slice(i, i + CHUNK) },
        })
      );
    }
  } catch (err) {
    console.error("Best-effort notification fan-out failed:", err);
  }
}

/**
 * Checks if a household's variable spend crossed 80% or 100% of its monthly overall budget,
 * and emits a deduplicated BUDGET_ALERT once per month per threshold.
 */
export async function checkAndEmitBudgetAlert(
  householdId: string,
  monthKey: string,
  totalVariableSpend: number,
  overallBudget: number
): Promise<void> {
  try {
    if (overallBudget <= 0 || totalVariableSpend <= 0) return;
    const pct = (totalVariableSpend / overallBudget) * 100;
    const threshold = pct >= 100 ? 100 : pct >= 80 ? 80 : 0;
    if (threshold === 0) return;

    const guardSk = `NOTIF_GUARD#BUDGET#${monthKey}#${threshold}`;
    const existing = await db.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: { PK: `HOUSEHOLD#${householdId}`, SK: guardSk },
      })
    );
    if (existing.Item) return;

    await db.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: {
          PK: `HOUSEHOLD#${householdId}`,
          SK: guardSk,
          createdAt: new Date().toISOString(),
        },
      })
    );

    const fmt = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
    await createHouseholdNotifications(
      householdId,
      {
        type: "BUDGET_ALERT",
        title: threshold === 100 ? "Household Budget Exceeded" : "80% of Household Budget Used",
        body:
          threshold === 100
            ? `Variable spending reached ${fmt(totalVariableSpend)} of ${fmt(overallBudget)} in ${monthKey}.`
            : `Variable spending reached ${Math.round(pct)}% (${fmt(totalVariableSpend)} of ${fmt(overallBudget)}) in ${monthKey}.`,
        route: "/budgets",
        meta: { monthKey, threshold, totalVariableSpend, overallBudget },
      },
      { includeActor: true }
    );
  } catch (err) {
    console.error("Budget alert check failed:", err);
  }
}
