// Service worker Kompas. Tidak meng-cache apa pun (data selalu segar dari server).
// Fase 6: menerima push (SPEC 9) dan membuka url dari payload saat notifikasi diketuk.
// D-76: tombol aksi (+250 mL, Akhiri puasa) dikirim ke /api/makan/aksi. D-79: Sudah makan (id slot rencana ada di url). Browser tanpa dukungan tombol (iPhone) cukup mengetuk notifikasi.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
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
