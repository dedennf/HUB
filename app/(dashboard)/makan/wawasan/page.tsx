import type { Metadata } from 'next';
import { StatTile } from '@/components/ui/StatTile';
import { EmptyState, PageHeader, Section } from '@/components/ui/Section';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/data';
import { formatRp, formatRpShort } from '@/lib/format';
import { insights } from '@/lib/nutrition/insights';
import { fmtNum } from '@/lib/nutrition/meals';
import { foodSpendSince, mealsBetween } from '@/lib/nutrition/store';
import { addDays, todayIso, zonedToIso } from '@/lib/time';

export const metadata: Metadata = { title: 'Wawasan makan' };
const DAYS = 30;

/** Wawasan biaya gizi (D-78): dihitung dari catatan makan dan pengeluaran Makan & minum 30 hari terakhir. */
export default async function WawasanMakanPage() {
  await requireUser();
  const today = todayIso();
  const from = zonedToIso(addDays(today, -(DAYS - 1)));
  const s = await db();
  const [meals, food, month] = await Promise.all([
    mealsBetween(s, from, zonedToIso(addDays(today, 1))), foodSpendSince(s, from), foodSpendSince(s, zonedToIso(`${today.slice(0, 7)}-01`)),
  ]);
  const w = insights(meals, food.txs, DAYS);
  const monthSpend = month.txs.reduce((n, t) => n + t.amount, 0);
  const g = (n: number | null, unit: string) => (n == null ? '–' : `${fmtNum(n)} ${unit}`);

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <PageHeader title="Wawasan makan" kicker={`${DAYS} hari terakhir`} back={{ href: '/makan', label: 'Makan & puasa' }} />

      <Section title="Uang makan">
        <div className="grid grid-cols-2 gap-3">
          <StatTile label="Total Makan & minum" value={formatRp(w.spend)} />
          <StatTile label="Rata-rata per hari" value={formatRp(w.spendPerDay)} />
          <StatTile label="Rata-rata per kali makan beli" value={w.bought.avgPrice == null ? '–' : formatRp(w.bought.avgPrice)} />
          <StatTile label={month.budget ? `Bulan ini, anggaran ${formatRpShort(month.budget)}` : 'Bulan ini'} value={formatRp(monthSpend)} />
        </div>
        {w.spend > 0 && (
          <p className="mt-2 px-1 text-[12px] text-muted">
            {Math.round(w.coverage * 100)}% pengeluaran makan sudah dicatat isinya. Wawasan di bawah hanya memakai yang sudah dicatat.
          </p>
        )}
      </Section>

      <Section title="Protein paling hemat">
        {w.proteinValue.length ? (
          <ul className="card rows overflow-hidden">
            {w.proteinValue.slice(0, 6).map((m) => (
              <li key={m.merchant} className="flex min-h-11 items-center justify-between gap-3 px-4 py-3">
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-semibold">{m.merchant}</span>
                  <span className="block text-[12px] text-muted">{m.meals} kali · protein {fmtNum(m.protein_g)} g · {formatRp(m.spend)}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="num block text-[14px] font-bold">{formatRp(m.rpPer10gProtein)}</span>
                  <span className="block text-[11px] text-muted">per 10 g protein</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="card"><EmptyState>Muncul setelah ada minimal dua kali makan dibeli di tempat yang sama, dengan harga dan protein tercatat.</EmptyState></div>
        )}
      </Section>

      <Section title="Beli dan masak sendiri">
        <div className="card rows overflow-hidden text-[13px]">
          <div className="flex min-h-11 items-center justify-between gap-3 px-4 py-3">
            <span className="font-semibold">Dibeli · {w.bought.meals} kali</span>
            <span className="tabular-nums text-muted">{g(w.bought.avgKcal, 'kkal')} · protein {g(w.bought.avgProtein, 'g')}</span>
          </div>
          <div className="flex min-h-11 items-center justify-between gap-3 px-4 py-3">
            <span className="font-semibold">Tanpa transaksi · {w.homemade.meals} kali</span>
            <span className="tabular-nums text-muted">{g(w.homemade.avgKcal, 'kkal')} · protein {g(w.homemade.avgProtein, 'g')}</span>
          </div>
        </div>
        <p className="mt-2 px-1 text-[12px] text-muted">Rata-rata per kali makan. &quot;Tanpa transaksi&quot; mencakup masak sendiri dan ditraktir.</p>
      </Section>

      <Section title="Minuman">
        <div className="grid grid-cols-3 gap-3">
          <StatTile label="Kali" value={fmtNum(w.drinks.count)} />
          <StatTile label="Biaya" value={formatRp(w.drinks.spend)} />
          <StatTile label="Gula" value={`${fmtNum(w.drinks.sugar_g)} g`} />
        </div>
        <p className="mt-2 px-1 text-[12px] text-muted">Dari catatan berjenis Minuman. Gula hanya dari item yang mencantumkan angkanya.</p>
      </Section>
    </div>
  );
}
