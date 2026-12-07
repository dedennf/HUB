import { NextResponse, type NextRequest } from 'next/server';
import { revalidatePath } from 'next/cache';
import { isOwnerEmail } from '@/lib/env';
import { closeFast, getOpenFast, insertWater } from '@/lib/nutrition/store';
import { createClient } from '@/lib/supabase/server';

/**
 * Tombol aksi di notifikasi push (D-76), dipanggil public/sw.js: "+250 mL" dan "Akhiri puasa".
 * Pengguna sendiri yang menekan tombolnya, sama seperti ketuk cepat di app, jadi langsung disimpan.
 */
export async function POST(req: NextRequest) {
  const origin = req.headers.get('origin');
  if (origin && origin !== req.nextUrl.origin) return NextResponse.json({ error: 'origin' }, { status: 403 });
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user || !isOwnerEmail(auth.user.email)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { action?: string };

  if (body.action === 'water_250') {
    const r = await insertWater(supabase, 250, 'push');
    if (r.error) return NextResponse.json({ error: r.error }, { status: 500 });
  } else if (body.action === 'end_fast') {
    const open = await getOpenFast(supabase);
    if (open) {
      const r = await closeFast(supabase, open.id, new Date().toISOString(), 'push');
      if (r.error) return NextResponse.json({ error: r.error }, { status: 500 });
    }
  } else {
    return NextResponse.json({ error: 'aksi tidak dikenal' }, { status: 400 });
  }
  revalidatePath('/makan');
  revalidatePath('/');
  return NextResponse.json({ ok: true });
}
