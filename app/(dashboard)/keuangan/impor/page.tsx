import type { Metadata } from 'next';
import { PageHeader, Section } from '@/components/ui/Section';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/data';
import { formatRp } from '@/lib/format';
import { formatDateTimeId } from '@/lib/time';
import { ImportFlow } from './ImportFlow';
import { UndoImportButton } from './UndoImportButton';

export const metadata: Metadata = { title: 'Impor transaksi' };

/** D-73: impor banyak transaksi sekaligus dari Excel atau CSV. */
export default async function ImporPage() {
  await requireUser();
  const { data: batches } = await (await db()).from('import_batches').select('id,file_name,row_count,total_expense,total_income,created_at,undone_at').order('created_at', { ascending: false }).limit(10);
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <PageHeader title="Impor transaksi" back={{ href: '/keuangan?tab=transaksi', label: 'Uang' }} />
      <p className="-mt-2 text-[13px] text-muted">Untuk transaksi yang terlewat beberapa hari: isi di Excel, unggah, periksa, lalu simpan sekaligus.</p>
      <ImportFlow />
      {(batches ?? []).length > 0 && (
        <Section title="Riwayat impor">
          <ul className="card rows overflow-hidden">
            {batches!.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-semibold">{b.file_name ?? 'Impor'}</span>
                  <span className="block text-[12px] text-muted">
                    {formatDateTimeId(b.created_at)} · {b.row_count} transaksi · keluar {formatRp(b.total_expense)} · masuk {formatRp(b.total_income)}
                  </span>
                </span>
                {b.undone_at ? <span role="status" className="text-[12px] text-muted">Dibatalkan {formatDateTimeId(b.undone_at)}, transaksinya sudah dihapus dan saldo dikembalikan</span> : <UndoImportButton id={b.id} count={b.row_count} />}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
