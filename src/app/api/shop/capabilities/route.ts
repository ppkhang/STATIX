import { holdSeconds } from "@/lib/holds";

export const dynamic = "force-dynamic";

// webhooks: paid, failed and status changes go to UCP (ucp-events.ts)
export async function GET() {
  return Response.json({
    holds: true, hold_seconds: await holdSeconds(), webhooks: Boolean(process.env.UCP_WEBHOOK_URL && process.env.UCP_WEBHOOK_SECRET), hosted_confirmation_page: false, cod: false, partial_cancel: false,
  }, { headers: { "Cache-Control": "no-store" } });
}
