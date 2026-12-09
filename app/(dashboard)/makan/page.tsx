import { BarChart3, BookOpen, Repeat2, SlidersHorizontal, Trash2 } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { FastingCard } from '@/components/makan/FastingCard';
import { NutritionSummary } from '@/components/makan/NutritionSummary';
import { AskRaButton } from '@/components/ra/AskRaButton';
import { Chip } from '@/components/ui/Chip';
import { formatRp } from '@/lib/format';
import { EmptyState, PageHeader, Section } from '@/components/ui/Section';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/data';
import { AKG_SOURCE, akgTargets, waterTarget } from '@/lib/nutrition/akg';
import { fastingView, formatDuration } from '@/lib/nutrition/fasting';
import { dayBars, fmtNum, goalTargets, MEAL_LABEL, sumItems } from '@/lib/nutrition/meals';
import { getNutritionProfile, getOpenFast, getPlan, mealsOn, recentFasts, unloggedFoodTx, waterOn, type MealLog } from '@/lib/nutrition/store';
import { addDays, formatDateId, todayIso, zonedParts, zonedToIso } from '@/lib/time';
import { addWaterAction, deleteMealAction, deleteWaterAction, donePlanItemAction, repeatMealAction } from './actions';

export const metadata: Metadata = { title: 'Makan & puasa' };
const clock = (iso: string) => zonedParts(iso).time.replace(':', '.');
const addMinutes = (hhmm: string, d: number) => {
  const m = Math.max(0, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) + d);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** Modul Makan & Puasa: puasa dan air minum (D-76), catatan makan dan ringkasan gizi (D-77). */
