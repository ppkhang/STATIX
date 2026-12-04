"use client";

import dynamic from "next/dynamic";
import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { saveAddress, type AddressState } from "@/lib/checkout-actions";
import type { Address } from "@/lib/checkout-rules";
import { PROVINCES } from "@/lib/vn-places";
import type { Pin } from "./AddressMap";
import waitlist from "./waitlist.module.css";
import styles from "./checkout.module.css";

// Leaflet touches `window` when it loads, so the map is client-only and arrives when asked for
const AddressMap = dynamic(() => import("./AddressMap"), { ssr: false });

type Saved = Address & { lat?: number | null; lng?: number | null };

/** `id` is for the address book: the address being edited, or "new". It also turns the map on. Checkout leaves it out. */
export default function AddressForm({ saved, id }: { saved: Saved | null; id?: string }) {
  const t = useTranslations("checkout");
  const [state, run, pending] = useActionState<AddressState, FormData>(saveAddress, {});
  const value = (name: keyof Address) => state.values?.[name] ?? saved?.[name] ?? "";
  const [province, setProvince] = useState(value("province"));
  const [ward, setWard] = useState(value("ward"));
  const [pin, setPin] = useState<Pin | null>(saved?.lat != null && saved?.lng != null ? { lat: saved.lat, lng: saved.lng } : null);
  const [mapOpen, setMapOpen] = useState(false);
  const [mapKey, setMapKey] = useState(0);

  const wards = PROVINCES.find(([name]) => name === province)?.[1] ?? [];
  // an address saved before the pickers can be outside the lists: keep it as an option, so editing does not blank it
  const provinces = PROVINCES.some(([name]) => name === province) || !province ? PROVINCES.map(([name]) => name) : [province, ...PROVINCES.map(([name]) => name)];
  const wardList = !ward || wards.includes(ward) ? wards : [ward, ...wards];

  function locate() {
    navigator.geolocation?.getCurrentPosition((at) => { setPin({ lat: at.coords.latitude, lng: at.coords.longitude }); setMapKey((key) => key + 1); });
  }

  return (
    <form action={run} className={styles.address} noValidate>
      {id && <><input type="hidden" name="from" value="book" /><input type="hidden" name="id" value={id} /></>}
      {id && <><input type="hidden" name="lat" value={pin?.lat ?? ""} /><input type="hidden" name="lng" value={pin?.lng ?? ""} /></>}
      <label>
        <span>{t("field.recipient")}</span>
        <input name="recipient" autoComplete="name" required maxLength={120} defaultValue={value("recipient")} aria-describedby="address-error" />
      </label>
      <label>
        <span>{t("field.receiverPhone")}</span>
        <input name="receiverPhone" type="tel" autoComplete="tel" required maxLength={120} defaultValue={value("receiverPhone")} aria-describedby="address-error" />
      </label>
      <label>
        <span>{t("field.province")}</span>
        <select name="province" autoComplete="address-level1" required value={province} onChange={(event) => { setProvince(event.target.value); setWard(""); }} aria-describedby="address-error">
          <option value="">{t("choose")}</option>
          {provinces.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      <label>
        <span>{t("field.ward")}</span>
        <select name="ward" autoComplete="address-level3" required value={ward} disabled={!province} onChange={(event) => setWard(event.target.value)} aria-describedby="address-error">
          <option value="">{t("choose")}</option>
          {wardList.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      <label className={styles.wide}>
        <span>{t("field.street")}</span>
        <input name="street" autoComplete="street-address" required maxLength={120} defaultValue={value("street")} aria-describedby="address-error" />
      </label>

      {id && (
        <div className={`${styles.wide} ${styles.mapBar}`}>
          <button type="button" className={styles.release} aria-expanded={mapOpen} onClick={() => setMapOpen(!mapOpen)}>{t(mapOpen ? "hideMap" : pin ? "showPin" : "pickOnMap")}</button>
          {mapOpen && <button type="button" className={styles.release} onClick={locate}>{t("useLocation")}</button>}
          {pin && <button type="button" className={styles.release} onClick={() => { setPin(null); setMapKey((key) => key + 1); }}>{t("removePin")}</button>}
          {pin && !mapOpen && <span className={styles.mapNote}>{t("pinSaved")}</span>}
        </div>
      )}
      {id && mapOpen && (
        <div className={styles.wide}>
          <AddressMap key={mapKey} pin={pin} onPick={setPin} label={t("mapLabel")} />
        </div>
      )}

      <button type="submit" className={`${waitlist.primary} ${styles.wide}`} disabled={pending}>{t("saveAddress")}</button>
      <p id="address-error" role="alert" className={`${styles.error} ${styles.wide}`}>{state.error ? t(`addressError.${state.error}`) : ""}</p>
    </form>
  );
}
