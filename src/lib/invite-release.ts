// Releasing early-access invites (FR-025, PRC-02), from the drop's admin page and from scripts/release-invites.ts.
// Claiming comes first and is done once per drop at a time, so two releases can't both invite the same person.
// Relative imports, so the scripts can run this outside Next.
import { eq, and, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { dropRun, invite, waitlistEntry } from "../db/schema";
import messages from "../../messages/en.json";
import { formatDateTime } from "./format";
import { inviteExpiry } from "./invite-rules";
import { awaitingInvite, hashInvite, issueInvite } from "./invites";
import { makeManageToken } from "./manage-token";
import { appUrl, canEmail, sendEmail } from "./senders";
import { audit, can, type Staff } from "./staff";

export const MAX_BATCH = 500;
export type ReleaseProblem = "denied" | "gone" | "inviteDrop" | "headStartOver" | "noEmail" | "badLimit" | "nobody";
export type Claim = {
  ok: true; drop: string; expires: Date;
  people: { id: string; email: string; token: string }[];
};
const no = (error: ReleaseProblem) => ({ ok: false as const, error });

/**
 * Marks the longest-waiting confirmed people as invited and makes their links; nothing is sent yet.
 * `actor` is null from the command line.
 */
export async function claimInvites(actor: Staff | null, number: number, limit?: number): Promise<Claim | { ok: false; error: ReleaseProblem }> {
  if (actor && !can(actor.role, "drops")) return no("denied");
  if (limit !== undefined && !(Number.isInteger(limit) && limit > 0 && limit <= MAX_BATCH)) return no("badLimit");
  // checked before anyone is marked invited, so nobody is without an email going out
  if (!canEmail() || !process.env.AUTH_SECRET) return no("noEmail");
  return db.transaction(async (tx) => {
    // the lock staff changes to a drop take (admin-drops.ts): one release at a time, and the times can't move under it
    const [drop] = await tx.select().from(dropRun).where(eq(dropRun.number, number)).for("no key update");
    if (!drop) return no("gone");
    if (drop.state === "draft" || drop.state === "closed") return no("inviteDrop");
    const expires = inviteExpiry(drop.publicAt, new Date());
    if (!expires) return no("headStartOver");
    const waiting = await awaitingInvite(drop.id, limit, tx);
    if (!waiting.length) return no("nobody");
    const people = [];
    for (const person of waiting) people.push({ ...person, token: await issueInvite(person.id, expires, { into: tx }) });
    await audit({ adminId: actor?.id ?? null, entity: "drop", entityId: drop.id, action: "release_invites", newValue: { count: people.length } }, tx);
    return { ok: true as const, drop: drop.name, expires, people };
  });
}

/** Takes back an invite whose email didn't go, so the next release tries that person again. */
async function unclaim(entryId: string, token: string) {
  await db.transaction(async (tx) => {
    const gone = await tx.delete(invite).where(and(eq(invite.tokenHash, hashInvite(token)), isNull(invite.usedAt))).returning({ id: invite.id });
    if (!gone.length) return;
    // someone who has since left stays left
    await tx.update(waitlistEntry).set({ status: "confirmed" }).where(and(eq(waitlistEntry.id, entryId), eq(waitlistEntry.status, "invited")));
  });
}

const fill = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? "");

/**
 * Emails a claim's links, one at a time; returns how many went. shortcut: no queue or pacing. If the process stops
 * part-way, the rest stay marked invited with no email; add a queue before a batch is bigger than the provider's
 * rate allows.
 */
export async function sendInvites(claim: Claim, send: typeof sendEmail = sendEmail): Promise<number> {
  const base = appUrl();
  const mail = messages.mail.invite;
  let sent = 0;
  for (const person of claim.people) {
    const values = {
      drop: claim.drop, url: `${base}/invite/${person.token}`, expires: formatDateTime(claim.expires.toISOString()),
      manage: `${base}/preferences/${makeManageToken(person.id, process.env.AUTH_SECRET!)}`,
    };
    try {
      await send(person.email, fill(mail.subject, values), fill(mail.body, values));
      sent++;
    } catch (error) {
      console.error(`Could not email one invite: ${(error as Error).message}`);
      await unclaim(person.id, person.token).catch((failed) => console.error(`Could not take it back: ${(failed as Error).message}`));
    }
  }
  return sent;
}

/** For the drop's admin page: who is waiting, and how many have been sent a link. */
export async function inviteCounts(dropId: string) {
  // ${waitlistEntry}.id, not ${waitlistEntry.id}: in a one-table select Drizzle drops a column's table name, and
  // inside the subquery a bare "id" would be the invite's
  const [row] = await db.select({
    waiting: sql<number>`count(*) filter (where ${waitlistEntry.status} = 'confirmed' and not exists (select 1 from ${invite} i where i.entry_id = ${waitlistEntry}.id))::int`,
    invited: sql<number>`count(*) filter (where ${waitlistEntry.status} = 'invited')::int`,
  }).from(waitlistEntry).where(eq(waitlistEntry.dropId, dropId));
  return row;
}
