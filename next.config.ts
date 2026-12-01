import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

// shortcut: no full Content-Security-Policy, only the rule against framing: the landing's raw HTML and inline script
// would need nonces. Add one once the landing is ported to components.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  // preference and invite links carry their token in the address: other sites get only the origin
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
  // production only; no preload or includeSubDomains, which are hard to take back
  ...(process.env.NODE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=15552000" }] : []),
];

// cacheComponents is off for now: store pages are mostly live data (stock, holds, countdown).
const nextConfig: NextConfig = {
  poweredByHeader: false,
  headers: async () => [{ source: "/:path*", headers: securityHeaders }],
};

export default createNextIntlPlugin()(nextConfig);
