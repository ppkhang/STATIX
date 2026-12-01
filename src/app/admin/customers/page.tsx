import Link from "next/link";
import { getTranslations } from "next-intl/server";
import styles from "@/components/admin.module.css";
import { MIN_SEARCH, searchCustomers } from "@/lib/admin-customers";
import { requireStaff } from "@/lib/staff-session";

export const dynamic = "force-dynamic";

/** A10: find one customer. Read only. */
export default async function Customers({ searchParams }: PageProps<"/admin/customers">) {
  const me = await requireStaff("customers");
  const q = String((await searchParams).q ?? "").slice(0, 100).trim();
  const found = (await searchCustomers(me, q))!;
  const t = await getTranslations("admin");
  const tiers = await getTranslations("admin.tier");

  return (
    <>
      <h1>{t("customers")}</h1>
      <form className={`${styles.panel} ${styles.filters}`}>
        <label><span>{t("customerSearch")}</span><input name="q" type="search" defaultValue={q} /></label>
        <button type="submit">{t("find")}</button>
      </form>
      {q.length < MIN_SEARCH ? <p className={styles.note}>{t("searchFirst", { min: MIN_SEARCH })}</p>
        : found.length === 0 ? <p className={styles.note}>{t("noCustomers")}</p> : (
        <div className={styles.scroll} tabIndex={0} role="region" aria-label={t("customers")}>
          <table className={styles.table}>
            <thead>
              <tr>{(["email", "phone", "tierLabel"] as const).map((key) => <th key={key} scope="col">{t(key)}</th>)}</tr>
            </thead>
            <tbody>
              {found.map((row) => (
                <tr key={row.id}>
                  <td><Link href={`/admin/customers/${row.id}`}>{row.email}</Link></td>
                  <td>{row.phone ?? "—"}</td>
                  <td>{tiers(row.tier as "member")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
