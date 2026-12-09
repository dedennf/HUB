import { formatRp, formatRpShort } from '@/lib/format';
import type { MonthFlow } from '@/lib/finance';

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const label = (ym: string) => MONTH[Number(ym.slice(5, 7)) - 1];

/**
 * Grafik cashflow 6 bulan (D-81): batang Masuk dan Keluar berdampingan per bulan, satu sumbu rupiah.
 * Warna mengikuti CashflowCard (positif dan negatif). Pasangan hijau-merah sulit dibedakan pembaca buta warna (terutama mode gelap),
 * jadi Keluar selalu di kanan dan diberi arsiran miring, ditambah legenda ▲ ▼ serta tabel angka.
 * Tooltip memakai <title> bawaan SVG per bulan.
 */
export function CashflowHistory({ months, currentYm }: { months: MonthFlow[]; currentYm: string }) {
  const max = Math.max(1, ...months.flatMap((m) => [m.income, m.expense]));
  const W = 320; const H = 140; const top = 8; const base = H - 20;
  const slot = W / months.length; const bar = Math.min(18, (slot - 14) / 2);
  const h = (v: number) => (v / max) * (base - top);
  const avgNet = Math.round(months.filter((m) => m.ym !== currentYm).reduce((n, m) => n + m.net, 0) / Math.max(1, months.filter((m) => m.ym !== currentYm).length));
  // batang dengan ujung atas membulat 4px dan dasar rata di garis nol
  const path = (x: number, v: number) => {
    const hh = h(v); if (hh <= 0) return '';
    const r = Math.min(4, hh, bar / 2); const y = base - hh;
    return `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + bar - r}Q${x + bar},${y} ${x + bar},${y + r}V${base}Z`;
  };
  return (
    <section className="card p-4" aria-labelledby="cf6-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="cf6-title" className="text-[13px] text-muted">Cashflow 6 bulan</h2>
        <p className="flex gap-3 text-[12px] text-muted">
          <span className="inline-flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-sm bg-positive" aria-hidden="true" />▲ Masuk</span>
          <span className="inline-flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-sm bg-negative" style={{ backgroundImage: 'repeating-linear-gradient(45deg, transparent 0 2px, color-mix(in srgb, var(--surface) 60%, transparent) 2px 3.5px)' }} aria-hidden="true" />▼ Keluar</span>
        </p>
      </div>
      <p className="mt-0.5 text-[12px] text-muted">Rata-rata bersih 5 bulan penuh terakhir <span className={`num font-semibold ${avgNet < 0 ? 'text-negative' : 'text-fg'}`}>{formatRp(avgNet, { sign: true })}</span> per bulan</p>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 h-auto w-full" role="img" aria-label="Grafik batang pemasukan dan pengeluaran per bulan, angkanya ada di tabel di bawah">
        <defs>
          <pattern id="cf6-hatch" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)">
            <rect width="5" height="5" fill="var(--negative)" />
            <line x1="0" y1="0" x2="0" y2="5" stroke="var(--surface)" strokeWidth="1.6" strokeOpacity="0.6" />
          </pattern>
        </defs>
        <line x1="0" x2={W} y1={base} y2={base} stroke="var(--border)" strokeWidth="1" />
        {months.map((m, i) => {
          const x0 = i * slot + (slot - bar * 2 - 2) / 2;
          return (
            <g key={m.ym}>
              <title>{`${label(m.ym)}: masuk ${formatRp(m.income)}, keluar ${formatRp(m.expense)}, bersih ${formatRp(m.net, { sign: true })}`}</title>
              <rect x={i * slot} y="0" width={slot} height={H} fill="transparent" />
              <path d={path(x0, m.income)} fill="var(--positive)" />
              <path d={path(x0 + bar + 2, m.expense)} fill="url(#cf6-hatch)" />
              <text x={i * slot + slot / 2} y={H - 4} textAnchor="middle" fontSize="11" fill="var(--muted)" fontWeight={m.ym === currentYm ? 700 : 400}>{label(m.ym)}</text>
            </g>
          );
        })}
      </svg>
      <details className="mt-1">
        <summary className="flex min-h-11 cursor-pointer items-center text-[13px] font-semibold text-muted">Lihat angka per bulan</summary>
        <table className="w-full text-[13px]">
          <thead><tr className="text-left text-[12px] text-muted"><th className="py-1 font-semibold">Bulan</th><th className="py-1 text-right font-semibold">Masuk</th><th className="py-1 text-right font-semibold">Keluar</th><th className="py-1 text-right font-semibold">Bersih</th></tr></thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.ym} className="border-t border-line">
                <td className="py-1.5">{label(m.ym)} {m.ym.slice(0, 4)}{m.ym === currentYm ? ' (berjalan)' : ''}</td>
                <td className="num py-1.5 pl-2 text-right">{formatRpShort(m.income)}</td>
                <td className="num py-1.5 pl-2 text-right">{formatRpShort(m.expense)}</td>
                <td className={`num py-1.5 pl-2 text-right font-semibold ${m.net < 0 ? 'text-negative' : ''}`}>{formatRpShort(m.net)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
