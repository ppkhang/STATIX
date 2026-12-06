"use client";

import { logout } from "@/lib/auth-actions";

/** Logs out, then loads the landing fresh, so its intro plays (art-flight.js only plays it on a full load, not on Next's soft redirect). */
export default function LogoutForm({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <form action={async () => { await logout(); window.location.assign("/"); // eslint-disable-line @next/next/no-location-assign-relative-destination -- a full load on purpose }}>
      <button type="submit" className={className}>{children}</button>
    </form>
  );
}
