import { buyer, shopError, shopJson } from "@/lib/shop-auth";
import { renewCheckout } from "@/lib/shop-checkout";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: RouteContext<"/api/shop/checkouts/[id]/renew">) {
  const who = await buyer(request);
  if (!who.account) return who.response;
  const done = await renewCheckout(who.account.id, (await params).id);
  return done.ok ? shopJson(done.view) : shopError(done.error.code, done.error.status, done.error.message);
}
