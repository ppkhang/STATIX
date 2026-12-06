import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { currentAccount } from "@/auth";
import CatalogView from "@/components/CatalogView";
import { getCatalog, getDrop } from "@/lib/catalogue";
import { productMedia } from "@/lib/product-media";

export const dynamic = "force-dynamic"; // stock is live

// The catalog when CATALOG=1; otherwise the old behaviour: with no catalog, Shop and Drop are one page.
export default async function Shop() {
  const catalog = await getCatalog();
  if (catalog) {
    const art = Object.fromEntries(catalog.editions.map((e) => [e.slug, productMedia(e.slug).art]));
    return <CatalogView initial={catalog} art={art} signedIn={!!(await currentAccount())} />;
  }
  const drop = await getDrop();
  if (drop) redirect(`/drop/${String(drop.number).padStart(3, "0")}`);
  const t = await getTranslations("shop");
  return <p>{t("empty")}</p>;
}
