import Link from 'next/link';
import { addSubtask } from '@/app/(dashboard)/kuliah/actions';
import { TaskRow } from '@/components/ui/TaskRow';

type Sub = { id: string; title: string; status: string };

/** Daftar subtugas di halaman ubah tugas (D-81). Centang langsung menyimpan, judul membuka halaman ubah subtugas. */
export function Subtasks({ parentId, items }: { parentId: string; items: Sub[] }) {
  const done = items.filter((t) => t.status === 'done').length;
  const back = `?kembali=/catat/tugas/${parentId}`;
  return (
    <section className="card p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="h-section">Subtugas</h2>
        {items.length > 0 && <span className="text-[12px] font-semibold text-muted">{done} dari {items.length} selesai</span>}
      </div>
      {items.length > 0 ? (
        <>
          <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-bg" aria-hidden="true">
            <div className="h-full rounded-full bg-accent-fill" style={{ width: `${Math.round((done / items.length) * 100)}%` }} />
          </div>
          <div className="rows -mx-4 mb-3 border-y border-line">
            {items.map((t) => <TaskRow key={t.id} id={t.id} title={t.title} done={t.status === 'done'} href={`/catat/tugas/${t.id}${back}`} />)}
          </div>
        </>
      ) : <p className="mb-3 text-[13px] text-muted">Pecah tugas besar jadi langkah kecil, misalnya cari data, olah, lalu tulis laporan.</p>}
      <form action={addSubtask} className="flex gap-2">
        <input type="hidden" name="parent_id" value={parentId} />
        <label htmlFor="subtask-title" className="sr-only">Judul subtugas</label>
        <input id="subtask-title" name="title" required maxLength={160} className="input flex-1" placeholder="Langkah berikutnya" autoComplete="off" />
        <button className="btn shrink-0">Tambah</button>
      </form>
    </section>
  );
}

/** Penanda di halaman ubah subtugas: tautan kembali ke tugas induk. */
export function ParentTaskLink({ id, title }: { id: string; title: string }) {
  return (
    <p className="text-[13px] text-muted">Subtugas dari <Link href={`/catat/tugas/${id}?kembali=/kuliah`} className="font-semibold text-accent">{title}</Link></p>
  );
}
