import assert from "node:assert/strict";
import { test } from "node:test";
import { bearer, clients, findClient, redirectOk, secretOk, sha256, tokenLive } from "./oauth-rules";

const env = { UCP_CLIENT_SECRET: "s3cret", UCP_REDIRECT_URI: "http://localhost:8000/oauth/callback" };
const t0 = new Date("2026-12-03T10:00:00Z");
const at = (minutes: number) => new Date(t0.getTime() + minutes * 60000);

test("no secret, no clients", () => {
  assert.equal(clients({}), null);
  assert.equal(findClient({}, "ucp"), undefined);
});

test("two clients, only the confirm one is sign-in only", () => {
  assert.deepEqual(clients(env), [{ id: "ucp", signInOnly: false }, { id: "ucp-confirm", signInOnly: true }]);
  assert.equal(findClient(env, "other"), undefined);
});

test("redirect must match exactly", () => {
  assert.ok(redirectOk(env, env.UCP_REDIRECT_URI));
  assert.ok(!redirectOk(env, `${env.UCP_REDIRECT_URI}?x=1`));
  assert.ok(!redirectOk(env, `${env.UCP_REDIRECT_URI}/`));
  assert.ok(!redirectOk(env, undefined));
  assert.ok(!redirectOk({}, "http://localhost:8000/oauth/callback"));
});

test("secret check", () => {
  assert.ok(secretOk(env, "s3cret"));
  assert.ok(!secretOk(env, "s3cre"));
  assert.ok(!secretOk(env, 42));
  assert.ok(!secretOk({}, ""));
});

test("a token dies by expiry, revoke, or a later password change", () => {
  const live = { createdAt: at(0), revokedAt: null, expiresAt: at(60) };
  assert.ok(tokenLive(live, null, at(10)));
  assert.ok(!tokenLive(live, null, at(60)));
  assert.ok(!tokenLive({ ...live, revokedAt: at(5) }, null, at(10)));
  assert.ok(!tokenLive({ ...live, expiresAt: null }, null, at(10)));
  assert.ok(!tokenLive(live, at(1), at(10))); // password changed after it was issued
  assert.ok(tokenLive(live, at(-1), at(10))); // changed before: fine
});

test("bearer header and hashing", () => {
  assert.equal(bearer("Bearer abcdefghijklmnopqrstuvwxyz"), "abcdefghijklmnopqrstuvwxyz");
  assert.equal(bearer("Basic abcdefghijklmnopqrstuvwxyz"), null);
  assert.equal(bearer("Bearer short"), null);
  assert.equal(bearer(null), null);
  assert.equal(sha256("a").length, 64);
});
