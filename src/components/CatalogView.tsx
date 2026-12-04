"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import type { DropSnapshot } from "@/lib/catalogue";
import { formatVnd } from "@/lib/format";
import BuyButton from "./BuyButton";
import SignalBackdrop from "./SignalBackdrop";
import { useLiveDrop } from "./useLiveDrop";
import styles from "./drop.module.css";

type Props = { initial: DropSnapshot; art: Record<string, string | undefined> };

/** The always-open catalog: the Drop page's rows, without a countdown, unit numbers or run dates. */
export default function CatalogView({ initial, art }: Props) {
  const t = useTranslations("shop");
  const { drop, stale } = useLiveDrop(initial);

  return (
    <div className={styles.page} data-bleed="" data-drop="">
      <header className={styles.head}>
        <SignalBackdrop still className={styles.art} />
        <div className={styles.mast}>
          <h1 className={styles.title}>{t("title")}</h1>
          <p className={styles.aside}>{t("aside")}</p>
        </div>
        <div className={styles.print}><p>{t("intro")}</p></div>
        {stale && <p className={styles.stale} role="status">{t("stale")}</p>}
      </header>

      <ul className={styles.rows}>
        {drop.editions.map((e, i) => {
          const gone = e.left === 0;
          return (
            <li key={e.id} className={gone ? `${styles.row} ${styles.gone}` : styles.row} style={{ "--i": i } as React.CSSProperties}>
              <div className={styles.shot}>
                {art[e.slug]
                  // eslint-disable-next-line @next/next/no-img-element -- the art is already a sized webp
                  ? <img src={art[e.slug]} alt="" width={1344} height={768} />
                  : <span className={styles.blank} aria-hidden="true">{e.slug}</span>}
                {gone && <span className={styles.stamp}>{t("soldOut")}</span>}
              </div>
              <div className={styles.who}>
                <h3 className={styles.name}><Link href={`/p/${e.slug}`}>{e.name}</Link></h3>
                <span className={styles.meta}>{e.colour}</span>
              </div>
              <strong className={styles.price}>{formatVnd(e.priceVnd)}</strong>
              <div className={styles.stock}>
                <span>{gone ? t("soldOut") : t("inStock", { left: e.left })}</span>
                <div className="stock-bar" aria-hidden="true"><span style={{ width: `${(e.left / e.size) * 100}%` }} /></div>
              </div>
              {gone ? (
                <svg className={styles.go} viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h17M13 5l7 7-7 7" /></svg>
              ) : (
                <div className={`${styles.act} ${styles.buy}`}><BuyButton editionId={e.id} label={t("buyNow")} minutes={0} /></div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
