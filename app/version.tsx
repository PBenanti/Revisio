"use client";

import { useEffect, useState } from "react";
import { CircleCheck, CloudOff, RefreshCw } from "lucide-react";

const current = process.env.NEXT_PUBLIC_BUILD ?? "";

// Confronta la versione aperta con quella pubblicata (/version.json) e offre l'aggiornamento.
export default function Version() {
  const [state, setState] = useState<"checking" | "current" | "stale" | "unknown">("checking");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    const check = () => fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" })
      .then(response => response.ok ? response.json() : Promise.reject())
      .then(published => { if (live) setState(published.build === current ? "current" : "stale"); })
      .catch(() => { if (live) setState("unknown"); });
    const visible = () => { if (document.visibilityState === "visible") check(); };
    check();
    const interval = window.setInterval(check, 5 * 60_000);
    document.addEventListener("visibilitychange", visible);
    return () => { live = false; window.clearInterval(interval); document.removeEventListener("visibilitychange", visible); };
  }, []);

  async function update() {
    setBusy(true);
    try {
      // Aggiorna il service worker e svuota le copie salvate: il ricaricamento prende tutto dalla rete.
      const registrations = await navigator.serviceWorker?.getRegistrations() ?? [];
      await Promise.all(registrations.map(registration => registration.update().catch(() => {})));
      await Promise.all((await caches.keys()).map(key => caches.delete(key)));
    } catch {}
    location.reload();
  }

  if (state === "stale") return <button className="app-version stale" disabled={busy} onClick={update}
    title="È stata pubblicata una versione più recente. I documenti restano salvati.">
    <RefreshCw size={16} />{busy ? "Aggiornamento…" : "Aggiorna l’app"}
  </button>;
  if (state === "current") return <span className="app-version" title="Stai usando l’ultima versione pubblicata."><CircleCheck size={16} />Aggiornata</span>;
  if (state === "unknown") return <span className="app-version muted" title="Impossibile raggiungere il sito per verificare la versione."><CloudOff size={16} />Versione non verificata</span>;
  return null;
}
