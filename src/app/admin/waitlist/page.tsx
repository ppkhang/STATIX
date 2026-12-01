import { asc } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import styles from "@/components/admin.module.css";
import { db } from "@/db";
import { product } from "@/db/schema";
import { waitlistGroups } from "@/lib/admin-waitlist";
import { requireStaff } from "@/lib/staff-session";
import { waitlistFilter } from "@/lib/waitlist-rules";

export const dynamic = "force-dynamic";

/** A7: signups by day and source. The download takes the same filters as the table. */
export default async function Waitlist({ searchParams }: PageProps<"/admin/waitlist">) {
  const me = await requireStaff("waitlist");
  const params = await searchParams;
  const field = (name: string) => String(params[name] ?? "").slice(0, 100);
  const groups = (await waitlistGroups(me, waitlistFilter(field)))!;
  const products = await db.select({ slug: product.slug, name: product.name }).from(product).orderBy(asc(product.sort));
  const names = new Map(products.map((row) => [row.slug, row.name]));
  const t = await getTranslations("admin");
  const total = (key: "signups" | "confirmed" | "marketing") => groups.reduce((sum, group) => sum + group[key], 0);

  return (
    <>
      <h1>{t("waitlistTitle")}</h1>
      <form className={`${styles.panel} ${styles.filters}`}>
        <label><span>{t("dropNumber")}</span><input name="drop" inputMode="numeric" defaultValue={field("drop")} /></label>
        <label>
          <span>{t("interest")}</span>
          <select name="product" defaultValue={field("product")}>
            <option value="">{t("any")}</option>
            {products.map((row) => <option key={row.slug} value={row.slug}>{row.name}</option>)}
          </select>
        </label>
        <label><span>{t("from")}</span><input name="from" type="date" defaultValue={field("from")} /></label>
        <label><span>{t("to")}</span><input name="to" type="date" defaultValue={field("to")} /></label>
        <button type="submit">{t("filter")}</button>
      </form>
      {groups.length === 0 ? <p className={styles.note}>{t("noSignups")}</p> : (
        <>
          <p className={styles.note}>{t("signupTotals", { signups: total("signups"), confirmed: total("confirmed"), marketing: total("marketing") })}</p>
          <div className={styles.scroll} tabIndex={0} role="region" aria-label={t("waitlistTitle")}>
            <table className={styles.table}>
              <thead>
                <tr>{(["day", "source", "signups", "confirmedCount", "marketingCount", "interest"] as const).map((key) => <th key={key} scope="col">{t(key)}</th>)}</tr>
              </thead>
              <tbody>
                {groups.map((group) => (
                  <tr key={JSON.stringify([group.day, group.source])}>
                    <td className={styles.nowrap}>{group.day.split("-").reverse().join("/")}</td>
                    <td>{group.source ?? t("direct")}</td>
                    <td>{group.signups}</td>
                    <td>{group.confirmed}</td>
                    <td>{group.marketing}</td>
                    <td>{Object.entries(group.products).map(([slug, count]) => `${names.get(slug) ?? slug} ${count}`).join(" · ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <form method="post" action="/admin/waitlist/export" className={`${styles.panel} ${styles.filters}`} aria-label={t("export")}>
            {/* what is applied to the table, not what has since been typed above */}
            {["drop", "product", "from", "to"].map((name) => <input key={name} type="hidden" name={name} value={field(name)} />)}
            <p className={styles.quiet}>{t("exportNote")}</p>
            <button type="submit">{t("export")}</button>
          </form>
        </>
      )}
    </>
  );
}
