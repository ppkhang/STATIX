"use client";

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import styles from "./checkout.module.css";

export type Pin = { lat: number; lng: number };
const VIETNAM: [number, number] = [16.2, 106.2];

/**
 * Click the map to drop a pin. Leaflet is loaded here and only when the map is opened, so it never runs on the server
 * and the OpenStreetMap tiles (which see the visitor's IP) are only asked for by someone who wants the map.
 */
export default function AddressMap({ pin, onPick, label }: { pin: Pin | null; onPick: (pin: Pin) => void; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const pick = useRef(onPick);
  useEffect(() => { pick.current = onPick; });
  const start = useRef(pin); // where the map opens; later pins come from clicks, so the map is not rebuilt for them
  const marker = useRef<import("leaflet").CircleMarker | null>(null);

  useEffect(() => {
    let map: import("leaflet").Map | undefined;
    let gone = false;
    import("leaflet").then((L) => {
      if (gone || !box.current) return;
      const from = start.current;
      map = L.map(box.current, { center: from ? [from.lat, from.lng] : VIETNAM, zoom: from ? 16 : 5 });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);
      // a circle, not the default marker: the default's image paths do not survive a bundler
      const style = { radius: 11, color: "#0B0A0F", weight: 4, fillColor: "#B9A4FF", fillOpacity: 1 };
      const put = (lat: number, lng: number) => {
        if (marker.current) marker.current.setLatLng([lat, lng]);
        else marker.current = L.circleMarker([lat, lng], style).addTo(map!);
      };
      if (from) put(from.lat, from.lng);
      map.on("click", (event) => { put(event.latlng.lat, event.latlng.lng); pick.current({ lat: event.latlng.lat, lng: event.latlng.lng }); });
    });
    return () => { gone = true; marker.current = null; map?.remove(); };
  }, []);

  return <div ref={box} className={styles.map} role="application" aria-label={label} />;
}
