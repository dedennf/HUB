'use client';
import { WifiOff } from 'lucide-react';
import { useSyncExternalStore } from 'react';

const subscribe = (cb: () => void) => {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => { window.removeEventListener('online', cb); window.removeEventListener('offline', cb); };
};

/** Pita di atas konten saat perangkat tidak tersambung (D-82). Halaman yang tampil adalah salinan terakhir, hanya untuk dibaca. */
export function NetworkBanner() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  if (online) return null;
  return (
    <div role="status" className="mb-4 flex gap-3 rounded-2xl border border-warn-fg/30 bg-warn-bg p-3 text-[13px] text-warn-fg">
      <WifiOff size={18} strokeWidth={1.8} className="mt-0.5 shrink-0" aria-hidden="true" />
      <p>Tidak ada sinyal. Ini data terakhir yang tersimpan di perangkat, hanya untuk dibaca. Mencatat dan bertanya ke Ra menunggu sinyal kembali.</p>
    </div>
  );
}
