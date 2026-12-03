import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { currentAccount } from "@/auth";
import AuthStage from "@/components/AuthStage";
import styles from "@/components/auth.module.css";
import { approve, switchAccount } from "@/lib/oauth-actions";
import { backTo, checkRequest } from "@/lib/oauth-redirect";
import { findClient } from "@/lib/oauth-rules";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

/** UCP asks to act for the buyer. Only the configured clients and redirect are served; anything else is a dead end, never a redirect. */
export default async function Authorize({ searchParams }: PageProps<"/oauth/authorize">) {
  const q = await searchParams;
  const t = await getTranslations("oauth");
  const request = checkRequest(one(q.client_id), one(q.redirect_uri));
  if (!request) return <AuthStage><p role="alert" className={styles.error}>{t("bad")}</p></AuthStage>;

  const state = one(q.state).slice(0, 512);
  const me = await currentAccount();
  if (!me) {
    const here = `/oauth/authorize?${new URLSearchParams({ client_id: request.client, redirect_uri: request.redirectUri, state })}`;
    redirect(`/login?next=${encodeURIComponent(here)}`);
  }
  // the approval page only asks who is there and has its own Agree button, so a signed-in buyer goes straight back
  if (findClient(process.env, request.client)?.signInOnly) await backTo(me.id, request.client, request.redirectUri, state);

  const hidden = (
    <>
      <input type="hidden" name="client_id" value={request.client} />
      <input type="hidden" name="redirect_uri" value={request.redirectUri} />
      <input type="hidden" name="state" value={state} />
    </>
  );
  return (
    <AuthStage>
      <h1 className={styles.title}>{t("title")}</h1>
      <p>{t("body", { email: me.email })}</p>
      <form action={approve} className={styles.form}>
        {hidden}
        <button type="submit">{t("continue")}</button>
      </form>
      <form action={switchAccount} className={styles.form}>
        {hidden}
        <button type="submit" className={styles.secondary}>{t("switch")}</button>
      </form>
    </AuthStage>
  );
}
