"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import styles from "./shell.module.css";

/** A header button with a small menu under it (links, or a form). Lights up inside its `within` sections; closes on any click inside it, outside, or Escape. */
const LEAVE_MS = 200;

export default function HeaderMenu({ label, within, children }: { label: string; within: string[]; children: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false); // the exit plays, then the panel goes (as long as `away` in shell.module.css)
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState<"left" | "right">("right"); // the edge of the button the panel hangs from
  const inside = within.some((section) => path === section || path.startsWith(`${section}/`));

  // collisions: the panel hangs from the button's edge on the side of the window the button is on, then is nudged back inside the window
  useLayoutEffect(() => {
    const el = panel.current;
    if (!open || !el) return;
    el.style.translate = "";
    const { left, right } = el.getBoundingClientRect();
    const room = document.documentElement.clientWidth - 8;
    const shift = left < 8 ? 8 - left : right > room ? room - right : 0;
    if (shift) el.style.translate = `${shift}px 0`;
  }, [open, side]);
  const show = () => {
    const at = box.current?.getBoundingClientRect();
    if (at) setSide(at.left + at.width / 2 < document.documentElement.clientWidth / 2 ? "left" : "right");
    setOpen(true);
  };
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
        aria-current={inside ? "true" : undefined} onClick={() => (open ? close() : show())}>{label}</button>
      {open && <div className={styles.menuPanel} ref={panel} data-side={side} data-leaving={leaving ? "" : undefined} onClick={close}>{children}</div>}
    </div>
  );
}
