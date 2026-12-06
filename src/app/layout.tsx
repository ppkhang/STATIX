import type { Metadata } from "next";
import Script from "next/script";
import { NextIntlClientProvider } from "next-intl";
import ArtFlightScript from "@/components/ArtFlightScript";
import ConsentBanner from "@/components/ConsentBanner";
import "./globals.css";

export const metadata: Metadata = {
  // share images and canonical links need the site's own address; set APP_URL for the build too
  metadataBase: process.env.APP_URL ? new URL(process.env.APP_URL) : undefined,
  title: "STATIX",
  description: "Four products. One system. Drop 001, numbered run.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // art-flight.js marks <html> before React starts, so React is told to expect that
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <ArtFlightScript />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font -- fonts load from Google, as on the original landing page */}
        <link href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;900&family=Permanent+Marker&family=Tektur:wght@900&display=swap" rel="stylesheet" />
      </head>
      <body>
        <NextIntlClientProvider>
          {children}
          <ConsentBanner />
          <Script src="/inertia.js" strategy="afterInteractive" />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
