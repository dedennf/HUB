'use client';
import { useState, useTransition } from 'react';
import { undoImport } from './actions';

/** Membatalkan satu impor butuh dua ketukan, supaya tidak terhapus tidak sengaja. */
export function UndoImportButton({ id, count }: { id: string; count: number }) {
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  if (msg) return <span role="status" className="text-[12px] text-muted">{msg}</span>;
  return confirm ? (
    <span className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn btn-danger min-h-11 px-3 text-[13px]" disabled={busy}
        onClick={() => start(async () => { const r = await undoImport(id); setMsg(r.message); })}>{busy ? 'Menghapus...' : `Ya, hapus ${count} transaksi`}</button>
      <button type="button" className="btn min-h-11 px-3 text-[13px]" onClick={() => setConfirm(false)}>Tidak</button>
    </span>
  ) : (
    <button type="button" className="min-h-11 px-1 text-[13px] font-semibold text-danger-fg" onClick={() => setConfirm(true)}>Batalkan impor</button>
  );
}
