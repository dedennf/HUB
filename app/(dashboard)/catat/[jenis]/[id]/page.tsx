import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ParentTaskLink, Subtasks } from '@/components/kuliah/Subtasks';
import { SupervisionItems } from '@/components/skripsi/SupervisionItems';
import { supervisionItems } from '@/lib/thesis/store';
import { pendingPoints } from '@/lib/thesis/supervision';
import { DeleteButton } from '@/components/ui/DeleteButton';
import { EntityForm } from '@/components/ui/EntityForm';
import { PageHeader } from '@/components/ui/Section';
import { db } from '@/lib/data';
import { loadOptions } from '@/lib/entities/options';
import { getEntity } from '@/lib/entities/registry';
import { deleteEntity, saveEntity } from '../../actions';

export async function generateMetadata({ params }: PageProps<'/catat/[jenis]/[id]'>): Promise<Metadata> {
  const def = getEntity((await params).jenis);
  return { title: def ? `Ubah ${def.noun}` : 'Ubah' };
}

const safeBack = (v: unknown, fallback: string) => (typeof v === 'string' && v.startsWith('/') && !v.startsWith('//') ? v : fallback);

export default async function EditEntityPage({ params, searchParams }: PageProps<'/catat/[jenis]/[id]'>) {
  const { jenis, id } = await params;
  const def = getEntity(jenis);
  if (!def || !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const back = safeBack((await searchParams).kembali, def.back);
  const s = await db();
  const { data: row } = await s.from(def.table).select('*').eq('id', id).maybeSingle();
  if (!row) notFound();
  const [options, extra] = await Promise.all([loadOptions(s, def), def.loadExtra ? def.loadExtra(s, id) : Promise.resolve({})]);
  const values = { ...(def.fromRow ? def.fromRow(row) : row), ...extra };
  const blocked = def.canDelete ? def.canDelete(row) : null;
  const isTask = def.key === 'tugas';
  const [{ data: subs }, { data: parent }] = isTask ? await Promise.all([
    row.parent_id ? Promise.resolve({ data: null }) : s.from('tasks').select('id,title,status').eq('parent_id', id).order('created_at'),
    row.parent_id ? s.from('tasks').select('id,title').eq('id', row.parent_id).maybeSingle() : Promise.resolve({ data: null }),
  ]) : [{ data: null }, { data: null }];
  const supItems = def.key === 'bimbingan' ? (await supervisionItems(s, [id])).get(id) ?? [] : null;
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <PageHeader title={`Ubah ${def.noun}`} back={{ href: back, label: def.backLabel }} />
      {parent && <ParentTaskLink id={parent.id} title={parent.title} />}
      <section className="card p-4">
        <EntityForm action={saveEntity.bind(null, def.key)} fields={def.fields} options={options} values={values} id={id} back={back} submitLabel="Simpan perubahan" />
      </section>
      {isTask && !row.parent_id && <Subtasks parentId={id} items={subs ?? []} />}
      {supItems && <SupervisionItems id={id} metOn={(row.met_on as string | null) ?? null} items={supItems} pending={pendingPoints(row.points as string | null, supItems)} />}
      <section className="card p-4">
        <h2 className="h-section mb-2">Hapus {def.noun}</h2>
        {blocked ? <p className="text-[13px] text-muted">{blocked}</p> : (
          <>
            {def.deleteNote && <p className="mb-3 text-[13px] text-muted">{def.deleteNote}</p>}
            <DeleteButton action={deleteEntity.bind(null, def.key)} id={id} back={back} label={`Hapus ${def.noun}`} confirmText={`Hapus ${def.noun} ini? Tindakan ini tidak bisa dibatalkan.`} />
          </>
        )}
      </section>
    </div>
  );
}
