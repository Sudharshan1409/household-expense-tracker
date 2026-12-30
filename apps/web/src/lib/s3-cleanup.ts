import { S3Client, DeleteObjectCommand, DeleteObjectsCommand } from "@aws-sdk/client-s3";

const s3 = new S3Client({ region: process.env.AWS_REGION || "ap-south-1" });

function extractReceiptKeyForHousehold(fileUrl: string | undefined, householdId: string): string | null {
  if (!fileUrl || !householdId) return null;
  const bucketName = process.env.NEXT_PUBLIC_RECEIPT_BUCKET_NAME;
  if (!bucketName) return null;

  const expectedPrefix = `https://${bucketName}.s3.amazonaws.com/`;
  let key: string | null = null;
  if (fileUrl.startsWith(expectedPrefix)) {
    key = fileUrl.slice(expectedPrefix.length);
  } else if (fileUrl.includes(".amazonaws.com/") && fileUrl.includes(bucketName)) {
    key = fileUrl.split(".amazonaws.com/")[1] || null;
  }

  if (!key) return null;
  // Guard: only delete keys inside this household's receipts folder
  if (!key.startsWith(`receipts/${householdId}/`)) return null;
  return key;
}

/**
 * Best-effort single receipt cleanup on transaction deletion.
 * Never throws so DynamoDB deletion cannot be blocked by S3 failures.
 */
export async function deleteReceiptObjectBestEffort(
  fileUrl: string | undefined,
  householdId: string
): Promise<void> {
  try {
    const bucketName = process.env.NEXT_PUBLIC_RECEIPT_BUCKET_NAME;
    const key = extractReceiptKeyForHousehold(fileUrl, householdId);
    if (!bucketName || !key) return;

    await s3.send(
      new DeleteObjectCommand({
        Bucket: bucketName,
        Key: key,
      })
    );
  } catch (err) {
    console.error("Best-effort S3 receipt delete failed:", err);
  }
}

/**
 * Best-effort batch receipt cleanup on household deletion (chunks of 1000).
 * Never throws so DynamoDB deletion cannot be blocked by S3 failures.
 */
export async function deleteReceiptObjectsBestEffort(
  fileUrls: Array<string | undefined>,
  householdId: string
): Promise<void> {
  try {
    const bucketName = process.env.NEXT_PUBLIC_RECEIPT_BUCKET_NAME;
    if (!bucketName) return;

    const uniqueKeys = Array.from(
      new Set(
        fileUrls
          .map((u) => extractReceiptKeyForHousehold(u, householdId))
          .filter((k): k is string => Boolean(k))
      )
    );
    if (uniqueKeys.length === 0) return;

    const CHUNK = 1000;
    for (let i = 0; i < uniqueKeys.length; i += CHUNK) {
      await s3.send(
        new DeleteObjectsCommand({
          Bucket: bucketName,
          Delete: {
            Objects: uniqueKeys.slice(i, i + CHUNK).map((Key) => ({ Key })),
            Quiet: true,
          },
        })
      );
    }
  } catch (err) {
    console.error("Best-effort S3 batch receipt delete failed:", err);
  }
}
