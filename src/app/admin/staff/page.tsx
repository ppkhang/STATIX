import { getTranslations } from "next-intl/server";
import styles from "@/components/admin.module.css";
import { formatDateTime } from "@/lib/format";
import { listStaff } from "@/lib/staff";
import { requireStaff } from "@/lib/staff-session";

export const dynamic = "force-dynamic";

/** From A13: who has access. Read only: accounts are made, reset and removed from the command line. */
export default async function StaffList() {
  const me = await requireStaff("staff");
  const rows = (await listStaff(me))!;
  const t = await getTranslations("admin");

  return (
    <>
      <h1>{t("staffTitle")}</h1>
      <p className={styles.note}>{t("staffNote")}</p>
      <div className={styles.scroll} tabIndex={0} role="region" aria-label={t("staffTitle")}>
        <table className={styles.table}>
          <thead>
            <tr>{(["email", "role", "state", "lastSignIn"] as const).map((key) => <th key={key} scope="col">{t(key)}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.email}</td>
                <td>{t(`roles.${row.role}`)}</td>
                <td>{t(`access.${row.access}`)}</td>
                <td className={styles.nowrap}>{row.lastSignIn ? formatDateTime(row.lastSignIn.toISOString()) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
