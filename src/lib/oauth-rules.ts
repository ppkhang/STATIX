// The pure rules of UCP account linking (OAuth). Nothing here touches the database, so unit tests run it as is.
import { createHash, timingSafeEqual } from "node:crypto";

export const CODE_MINUTES = 5;
export const ACCESS_SECONDS = 60 * 60;
export const REFRESH_DAYS = 30;

export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

export type Client = { id: string; signInOnly: boolean };
type Env = Record<string, string | undefined>;

/** UCP's two clients. The sign-in-only one (the approval page) gets no refresh token and can only read /me. Null when no secret is set. */
export function clients(env: Env): Client[] | null {
  if (!env.UCP_CLIENT_SECRET) return null;
  return [
    { id: env.UCP_CLIENT_ID || "ucp", signInOnly: false },
    { id: env.UCP_CONFIRM_CLIENT_ID || "ucp-confirm", signInOnly: true },
  ];
}

export const findClient = (env: Env, id: unknown) => clients(env)?.find((c) => c.id === id);

/** Exact match only: no prefixes, no extra query. */
export const redirectOk = (env: Env, uri: unknown) => Boolean(env.UCP_REDIRECT_URI) && uri === env.UCP_REDIRECT_URI;

/** Compares hashes, so the length of the secret does not leak and the comparison takes constant time. */
export function secretOk(env: Env, given: unknown): boolean {
  if (!env.UCP_CLIENT_SECRET || typeof given !== "string") return false;
  return timingSafeEqual(Buffer.from(sha256(given)), Buffer.from(sha256(env.UCP_CLIENT_SECRET)));
}

/** A token (or code) can be used while it is unrevoked, unexpired, and issued after the last password change. Deleted accounts get a fresh passwordChangedAt. */
export function tokenLive(
  token: { createdAt: Date; revokedAt: Date | null; expiresAt: Date | null },
  passwordChangedAt: Date | null,
  now = new Date(),
): boolean {
  if (token.revokedAt || !token.expiresAt || token.expiresAt <= now) return false;
  return !passwordChangedAt || passwordChangedAt <= token.createdAt;
}

/** "Bearer abc" gives "abc". */
export function bearer(header: string | null): string | null {
  const match = /^Bearer ([A-Za-z0-9_-]{20,200})$/i.exec(header ?? "");
  return match ? match[1] : null;
}
