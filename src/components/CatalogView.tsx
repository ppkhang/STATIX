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
    <div className={`${drop.page} ${styles.shop}`} data-bleed="" data-drop="">
      {/* big patches of purple-tinted frosted glass over soft glows, behind everything */}
      <div className={styles.glass} aria-hidden="true">
        <i className={styles.glow} style={{ left: "-12%", top: "-6%", width: "55%", height: "34%" }} />
        <i className={styles.pane} style={{ left: "4%", top: "2%", width: "46%", height: "26%" }} />
        <i className={styles.glow} style={{ right: "-14%", top: "26%", width: "50%", height: "30%" }} />
        <i className={styles.pane} style={{ right: "-3%", top: "34%", width: "42%", height: "24%" }} />
        <i className={styles.glow} style={{ left: "-10%", bottom: "6%", width: "50%", height: "28%" }} />
        <i className={styles.pane} style={{ left: "6%", bottom: "9%", width: "40%", height: "20%" }} />
      </div>
      <header className={`${drop.head} ${styles.top}`}>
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
