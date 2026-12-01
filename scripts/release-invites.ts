// Releases early-access invites to confirmed people on a drop's waitlist (PRC-02). The drop's admin page does the
// same for up to 500 at a time.
// Run: npm run invites:release -- --drop 1 [--limit 50] [--dry-run]
// With no email key it prints each email to this terminal; with RESEND_API_KEY and EMAIL_FROM it really sends.
import { eq } from "drizzle-orm";
import { db } from "../src/db";
import { dropRun } from "../src/db/schema";
import { claimInvites, MAX_BATCH, sendInvites } from "../src/lib/invite-release";
import { awaitingInvite } from "../src/lib/invites";

const flag = (name: string) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : process.argv[at + 1];
};

async function main() {
  const number = Number(flag("drop"));
  const limit = flag("limit") === undefined ? undefined : Number(flag("limit"));
  if (!Number.isInteger(number)) throw new Error("Usage: npm run invites:release -- --drop 1 [--limit 50] [--dry-run]");
  const [drop] = await db.select().from(dropRun).where(eq(dropRun.number, number));
  if (!drop) throw new Error(`There is no drop ${number}`);
  console.log(`${drop.name}: ${(await awaitingInvite(drop.id)).length} confirmed waiting for an invite`);
  if (process.argv.includes("--dry-run")) return;
  const claim = await claimInvites(null, number, limit);
  if (!claim.ok) {
    if (claim.error === "nobody") return;
    throw new Error({
      inviteDrop: `Drop ${number} isn't open for invites`, headStartOver: "The public opening has passed: there is no head start left to invite anyone to",
      noEmail: "No way to send email: set RESEND_API_KEY and EMAIL_FROM, and AUTH_SECRET", badLimit: `--limit takes 1 to ${MAX_BATCH}`,
      gone: `There is no drop ${number}`, denied: "Not allowed",
    }[claim.error]);
  }
  console.log(`Sent ${await sendInvites(claim)} of ${claim.people.length}`);
}

main().then(() => process.exit(0), (error) => { console.error(error.message); process.exit(1); });
