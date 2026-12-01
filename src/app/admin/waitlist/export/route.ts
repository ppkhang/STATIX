// The CSV download for A7. POST only: it writes to the audit log, and the staff cookie is SameSite=strict.
import { exportWaitlist } from "@/lib/admin-waitlist";
import { requireStaff } from "@/lib/staff-session";
import { waitlistFilter } from "@/lib/waitlist-rules";

export async function POST(request: Request) {
  const me = await requireStaff("waitlist");
  const form = await request.formData();
  const text = await exportWaitlist(me, waitlistFilter((name) => String(form.get(name) ?? "")));
  if (text === null) return new Response(null, { status: 404 });
  return new Response(text, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="statix-waitlist-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
