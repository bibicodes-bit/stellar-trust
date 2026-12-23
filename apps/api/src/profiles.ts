import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "./db.ts";
import { emailState } from "./email.ts";
import { profileEmails, profiles, users } from "./schema.ts";

/** One visible line: control and text-direction characters could disguise a name. */
const line = (max: number, what: string) =>
  z.string().trim().max(max, `${what} can be up to ${max} characters`).regex(/^[^\p{C}\p{Zl}\p{Zp}]*$/u, `${what} contains characters that can't be shown`);

export const profileSchema = z.object({
  name: line(60, "Your name"),
  business: line(80, "The business name"),
});

export async function getProfile(db: Db, address: string) {
  const [[p], [u], email] = await Promise.all([
    db.select().from(profiles).where(eq(profiles.address, address)),
    db.select().from(users).where(eq(users.address, address)),
    emailState(db, address),
  ]);
  return { name: p?.name ?? "", business: p?.business ?? "", joinedAt: u?.createdAt ?? null, ...email };
}

export async function saveProfile(db: Db, address: string, input: z.output<typeof profileSchema>) {
  const values = { ...input, updatedAt: new Date() };
  await db.insert(profiles).values({ address, ...values }).onConflictDoUpdate({ target: profiles.address, set: values });
}

/** Only call this for people who share an agreement with the reader. */
export async function profilesOf(db: Db, addresses: string[]) {
  const [people, emails] = await Promise.all([
    db.select().from(profiles).where(inArray(profiles.address, addresses)),
    db.select().from(profileEmails).where(inArray(profileEmails.address, addresses)),
  ]);
  const out: Record<string, { name: string; business: string; email: string | null }> = {};
  for (const p of people) out[p.address] = { name: p.name, business: p.business, email: null };
  for (const e of emails) out[e.address] = { name: "", business: "", ...out[e.address], email: e.email };
  return out;
}
