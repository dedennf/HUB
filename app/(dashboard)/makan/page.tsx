import { SlidersHorizontal, Trash2 } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { FastingCard } from '@/components/makan/FastingCard';
import { Chip } from '@/components/ui/Chip';
import { EmptyState, PageHeader, Section } from '@/components/ui/Section';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/data';
import { AKG_SOURCE, akgTargets, waterTarget } from '@/lib/nutrition/akg';
import { fastingView, formatDuration } from '@/lib/nutrition/fasting';
import { getNutritionProfile, getOpenFast, recentFasts, waterOn } from '@/lib/nutrition/store';
import { formatDateId, todayIso, zonedParts } from '@/lib/time';
import { addWaterAction, deleteWaterAction } from './actions';

export const metadata: Metadata = { title: 'Makan & puasa' };
const clock = (iso: string) => zonedParts(iso).time.replace(':', '.');

/** Modul Makan & Puasa, Tahap A (D-76): puasa, air minum, riwayat puasa. Catatan gizi menyusul di Tahap B. */
export default async function MakanPage() {
  await requireUser();
  const now = new Date();
  const today = todayIso(now);
  const s = await db();
  const [profile, open, fasts, water] = await Promise.all([getNutritionProfile(s), getOpenFast(s), recentFasts(s, 7), waterOn(s, today)]);
  const view = fastingView(profile, open, now);
  const target = waterTarget(profile, today);
  const akg = akgTargets(profile?.sex, profile?.birth_date, today);
  const settingsLink = (
    <Link href="/makan/pengaturan" aria-label="Pengaturan makan dan pengingat" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-surface">
      <SlidersHorizontal size={20} strokeWidth={1.8} aria-hidden="true" />
    </Link>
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
                    <span className="block text-[12px] text-muted">{f.ended_by === 'schedule' ? 'ditutup otomatis' : f.ended_by === 'push' ? 'diakhiri dari notifikasi' : 'diakhiri manual'}</span>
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

      <Section title="Target harian">
        <div className="card p-4 text-[13px] leading-relaxed">
          {akg ? (
            <>
              <p><span className="font-semibold">{akg.energy_kcal.toLocaleString('id-ID')} kkal</span> · protein {akg.protein_g} g · lemak {akg.fat_g} g · karbohidrat {akg.carb_g} g · serat {akg.fiber_g} g · air {akg.water_ml.toLocaleString('id-ID')} mL</p>
              <p className="mt-1 text-[12px] text-muted">Sumber: {AKG_SOURCE}, kelompok 19 sampai 29 tahun. Pencatatan makan dan gizi menyusul di tahap berikutnya.</p>
            </>
          ) : (
            <p className="text-muted">Target AKG muncul setelah jenis kelamin dan tanggal lahir diisi. Saat ini Kompas baru memuat kelompok umur 19 sampai 29 tahun, di luar itu isi target sendiri.</p>
          )}
        </div>
      </Section>
    </div>
  );
}
