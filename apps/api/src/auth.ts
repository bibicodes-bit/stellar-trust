/** Sign in by signing a one-time message with a Stellar wallet (SEP-53). */
import { createHash, randomBytes } from "node:crypto";
import { hash, Keypair, StrKey } from "@stellar/stellar-sdk";
import { and, eq, gt } from "drizzle-orm";
import type { Db } from "./db.ts";
import { HttpError } from "./errors.ts";
import { authChallenges, sessions, users } from "./schema.ts";

const CHALLENGE_MS = 5 * 60_000;
const SESSION_MS = 12 * 60 * 60_000;
const digest = (t: string) => createHash("sha256").update(t).digest("hex");

export async function createChallenge(db: Db, address: string) {
  if (!StrKey.isValidEd25519PublicKey(address)) throw new HttpError(400, "Enter a valid Stellar address");
  const id = randomBytes(16).toString("hex");
  const message = [
    "Sign in to Stellar Trust.",
    "This does not send a transaction or cost anything.",
    `Account: ${address}`,
    "Network: Stellar Testnet",
    `Nonce: ${id}`,
  ].join("\n");
  await db.insert(authChallenges).values({ id, address, message, expiresAt: new Date(Date.now() + CHALLENGE_MS) });
  return { id, message };
}

export function verifySignedMessage(address: string, message: string, signatureBase64: string): boolean {
  const payload = hash(new TextEncoder().encode(`Stellar Signed Message:\n${message}`));
  try {
    return Keypair.fromPublicKey(address).verify(payload, new Uint8Array(Buffer.from(signatureBase64, "base64")));
  } catch {
    return false;
  }
}

export async function createSession(db: Db, id: string, signature: string) {
  // Deleting first makes every challenge single-use, even when it fails.
  const [c] = await db.delete(authChallenges).where(eq(authChallenges.id, id)).returning();
  if (!c || c.expiresAt < new Date()) throw new HttpError(401, "This sign-in request expired. Try again");
  if (!verifySignedMessage(c.address, c.message, signature)) {
    throw new HttpError(401, "The signature does not match this account");
  }
  const token = randomBytes(32).toString("base64url");
  await db.insert(users).values({ address: c.address }).onConflictDoUpdate({ target: users.address, set: { lastSeenAt: new Date() } });
  await db.insert(sessions).values({
    tokenHash: digest(token),
    address: c.address,
    expiresAt: new Date(Date.now() + SESSION_MS),
  });
  return { token, address: c.address };
}

export async function sessionAddress(db: Db, header: string | undefined): Promise<string | null> {
  const token = header?.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return null;
  const [s] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.tokenHash, digest(token)), gt(sessions.expiresAt, new Date())));
  return s?.address ?? null;
}
