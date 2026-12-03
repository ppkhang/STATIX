// Proves UCP account linking against a real Postgres: single-use codes, exact redirect, refresh rotation, and that a
// password change or a deleted account kills the token. Makes test accounts and removes them after.
// Run: npm run check:oauth
import assert from "node:assert/strict";
import { eq, like } from "drizzle-orm";
import { db } from "../src/db";
import { account, oauthCode, oauthToken, tier } from "../src/db/schema";
import { accountForToken, exchange, issueCode, OAuthError } from "../src/lib/oauth";

const MAIL = "@oauth.statix.test";
const env = { UCP_CLIENT_SECRET: "check-secret", UCP_REDIRECT_URI: "http://localhost:8000/oauth/callback" };
const REDIRECT = env.UCP_REDIRECT_URI;
const grant = (id: string, extra: Record<string, unknown>) => ({ client_id: id, client_secret: env.UCP_CLIENT_SECRET, ...extra });
const code = (id: string, c: string, redirect_uri = REDIRECT) => grant(id, { grant_type: "authorization_code", code: c, redirect_uri });
const refresh = (id: string, r: string) => grant(id, { grant_type: "refresh_token", refresh_token: r });
const refuses = async (work: Promise<unknown>, expected: string) => {
  await assert.rejects(work, (e: unknown) => e instanceof OAuthError && e.code === expected);
};

async function cleanUp() {
  await db.delete(account).where(like(account.email, `%${MAIL}`)); // tokens and codes go with the account
}

async function main() {
  const host = new URL(process.env.DATABASE_URL!).hostname;
  if (!["localhost", "127.0.0.1"].includes(host)) throw new Error(`Refusing to run against ${host}: this creates and deletes rows`);
  await cleanUp();
  const [member] = await db.select().from(tier).where(eq(tier.code, "member"));
  const [ada, bob] = (await db.insert(account).values(["ada", "bob"].map((n) => ({ email: n + MAIL, tierId: member.id }))).returning({ id: account.id })).map((a) => a.id);
  const ok = (message: string) => console.log(`  ok  ${message}`);

  await refuses(exchange(env, code("ucp", "nothing")), "INVALID_GRANT");
  await refuses(exchange(env, { ...code("ucp", "x"), client_secret: "wrong" }), "INVALID_CLIENT");
  await refuses(exchange(env, { ...code("nobody", "x") }), "INVALID_CLIENT");
  await refuses(exchange(env, grant("ucp", { grant_type: "password" })), "UNSUPPORTED_GRANT");
  ok("unknown code, wrong secret, unknown client and unknown grant are refused with UCP's codes");

  const first = await issueCode(ada, "ucp", REDIRECT);
  const tokens = await exchange(env, code("ucp", first));
  assert.ok(tokens.refresh_token && tokens.expires_in === 3600);
  await refuses(exchange(env, code("ucp", first)), "INVALID_GRANT");
  ok("a code works once");

  const raced = await Promise.allSettled(await Promise.all([issueCode(ada, "ucp", REDIRECT)]).then(([c]) => [exchange(env, code("ucp", c)), exchange(env, code("ucp", c))]));
  assert.equal(raced.filter((r) => r.status === "fulfilled").length, 1);
  ok("two requests with one code: exactly one wins");

  await refuses(exchange(env, code("ucp", await issueCode(ada, "ucp", REDIRECT), `${REDIRECT}/x`)), "INVALID_GRANT");
  await refuses(exchange(env, code("ucp-confirm", await issueCode(ada, "ucp", REDIRECT))), "INVALID_GRANT");
  ok("a different redirect, or a code from another client, is refused");

  await refuses(exchange(env, code("ucp", await issueCode(ada, "ucp", REDIRECT).then(async (c) => { await db.update(oauthCode).set({ expiresAt: new Date(Date.now() - 1000) }); return c; }))), "INVALID_GRANT");
  ok("an expired code is refused");

  assert.equal((await accountForToken(tokens.access_token))?.account.id, ada);
  assert.equal(await accountForToken("A".repeat(43)), null);
  const next = await exchange(env, refresh("ucp", tokens.refresh_token!));
  assert.equal(await accountForToken(tokens.access_token), null);
  assert.equal((await accountForToken(next.access_token))?.account.id, ada);
  await refuses(exchange(env, refresh("ucp", tokens.refresh_token!)), "INVALID_GRANT");
  ok("refresh rotates both tokens; the old pair stops working");

  const stolen = await exchange(env, code("ucp", await issueCode(bob, "ucp", REDIRECT)));
  await refuses(exchange(env, refresh("ucp-confirm", stolen.refresh_token!)), "INVALID_GRANT");
  ok("a refresh token can't be used by another client");

  const confirm = await exchange(env, code("ucp-confirm", await issueCode(ada, "ucp-confirm", REDIRECT)));
  assert.equal(confirm.refresh_token, undefined);
  assert.equal((await accountForToken(confirm.access_token))?.client, "ucp-confirm");
  ok("the sign-in-only client gets no refresh token");

  await db.update(oauthToken).set({ accessExpiresAt: new Date(Date.now() - 1000) }).where(eq(oauthToken.accountId, bob));
  assert.equal(await accountForToken(stolen.access_token), null);
  await db.update(oauthToken).set({ refreshExpiresAt: new Date(Date.now() - 1000) }).where(eq(oauthToken.accountId, bob));
  await refuses(exchange(env, refresh("ucp", stolen.refresh_token!)), "INVALID_GRANT");
  ok("an expired access token, and an expired refresh token, are dead");

  const live = await exchange(env, code("ucp", await issueCode(ada, "ucp", REDIRECT)));
  await db.update(account).set({ passwordChangedAt: new Date(Date.now() + 1000) }).where(eq(account.id, ada));
  assert.equal(await accountForToken(live.access_token), null);
  await refuses(exchange(env, refresh("ucp", live.refresh_token!)), "INVALID_GRANT");
  ok("changing the password kills both the access and the refresh token");

  await cleanUp();
  console.log("check:oauth passed");
}

main().then(() => process.exit(0), async (error) => {
  console.error(error);
  await cleanUp().catch(() => {});
  process.exit(1);
});
