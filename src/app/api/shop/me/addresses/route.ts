import { listAddresses } from "@/lib/addresses";
import { buyer, shopJson } from "@/lib/shop-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const who = await buyer(request);
  if (!who.account) return who.response;
  const rows = await listAddresses(who.account.id);
  return shopJson({
    items: rows.map((a) => ({
      id: a.id, label: a.recipient, line: `${a.street}, ${a.ward}`, region: a.province, is_default: a.isDefault,
    })),
  });
}
