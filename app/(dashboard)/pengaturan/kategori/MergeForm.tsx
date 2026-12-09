'use client';
import { useActionState, useState } from 'react';
import { mergeCategories, type SaveState } from '../actions';

type Cat = { id: string; name: string; kind: string; is_hidden: boolean };

/** Gabung dua kategori sejenis (D-81). Kategori tujuan hanya menampilkan jenis yang sama dengan kategori asal. */
export function MergeForm({ categories }: { categories: Cat[] }) {
  const [state, action, pending] = useActionState<SaveState, FormData>(mergeCategories, { ok: false });
  const [source, setSource] = useState('');
  const src = categories.find((c) => c.id === source);
  const targets = categories.filter((c) => src && c.kind === src.kind && c.id !== src.id);
  const label = (c: Cat) => `${c.name}${c.is_hidden ? ' (disembunyikan)' : ''}`;
  return (
    <form action={action} className="flex flex-col gap-3"
      onSubmit={(e) => { if (!confirm(`Gabungkan ${src?.name ?? 'kategori ini'} ke kategori tujuan? Semua transaksinya pindah dan kategori asal dihapus. Tindakan ini tidak bisa dibatalkan.`)) e.preventDefault(); }}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label>
          <span className="label">Kategori asal</span>
          <select name="source" className="input" required value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">Pilih kategori</option>
            <optgroup label="Pengeluaran">{categories.filter((c) => c.kind === 'expense').map((c) => <option key={c.id} value={c.id}>{label(c)}</option>)}</optgroup>
            <optgroup label="Pemasukan">{categories.filter((c) => c.kind === 'income').map((c) => <option key={c.id} value={c.id}>{label(c)}</option>)}</optgroup>
          </select>
        </label>
        <label>
          <span className="label">Gabung ke</span>
          <select key={source} name="target" className="input" required disabled={!src} defaultValue="">
            <option value="">{src ? 'Pilih kategori tujuan' : 'Pilih kategori asal dulu'}</option>
            {targets.map((c) => <option key={c.id} value={c.id}>{label(c)}</option>)}
          </select>
        </label>
      </div>
      <p className="text-[12px] text-muted">Transaksi dan tagihan pindah ke kategori tujuan. Nama kategori asal disimpan sebagai subkategori, kata kunci dan budget bulanannya dijumlahkan. Kategori bawaan tidak dihapus, hanya disembunyikan.</p>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={pending || !src}>{pending ? 'Menggabungkan...' : 'Gabungkan'}</button>
        {state.message && <span role="status" className={`text-[13px] ${state.ok ? 'text-positive' : 'text-negative'}`}>{state.message}</span>}
      </div>
    </form>
  );
}
