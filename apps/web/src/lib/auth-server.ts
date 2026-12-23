import { CognitoJwtVerifier } from "aws-jwt-verify";
import { db, TABLE_NAME } from "./db";
import { GetCommand } from "@aws-sdk/lib-dynamodb";

const globalForAuth = globalThis as unknown as {
  verifier: ReturnType<typeof CognitoJwtVerifier.create> | undefined;
};

export async function verifyToken(token: string) {
  if (!token) {
    throw new Error("Unauthorized: Missing authentication token");
  }

  if (!globalForAuth.verifier) {
    const userPoolId = process.env.NEXT_PUBLIC_COGNITO_USER_POOL_ID;
    const clientId = process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID;
    if (!userPoolId || !clientId) {
      throw new Error("Server misconfiguration: Cognito environment variables are missing");
    }
    globalForAuth.verifier = CognitoJwtVerifier.create({
      userPoolId,
      tokenUse: "id",
      clientId,
    });
  }

  try {
    const payload = await globalForAuth.verifier.verify(token);
    return {
      userId: payload.sub,
      email: payload.email?.toString(),
      name:
        payload.name?.toString() ||
        (payload.given_name
          ? `${payload.given_name} ${payload.family_name || ""}`.trim()
          : payload.email?.toString()),
    };
  } catch (err: any) {
    console.error("Token verification failed:", err?.message || err);
    throw new Error(`Unauthorized: ${err.message}`);
  }
}

export async function verifyBearerRequest(req: Request) {
  const authHeader = req.headers.get("authorization");
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    throw new Error("Unauthorized: Missing Bearer token");
  }
  return verifyToken(token);
}

/**
 * Verifies the user belongs to the household and returns their membership record.
 */
export async function verifyHouseholdMember(userId: string, householdId: string) {
  if (!householdId) {
    throw new Error("Bad Request: Missing householdId");
  }
  const res = await db.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: {
        PK: `HOUSEHOLD#${householdId}`,
        SK: `MEMBER#${userId}`,
      },
      ConsistentRead: true,
    })
  );
  if (!res.Item) {
    throw new Error("Unauthorized: You are not a member of this household");
  }
  return res.Item;
}

export async function verifyHouseholdRole(
  userId: string,
  householdId: string,
  allowedRoles: Array<"OWNER" | "ADMIN" | "MEMBER">
) {
  const member = await verifyHouseholdMember(userId, householdId);
  if (!allowedRoles.includes(member.role)) {
    throw new Error(`Unauthorized: Requires role ${allowedRoles.join(" or ")}`);
  }
  return member;
}
