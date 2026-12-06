import { readFileSync } from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import Script from "next/script";
import { currentAccount } from "@/auth";
import { catalogOn } from "@/lib/catalog-rules";

// shortcut: the landing is the original index.html markup and script. Port it to
// React components when its signup goes live (M3).
const file = path.join(process.cwd(), "src/app/(landing)/landing.html");

export const metadata: Metadata = {
  alternates: { canonical: "/" },
  openGraph: { type: "website", siteName: "STATIX", title: "STATIX", description: "Four products. One system. Drop 001, numbered run.", url: "/", images: "/assets/speaker.jpg" },
};

export default async function Landing() {
  // read here, not at module load, so `next dev` shows HTML edits on refresh (a build still reads it once)
  let markup = readFileSync(file, "utf8");
  // the catalog's Shop link goes right after each Drop 001 link (menu, hero, footer)
  if (catalogOn()) markup = markup
    .replace('<a class="fan-item fan-item--page fan-item--login"', '<a class="fan-item fan-item--page" href="/shop" style="--i:4"><span class="fan-label">Shop</span></a><a class="fan-item fan-item--page fan-item--login"')
    .replace('style="--i:4"><span class="fan-label">Log in', 'style="--i:5"><span class="fan-label">Log in')
    .replace('<a class="nav-link nav-link--page" href="/drop/001">Drop 001</a>', '$&<a class="nav-link nav-link--page" href="/shop">Shop</a>')
    .replace('<a href="/drop/001">Drop 001</a>', '$&<a href="/shop">Shop</a>');
  // signed in: both "Log in" links (menu and hero) point to the account instead. shortcut: English only, like the rest of the landing; this makes the landing render per request
  if (await currentAccount()) markup = markup.replaceAll('href="/login"', 'href="/account"').replaceAll("<span>Log in</span>", "<span>Account</span>").replaceAll('<span class="fan-label">Log in</span>', '<span class="fan-label">Account</span>');
  return (
    <>
      <div style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: markup }} />
      <Script src="/landing.js" strategy="afterInteractive" />
    </>
  );
}
