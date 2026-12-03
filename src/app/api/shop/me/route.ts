import { buyer, shopJson } from "@/lib/shop-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const who = await buyer(request, true);
  if (!who.account) return who.response;
  // the account has no display name: the email's local part is the nearest thing
  return shopJson({ id: who.account.id, name: who.account.email.split("@")[0] });
}
