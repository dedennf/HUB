'use client';
import { AlertTriangle, Download, FileSpreadsheet, Upload } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { formatRp } from '@/lib/format';
import type { ParsedRow } from '@/lib/tx-import';
import { commitImport, previewImport } from './actions';

const KIND: Record<string, { label: string; cls: string }> = {
  expense: { label: 'Keluar', cls: 'bg-danger-bg text-danger-fg' },
  income: { label: 'Masuk', cls: 'bg-accent-soft text-accent-strong' },
  transfer: { label: 'Transfer', cls: 'bg-bg text-fg' },
  lend: { label: 'Pinjamkan', cls: 'bg-warn-bg text-warn-fg' },
  collect: { label: 'Pengembalian', cls: 'bg-warn-bg text-warn-fg' },
  borrow: { label: 'Pinjam', cls: 'bg-warn-bg text-warn-fg' },
  repay: { label: 'Bayar utang', cls: 'bg-warn-bg text-warn-fg' },
};
const LOAN_WHO: Record<string, string> = { lend: 'Piutang ke', collect: 'Piutang dari', borrow: 'Utang ke', repay: 'Utang ke' };
const dmy = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '?');

/** D-73: unduh template, unggah, pratinjau, lalu simpan baris yang dicentang sekaligus. */
export function ImportFlow() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ fileName: string; rows: ParsedRow[] } | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();

  const read = () => start(async () => {
    if (!file) return;
    setMsg(null); setPreview(null);
    const fd = new FormData();
    fd.set('file', file);
    const r = await previewImport(fd);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setPreview({ fileName: r.fileName, rows: r.rows });
    // baris tanpa galat dicentang, kecuali yang mungkin sudah tercatat
    setPicked(new Set(r.rows.filter((x) => !x.errors.length && !x.warnings.some((w) => w.startsWith('mungkin sudah'))).map((x) => x.line)));
  });

  const chosen = useMemo(() => (preview?.rows ?? []).filter((r) => picked.has(r.line) && !r.errors.length), [preview, picked]);
  const totals = useMemo(() => ({
    expense: chosen.filter((r) => r.kind === 'expense').reduce((n, r) => n + (r.amount ?? 0), 0),
    income: chosen.filter((r) => r.kind === 'income').reduce((n, r) => n + (r.amount ?? 0), 0),
    loans: chosen.filter((r) => r.kind && LOAN_WHO[r.kind]).length,
  }), [chosen]);
  const bad = preview?.rows.filter((r) => r.errors.length).length ?? 0;

  const save = () => start(async () => {
    if (!preview || !chosen.length) return;
    const r = await commitImport({
      fileName: preview.fileName,
      rows: chosen.map(({ line, date, time, kind, amount, account_id, to_account_id, category_id, note, person }) => ({ line, date, time, kind, amount, account_id, to_account_id, category_id, note, person })),
    });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: `${r.count} transaksi tersimpan. Saldo akun sudah diperbarui. Kalau ada yang keliru, batalkan dari Riwayat impor di bawah.` });
    setPreview(null); setFile(null);
    router.refresh();
  });

  const toggle = (line: number) => setPicked((s) => { const n = new Set(s); if (n.has(line)) n.delete(line); else n.add(line); return n; });

  return (
    <div className="flex flex-col gap-4">
      <section className="card flex flex-col gap-3 p-4">
        <h2 className="h-section">1. Unduh template</h2>
        <p className="text-[13px] text-muted">Template berisi pilihan akun dan kategorimu sendiri. Bisa diisi di Excel, Google Sheets, atau Numbers di iPhone.</p>
        <a href="/api/keuangan/impor/template" download className="btn inline-flex items-center justify-center gap-2 self-start">
          <Download size={18} aria-hidden="true" />Unduh template Excel
        </a>
      </section>

      <section className="card flex flex-col gap-3 p-4">
        <h2 className="h-section">2. Unggah file yang sudah diisi</h2>
        <label className="flex min-h-24 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line px-4 py-4 text-center hover:border-accent">
          <FileSpreadsheet size={26} strokeWidth={1.6} className="text-accent" aria-hidden="true" />
          <span className="text-[14px] font-semibold">{file ? file.name : 'Pilih file .xlsx atau .csv'}</span>
          <span className="text-[12px] text-muted">Maksimal 500 baris, 2 MB</span>
          <input type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only"
            onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); setMsg(null); }} />
        </label>
        <button type="button" className="btn btn-primary inline-flex items-center justify-center gap-2" disabled={!file || busy} onClick={read}>
          <Upload size={18} aria-hidden="true" />{busy && !preview ? 'Membaca file...' : 'Baca dan tampilkan pratinjau'}
        </button>
        {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-[13px] ${msg.ok ? 'text-positive' : 'text-danger-fg'}`}>{msg.text}</p>}
      </section>

      {preview && (
        <section aria-label="Pratinjau impor" className="flex flex-col gap-3">
          <div className="card flex flex-col gap-1 p-4">
            <h2 className="h-section">3. Periksa lalu simpan</h2>
            <p className="text-[13px]">
              {preview.rows.length} baris dibaca dari <span className="font-semibold">{preview.fileName}</span>.
              {bad ? <span className="text-danger-fg"> {bad} baris bermasalah dan tidak akan disimpan.</span> : null}
            </p>
            <p className="text-[13px] text-muted">Dipilih {chosen.length} · keluar {formatRp(totals.expense)} · masuk {formatRp(totals.income)}{totals.loans ? ` · ${totals.loans} baris pinjam-meminjam (menggeser saldo, tidak dihitung sebagai pengeluaran atau pemasukan)` : ''}. Tidak ada yang tersimpan sebelum kamu menekan Simpan.</p>
          </div>
          <ul className="card rows overflow-hidden">
            {preview.rows.map((r) => {
              const k = r.kind ? KIND[r.kind] : null;
              const canPick = !r.errors.length;
              return (
                <li key={r.line} className={`flex gap-3 px-4 py-3 ${canPick ? '' : 'bg-danger-bg/40'}`}>
                  <input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-[var(--accent)]" checked={canPick && picked.has(r.line)} disabled={!canPick}
                    onChange={() => toggle(r.line)} aria-label={`Simpan baris ${r.line}`} />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
                      <span className="text-muted">Baris {r.line} · {dmy(r.date)} {r.time !== '12:00' ? r.time : ''}</span>
                      {k && <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${k.cls}`}>{k.label}</span>}
                      <span className="num ml-auto font-bold">{r.amount ? formatRp(r.amount) : '?'}</span>
                    </span>
                    <span className="block truncate text-[14px] font-semibold">
                      {r.labels.account ?? '?'}{r.kind === 'transfer' ? ` → ${r.labels.to_account ?? '?'}` : ''}{r.labels.category ? ` · ${r.labels.category}` : ''}
                      {r.kind && LOAN_WHO[r.kind] ? ` · ${LOAN_WHO[r.kind]} ${r.person ?? '?'}` : ''}
                    </span>
                    {r.note && <span className="block truncate text-[12px] text-muted">{r.note}</span>}
                    {r.errors.map((e) => <span key={e} className="block text-[12px] text-danger-fg">Tidak bisa disimpan: {e}</span>)}
                    {r.warnings.map((w) => (
                      <span key={w} className="flex items-start gap-1 text-[12px] text-warn-fg"><AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />{w}</span>
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn btn-primary" disabled={busy || !chosen.length} onClick={save}>{busy ? 'Menyimpan...' : `Simpan ${chosen.length} transaksi`}</button>
            <button type="button" className="btn" disabled={busy} onClick={() => { setPreview(null); setFile(null); }}>Batal</button>
          </div>
          <p className="text-[12px] text-muted">Baris bertanda &ldquo;mungkin sudah tercatat&rdquo; sengaja tidak dicentang. Centang bila memang transaksi berbeda. <Link href="/keuangan?tab=transaksi" className="font-semibold text-accent-strong">Lihat transaksi</Link></p>
        </section>
      )}
    </div>
  );
}
