"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { DropSnapshot } from "@/lib/catalogue";
import { formatVnd } from "@/lib/format";
import { swatch } from "@/lib/swatch";
import BuyButton from "./BuyButton";
import { useLiveDrop } from "./useLiveDrop";
import styles from "./catalog-product.module.css";

const LOW = 10;

type Props = {
  initial: DropSnapshot;
  slug: string;
  /** The main picture (photo, else the comic art), if there is one. */
  image?: string;
  content: { kind: string; note: string; highlights: string[]; specs: [string, string][]; inBox: string[] };
};

/** A catalog item's page (docs/CATALOG_LAYOUT.md): the picture on the left; on the right the name, price and Buy, which stay
 *  in view while the details scroll, and become a bar along the bottom of the window on a phone. */
export default function CatalogProduct({ initial, slug, image, content }: Props) {
  const t = useTranslations("catalogProduct");
  const shop = useTranslations("shop");
  const { drop } = useLiveDrop(initial);
  const e = drop.editions.find((item) => item.slug === slug) ?? initial.editions.find((item) => item.slug === slug)!;
  const gone = e.left === 0;
  const stock = gone ? t("soldOut") : e.left <= LOW ? t("low", { left: e.left }) : t("inStock");

  const rows: [string, React.ReactNode][] = [
    ...(content.kind || content.note ? [[t("overview"), [content.kind, content.note].filter(Boolean).join(". ")] as [string, React.ReactNode]] : []),
    ...(content.highlights.length ? [[t("highlights"), <ul key="h">{content.highlights.map((h) => <li key={h}>{h}</li>)}</ul>] as [string, React.ReactNode]] : []),
    ...(content.specs.length ? [[t("specs"), <dl key="s">{content.specs.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>] as [string, React.ReactNode]] : []),
    ...(content.inBox.length ? [[t("inBox"), <ul key="b">{content.inBox.map((i) => <li key={i}>{i}</li>)}</ul>] as [string, React.ReactNode]] : []),
    [t("shipping"), <p key="r">{t("shippingBody")} <Link href="/returns">{t("returns")}</Link></p>],
  ];

  return (
    <div className={styles.page} data-sticky-page="" data-catalog-product={slug}>
      <Link className={styles.back} href="/shop">← {t("back")}</Link>
      <div className={styles.cols}>
        <div className={styles.gallery}>
          <div className={gone ? `${styles.well} ${styles.dim}` : styles.well}>
            {image
              // eslint-disable-next-line @next/next/no-img-element -- already a sized file
              ? <img src={image} alt={t("photoAlt", { name: e.name })} />
              : <span className={styles.blank} aria-hidden="true">{e.name}</span>}
          </div>
        </div>

        <aside className={styles.buy} aria-label={e.name}>
          <h1 className={styles.name}>{e.name}</h1>
          <div className={styles.priceLine}>
            <strong className={styles.price}>{formatVnd(e.priceVnd)}</strong>
            <span className={styles.vat}>{t("vat")}</span>
          </div>
          <p className={styles.colour}><i style={{ background: swatch(e.colour) }} aria-hidden="true" /><span className={styles.sr}>{t("colour")}: </span>{e.colour}</p>
          <p className={gone ? `${styles.stock} ${styles.out}` : styles.stock} role="status">{stock}</p>
          {!gone && <div className={styles.cta}><BuyButton key={e.id} editionId={e.id} label={shop("buyNow")} minutes={0} /></div>}
          <p className={styles.extra}>{t("delivery")}</p>
          <p className={styles.extra}>{t("separate")}</p>
        </aside>
      </div>

      <section className={styles.details} aria-labelledby="details">
        <h2 id="details">{t("details")}</h2>
        {rows.map(([label, body]) => (
          <div key={label} className={styles.row}><h3>{label}</h3><div>{body}</div></div>
        ))}
      </section>
    </div>
  );
}
