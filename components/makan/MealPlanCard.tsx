import { Utensils } from 'lucide-react';
import Link from 'next/link';
import { donePlanItemAction, generatePlanAction, swapPlanItemAction } from '@/app/(dashboard)/makan/actions';
import { Chip } from '@/components/ui/Chip';
import { formatRp } from '@/lib/format';
import { fmtNum, MEAL_LABEL } from '@/lib/nutrition/meals';
import type { MealCardState } from '@/lib/nutrition/plan-service';

const hm = (t: string) => t.slice(0, 5).replace(':', '.');

/** Rekomendasi makan di Beranda (D-80): menu berikutnya dari rencana, atau usulan mesin rencana bila belum ada. Tanpa Gemini. */
export function MealPlanCard({ state }: { state: MealCardState }) {
  const head = (
    <div className="flex items-center justify-between">
      <h2 className="h-section flex items-center gap-2"><Utensils size={16} strokeWidth={1.8} aria-hidden="true" />Rekomendasi makan</h2>
      <Link href="/makan/rencana" className="inline-flex min-h-11 items-center text-[13px] font-semibold text-accent">Rencana</Link>
    </div>
  );
  if (state.mode === 'empty') {
    return (
      <section aria-label="Rekomendasi makan" className="card flex flex-col gap-1 px-4 pb-4">
        {head}
        <p className="text-[13px] leading-snug text-muted">Belum ada menu yang dikenal Kompas. Catat makan beberapa hari lewat Ra (sebut harganya bila beli), nanti rekomendasi muncul di sini.</p>
      </section>
    );
  }
  if (state.mode === 'proposed') {
    return (
      <section aria-label="Rekomendasi makan" className="card flex flex-col gap-1 px-4 pb-4">
        {head}
        <p className="text-[13px] text-muted">Ada usulan rencana hari ini yang belum dipakai.</p>
        <Link href="/makan/rencana" className="btn self-start">Lihat usulan</Link>
      </section>
    );
  }
  if (state.mode === 'done') {
    return (
      <section aria-label="Rekomendasi makan" className="card flex flex-col gap-1 px-4 pb-4">
        {head}
        <p className="text-[13px] text-muted">Menu rencana hari ini sudah lewat atau dicatat.</p>
        <Link href={`/makan/rencana?tanggal=${state.tomorrow}`} className="btn self-start">Rencana besok</Link>
      </section>
    );
  }
  const n = state.next;
  return (
    <section aria-label="Rekomendasi makan" className="card flex flex-col gap-1.5 px-4 pb-4">
      {head}
      <span className="text-[12px] font-semibold text-muted">{MEAL_LABEL[n.meal_type]} · {hm(n.time)}{n.kind === 'preview' ? ' · usulan' : ''}</span>
      <span className="font-display text-[16px] font-bold leading-snug">{n.label}</span>
      <span className="text-[12px] text-muted">
        ±{fmtNum(n.energy_kcal)} kkal{n.protein_g != null ? ` · protein ${fmtNum(n.protein_g)} g` : ''}{n.place ? ` · ${n.place}` : ''}
      </span>
      <span className="flex flex-wrap gap-1.5">
        {n.price != null ? <Chip>±{formatRp(n.price)}</Chip> : <Chip>harga belum diketahui</Chip>}
        {state.remaining > 0 && <Chip tone="info">{state.remaining} menu lagi hari ini</Chip>}
      </span>
      <div className="mt-1 flex flex-wrap gap-2">
        {n.kind === 'planned' && n.id ? (
          <>
            <form action={donePlanItemAction}><input type="hidden" name="id" value={n.id} /><button className="btn btn-primary">Sudah makan</button></form>
            <form action={swapPlanItemAction}><input type="hidden" name="id" value={n.id} /><button className="btn">Ganti menu</button></form>
          </>
        ) : (
          <form action={generatePlanAction}>
            <input type="hidden" name="date" value={state.date} /><input type="hidden" name="accept" value="1" />
            <button className="btn btn-primary">Pakai rencana hari ini</button>
          </form>
        )}
      </div>
    </section>
  );
}
