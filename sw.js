// CR Telecom Consulta — service worker (permite instalar como app e receber notificações da pré-venda).
// Página: rede com tempo máximo (3,5 s) e, se a rede for fraca ou não houver, abre logo a cópia guardada.
// Bibliotecas (Leaflet…) e mosaicos dos mapas já vistos ficam guardados para funcionar sem rede. Dados: ver offline.js na página.
const CACHE = "cr-consulta-v54";
const MAPAS = "cr-mapas-v1", MAPAS_MAX = 2500;
const LIBS = "cr-libs-v1";   // bibliotecas numa cache própria: antes apagavam-se a cada versão nova e, sem rede, os mapas não abriam
const LIBS_URL = ["https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js", "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js"];
const guardarLibs = () => caches.open(LIBS).then((c) => Promise.allSettled(LIBS_URL.map((x) => c.match(x).then((m) => m || c.add(x)))));
const BASE = ["./", "./index.html", "./manifest.webmanifest?v=2", "./icon-192.png", "./icon-512.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE.map((x) => new Request(x, { cache: "reload" })))).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== MAPAS && k !== LIBS).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
  guardarLibs().catch(() => {});
});
const TEMPO = 3500;
function comTempo(p, ms) { return new Promise((ok, ko) => { const t = setTimeout(() => ko(new Error("tempo")), ms); p.then((r) => { clearTimeout(t); ok(r); }, (e) => { clearTimeout(t); ko(e); }); }); }
const ehMapa = (u) => /arcgisonline\.com|tile\.openstreetmap\.org|basemaps\.cartocdn\.com|server\.arcgis/.test(u.hostname);
const ehLib = (u) => /cdnjs\.cloudflare\.com|unpkg\.com|cdn\.jsdelivr\.net/.test(u.hostname);
async function aparar() { try { const c = await caches.open(MAPAS), ks = await c.keys(); for (let i = 0; i < ks.length - MAPAS_MAX; i++) await c.delete(ks[i]); } catch (_) {} }
self.addEventListener("fetch", (e) => {
  const r = e.request; if (r.method !== "GET") return;
  const u = new URL(r.url);
  if (ehMapa(u) || ehLib(u)) {   // cópia primeiro (mosaicos e bibliotecas não mudam); se não houver, rede e guarda
    e.respondWith(caches.open(ehMapa(u) ? MAPAS : LIBS).then((c) => c.match(r).then((m) => m || fetch(r).then((resp) => {
      if (resp.ok || resp.type === "opaque") { c.put(r, resp.clone()); if (ehMapa(u) && Math.random() < 0.05) aparar(); }
      return resp; }))));
    return;
  }
  // "no-cache": confirma sempre com o GitHub se há versão nova (senão o Chrome servia a antiga até 10 min)
  if (u.origin !== self.location.origin) return;  // Supabase: direto à rede (a página guarda a sua cópia dos dados)
  const rede = fetch(r, { cache: "no-cache" }).then((resp) => { if (resp.ok) { const cp = resp.clone(); caches.open(CACHE).then((c) => c.put(r, cp)); } return resp; });
  e.respondWith(comTempo(rede, TEMPO).catch(() => caches.match(r).then((m) => m || caches.match("./index.html")).then((m) => m || rede)));
  e.waitUntil(rede.catch(() => {}));   // mesmo que abra a cópia, a versão nova fica guardada para a próxima vez
});

// ---------- notificações da pré-venda (enviadas pela função "prevenda" do Supabase)
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: "CR Telecom", body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "CR Telecom · Pré-venda", {
    body: d.body || "", tag: d.tag || undefined, renotify: !!d.tag, icon: "./icon-192.png", badge: "./icon-192.png",
    data: { url: d.url || "./" }, vibrate: [120, 60, 120],
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "./", self.registration.scope).href;
  const id = (/#pv=([0-9a-f-]{36})/i.exec(url) || [])[1];
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
    for (const c of cs) if (c.url.startsWith(self.registration.scope)) { c.postMessage({ pv: id }); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
