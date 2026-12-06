import { getTranslations } from "next-intl/server";
import { currentAccount } from "@/auth";
import { catalogOn } from "@/lib/catalog-rules";
import { logout } from "@/lib/auth-actions";
import HeaderMenu from "@/components/HeaderMenu";
import Link from "next/link";
import NavLink from "@/components/NavLink";
import { HeaderSwitch } from "@/components/ProductSwitch";
import authStyles from "@/components/auth.module.css";
import styles from "@/components/shell.module.css";

// Shared shell for every customer page except the landing, which keeps its own menu.
export default async function SiteLayout({ children }: LayoutProps<"/">) {
  const t = await getTranslations("shell");
  const me = await currentAccount();

  return (
    <div className={styles.page}>
      <HeaderSwitch />
      <header className={styles.header} data-site-header="">
        {/* Plain <a>: the landing script only runs on a full page load. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className={styles.logo} href="/" aria-label={t("home")} data-home="">STATIX</a>
        {/* only what matters off the landing: the drop, and you. Lineup and Vote are sections of the landing, so they stay in its menu */}
        <nav className={styles.links} aria-label={t("menu")}>
          <div className={styles.group}>
            {/* one Shop button: the drop and the catalog under it. A product belongs to the drop, so product pages light it up too. With no catalog there is nothing to choose, so it is a plain link */}
            {catalogOn() ? (
              <HeaderMenu label={t("shop")} within={["/drop", "/p", "/shop"]}>
                <Link href="/drop/001">{t("drop")}</Link>
                <Link href="/shop">{t("catalog")}</Link>
              </HeaderMenu>
            ) : (
              <NavLink href="/drop/001" within={["/drop", "/p"]}>{t("drop")}</NavLink>
            )}
          </div>
          <div className={`${styles.group} ${styles.you}`}>
            {me ? (
              <HeaderMenu label={t("account")} within={["/account"]}>
                <Link href="/account">{t("myAccount")}</Link>
                <form action={logout}><button type="submit" className={authStyles.signOut}>{t("signOut")}</button></form>
              </HeaderMenu>
            ) : (
              <NavLink href="/login" within={["/register", "/verify", "/reset"]}>{t("signIn")}</NavLink>
            )}
          </div>
        </nav>
      </header>

      <main className={styles.main}>{children}</main>

      <footer className={styles.footer}>
        {/* the shop's footer is the default for every page: policies and copyright only. Header is sticky in shell.module.css */}
        <nav className={styles.links} aria-label={t("footerNav")}>
          {/* the policies are only down here, so this is where they show you're on them */}
          <NavLink href="/terms">{t("terms")}</NavLink>
          <NavLink href="/returns">{t("returns")}</NavLink>
          <NavLink href="/privacy-policy">{t("privacy")}</NavLink>
        </nav>
        <small>{t("copyright")}</small>
      </footer>
    </div>
  );
}
