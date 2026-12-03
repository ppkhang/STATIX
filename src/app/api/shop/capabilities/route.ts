import { holdSeconds } from "@/lib/holds";

export const dynamic = "force-dynamic";

// webhooks turns true when slice C sends them
export async function GET() {
  return Response.json({
    holds: true, hold_seconds: await holdSeconds(), webhooks: false, hosted_confirmation_page: false, cod: false, partial_cancel: false,
  }, { headers: { "Cache-Control": "no-store" } });
}
