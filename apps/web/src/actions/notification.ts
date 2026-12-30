"use server";

import { db, TABLE_NAME } from "@/lib/db";
import { verifyToken, verifyHouseholdMember } from "@/lib/auth-server";
import { QueryCommand, UpdateCommand, BatchWriteCommand, GetCommand } from "@aws-sdk/lib-dynamodb";
import { getOverdueBills, getUpcomingBills } from "@/lib/finance";
import { getISTMonthString, formatINR } from "@/lib/format";
import {
  mergeNotificationPreferences,
  isNotificationTypeEnabled,
  type NotificationPreferences,
} from "@/lib/notification-prefs";

export interface AppNotification {
  id: string;
  SK: string;
  type: string;
  title: string;
  body: string;
  route: string;
  actorName?: string;
  read: boolean;
  createdAt: string;
  synthetic?: boolean;
}

export async function getNotifications(
  idToken: string,
  householdId: string,
  limit = 60
): Promise<AppNotification[]> {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const [notifRes, tplRes, memberRes] = await Promise.all([
    db.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :skPrefix)",
        ExpressionAttributeValues: {
          ":pk": `HOUSEHOLD#${householdId}`,
          ":skPrefix": `NOTIF#${user.userId}#`,
        },
        ScanIndexForward: false,
        Limit: limit,
      })
    ),
    db.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :skPrefix)",
        ExpressionAttributeValues: {
          ":pk": `HOUSEHOLD#${householdId}`,
          ":skPrefix": `RECURRING#${user.userId}#`,
        },
      })
    ),
    db.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: { PK: `HOUSEHOLD#${householdId}`, SK: `MEMBER#${user.userId}` },
        ProjectionExpression: "notificationPrefs",
      })
    ),
  ]);

  const prefs = mergeNotificationPreferences(memberRes.Item?.notificationPrefs);

  const stored: AppNotification[] = (notifRes.Items || [])
    .filter((item: any) => isNotificationTypeEnabled(prefs, item.type))
    .map((item: any) => ({
      id: item.id,
      SK: item.SK,
      type: item.type,
      title: item.title,
      body: item.body,
      route: item.route || "/notifications",
      actorName: item.actorName,
      read: Boolean(item.read),
      createdAt: item.createdAt,
    }));

  // Synthesize live important alerts for overdue / due-soon recurring bills
  const now = new Date();
  const templates = tplRes.Items || [];
  const monthKey = getISTMonthString();
  const dynamicAlerts: AppNotification[] = [];

  if (prefs.billOverdue) {
    for (const bill of getOverdueBills(templates, now)) {
      dynamicAlerts.push({
        id: `overdue_${bill.templateId}_${monthKey}`,
        SK: `SYNTHETIC#OVERDUE#${bill.templateId}`,
        type: "BILL_OVERDUE",
        title: `Bill Overdue: ${bill.description}`,
        body: `${formatINR(bill.amount)} was due ${bill.daysOverdue} day${bill.daysOverdue === 1 ? "" : "s"} ago (day ${bill.effectiveDueDay}).`,
        route: "/recurring",
        read: false,
        createdAt: now.toISOString(),
        synthetic: true,
      });
    }
  }

  if (prefs.billDue) {
    for (const bill of getUpcomingBills(templates, now, 2)) {
      dynamicAlerts.push({
        id: `due_${bill.templateId}_${bill.dateKey}`,
        SK: `SYNTHETIC#DUE#${bill.templateId}`,
        type: "BILL_DUE",
        title: `${bill.daysUntil === 0 ? "Bill Due Today" : "Bill Due Tomorrow"}: ${bill.description}`,
        body: `${formatINR(bill.amount)} scheduled for ${bill.label.toLowerCase()}.`,
        route: "/recurring",
        read: false,
        createdAt: now.toISOString(),
        synthetic: true,
      });
    }
  }

  return [...dynamicAlerts, ...stored];
}

export async function getNotificationPreferences(
  idToken: string,
  householdId: string
): Promise<NotificationPreferences> {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const res = await db.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { PK: `HOUSEHOLD#${householdId}`, SK: `MEMBER#${user.userId}` },
      ProjectionExpression: "notificationPrefs",
      ConsistentRead: true,
    })
  );

  return mergeNotificationPreferences(res.Item?.notificationPrefs);
}

export async function updateNotificationPreferences(
  idToken: string,
  householdId: string,
  prefs: Partial<NotificationPreferences>
): Promise<NotificationPreferences> {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const merged = mergeNotificationPreferences(prefs);
  await db.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { PK: `HOUSEHOLD#${householdId}`, SK: `MEMBER#${user.userId}` },
      UpdateExpression: "SET notificationPrefs = :prefs",
      ExpressionAttributeValues: { ":prefs": merged },
      ConditionExpression: "attribute_exists(PK)",
    })
  );

  return merged;
}

export async function markNotificationRead(
  idToken: string,
  householdId: string,
  sk: string
): Promise<boolean> {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  if (!sk.startsWith(`NOTIF#${user.userId}#`)) return false;

  await db.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { PK: `HOUSEHOLD#${householdId}`, SK: sk },
      UpdateExpression: "SET #r = :read",
      ExpressionAttributeNames: { "#r": "read" },
      ExpressionAttributeValues: { ":read": true },
    })
  );
  return true;
}

export async function markAllNotificationsRead(
  idToken: string,
  householdId: string
): Promise<boolean> {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const res = await db.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :skPrefix)",
      FilterExpression: "#r = :falseVal",
      ExpressionAttributeNames: { "#r": "read" },
      ExpressionAttributeValues: {
        ":pk": `HOUSEHOLD#${householdId}`,
        ":skPrefix": `NOTIF#${user.userId}#`,
        ":falseVal": false,
      },
      ProjectionExpression: "SK",
    })
  );

  await Promise.all(
    (res.Items || []).map((item: any) =>
      db.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: { PK: `HOUSEHOLD#${householdId}`, SK: item.SK },
          UpdateExpression: "SET #r = :read",
          ExpressionAttributeNames: { "#r": "read" },
          ExpressionAttributeValues: { ":read": true },
        })
      )
    )
  );
  return true;
}

export async function clearNotifications(
  idToken: string,
  householdId: string
): Promise<boolean> {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const res = await db.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :skPrefix)",
      ExpressionAttributeValues: {
        ":pk": `HOUSEHOLD#${householdId}`,
        ":skPrefix": `NOTIF#${user.userId}#`,
      },
      ProjectionExpression: "PK, SK",
    })
  );

  const items = res.Items || [];
  const CHUNK = 25;
  for (let i = 0; i < items.length; i += CHUNK) {
    await db.send(
      new BatchWriteCommand({
        RequestItems: {
          [TABLE_NAME]: items.slice(i, i + CHUNK).map((it: any) => ({
            DeleteRequest: { Key: { PK: it.PK, SK: it.SK } },
          })),
        },
      })
    );
  }
  return true;
}
