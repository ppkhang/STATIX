import { buyer, shopError, shopJson } from "@/lib/shop-auth";
import { releaseCheckout } from "@/lib/shop-checkout";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: RouteContext<"/api/shop/checkouts/[id]/release">) {
  const who = await buyer(request, false, { name: "release", max: 60, seconds: 600 });
  if (!who.account) return who.response;
  const done = await releaseCheckout(who.account.id, (await params).id);
  return done.ok ? shopJson(done.view) : shopError(done.error.code, done.error.status, done.error.message);
}
