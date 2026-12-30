// Revisio: conserva l'interfaccia per aprire l'app installata anche senza rete o a server fermo.
// I documenti restano in IndexedDB e non passano da qui.
const CACHE = "revisio-v2";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  // Le pagine riservate di Firebase (/__/…: configurazione e accesso) non vanno conservate,
  // e la versione pubblicata va sempre chiesta alla rete.
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/__/") || url.pathname === "/version.json") return;
  const store = response => {
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE).then(cache => cache.put(request, copy)));
    }
    return response;
  };
  // I file di build hanno un nome che cambia a ogni versione: la copia salvata è sempre valida.
  if (url.pathname.includes("/_next/static/")) {
    event.respondWith(caches.match(request).then(hit => hit ?? fetch(request).then(store)));
    return;
  }
  // Tutto il resto: prima la rete, per ricevere gli aggiornamenti; la copia solo se la rete manca.
  event.respondWith(fetch(request).then(store).catch(async () => {
    const hit = await caches.match(request) ?? (request.mode === "navigate" ? await caches.match(self.registration.scope) : undefined);
    return hit ?? Response.error();
  }));
});
