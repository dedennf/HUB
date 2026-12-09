// Service worker Kompas.
// Fase 6: menerima push (SPEC 9) dan membuka url dari payload saat notifikasi diketuk.
// D-76: tombol aksi (+250 mL, Akhiri puasa) dikirim ke /api/makan/aksi. D-79: Sudah makan (id slot rencana ada di url). Browser tanpa dukungan tombol (iPhone) cukup mengetuk notifikasi.
// D-82: mode offline minimal, hanya baca.
//   - Aset build (/_next/static, ikon, brand) disimpan cache-first. Namanya berisi hash, jadi tidak pernah basi.
//   - Halaman dibuka network-first. Salinan halaman terakhir yang berhasil dibuka disimpan (maks 40) dan dipakai saat tidak ada sinyal.
//   - Bila halaman belum pernah dibuka, tampil /offline.html.
//   - API, server action, dan permintaan selain GET tidak pernah di-cache. Keluar akun atau sesi habis menghapus salinan halaman.
const STATIC = 'kompas-static-v1';
const PAGES = 'kompas-pages-v1';
const KEEP = [STATIC, PAGES];
const MAX_PAGES = 40;
const MAX_STATIC = 400;
const NO_CACHE = ['/api/', '/auth/', '/login', '/dev/'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(STATIC).then((c) => c.addAll(['/offline.html', '/icon-192.png'])).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function trim(name, max) {
  const c = await caches.open(name);
  const keys = await c.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) await c.delete(k);
}

const isStatic = (url) => url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/brand/') || /^\/(icon|apple-touch|favicon)/.test(url.pathname) || url.pathname === '/manifest.json';

async function staticFirst(req) {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) {
    const c = await caches.open(STATIC);
    await c.put(req, res.clone());
    trim(STATIC, MAX_STATIC);
  }
  return res;
}

async function pageNetworkFirst(req, url) {
  const key = url.pathname + url.search;
  try {
    const res = await fetch(req);
    const c = await caches.open(PAGES);
    if (res.ok && !res.redirected && (res.headers.get('content-type') || '').includes('text/html')) {
      await c.delete(key); // urutan masuk menjadi urutan terakhir dibuka
      await c.put(key, res.clone());
      trim(PAGES, MAX_PAGES);
    }
    return res;
  } catch {
    const c = await caches.open(PAGES);
    const hit = (await c.match(key)) || (await c.match(url.pathname));
    if (hit) return hit;
    return (await caches.match('/offline.html')) || Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.method === 'POST' && url.pathname === '/auth/signout') {
    event.waitUntil(caches.delete(PAGES));
    return;
  }
  if (req.method !== 'GET') return;
  // halaman masuk dibuka (keluar akun atau sesi habis): salinan data lama tidak boleh tertinggal.
  // Pengalihan navigasi tidak terbaca service worker, jadi patokannya halaman tujuan.
  if (req.mode === 'navigate' && url.pathname.startsWith('/login')) { event.waitUntil(caches.delete(PAGES)); return; }
  if (isStatic(url)) { event.respondWith(staticFirst(req)); return; }
  if (req.mode === 'navigate' && !NO_CACHE.some((p) => url.pathname.startsWith(p))) {
    event.respondWith(pageNetworkFirst(req, url));
  }
});

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: 'Kompas', body: event.data ? event.data.text() : '' }; }
  const title = data.title || 'Kompas';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag || undefined,
    data: { url: data.url || '/' },
    actions: Array.isArray(data.actions) ? data.actions.slice(0, 2) : undefined,
    lang: 'id',
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  if (event.action === 'water_250' || event.action === 'end_fast' || event.action === 'meal_done') {
    event.waitUntil((async () => {
      try {
        const r = await fetch('/api/makan/aksi', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: event.action, item: new URL(target).searchParams.get('item') }) });
        if (r.ok) {
          const ACK = { water_250: ['Tercatat: air 250 mL', ''], end_fast: ['Puasa diakhiri', 'Selamat makan.'], meal_done: ['Makan tercatat', 'Sesuai rencana. Selamat makan.'] }[event.action];
          await self.registration.showNotification(ACK[0], { body: ACK[1], icon: '/icon-192.png', tag: 'nutrition-ack', data: { url: '/makan' } });
          return;
        }
      } catch { /* jatuh ke membuka app */ }
      await self.clients.openWindow(target);
    })());
    return;
  }
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin) {
        await c.focus();
        if ('navigate' in c) await c.navigate(target);
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
