/* Service worker – PDI Nord-Kivu (CNR). À déposer à côté de index.html.
   Changez VERSION à chaque mise à jour de index.html pour forcer le rafraîchissement. */
const VERSION = 'pdi-nk-app-v1';
const TILES = 'pdi-nk-tuiles-v1';
const MAX_TILES = 3000;
const SHELL = [
  './',
  './index.html',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => Promise.all(SHELL.map(u =>
    c.add(new Request(u, u.startsWith('http') ? {mode: 'cors'} : {})).catch(() => null)))));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && k !== TILES).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

let putCount = 0;
async function trimTiles() {
  const c = await caches.open(TILES); const ks = await c.keys();
  for (let i = 0; i < ks.length - MAX_TILES; i++) await c.delete(ks[i]);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Ne jamais mettre en cache les échanges avec Google Apps Script
  if (/script\.google(usercontent)?\.com$/.test(url.hostname)) return;

  // Tuiles OpenStreetMap : cache d'abord (seulement les tuiles déjà consultées)
  if (url.hostname === 'tile.openstreetmap.org') {
    e.respondWith(caches.open(TILES).then(async c => {
      const hit = await c.match(req); if (hit) return hit;
      try {
        const r = await fetch(req);
        if (r.ok || r.type === 'opaque') { c.put(req, r.clone()); if (++putCount % 50 === 0) trimTiles(); }
        return r;
      } catch (err) { return new Response('', {status: 504}); }
    }));
    return;
  }

  // Bibliothèque Leaflet : cache d'abord
  if (url.hostname === 'unpkg.com') {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => {
      if (r.ok) caches.open(VERSION).then(c => c.put(req, r.clone()));
      return r;
    })));
    return;
  }

  // Page de l'application : réseau d'abord (mises à jour), cache si hors-ligne ou réseau trop lent
  if (url.origin === location.origin) {
    e.respondWith((async () => {
      const c = await caches.open(VERSION);
      try {
        const r = await Promise.race([fetch(req), new Promise((_, rej) => setTimeout(() => rej(new Error('lent')), 6000))]);
        if (r.ok) c.put(req, r.clone());
        return r;
      } catch (err) {
        return (await c.match(req, {ignoreSearch: true})) ||
               (req.mode === 'navigate' ? ((await c.match('./index.html')) || (await c.match('./'))) : null) ||
               new Response('Hors-ligne', {status: 503});
      }
    })());
  }
});
