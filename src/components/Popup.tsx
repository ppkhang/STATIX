"use client";

import { useEffect, useRef } from "react";
import styles from "./popup.module.css";
import forms from "./auth.module.css";

/** A button that opens a modal card. `startOpen` is for a page that arrives mid-task (a code was just sent). */
export default function Popup({ button, title, close, startOpen, children }: {
  button: string; title: string; close: string; startOpen?: boolean; children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (startOpen && !ref.current?.open) ref.current?.showModal();
    // the task is done (the page came back without it, e.g. after the code was accepted): put the card away
    if (!startOpen && asked.current) ref.current?.close();
    asked.current = Boolean(startOpen);
  }, [startOpen]);
  return (
    <>
      <button type="button" className={styles.open} onClick={() => ref.current?.showModal()}>{button}</button>
      {/* a click on the dim backdrop lands on the dialog itself, not on the card inside it */}
      <dialog ref={ref} className={styles.dialog} aria-labelledby="popup-title" onClick={(event) => { if (event.target === ref.current) ref.current.close(); }}>
        <div className={styles.head}>
          <h2 id="popup-title">{title}</h2>
          <button type="button" className={styles.x} aria-label={close} onClick={() => ref.current?.close()}>×</button>
        </div>
        <div className={`${styles.body} ${forms.inCard}`}>{children}</div>
      </dialog>
    </>
  );
}
