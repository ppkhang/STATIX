"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import styles from "./shell.module.css";

/** A header button with a small menu under it (links, or a form). Lights up inside its `within` sections; closes on any click inside it, outside, or Escape. */
const LEAVE_MS = 200;

export default function HeaderMenu({ label, within, children }: { label: string; within: string[]; children: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false); // the exit plays, then the panel goes (as long as `away` in shell.module.css)
  const box = useRef<HTMLDivElement>(null);
  const inside = within.some((section) => path === section || path.startsWith(`${section}/`));

  const close = () => { setLeaving(true); };
  useEffect(() => {
    if (!leaving) return;
    const done = setTimeout(() => { setOpen(false); setLeaving(false); }, LEAVE_MS);
    return () => clearTimeout(done);
  }, [leaving]);
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) close(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc); };
  }, [open]);

  return (
    <div className={styles.menu} ref={box}>
      <button type="button" className={styles.menuButton} aria-expanded={open} aria-haspopup="true"
        aria-current={inside ? "true" : undefined} onClick={() => (open ? close() : setOpen(true))}>{label}</button>
      {open && <div className={styles.menuPanel} data-leaving={leaving ? "" : undefined} onClick={close}>{children}</div>}
    </div>
  );
}
