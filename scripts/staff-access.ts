// Cuts off a staff account, or gives it a new authenticator key after a lost phone. Both sign it out everywhere.
// Run: npm run staff:remove -- --email you@example.com
//      npm run staff:reset-mfa -- --email you@example.com
import { parseArgs } from "node:util";
import { disableStaff, resetMfa } from "../src/lib/staff";

async function main() {
  const { values, positionals } = parseArgs({ options: { email: { type: "string" } }, allowPositionals: true });
  const [action] = positionals;
  const email = values.email?.trim().toLowerCase();
  if (!email || (action !== "remove" && action !== "reset-mfa")) throw new Error("Usage: --email <address>");
  if (action === "remove") {
    if (!(await disableStaff(email))) throw new Error("There's no staff account with that email");
    console.log(`${email} is signed out and can no longer log in. The account stays in the database for the audit log.`);
    return;
  }
  const secret = await resetMfa(email);
  if (!secret) throw new Error("There's no staff account with that email, or it has been removed");
  console.log(`${email} is signed out. The old authenticator key no longer works; the password is unchanged.`);
  console.log(`New authenticator key (add it as a time-based code): ${secret}`);
  console.log(`otpauth://totp/STATIX:${encodeURIComponent(email)}?secret=${secret}&issuer=STATIX`);
}

main().then(() => process.exit(0), (error) => { console.error(error.message); process.exit(1); });
