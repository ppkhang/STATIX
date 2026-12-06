"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import type { DropSnapshot } from "@/lib/catalogue";
import { formatVnd } from "@/lib/format";
import BuyButton from "./BuyButton";
import { useLiveDrop } from "./useLiveDrop";
import drop from "./drop.module.css";
import styles from "./shop.module.css";

type Props = { initial: DropSnapshot; art: Record<string, string | undefined>; signedIn: boolean };

const LOW = 10; // this many left or fewer says LOW STOCK
// shortcut: three colour names so far; a new colour name falls back to grey, add it here
const SWATCH: Record<string, string> = { grey: "#8a8a93", clear: "#d7d9e4", white: "#f4f2f8", black: "#17161d" };

/** The always-open catalog (docs/CATALOG_LAYOUT.md): a ruled grid of tiles, each one a link, with a quick buy for signed-in buyers. */
export default function CatalogView({ initial, art, signedIn }: Props) {
  const t = useTranslations("shop");
  const { drop: run, stale } = useLiveDrop(initial);

  return (
    <div className={drop.page} data-bleed="" data-drop="">
      <header className={`${drop.head} ${styles.top}`}>
        {/* the shop's own dressing instead of the contour art, which every other page already uses */}
        <div className={styles.deco} aria-hidden="true"><i className={styles.dots} /><i className={styles.cornerL} /><i className={styles.cornerR} /><i className={styles.wedge} /><i className={styles.slash} /></div>
        <div className={drop.mast}>
          <h1 className={drop.title}>{t("title")}</h1>
          <p className={drop.aside}>{t("aside")}</p>
        </div>
        <p className={styles.status}>{t("status")}</p>
        {stale && <p className={drop.stale} role="status">{t("stale")}</p>}
      </header>

      <ul className={styles.grid}>
        {run.editions.map((e) => {
          const gone = e.left === 0;
          const tag = gone ? t("soldOut") : e.left <= LOW ? t("lowStock") : null;
          return (
            <li key={e.id} className={gone ? `${styles.tile} ${styles.gone}` : styles.tile}>
              <div className={styles.well}>
                {art[e.slug]
                  // eslint-disable-next-line @next/next/no-img-element -- the art is already a sized webp
                  ? <img src={art[e.slug]} alt="" width={1344} height={768} />
                  : <span className={styles.blank} aria-hidden="true">{e.name}</span>}
                {tag && <span className={styles.tag}>{tag}</span>}
              </div>
              <div className={styles.info}>
                <h2 className={styles.name}><Link href={`/p/${e.slug}`}>{e.name}</Link></h2>
                <strong className={styles.price}>{formatVnd(e.priceVnd)}</strong>
                <span className={styles.colour}>
                  <i style={{ background: SWATCH[e.colour.toLowerCase()] ?? "var(--muted)" }} aria-hidden="true" />{e.colour}
                </span>
              </div>
              {signedIn && !gone && (
                <div className={styles.quick}><BuyButton editionId={e.id} label="+" ariaLabel={t("buyItem", { name: e.name })} minutes={0} /></div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
