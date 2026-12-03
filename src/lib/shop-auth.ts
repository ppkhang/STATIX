// Bearer check for the /api/shop routes that act for a buyer.
import { accountForToken } from "./oauth";
import { allow } from "./rate-limit";
import { bearer } from "./oauth-rules";

const noStore = { "Cache-Control": "no-store" };
export const shopError = (code: string, status: number, message: string) => Response.json({ error: { code, message } }, { status, headers: noStore });
export const shopJson = (body: unknown) => Response.json(body, { headers: noStore });

/** The buyer behind the request's token, or the 401/403 to send back. The sign-in-only client's tokens get only what `signInOk` allows. */
export async function buyer(request: Request, signInOk = false, limit?: { name: string; max: number; seconds: number }) {
  const token = bearer(request.headers.get("authorization"));
  const found = token ? await accountForToken(token) : null;
  if (!found) return { response: shopError("UNAUTHORIZED", 401, "missing or expired access token") };
  const signInOnly = found.client === (process.env.UCP_CONFIRM_CLIENT_ID || "ucp-confirm");
  if (signInOnly && !signInOk) return { response: shopError("FORBIDDEN", 403, "this token can only say who you are") };
  // a ceiling per buyer on the calls that change things, so a stuck or hostile agent can't hammer them
  if (limit && !(await allow(`shop:${limit.name}:${found.account.id}`, limit.max, limit.seconds))) {
    return { response: shopError("RATE_LIMITED", 429, "too many requests, try again in a few minutes") };
  }
  return { account: found.account, client: found.client };
}
