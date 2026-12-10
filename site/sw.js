// v3.20 (Nov 10, yoch-v26): branch lists fix
// v3.19 (Nov 10, yoch-v25): Compare either/or scenarios
// v3.18 (Nov 10, yoch-v24): Rami Levy branch price + Rami Levy branch list
// v3.17 (Nov 5, yoch-v23): Branch list
// v3.16 (Nov 5, yoch-v22): Compare page (/compare, network only — never stored as the app shell)
// v3.15 (Oct 30, yoch-v21): adding from the master list no longer jumps up to the list
// v3.14 (Oct 29, yoch-v20): multi-word picker search · price per unit · sort by unit price
// v3.13 (Oct 22, yoch-v19): Master list · the dot deletes a line · no Bought section
// v3.12b (Oct 20, yoch-v18): network-first app shell + reload open windows on update (phones were stuck on old copies)
// v3.12 (Oct 20, yoch-v16): edits close at midnight Israel time the night before pickup day (was: 1 day before, same hour); no (est.) tag
// v3.10 (Oct 19, yoch-v14): priority is High / Low only (tap toggles, new items Low, old Medium = Low)
// v3.11 (Oct 19, yoch-v15): "Fill Yochananof cart" only on the family list (hidden on test lists; server refuses others); new lines start at qty 1 (not for by-weight products)
// v3.8 (Oct 19, yoch-v12): Start order (live Mishor Adumim slots) · order status strip · Update order (diff) · Last order after the deadline
// v3.7 (Oct 19, yoch-v11): sync can no longer get stuck on "Syncing"/"Retrying" (settles sent changes; loads the list even if a send is refused)
// v3.6 (Oct 18, yoch-v10): after Add the new row lands fully in view on iPhone (keyboard-aware); mic stops on its own ~1.2 s after you stop talking
// v3.4 (Oct 18, yoch-v8): app icon = Yochananof logo (icons only, nothing else changed)
// v3.3 (Oct 17, yoch-v7): Fill Yochananof cart button + /review page (network only, never the app shell)
// v3.2 (Oct 17, yoch-v6): picker list visible on iPhone (no autofocus, list above search, visualViewport sizing, spinner/retry)
// v3.1 (yoch-v5): row prompt to pick the product, blank quantities, unit labels, self-update
importScripts("/config.js");
const CACHE = self.STORE.cacheVersion;
const SHELL = ["/", "/styles.css", "/app.js", "/yochananof-order.js", "/config.js", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/apple-touch-icon.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
    .then(() => self.clients.matchAll({ type: "window" })).then((cs) => Promise.all(cs.map((c) => c.navigate(c.url).catch(() => {})))));   // v3.12b: reload open windows onto the new version
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/") || url.pathname === "/catalog.json" || url.pathname.startsWith("/review") || url.pathname.startsWith("/compare")) return; // live data: network only
  const key = e.request.mode === "navigate" ? "/" : url.pathname;
  // stale-while-revalidate: open instantly from cache (spotty store wifi), refresh in background
  // v3.12b: network first (always the newest app), cache only when offline / the network takes over 4 s
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const net = fetch(e.request, { cache: "no-store" }).then((r) => { if (r.ok && !r.redirected) c.put(key, r.clone()); return r; });
    const slow = new Promise((res) => setTimeout(res, 4000)).then(() => c.match(key));
    try { const r = await Promise.race([net, slow]); if (r) return r; return await net; }
    catch { return (await c.match(key)) || Response.error(); }
  }));
});
