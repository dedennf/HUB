import { CheckCircle2, Circle } from 'lucide-react';
import Link from 'next/link';
import { AskRaButton } from '@/components/ra/AskRaButton';
import type { SupervisionItemView } from '@/lib/thesis/store';

/**
 * Poin revisi bimbingan di halaman ubah bimbingan (D-85). Pemecahan jadi tugas lewat Ra,
 * supaya pengguna melihat kartu konfirmasi berisi semua tugas sebelum disimpan.
 */
export function SupervisionItems({ id, metOn, items, pending }: { id: string; metOn: string | null; items: SupervisionItemView[]; pending: number }) {
  const done = items.filter((x) => x.done).length;
  const ask = `Pecah poin bimbingan${metOn ? ` tanggal ${metOn}` : ' ini'} jadi tugas revisi (id ${id})`;
  return (
    <section className="card p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="h-section">Poin revisi</h2>
        {items.length > 0 && <span className="text-[12px] font-semibold text-muted">{done} dari {items.length} selesai</span>}
      </div>
      {items.length > 0 && (
        <ul className="rows -mx-4 mb-3 border-y border-line">
          {items.map((x, i) => (
            <li key={`${x.task_id ?? i}`} className="flex items-start gap-3 px-4 py-2.5">
              {x.done ? <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-accent" aria-label="Selesai" /> : <Circle size={18} className="mt-0.5 shrink-0 text-muted" aria-label="Belum selesai" />}
              <span className="min-w-0 flex-1 text-[14px]">
                {x.task_id && x.task_title ? <Link href={`/catat/tugas/${x.task_id}?kembali=/catat/bimbingan/${id}`} className={`hover:text-accent ${x.done ? 'text-muted line-through' : ''}`}>{x.text}</Link>
                  : <span className={x.done ? 'text-muted line-through' : ''}>{x.text}</span>}
                <span className="block text-[12px] text-muted">{[x.chapter_label, x.task_id && !x.task_title ? 'tugasnya sudah dihapus' : ''].filter(Boolean).join(' · ') || 'Tanpa bab'}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {pending > 0 ? (
        <>
          <p className="mb-3 text-[13px] text-muted">{pending} poin di catatan ini belum jadi tugas. Ra akan merapikannya jadi tugas dengan tenggat sehari sebelum bimbingan berikutnya, lalu menunggu persetujuanmu.</p>
          <AskRaButton text={ask}>Pecah jadi tugas lewat Ra</AskRaButton>
        </>
      ) : <p className="text-[13px] text-muted">{items.length ? 'Semua poin sudah jadi tugas.' : 'Tulis poin bimbingan di atas (satu poin per baris), simpan, lalu pecah jadi tugas.'}</p>}
    </section>
  );
}
