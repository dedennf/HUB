import { Check, RefreshCw } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AskRaButton } from '@/components/ra/AskRaButton';
import { Chip } from '@/components/ui/Chip';
import { EmptyState, PageHeader, Section } from '@/components/ui/Section';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/data';
import { formatRp } from '@/lib/format';
import { fmtNum, MEAL_LABEL } from '@/lib/nutrition/meals';
import { getPlan, plansBetween, type PlanRow } from '@/lib/nutrition/store';
import { addDays, formatDateId, isIsoDate, todayIso } from '@/lib/time';
import { acceptPlanAction, deletePlanAction, donePlanItemAction, generatePlanAction, swapPlanItemAction } from '../actions';

export const metadata: Metadata = { title: 'Rencana makan' };
const hm = (t: string) => t.slice(0, 5).replace(':', '.');

/** Rencana makan harian (D-79): disusun mesin rencana dari data sendiri, tanpa Gemini. */
export default async function RencanaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const today = todayIso();
  const q = (await searchParams).tanggal;
  const date = typeof q === 'string' && isIsoDate(q) && q >= today && q <= addDays(today, 7) ? q : today;
  const s = await db();
  const [plan, week] = await Promise.all([getPlan(s, date), plansBetween(s, today, addDays(today, 6))]);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const planned = new Set(week.map((p) => p.plan_date));

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <PageHeader title="Rencana makan" kicker={formatDateId(date, { weekday: 'long', day: 'numeric', month: 'short' })} back={{ href: '/makan', label: 'Makan & puasa' }} />

      <nav aria-label="Pilih tanggal" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {days.map((d) => (
          <Link key={d} href={`/makan/rencana?tanggal=${d}`} aria-current={d === date ? 'date' : undefined}
            className={`flex min-h-11 shrink-0 flex-col items-center justify-center rounded-xl border px-3 py-1.5 text-[12px] ${d === date ? 'border-accent bg-accent-soft font-semibold' : 'border-line bg-surface'}`}>
            <span>{d === today ? 'Hari ini' : d === addDays(today, 1) ? 'Besok' : formatDateId(d, { weekday: 'short' })}</span>
            <span className="text-muted">{formatDateId(d, { day: 'numeric', month: 'short' })}{planned.has(d) ? ' ·' : ''}</span>
          </Link>
        ))}
      </nav>

      {plan ? <PlanCard plan={plan} isToday={date === today} /> : (
        <div className="card flex flex-col items-start gap-2 p-4">
          <span className="font-display text-[15px] font-bold">Belum ada rencana</span>
          <span className="text-[13px] leading-snug text-muted">Kompas menyusun menu dari makanan yang pernah kamu catat dan katalog, mengikuti jendela makan, target gizi, batas gula, natrium, lemak, dan anggaran. Tanpa Gemini, selesai seketika.</span>
          <form action={generatePlanAction}><input type="hidden" name="date" value={date} /><button className="btn btn-primary">Susun rencana</button></form>
        </div>
      )}

      <ShoppingList plans={week.filter((p) => p.status === 'accepted')} />

      <div className="card flex flex-col items-start gap-2 p-4">
        <span className="font-display text-[15px] font-bold">Ide menu baru</span>
        <span className="text-[13px] leading-snug text-muted">Mesin rencana hanya memakai menu yang sudah dikenal. Untuk variasi, minta Ra mengusulkan menu baru. Yang kamu setujui masuk katalog dan ikut dipakai di rencana berikutnya.</span>
        <AskRaButton className="btn" text="Usulkan 3 menu baru yang murah dan tinggi protein untuk jendela makanku, lalu simpan ke katalog: ">Minta ke Ra</AskRaButton>
      </div>
    </div>
  );
}

