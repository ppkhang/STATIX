// UCP account linking: issue and spend codes, issue and rotate tokens, find the account behind a token.
// Relative imports, so scripts/check-oauth.ts can run this outside Next.
import { randomBytes } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { account, oauthCode, oauthToken } from "../db/schema";
import type { Account } from "./accounts";
import {
  ACCESS_SECONDS, CODE_MINUTES, REFRESH_DAYS, findClient, redirectOk, secretOk, sha256, tokenLive, type Client,
} from "./oauth-rules";

type Env = Record<string, string | undefined>;
export type OAuthCode = "INVALID_CLIENT" | "INVALID_GRANT" | "UNSUPPORTED_GRANT" | "INVALID_REQUEST";
export class OAuthError extends Error {
  constructor(readonly code: OAuthCode, readonly status: number) { super(code); }
}

const random = () => randomBytes(32).toString("base64url");
const after = (ms: number) => new Date(Date.now() + ms);

/** A single-use code that lasts 5 minutes. The caller has already checked the client and the redirect. */
export async function issueCode(accountId: string, clientId: string, redirectUri: string): Promise<string> {
  const code = random();
  await db.insert(oauthCode).values({ codeHash: sha256(code), accountId, clientId, redirectUri, expiresAt: after(CODE_MINUTES * 60000) });
  return code;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
async function issueTokens(tx: Tx, accountId: string, client: Client) {
  const access = random();
  const refresh = client.signInOnly ? null : random();
  await tx.insert(oauthToken).values({
    accountId, clientId: client.id, accessHash: sha256(access), refreshHash: refresh && sha256(refresh),
    accessExpiresAt: after(ACCESS_SECONDS * 1000), refreshExpiresAt: refresh ? after(REFRESH_DAYS * 86400000) : null,
  });
  return { access_token: access, ...(refresh && { refresh_token: refresh }), token_type: "Bearer", expires_in: ACCESS_SECONDS };
}

const passwordChangedAt = async (tx: Tx, accountId: string) =>
  (await tx.select({ at: account.passwordChangedAt }).from(account).where(eq(account.id, accountId)))[0]?.at ?? null;

/** POST /oauth/token. Throws OAuthError. A dead code or refresh token is always INVALID_GRANT, the one code that ends the link on UCP's side. */
export async function exchange(env: Env, form: Record<string, unknown>) {
  const client = findClient(env, form.client_id);
  if (!client || !secretOk(env, form.client_secret)) throw new OAuthError("INVALID_CLIENT", 401);
  const str = (v: unknown) => (typeof v === "string" ? v : "");

  if (form.grant_type === "authorization_code") {
    // delete ... returning: two requests with the same code cannot both win
    const [code] = await db.delete(oauthCode).where(eq(oauthCode.codeHash, sha256(str(form.code)))).returning();
    if (!code || code.expiresAt <= new Date() || code.clientId !== client.id || code.redirectUri !== str(form.redirect_uri) || !redirectOk(env, code.redirectUri)) {
      throw new OAuthError("INVALID_GRANT", 400);
    }
    return db.transaction((tx) => issueTokens(tx, code.accountId, client));
  }

  if (form.grant_type === "refresh_token") {
    return db.transaction(async (tx) => {
      // revoking is the claim: a second use of the same refresh token finds nothing
      const [old] = await tx.update(oauthToken).set({ revokedAt: new Date() })
        .where(and(eq(oauthToken.refreshHash, sha256(str(form.refresh_token))), isNull(oauthToken.revokedAt))).returning();
      const stamp = old && (await passwordChangedAt(tx, old.accountId));
      if (!old || old.clientId !== client.id || !tokenLive({ ...old, revokedAt: null, expiresAt: old.refreshExpiresAt }, stamp)) {
        throw new OAuthError("INVALID_GRANT", 400);
      }
      return issueTokens(tx, old.accountId, client);
    });
  }
  throw new OAuthError("UNSUPPORTED_GRANT", 400);
}

/** The account behind an access token, and which client it was issued to. Null for any dead token. */
export async function accountForToken(token: string): Promise<{ account: Account; client: string } | null> {
  const [row] = await db.select({ token: oauthToken, account }).from(oauthToken)
    .innerJoin(account, eq(oauthToken.accountId, account.id)).where(eq(oauthToken.accessHash, sha256(token)));
  if (!row || !tokenLive({ ...row.token, expiresAt: row.token.accessExpiresAt }, row.account.passwordChangedAt)) return null;
  return { account: row.account, client: row.token.clientId };
}

/** Housekeeping on each approval: spent and lapsed rows are of no use to anyone. */
export const sweep = () => db.execute(sql`delete from oauth_code where expires_at < now()`);
