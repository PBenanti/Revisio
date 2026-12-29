"use client";

import { useEffect } from "react";

// Registra il service worker solo nella build di produzione: in sviluppo le copie salvate confondono.
export default function Install() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);
  return null;
}
