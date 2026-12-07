import { Chip } from '@/components/ui/Chip';
import { fmtNum, type Bar, type DayTotals } from '@/lib/nutrition/meals';

function BarRow({ b }: { b: Bar }) {
  const pct = b.target > 0 ? Math.min(100, (b.value / b.target) * 100) : 0;
  const fill = b.kind === 'limit' ? (b.over ? 'bg-danger-fg' : pct >= 80 ? 'bg-warn-fg' : 'bg-cat-class') : 'bg-accent';
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2 text-[13px]">
        <span className="font-semibold">{b.label}</span>
        <span className="tabular-nums text-muted">
          <span className={b.over ? 'font-semibold text-danger-fg' : 'text-fg'}>{b.partial ? '≥ ' : ''}{fmtNum(b.value)}</span>
          {b.kind === 'limit' ? ` / batas ${fmtNum(b.target)}` : ` / ${fmtNum(b.target)}`} {b.unit}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded bg-track" role="progressbar" aria-label={`${b.label} hari ini`} aria-valuemin={0} aria-valuemax={b.target} aria-valuenow={Math.min(b.value, b.target)}>
        <div className={`h-full ${fill}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Ringkasan gizi harian (D-77): target yang dikejar di atas, batas yang tidak boleh dilewati terpisah di bawah. */
export function NutritionSummary({ totals, bars, source }: { totals: DayTotals; bars: Bar[]; source: string | null }) {
  const targets = bars.filter((b) => b.kind === 'target');
  const limits = bars.filter((b) => b.kind === 'limit');
  const est = Math.round(totals.estimateShare * 100);
  return (
    <div className="card flex flex-col gap-4 p-4">
      {targets.length ? (
        <div className="flex flex-col gap-3">{targets.map((b) => <BarRow key={b.key} b={b} />)}</div>
      ) : (
        <p className="text-[13px] text-muted">Energi hari ini <span className="font-semibold text-fg">{fmtNum(totals.total.energy_kcal)} kkal</span>. Target muncul setelah profil makan diisi.</p>
      )}
      <div className="flex flex-col gap-3 border-t border-divider pt-3">
        <span className="text-[12px] font-semibold uppercase tracking-wide text-muted">Batas harian, makin sedikit makin baik</span>
        {limits.map((b) => <BarRow key={b.key} b={b} />)}
      </div>
      {(est > 0 || totals.partial.length > 0 || source) && (
        <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
          {est > 0 && <Chip tone="info">{est}% energi dari perkiraan Ra</Chip>}
          {totals.partial.length > 0 && <span>Tanda ≥ berarti sebagian item tidak mencantumkan angkanya.</span>}
          {source && <span>Target: {source}. Batas gula, natrium, lemak: Permenkes 30/2013.</span>}
        </div>
      )}
    </div>
  );
}
