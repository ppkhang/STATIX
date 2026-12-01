import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import AdminForm from "@/components/AdminForm";
import Toast from "@/components/Toast";
import styles from "@/components/admin.module.css";
import { markDeliveredAction, markRefundSentAction, recordUnitAction, shipOrderAction, startPackingAction } from "@/lib/admin-actions";
import { staffOrder } from "@/lib/admin-orders";
import type { Address } from "@/lib/checkout-rules";
import { formatDateTime, formatVnd, unitNumber } from "@/lib/format";
import { CARRIERS, timeline } from "@/lib/order-rules";
import { can } from "@/lib/staff";
import { requireStaff } from "@/lib/staff-session";

export const dynamic = "force-dynamic";

/** A8, one order. Not built: carrier booking and labels (tracking is typed in) and staff refunds. */
export default async function StaffOrder({ params, searchParams }: PageProps<"/admin/orders/[orderNo]">) {
  const me = await requireStaff("orders");
  const order = await staffOrder(me, (await params).orderNo);
  if (!order) notFound();
  const t = await getTranslations("admin");
  const o = await getTranslations("orders");
  const shipTo = order.shipTo as Address;
  const at = (date: Date) => formatDateTime(date.toISOString());
  const steps = timeline(order.status, order.paymentMethod);
  const asked = (await searchParams).done;
  const did = (["packing", "checked", "shipped", "delivered", "refunded"] as const).find((name) => name === asked);
  const hidden = { order: order.orderNo };

  return (
    <>
      <nav><Link href="/admin/orders" className={styles.back}>← {t("allOrders")}</Link></nav>
      <h1>{order.orderNo} <span className={styles.chip} data-status={order.status}>{o(`status.${order.status}`)}</span></h1>
      {did && <Toast key={randomUUID()} param="done" message={t(`orderDid.${did}`)} />}
      {steps && (
        <ol className={`${styles.panel} ${styles.steps}`} aria-label={o("progress")}>
          {steps.map((step) => (
            <li key={step.status} data-state={step.state} aria-current={step.state === "now" ? "step" : undefined}>
              {o(`status.${step.status}`)}
              {step.state !== "later" && <span className={styles.srOnly}> ({o(step.state === "now" ? "current" : "complete")})</span>}
            </li>
          ))}
        </ol>
      )}

      <div className={styles.split}>
        <section className={`${styles.panel} ${styles.tile} ${styles.lead}`}>
          <h2>{o("total")}</h2>
          <p className={styles.figure}>{formatVnd(order.totalVnd)}</p>
          <p className={styles.quiet}>{o("shipping")}: {formatVnd(order.shippingVnd)} · {o(`methods.${order.paymentMethod}`)}</p>
        </section>
        <section className={styles.panel}>
          <h2>{t("customer")}</h2>
          <dl className={styles.facts}>
            <dt>{t("email")}</dt><dd>{order.email}</dd>
            <dt>{t("when")}</dt><dd>{at(order.createdAt)}</dd>
          </dl>
        </section>
        <section className={styles.panel}>
          <h2>{o("deliver")}</h2>
          <p className={styles.address}>{shipTo.recipient}<br />{shipTo.street}, {shipTo.ward}, {shipTo.province}<br />{shipTo.receiverPhone}</p>
        </section>
      </div>

      <section className={styles.panel}>
        <h2>{o("items")}</h2>
        <ul className={styles.rows}>
          {order.lines.map((line) => (
            <li key={line.id}>
              <div>
                <strong>{line.name} · No. {unitNumber(line.number)} / {unitNumber(line.size)}</strong><br />
                <span>{line.colour} · {line.drop}</span>
                {order.released.includes(line.id) && <> · <b className={styles.alert}>{t("notTheirs")}</b></>}
                {order.checked.filter((row) => row.lineId === line.id).map((row) => (
                  <span key={row.serialNo}><br />{t("serial")} {row.serialNo} · {t(row.qcResult === "pass" ? "qcPass" : "qcFail")}</span>
                ))}
              </div>
              <strong>{formatVnd(line.priceVnd)}</strong>
            </li>
          ))}
        </ul>
      </section>

      {order.shipments.length > 0 && (
        <section className={styles.panel}>
          <h2>{o("tracking")}</h2>
          {order.shipments.map((row) => <p key={row.id}>{t(`carrier.${row.carrier as "ghn"}`)} · {row.trackingCode}</p>)}
        </section>
      )}

      {["paid", "confirmed", "packing", "shipped"].includes(order.status) && (
        <section className={styles.panel}>
          <h2>{t("fulfilment")}</h2>
          {(order.status === "paid" || order.status === "confirmed") && (
            <AdminForm action={startPackingAction} errors="orderError" hidden={hidden} submit={t("startPacking")} label={t("startPacking")} />
          )}
          {order.status === "packing" && (
            <>
              {order.lines.filter((line) => !order.released.includes(line.id)).map((line) => {
                const saved = order.checked.find((row) => row.lineId === line.id);
                const name = `${line.name} No. ${unitNumber(line.number)}`;
                return (
                  <div key={line.id}>
                    <h3>{name}</h3>
                    {/* the key gives a fresh form after each save, so it shows what is stored */}
                    <AdminForm
                      key={`${saved?.serialNo}-${saved?.qcResult}`}
                      action={recordUnitAction} errors="orderError" hidden={{ ...hidden, line: line.id }} submit={t("saveUnit")} label={name}
                      fields={[
                        { name: "serial", label: t("serial"), value: saved?.serialNo },
                        { name: "qc", label: t("qc"), value: saved?.qcResult ?? "", options: [{ value: "", label: t("qcChoose") }, { value: "pass", label: t("qcPass") }, { value: "fail", label: t("qcFail") }] },
                      ]}
                    />
                  </div>
                );
              })}
              <h3>{t("ship")}</h3>
              <AdminForm
                // fresh once a unit changes, so an old "not checked" error doesn't stay up
                key={order.checked.map((row) => `${row.serialNo}-${row.qcResult}`).join()}
                action={shipOrderAction} errors="orderError" hidden={hidden} submit={t("markShipped")} label={t("ship")}
                fields={[
                  { name: "carrier", label: t("carrierLabel"), options: CARRIERS.map((value) => ({ value, label: t(`carrier.${value}`) })) },
                  { name: "tracking", label: t("trackingCode") },
                ]}
              />
            </>
          )}
          {order.status === "shipped" && (
            <AdminForm action={markDeliveredAction} errors="orderError" hidden={hidden} submit={t("markDelivered")} label={t("markDelivered")} />
          )}
        </section>
      )}

      <div className={styles.split}>
        <section className={styles.panel}>
          <h2>{t("payments")}</h2>
          {order.payments.length === 0 ? <p className={styles.quiet}>{t("none")}</p> : (
            <ul className={styles.rows}>
              {order.payments.map((row) => (
                <li key={row.id}>
                  <div><strong>{formatVnd(row.amountVnd)}</strong><br /><span>{at(row.createdAt)} · {o(`methods.${row.provider}`)}</span></div>
                  <span className={styles.chip} data-status={row.status === "succeeded" ? "paid" : row.status === "pending" ? "pending" : "cancelled"}>{t(`paymentStatus.${row.status}`)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className={`${styles.panel} ${order.owed.some((row) => row.status === "pending") ? styles.lead : ""}`}>
          <h2>{t("refunds")}</h2>
          {order.owed.some((row) => row.status === "pending") && can(me.role, "refunds") && <p className={styles.quiet}>{t("refundHow")}</p>}
          {order.owed.length === 0 ? <p className={styles.quiet}>{t("none")}</p> : (
            <ul className={styles.rows}>
              {order.owed.map((row) => (
                <li key={row.id}>
                  <div>
                    <strong>{formatVnd(row.amountVnd)}</strong><br />
                    <span>{at(row.createdAt)} · {row.reason ? t(`refundReason.${row.reason as "duplicate"}`) : "—"}</span>
                    {row.reference && <><br /><span>{t("reference")} {row.reference}</span></>}
                  </div>
                  <span className={styles.chip}>{row.status === "pending" ? t("notSent") : row.status === "sent" ? t("sent") : row.status}</span>
                  {row.status === "pending" && can(me.role, "refunds") && (
                    <AdminForm
                      action={markRefundSentAction} errors="orderError" hidden={{ ...hidden, refund: row.id }} submit={t("markSent")}
                      label={`${t("markSent")} ${formatVnd(row.amountVnd)}`} fields={[{ name: "reference", label: t("reference") }]}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
