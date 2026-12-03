import { buyer, shopError } from "@/lib/shop-auth";
import { createCheckout } from "@/lib/shop-checkout";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const who = await buyer(request);
  if (!who.account) return who.response;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return shopError("INVALID_REQUEST", 422, "body must be JSON");
  const done = await createCheckout(who.account.id, who.client, body);
  return done.ok ? Response.json(done.view, { status: 201, headers: { "Cache-Control": "no-store" } }) : shopError(done.error.code, done.error.status, done.error.message);
}
