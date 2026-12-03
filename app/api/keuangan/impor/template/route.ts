import { NextResponse } from 'next/server';
import { resolveSessionUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { buildTemplate } from '@/lib/tx-import-xlsx';

/** D-73: template Excel berisi daftar akun dan kategori milik pengguna untuk dropdown. */
export async function GET() {
  const db = await createClient();
  if (!(await resolveSessionUser(db))) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const [{ data: acc }, { data: cats }] = await Promise.all([
    db.from('accounts').select('name').eq('is_archived', false).order('sort_order').order('name'),
    db.from('categories').select('name,kind').eq('is_hidden', false).order('kind').order('sort_order'),
  ]);
  const buf = await buildTemplate(
    (acc ?? []).map((a) => a.name),
    (cats ?? []).filter((c) => c.kind === 'expense').map((c) => c.name),
    (cats ?? []).filter((c) => c.kind === 'income').map((c) => c.name),
  );
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="template-transaksi-kompas.xlsx"',
      'Cache-Control': 'no-store',
    },
  });
}