export default async function MakanPage() {
  await requireUser();
  const now = new Date();
  const today = todayIso(now);
  const s = await db();
  const [profile, open, fasts, water, meals, yesterday, unlogged] = await Promise.all([
    getNutritionProfile(s), getOpenFast(s), recentFasts(s, 7), waterOn(s, today), mealsOn(s, today), mealsOn(s, addDays(today, -1)),
    unloggedFoodTx(s, zonedToIso(addDays(today, -2)), 3),
  ]);
  const plan = await getPlan(s, today);
  const nowHm = zonedParts(now.toISOString()).time;
  const nextPlanned = plan?.status === 'accepted' ? plan.items.find((i) => !i.done_meal_log_id && i.slot_time >= addMinutes(nowHm, -60)) ?? null : null;
  const view = fastingView(profile, open, now);
  const target = waterTarget(profile, today);
  const akg = akgTargets(profile?.sex, profile?.birth_date, today);
  const targets = akg && profile ? goalTargets(akg, profile.goal, profile.weight_kg) : null;
  const totals = sumItems(meals.flatMap((m) => m.items));
  // "ulangi kemarin": makan kemarin yang belum diulang hari ini (nama item sama dianggap sudah)
  const todayNames = new Set(meals.map((m) => m.items.map((i) => i.name).join('|')));
  const repeatable = yesterday.filter((m) => m.items.length && !todayNames.has(m.items.map((i) => i.name).join('|'))).slice(-4);
  const iconBtn = 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-surface';
  const settingsLink = (
    <div className="flex gap-2">
      <Link href="/makan/wawasan" aria-label="Wawasan biaya dan gizi" className={iconBtn}><BarChart3 size={20} strokeWidth={1.8} aria-hidden="true" /></Link>
      <Link href="/makan/katalog" aria-label="Katalog makanan" className={iconBtn}><BookOpen size={20} strokeWidth={1.8} aria-hidden="true" /></Link>
      <Link href="/makan/pengaturan" aria-label="Pengaturan makan dan pengingat" className={iconBtn}><SlidersHorizontal size={20} strokeWidth={1.8} aria-hidden="true" /></Link>
    </div>
  );

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <PageHeader title="Makan & puasa" kicker={formatDateId(today, { weekday: 'long', day: 'numeric', month: 'short' })} back={{ href: '/saya', label: 'Saya' }} right={settingsLink} />

      {!profile && (
        <div className="card flex flex-col items-start gap-2 p-4">
          <span className="font-display text-[15px] font-bold">Atur profil makan dulu</span>
          <span className="text-[13px] leading-snug text-muted">Isi jenis kelamin dan tanggal lahir supaya target harian mengikuti {AKG_SOURCE}, lalu pilih jadwal puasa dan pengingat minum.</span>
          <Link href="/makan/pengaturan" className="btn btn-primary">Atur sekarang</Link>
        </div>
      )}

      {view.mode !== 'off' ? (
        <FastingCard view={view} protocol={profile!.fasting_protocol} />
      ) : profile ? (
        <div className="card flex flex-col items-start gap-2 p-4">
          <span className="font-display text-[15px] font-bold">Puasa belum aktif</span>
          <span className="text-[13px] text-muted">Aktifkan jadwal puasa (mis. 16:8) di pengaturan makan.</span>
          <Link href="/makan/pengaturan" className="btn">Atur jadwal</Link>
        </div>
      ) : null}

      <Section title="Rencana hari ini">
        <div className="card flex flex-col items-start gap-2 p-4">
          {!plan ? (
            <>
              <span className="text-[13px] leading-snug text-muted">Belum ada rencana. Kompas bisa menyusunnya dari menu yang pernah kamu catat, tanpa Gemini.</span>
              <Link href="/makan/rencana" className="btn">Susun rencana</Link>
            </>
          ) : plan.status === 'proposed' ? (
            <>
              <span className="text-[13px] text-muted">Ada usulan rencana yang belum dipakai.</span>
              <Link href="/makan/rencana" className="btn">Lihat usulan</Link>
            </>
          ) : nextPlanned ? (
            <>
              <span className="text-[12px] font-semibold text-muted">Berikutnya · {nextPlanned.slot_time.replace(':', '.')}</span>
              <span className="font-display text-[15px] font-bold">{nextPlanned.label}</span>
              <span className="text-[12px] text-muted">±{fmtNum(nextPlanned.energy_kcal)} kkal{nextPlanned.place ? ` · ${nextPlanned.place}` : ''}{nextPlanned.est_price != null ? ` · ±${formatRp(nextPlanned.est_price)}` : ''}</span>
              <div className="flex flex-wrap gap-2">
                <form action={donePlanItemAction}><input type="hidden" name="id" value={nextPlanned.id} /><button className="btn btn-primary">Sudah makan</button></form>
                <Link href="/makan/rencana" className="btn">Lihat semua</Link>
              </div>
            </>
          ) : (
            <>
              <span className="text-[13px] text-muted">Semua menu rencana hari ini sudah lewat atau dicatat.</span>
              <Link href={`/makan/rencana?tanggal=${addDays(today, 1)}`} className="btn">Rencana besok</Link>
            </>
          )}
        </div>
      </Section>

      <Section title="Gizi hari ini">
        <NutritionSummary totals={totals} bars={dayBars(totals, targets)} source={targets ? (profile?.goal === 'lose_slow' ? `${AKG_SOURCE}, mode turun pelan` : AKG_SOURCE) : null} />
      </Section>

      <Section title="Makan hari ini">
        <div className="card flex flex-col">
          {meals.length ? (
            <ul className="rows">{meals.map((m) => <MealRow key={m.id} m={m} />)}</ul>
          ) : (
            <EmptyState>Belum ada yang dicatat. Ceritakan ke Ra (&quot;siang tadi nasi padang sama es teh&quot;), kirim foto makanan atau label gizi, atau pilih dari katalog.</EmptyState>
          )}
          {repeatable.length > 0 && (
            <div className="flex flex-col gap-2 border-t border-divider p-4">
              <span className="text-[12px] font-semibold text-muted">Ulangi dari kemarin</span>
              <div className="flex flex-wrap gap-2">
                {repeatable.map((m) => (
                  <form key={m.id} action={repeatMealAction}>
                    <input type="hidden" name="id" value={m.id} />
                    <button className="btn min-h-11 text-[13px]"><Repeat2 size={16} strokeWidth={1.8} aria-hidden="true" />{MEAL_LABEL[m.meal_type]}: {m.items.map((i) => i.name).join(', ').slice(0, 40)}</button>
                  </form>
                ))}
              </div>
            </div>
          )}
          {unlogged.length > 0 && (
            <div className="flex flex-col gap-2 border-t border-divider p-4">
              <span className="text-[12px] font-semibold text-muted">Pengeluaran makan yang belum dicatat isinya</span>
              {unlogged.map((t) => {
                const day = zonedParts(t.occurred_at).date === today ? 'Hari ini' : zonedParts(t.occurred_at).date === addDays(today, -1) ? 'Kemarin' : formatDateId(zonedParts(t.occurred_at).date);
                const where = t.merchant ?? t.note;
                return (
                  <div key={t.id} className="flex min-h-11 items-center gap-3">
                    <span className="min-w-0 flex-1 text-[13px]">
                      <span className="font-semibold tabular-nums">{formatRp(t.amount)}</span>
                      <span className="text-muted"> · {day} {clock(t.occurred_at)}{where ? ` · ${where}` : ''}</span>
                    </span>
                    <AskRaButton className="btn min-h-11 text-[13px]" text={`Isi pengeluaran makan ${formatRp(t.amount)} ${day.toLowerCase()} jam ${clock(t.occurred_at)}${where ? ` di ${where}` : ''}: `}>Catat isinya</AskRaButton>
                  </div>
                );
              })}
            </div>
          )}
          <div className="border-t border-divider p-4"><Link href="/makan/katalog" className="btn w-full">Pilih dari katalog</Link></div>
        </div>
      </Section>

      <Section title="Air minum">
        <div className="card flex flex-col gap-3 p-4">
          <div className="flex items-baseline gap-1.5">
            <span className="font-display text-[24px] font-extrabold tabular-nums">{water.total.toLocaleString('id-ID')}</span>
            <span className="text-[13px] text-muted">{target ? `dari ${target.toLocaleString('id-ID')} mL` : 'mL hari ini'}</span>
          </div>
          {target ? (
            <div className="h-2 overflow-hidden rounded bg-track" role="progressbar" aria-label="Air minum hari ini" aria-valuemin={0} aria-valuemax={target} aria-valuenow={Math.min(water.total, target)}>
              <div className="h-full bg-cat-class" style={{ width: `${Math.min(100, (water.total / target) * 100)}%` }} />
            </div>
          ) : (
            <p className="text-[12px] text-muted">Target air belum ada. Isi profil makan, atau tulis target sendiri.</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            {[250, 500].map((ml) => (
              <form key={ml} action={addWaterAction}>
                <input type="hidden" name="ml" value={ml} />
                <button className="btn w-full text-accent">+{ml} mL</button>
              </form>
            ))}
          </div>
          {water.logs.length > 0 && (
            <ul className="rows -mx-4 border-t border-divider">
              {water.logs.map((l) => (
                <li key={l.id} className="flex min-h-11 items-center gap-3 px-4 py-1.5 text-[13px]">
                  <span className="w-12 tabular-nums text-muted">{clock(l.drank_at)}</span>
                  <span className="flex-1 font-semibold tabular-nums">{l.ml} mL</span>
                  {l.source === 'push' && <Chip tone="info">dari notifikasi</Chip>}
                  <form action={deleteWaterAction}>
                    <input type="hidden" name="id" value={l.id} />
                    <button aria-label={`Hapus ${l.ml} mL jam ${clock(l.drank_at)}`} className="inline-flex h-11 w-11 items-center justify-center text-muted hover:text-danger-fg">
                      <Trash2 size={18} strokeWidth={1.8} aria-hidden="true" />
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Section>

      <Section title="Riwayat puasa">
        {fasts.length ? (
          <ul className="card rows overflow-hidden">
            {fasts.map((f) => {
              const min = Math.round((new Date(f.ended_at!).getTime() - new Date(f.started_at).getTime()) / 60_000);
              const reached = min >= f.target_hours * 60;
              return (
                <li key={f.id} className="flex min-h-11 items-center justify-between gap-3 px-4 py-3">
                  <span className="min-w-0">
                    <span className="block text-[14px] font-semibold">{formatDateId(zonedParts(f.started_at).date)} · {clock(f.started_at)} sampai {clock(f.ended_at!)}</span>
                    <span className="block text-[12px] text-muted">{f.ended_by === 'schedule' ? 'ditutup otomatis' : f.ended_by === 'push' ? 'diakhiri dari notifikasi' : f.ended_by === 'meal' ? 'diakhiri saat makan dicatat' : f.ended_by === 'agent' ? 'diakhiri lewat Ra' : 'diakhiri manual'}</span>
                  </span>
                  <Chip tone={reached ? 'ok' : 'neutral'}>{formatDuration(min)}{reached ? '' : ` dari ${formatDuration(f.target_hours * 60)}`}</Chip>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="card"><EmptyState>Belum ada puasa yang selesai.</EmptyState></div>
        )}
      </Section>

    </div>
  );
}

function MealRow({ m }: { m: MealLog }) {
  const kcal = m.items.reduce((n, i) => n + i.energy_kcal, 0);
  const est = m.items.some((i) => i.estimate);
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <span className="w-12 pt-0.5 text-[13px] tabular-nums text-muted">{clock(m.eaten_at)}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="text-[14px] font-semibold">{MEAL_LABEL[m.meal_type]}</span>
          <span className="text-[13px] font-semibold tabular-nums">{est ? '±' : ''}{fmtNum(kcal)} kkal</span>
        </span>
        <span className="block text-[12px] leading-snug text-muted">
          {m.items.map((i) => `${i.name} ${fmtNum(i.grams)} g${i.sugar_g ? `, gula ${fmtNum(i.sugar_g)} g` : ''}`).join(' · ')}
        </span>
        {(est || m.tx) && (
          <span className="mt-1 flex flex-wrap gap-1.5">
            {m.tx && <Chip>{formatRp(m.tx.amount)}{m.tx.merchant ? ` · ${m.tx.merchant}` : ''}</Chip>}
            {est && <Chip tone="info">perkiraan Ra</Chip>}
          </span>
        )}
      </span>
      <form action={deleteMealAction}>
        <input type="hidden" name="id" value={m.id} />
        <button aria-label={`Hapus ${MEAL_LABEL[m.meal_type].toLowerCase()} jam ${clock(m.eaten_at)}`} className="inline-flex h-11 w-11 items-center justify-center text-muted hover:text-danger-fg">
          <Trash2 size={18} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </form>
    </li>
  );
}
