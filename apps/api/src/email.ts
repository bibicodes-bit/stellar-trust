/** Proves that a person can read an inbox. It is never a way to sign in. */
import { createHash, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { and, count, desc, eq, gt, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type { Ctx } from "./context.ts";
import type { Db } from "./db.ts";
import { HttpError } from "./errors.ts";
import { emailCodes, profileEmails } from "./schema.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const CODE_MS = 10 * MINUTE;
const MAX_ATTEMPTS = 5;
/** Accounts are free to make, so the inbox and the whole server have limits too. */
const DAILY = { account: 5, inbox: 5, server: 200 };

export const emailSchema = z.object({ email: z.string().trim().toLowerCase().max(254, "That email address is too long").pipe(z.email("Enter a valid email address")) });
export const codeSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") });

const digest = (id: string, code: string) => createHash("sha256").update(`${id}:${code}`).digest("hex");
const wrongCode = () => new HttpError(400, "That code is wrong or has expired");

const latest = async (db: Db, address: string) =>
  (await db.select().from(emailCodes).where(eq(emailCodes.address, address)).orderBy(desc(emailCodes.createdAt)).limit(1))[0];

export async function emailState(db: Db, address: string) {
  const [[saved], code] = await Promise.all([db.select().from(profileEmails).where(eq(profileEmails.address, address)), latest(db, address)]);
  const waiting = code && code.expiresAt > new Date() && code.attempts < MAX_ATTEMPTS;
  return { email: saved?.email ?? null, pendingEmail: waiting ? code.email : null };
}

export async function sendCode(c: Ctx, address: string, email: string) {
  if (!c.mail) throw new HttpError(503, "Email is not set up on this server");
  const [saved] = await c.db.select().from(profileEmails).where(eq(profileEmails.address, address));
  if (saved?.email === email) throw new HttpError(409, "That email is already verified");

  const last = await latest(c.db, address);
  if (last && Date.now() - last.createdAt.getTime() < MINUTE) throw new HttpError(429, "Wait a minute before asking for another code");
  const since = gt(emailCodes.createdAt, new Date(Date.now() - DAY));
  const sent = async (where = since) => (await c.db.select({ n: count() }).from(emailCodes).where(where))[0]!.n;
  const [byAccount, byInbox, all] = await Promise.all([sent(and(since, eq(emailCodes.address, address))), sent(and(since, eq(emailCodes.email, email))), sent()]);
  if (byAccount >= DAILY.account || byInbox >= DAILY.inbox || all >= DAILY.server) throw new HttpError(429, "Too many codes were sent today. Try again tomorrow");

  const id = randomUUID();
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  // Stored first, so a failed or repeated request still counts toward the limits.
  await c.db.insert(emailCodes).values({ id, address, email, codeHash: digest(id, code), expiresAt: new Date(Date.now() + CODE_MS) });
  try {
    await c.mail({
      to: email,
      subject: "Your Stellar Trust code",
      text: `Your code is ${code}\n\nEnter it on your Stellar Trust profile within 10 minutes to verify this email.\n\nIf you didn't ask for this, ignore this email. Stellar Trust never asks for your secret key.\n`,
    });
  } catch (e) {
    await c.db.update(emailCodes).set({ expiresAt: new Date() }).where(eq(emailCodes.id, id));
    console.error("Email failed:", (e as { code?: string }).code ?? "unknown error");
    throw new HttpError(502, "The email could not be sent. Try again in a minute");
  }
}

export async function verifyCode(c: Ctx, address: string, code: string) {
  const last = await latest(c.db, address);
  if (!last) throw wrongCode();
  // One statement counts the try and checks the limit, so parallel guesses can't slip past it.
  const [row] = await c.db
    .update(emailCodes)
    .set({ attempts: sql`${emailCodes.attempts} + 1` })
    .where(and(eq(emailCodes.id, last.id), lt(emailCodes.attempts, MAX_ATTEMPTS), gt(emailCodes.expiresAt, new Date())))
    .returning();
  if (!row || !timingSafeEqual(Buffer.from(row.codeHash), Buffer.from(digest(row.id, code)))) throw wrongCode();
  await c.db.update(emailCodes).set({ expiresAt: new Date() }).where(eq(emailCodes.id, row.id));
  const values = { email: row.email, verifiedAt: new Date() };
  await c.db.insert(profileEmails).values({ address, ...values }).onConflictDoUpdate({ target: profileEmails.address, set: values });
}

/** Removes the address and stops any code still waiting. */
export async function removeEmail(db: Db, address: string) {
  await db.delete(profileEmails).where(eq(profileEmails.address, address));
  await db.update(emailCodes).set({ expiresAt: new Date() }).where(and(eq(emailCodes.address, address), gt(emailCodes.expiresAt, new Date())));
}
