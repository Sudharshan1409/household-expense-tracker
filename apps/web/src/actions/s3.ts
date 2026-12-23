"use server";

import { verifyToken, verifyHouseholdMember } from "@/lib/auth-server";
import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import * as crypto from "node:crypto";

const s3 = new S3Client({ region: process.env.AWS_REGION || "ap-south-1" });

export async function getUploadPresignedUrl(
  idToken: string,
  householdId: string,
  filename: string,
  contentType: string
) {
  const user = await verifyToken(idToken);
  await verifyHouseholdMember(user.userId, householdId);

  const bucketName = process.env.NEXT_PUBLIC_RECEIPT_BUCKET_NAME;
  if (!bucketName) {
    throw new Error("Missing NEXT_PUBLIC_RECEIPT_BUCKET_NAME in environment variables");
  }

  const ext = filename.split(".").pop() || "jpg";
  const uniqueId = crypto.randomUUID();
  const safeFilename = `${uniqueId}.${ext}`;
  const key = `receipts/${householdId}/${user.userId}/${safeFilename}`;

  const command = new PutObjectCommand({
    Bucket: bucketName,
    Key: key,
    ContentType: contentType,
  });

  const presignedUrl = await getSignedUrl(s3, command, { expiresIn: 60 });

  return {
    uploadUrl: presignedUrl,
    fileKey: key,
    publicUrl: `https://${bucketName}.s3.amazonaws.com/${key}`,
  };
}

export async function getDownloadPresignedUrl(idToken: string, fileUrl: string) {
  const user = await verifyToken(idToken);

  const bucketName = process.env.NEXT_PUBLIC_RECEIPT_BUCKET_NAME;
  if (!bucketName) {
    throw new Error("Missing NEXT_PUBLIC_RECEIPT_BUCKET_NAME");
  }

  const bucketDomain = `${bucketName}.s3.amazonaws.com/`;
  if (!fileUrl.includes(bucketDomain) && !fileUrl.includes(".amazonaws.com/")) {
    return fileUrl;
  }

  const key = fileUrl.split(".amazonaws.com/")[1];
  if (!key) return fileUrl;

  // Enforce household membership based on key prefix receipts/<householdId>/...
  const match = key.match(/^receipts\/([^/]+)\//);
  if (match?.[1]) {
    await verifyHouseholdMember(user.userId, match[1]);
  }

  const command = new GetObjectCommand({
    Bucket: bucketName,
    Key: key,
  });

  return getSignedUrl(s3, command, { expiresIn: 300 });
}
