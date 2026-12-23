"use server";

import { db, TABLE_NAME } from "@/lib/db";
import { verifyToken, verifyHouseholdMember } from "@/lib/auth-server";
import { PutCommand, QueryCommand, DeleteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import crypto from "node:crypto";

export interface RecurringTemplateInput {
  amount: number;
  description: string;
  category: string;
  transactionType: "EXPENSE" | "INCOME";
  isShared?: boolean;
  splitType?: string;
  splits?: Record<string, number>;
  tags?: string[];
  linkedDebtId?: string;
  dueDay?: number;
  lastPaidMonth?: string;
}

export async function getTemplates(idToken: string, householdId: string) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const response = await db.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
      ExpressionAttributeValues: {
        ":pk": `HOUSEHOLD#${householdId}`,
        ":sk": `RECURRING#${user.userId}#`,
      },
    })
  );

  return response.Items || [];
}

export async function createTemplate(
  idToken: string,
  householdId: string,
  data: RecurringTemplateInput
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const templateId = crypto.randomUUID();
  const now = new Date().toISOString();

  const item: Record<string, any> = {
    PK: `HOUSEHOLD#${householdId}`,
    SK: `RECURRING#${user.userId}#${templateId}`,
    id: templateId,
    householdId,
    userId: user.userId,
    amount: data.amount,
    description: data.description,
    category: data.category,
    transactionType: data.transactionType,
    isShared: data.isShared || false,
    splitType: data.splitType || "NONE",
    splits: data.splits || {},
    tags: data.tags || [],
    createdAt: now,
  };
  if (data.linkedDebtId) item.linkedDebtId = data.linkedDebtId;
  if (data.dueDay && data.dueDay >= 1 && data.dueDay <= 31) item.dueDay = Math.floor(data.dueDay);

  await db.send(new PutCommand({ TableName: TABLE_NAME, Item: item }));
  return templateId;
}

export async function updateTemplate(
  idToken: string,
  householdId: string,
  templateId: string,
  data: RecurringTemplateInput
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const item: Record<string, any> = {
    PK: `HOUSEHOLD#${householdId}`,
    SK: `RECURRING#${user.userId}#${templateId}`,
    id: templateId,
    householdId,
    userId: user.userId,
    amount: data.amount,
    description: data.description,
    category: data.category,
    transactionType: data.transactionType,
    isShared: data.isShared || false,
    splitType: data.splitType || "NONE",
    splits: data.splits || {},
    tags: data.tags || [],
    updatedAt: new Date().toISOString(),
  };
  if (data.linkedDebtId) item.linkedDebtId = data.linkedDebtId;
  if (data.dueDay && data.dueDay >= 1 && data.dueDay <= 31) item.dueDay = Math.floor(data.dueDay);
  if (data.lastPaidMonth) item.lastPaidMonth = data.lastPaidMonth;

  await db.send(new PutCommand({ TableName: TABLE_NAME, Item: item }));
  return true;
}

export async function markTemplatePaid(
  idToken: string,
  householdId: string,
  templateId: string,
  monthYYYYMM: string
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  await db.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: {
        PK: `HOUSEHOLD#${householdId}`,
        SK: `RECURRING#${user.userId}#${templateId}`,
      },
      UpdateExpression: "SET lastPaidMonth = :m, updatedAt = :u",
      ExpressionAttributeValues: {
        ":m": monthYYYYMM,
        ":u": new Date().toISOString(),
      },
    })
  );

  return true;
}

export async function deleteTemplate(
  idToken: string,
  householdId: string,
  templateId: string
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  await db.send(
    new DeleteCommand({
      TableName: TABLE_NAME,
      Key: {
        PK: `HOUSEHOLD#${householdId}`,
        SK: `RECURRING#${user.userId}#${templateId}`,
      },
    })
  );

  return true;
}
