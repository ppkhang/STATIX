// Pure waitlist rules, no database. Tested in waitlist-rules.test.ts.

export const LINK_DAYS = 7; // [ASSUMPTION] PRC-02: an unconfirmed signup lapses after 7 days

/** What a new signup does to the entry already on file for this address and drop, if any (FR-022). */
export function onJoin(status: string | undefined): "create" | "restart" | "relink" | "already" {
  if (status === undefined) return "create";
  if (status === "left") return "restart"; // a fresh consent
  return status === "pending" ? "relink" : "already"; // confirmed and invited stay as they are
}

const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;

/** FR-023: only the campaign tags, as short strings. Anything else the browser sends is dropped. */
export function cleanSource(raw: unknown): Record<string, string> | null {
  if (!raw || typeof raw !== "object") return null;
  const kept: Record<string, string> = {};
  for (const key of UTM) {
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value === "string" && value.trim()) kept[key] = value.trim().slice(0, 100);
  }
  return Object.keys(kept).length ? kept : null;
}

/** Product interests: known slugs only, each once. */
export const cleanInterests = (picked: string[], known: string[]) => known.filter((slug) => picked.includes(slug));

/**
 * A spreadsheet runs a cell that starts like a formula, and a campaign tag comes straight from a link anyone can
 * write. Such a cell gets a leading apostrophe; every cell is quoted.
 */
const csvCell = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;

export const csv = (rows: string[][]) => rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";

/** A day typed into a filter, as the start of that day in Vietnam. */
export function vietnamDay(value: string): Date | undefined {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00+07:00`) : null;
  return date && !Number.isNaN(date.getTime()) ? date : undefined;
}

/** The admin waitlist filters, read the same way for the table and for the export. */
export function waitlistFilter(field: (name: string) => string) {
  const to = vietnamDay(field("to"));
  return {
    drop: /^[1-9]\d{0,5}$/.test(field("drop")) ? Number(field("drop")) : undefined,
    product: /^[a-z0-9-]{1,60}$/.test(field("product")) ? field("product") : undefined,
    from: vietnamDay(field("from")),
    before: to && new Date(to.getTime() + 86_400_000), // "to" includes that whole day
  };
}
