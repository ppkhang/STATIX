import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import { currentAccount } from "@/auth";
import AuthForm from "@/components/AuthForm";
import Toast from "@/components/Toast";
import NextDrop from "@/components/NextDrop";
import Popup from "@/components/Popup";
import styles from "@/components/auth.module.css";
import card from "@/components/waitlist.module.css";
import { db } from "@/db";
import { dropRun, tier } from "@/db/schema";
import { listAddresses } from "@/lib/addresses";
import { pendingOtp } from "@/lib/accounts";
import { getDrop } from "@/lib/catalogue";
import { invitedTo } from "@/lib/invites";
import { checkPhoneCode, resendVerify, sendPhoneCode } from "@/lib/auth-actions";
import { manageToken } from "@/lib/manage-token";
import { anyEntryId } from "@/lib/waitlist";

// NFR-022: account and token pages stay out of search results
export const metadata = { robots: { index: false, follow: false } };

// Page 13, plus the email and phone checks. Collection (R2) and trade-in (R3) get tiles when they exist.
export default async function AccountPage({ searchParams }: PageProps<"/account">) {
  const me = await currentAccount();
  if (!me) redirect("/login?next=/account");
  const t = await getTranslations("auth");
  const [level] = await db.select().from(tier).where(eq(tier.id, me.tierId));
  const pending = me.emailVerified ? await pendingOtp(me.id) : undefined;
  // only once the address is proven: until then this could be someone else's waitlist entry
  const listed = me.emailVerified ? await anyEntryId(me.email) : null;

  const a = await getTranslations("account");
  const drop = await getDrop();
  const [run] = drop ? await db.select({ id: dropRun.id }).from(dropRun).where(eq(dropRun.number, drop.number)) : [];
  // the same rule a hold goes by (purchase-rules.ts); only worth saying while early access is ahead or on
  const early = drop && run && (drop.state === "scheduled" || drop.state === "early_access")
    ? level.code === "founder" || (await invitedTo(me.id, run.id)) : null;

  const ship = (await listAddresses(me.id)).find((row) => row.isDefault) ?? null;
  const { phone, change } = await searchParams;
  const codeStep = Boolean(pending) && change !== "phone";

  const perk = a(`benefit.${level.code as "visitor" | "waitlist" | "member" | "founder"}`);

  return (
    <>
    {phone === "1" && me.phoneVerified && <Toast key={randomUUID()} param="phone" message={t("phoneVerified")} />}
    <div className={card.columns}>
      <div className={card.col}>
        <div className={card.card}>
          <h1>{t("accountTitle")}</h1>
          <div className={card.body}>
            <dl className={card.facts}>
              <div className={`${card.row} ${card.stack}`}>
                <dt>{t("field.email")}</dt>
                <dd>{me.email}</dd>
                <dd className={card.act}><span className={me.emailVerified ? card.pill : `${card.pill} ${card.off}`}>{me.emailVerified ? t("isVerified") : t("notVerified")}</span></dd>
              </div>
              <div className={card.row}>
                <dt>{t("tier")}</dt>
                <dd><span className={`${card.pill} ${card.hi}`}>{t(`tiers.${level.code}`)}</span></dd>
              </div>
              <div className={card.row}>
                <dt>{t("field.phone")}</dt>
                <dd className={me.phoneVerified ? undefined : card.dim}>{me.phoneVerified ? me.phone : t("noPhone")}</dd>
                {me.emailVerified && (
                  <dd className={card.act}>
                    <Popup button={a(me.phoneVerified ? "change" : "add")} title={t("phoneTitle")} close={a("close")} startOpen={Boolean(pending) || change === "phone"}>
                      {codeStep && pending ? (
                        <>
                          <p role="status">{t("codeSent", { phone: pending.phone })}</p>
                          <AuthForm key="code" action={checkPhoneCode} fields={["code"]} submit={t("checkCode")} />
                          <Link href="/account?change=phone">{a("otherNumber")}</Link>
                        </>
                      ) : (
                        <AuthForm key="phone" action={sendPhoneCode} fields={["phone"]} submit={t("sendCode")} />
                      )}
                    </Popup>
                  </dd>
                )}
              </div>
              <div className={card.row}>
                <dt>{a("shipping")}</dt>
                <dd className={ship ? undefined : card.dim}>{ship ? `${ship.recipient}, ${ship.street}, ${ship.ward}, ${ship.province}` : a("noShipping")}</dd>
                <dd className={card.act}>
                  <Link href={ship ? `/account/addresses?edit=${ship.id}#address-form` : "/account/addresses#address-form"}>{a(ship ? "change" : "add")}</Link>
                </dd>
              </div>
            </dl>
            <details className={card.perks}>
              <summary>{a("benefits")}</summary>
              <p className={card.line}>{perk}</p>
            </details>

            <nav className={card.tiles} aria-label={a("tiles")}>
              <Link href="/account/orders">{a("orders")}<i aria-hidden="true">→</i></Link>
              <Link href="/account/addresses">{a("addresses")}<i aria-hidden="true">→</i></Link>
              {listed && <Link href={`/preferences/${manageToken(listed)}`}>{t("waitlistPrivacy")}<i aria-hidden="true">→</i></Link>}
            </nav>
            <Link href="/account/delete" className={card.quiet}>{a("delete")}</Link>
          </div>
        </div>

        {!me.emailVerified && (
          <div className={`${card.card} ${card.minor} ${styles.inCard}`}>
            <h2>{t("verifyTitle")}</h2>
            <div className={card.body}>
              <p className={card.line}>{t("verifyBeforeBuying")}</p>
              {/* the address comes from the session, not from a typed field */}
              <AuthForm action={resendVerify} fields={[]} hidden={{ email: me.email }} submit={t("resend")} />
            </div>
          </div>
        )}
      </div>

      {drop && drop.state !== "closed" && (
        <div className={card.col}>
          <div className={`${card.card} ${card.minor}`}>
            <h2>{a("nextDrop")}: {drop.name}</h2>
            <div className={card.body}>
              <div className={card.well}><NextDrop key={drop.number} initial={drop} /></div>
              {early !== null && <p className={card.line}>{a(early ? "earlyYes" : "earlyNo", { drop: drop.name })}</p>}
              <nav className={card.links}><Link href={`/drop/${String(drop.number).padStart(3, "0")}`}>{a("toDrop")}</Link></nav>
            </div>
          </div>
        </div>
      )}
    </div>
    </>
  );
}
