import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import styles from "@/components/admin.module.css";
import { customerProfile } from "@/lib/admin-customers";
import { formatDateTime, formatVnd, unitNumber } from "@/lib/format";
import { can } from "@/lib/staff";
import { requireStaff } from "@/lib/staff-session";

export const dynamic = "force-dynamic";

/** A10, one customer. Read only: there is deliberately no action on this page. Support tickets aren't built. */
export default async function Customer({ params }: PageProps<"/admin/customers/[id]">) {
  const me = await requireStaff("customers");
  const who = await customerProfile(me, (await params).id);
  if (!who) notFound();
  const t = await getTranslations("admin");
  const o = await getTranslations("orders");
  const at = (date: Date | null) => (date ? formatDateTime(date.toISOString()) : "—");
  const proven = (ok: boolean) => t(ok ? "proven" : "notProven");

  return (
    <>
      <nav><Link href="/admin/customers" className={styles.back}>← {t("customers")}</Link></nav>
      <h1 style={{ overflowWrap: "anywhere" }}>{who.email}</h1>
      <dl className={`${styles.panel} ${styles.facts}`}>
        <dt>{t("email")}</dt><dd>{who.email} · {proven(who.emailVerified)}</dd>
        <dt>{t("phone")}</dt><dd>{who.phone ? `${who.phone} · ${proven(who.phoneVerified)}` : "—"}</dd>
        <dt>{t("tierLabel")}</dt><dd>{t(`tier.${who.tier as "member"}`)}</dd>
        <dt>{t("joined")}</dt><dd>{at(who.createdAt)}</dd>
      </dl>

      <section className={styles.panel}>
        <h2>{t("orders")}</h2>
        {who.orders.length === 0 ? <p className={styles.quiet}>{t("none")}</p> : (
          <ul className={styles.rows}>
            {who.orders.map((order) => (
              <li key={order.id}>
                <div>
                  <strong>
                    {can(me.role, "orders") ? <Link href={`/admin/orders/${order.orderNo}`}>{order.orderNo}</Link> : order.orderNo}
                    {" · "}{formatVnd(order.totalVnd)}
                  </strong><br />
                  <span>{at(order.createdAt)} · {order.lines.map((line) => `${line.name} No. ${unitNumber(line.number)}`).join(", ")}</span>
                </div>
                <span className={styles.chip} data-status={order.status}>{o(`status.${order.status}`)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={styles.panel}>
        <h2>{t("holds")}</h2>
        {who.holds.length === 0 ? <p className={styles.quiet}>{t("none")}</p> : (
          <ul className={styles.rows}>
            {who.holds.map((row) => (
              <li key={row.id}>
                <div>
                  <strong>{row.name} · {row.colour}{row.number === null ? "" : ` · No. ${unitNumber(row.number)}`}</strong><br />
                  <span>{row.drop} · {t("holdTimes", { made: at(row.createdAt), ends: at(row.expiresAt) })}</span>
                </div>
                <span className={styles.chip}>{t(`holdStatus.${row.lapsed ? "expired" : row.status}`)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={styles.panel}>
        <h2>{t("consent")}</h2>
        {!who.emailVerified ? <p className={styles.quiet}>{t("consentUnproven")}</p>
          : who.consent.length === 0 ? <p className={styles.quiet}>{t("none")}</p> : (
          <ul className={styles.rows}>
            {who.consent.map((row) => (
              <li key={row.id}>
                <div>
                  <strong>{row.drop} · {t(row.marketing ? "marketingYes" : "marketingNo")}</strong><br />
                  <span>{t("consentTimes", { given: at(row.consentAt), confirmed: at(row.confirmedAt) })}</span>
                </div>
                <span className={styles.chip}>{t(`waitStatus.${row.status as "pending"}`)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
