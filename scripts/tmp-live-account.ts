// Temporary: makes (or removes) the live-check buyer. Not committed.
import { eq } from "drizzle-orm";
import { db } from "../src/db";
import { account, address, tier } from "../src/db/schema";
import { hashPassword } from "../src/lib/password";
const EMAIL = "livecheck@live.statix.test";
async function main() {
  await db.delete(account).where(eq(account.email, EMAIL));
  if (process.argv[2] === "remove") return;
  const [member] = await db.select().from(tier).where(eq(tier.code, "member"));
  const [a] = await db.insert(account).values({ email: EMAIL, emailVerified: true, phone: "+84900000001", phoneVerified: true, passwordHash: await hashPassword(process.env.LIVE_PW!), tierId: member.id }).returning();
  await db.insert(address).values({ accountId: a.id, recipient: "Live Check", province: "Ho Chi Minh", ward: "Ben Nghe", street: "1 Test Street", receiverPhone: "+84900000001", isDefault: true });
  console.log("account", a.id);
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