function PlanCard({ plan, isToday }: { plan: PlanRow; isToday: boolean }) {
  const kcal = plan.items.reduce((n, i) => n + i.energy_kcal, 0);
  const protein = plan.items.every((i) => i.protein_g != null) ? plan.items.reduce((n, i) => n + (i.protein_g ?? 0), 0) : null;
  const sugar = plan.items.every((i) => i.sugar_g != null) ? plan.items.reduce((n, i) => n + (i.sugar_g ?? 0), 0) : null;
  const price = plan.items.reduce((n, i) => n + (i.est_price ?? 0), 0);
  const unknown = plan.items.filter((i) => i.est_price == null).length;
  const anyDone = plan.items.some((i) => i.done_meal_log_id);
  return (
    <section aria-label="Rencana" className="card flex flex-col">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-4">
        {plan.status === 'accepted' ? <Chip tone="ok">Dipakai</Chip> : <Chip tone="info">Usulan, belum dipakai</Chip>}
        {plan.energy_target && <span className="text-[12px] text-muted">target {fmtNum(plan.energy_target)} kkal{plan.budget ? ` · anggaran ${formatRp(plan.budget)}` : ''}</span>}
      </div>
      {plan.items.length ? (
        <ul className="rows mt-2">
          {plan.items.map((i) => (
            <li key={i.id} className="flex items-start gap-3 px-4 py-3">
              <span className="w-12 pt-0.5 text-[13px] tabular-nums text-muted">{hm(i.slot_time)}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold">{i.label}</span>
                <span className="block text-[12px] text-muted">
                  {MEAL_LABEL[i.meal_type]}{i.place ? ` · ${i.place}` : ''} · ±{fmtNum(i.energy_kcal)} kkal{i.protein_g != null ? ` · protein ${fmtNum(i.protein_g)} g` : ''}{i.sugar_g ? ` · gula ${fmtNum(i.sugar_g)} g` : ''}
                </span>
                <span className="mt-1 flex flex-wrap gap-1.5">
                  {i.est_price != null ? <Chip>±{formatRp(i.est_price)}</Chip> : <Chip>harga belum diketahui</Chip>}
                  {i.done_meal_log_id && <Chip tone="ok">sudah dicatat</Chip>}
                </span>
              </span>
              {!i.done_meal_log_id && (
                <span className="flex shrink-0 flex-col gap-1">
                  {isToday && plan.status === 'accepted' && (
                    <form action={donePlanItemAction}><input type="hidden" name="id" value={i.id} />
                      <button className="btn min-h-11 text-[13px] text-accent" aria-label={`Sudah makan ${i.label}`}><Check size={16} strokeWidth={1.8} aria-hidden="true" />Sudah makan</button></form>
                  )}
                  <form action={swapPlanItemAction}><input type="hidden" name="id" value={i.id} />
                    <button className="btn min-h-11 text-[13px]" aria-label={`Ganti menu ${hm(i.slot_time)}`}><RefreshCw size={16} strokeWidth={1.8} aria-hidden="true" />Ganti</button></form>
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : <EmptyState>Belum ada menu yang bisa disusun.</EmptyState>}
      <div className="flex flex-col gap-2 border-t border-divider p-4 text-[13px]">
        <p className="font-semibold tabular-nums">Total ±{fmtNum(kcal)} kkal{protein != null ? ` · protein ${fmtNum(protein)} g` : ''}{sugar != null ? ` · gula ${fmtNum(sugar)} g` : ''} · {formatRp(price)}{unknown ? ` + ${unknown} menu tanpa harga` : ''}</p>
        {plan.notes.map((n) => <p key={n} className="text-muted">{n}</p>)}
        <p className="text-[12px] text-muted">Angka dari catatan dan katalogmu sendiri. Tanda ± berarti sebagian angkanya perkiraan.</p>
        <div className="flex flex-wrap gap-2 pt-1">
          {plan.status === 'proposed' && <form action={acceptPlanAction}><input type="hidden" name="id" value={plan.id} /><button className="btn btn-primary">Pakai rencana ini</button></form>}
          {!anyDone && <form action={generatePlanAction}><input type="hidden" name="date" value={plan.plan_date} /><button className="btn">Susun ulang</button></form>}
          {!anyDone && <form action={deletePlanAction}><input type="hidden" name="id" value={plan.id} /><button className="btn text-muted">Hapus</button></form>}
        </div>
      </div>
    </section>
  );
}

/** Daftar belanja: bahan dari menu tanpa tempat beli (masak sendiri) di rencana yang dipakai, 7 hari ke depan. */
function ShoppingList({ plans }: { plans: PlanRow[] }) {
  const need = new Map<string, { grams: number; days: Set<string> }>();
  for (const p of plans) for (const i of p.items) {
    if (i.place || i.done_meal_log_id) continue;
    for (const x of i.items) {
      const k = x.name.trim();
      const cur = need.get(k) ?? { grams: 0, days: new Set<string>() };
      cur.grams += x.grams; cur.days.add(p.plan_date);
      need.set(k, cur);
    }
  }
  if (!need.size) return null;
  return (
    <Section title="Daftar belanja">
      <ul className="card rows overflow-hidden">
        {[...need.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, v]) => (
          <li key={name} className="flex min-h-11 items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
            <span className="font-semibold">{name}</span>
            <span className="tabular-nums text-muted">±{fmtNum(v.grams)} g · {v.days.size} hari</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 px-1 text-[12px] text-muted">Dari menu masak sendiri di rencana yang dipakai, 7 hari ke depan. Menu yang sudah dimakan tidak dihitung.</p>
    </Section>
  );
}
