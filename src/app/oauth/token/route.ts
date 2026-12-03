import { allow, clientIp } from "@/lib/rate-limit";
import { clients } from "@/lib/oauth-rules";
import { exchange, OAuthError } from "@/lib/oauth";

export const dynamic = "force-dynamic";

const fail = (code: string, status: number, message?: string) =>
  Response.json({ error: { code, ...(message && { message }) } }, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  if (!clients(process.env)) return fail("NOT_CONFIGURED", 503, "UCP linking is not set up on this shop");
  // before anything is checked, so guessing a secret or a code is capped. UCP is one caller, so the ceilings are per hour and generous.
  if (!(await allow(`oauth:token:ip:${clientIp(request.headers)}`, 300, 3600))) return fail("RATE_LIMITED", 429);

  const raw = await request.text();
  let form: Record<string, unknown>;
  if (request.headers.get("content-type")?.startsWith("application/json")) {
    const body = (() => { try { return JSON.parse(raw || "{}"); } catch { return null; } })();
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail("INVALID_REQUEST", 400, "body must be a JSON object");
    form = body;
  } else {
    form = Object.fromEntries(new URLSearchParams(raw));
  }
  const id = typeof form.client_id === "string" ? form.client_id.slice(0, 64) : "";
  if (id && !(await allow(`oauth:token:client:${id}`, 600, 3600))) return fail("RATE_LIMITED", 429);
  try {
    return Response.json(await exchange(process.env, form), { headers: { "Cache-Control": "no-store", Pragma: "no-cache" } });
  } catch (error) {
    if (error instanceof OAuthError) return fail(error.code, error.status);
    throw error;
  }
}
