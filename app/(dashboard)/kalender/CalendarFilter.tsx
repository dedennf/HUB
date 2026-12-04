'use client';
import { SlidersHorizontal } from 'lucide-react';
import { useOptimistic, useTransition } from 'react';
import { CALENDAR_GROUPS, type CalendarGroup } from '@/lib/calendar';
import { setCalendarHidden } from './actions';

const DOT: Record<CalendarGroup, string> = {
  kuliah: 'bg-cat-class', tugas: 'bg-cat-task', riset: 'bg-cat-study', acara: 'bg-cat-event', tagihan: 'bg-cat-bill', libur: 'bg-muted',
};

/** Pilih kelompok yang tampil di Agenda (D-75). Ketuk untuk menyembunyikan atau menampilkan. */
export function CalendarFilter({ hidden }: { hidden: CalendarGroup[] }) {
  const [shown, setShown] = useOptimistic(hidden);
  const [, start] = useTransition();
  const save = (next: CalendarGroup[]) => start(async () => { setShown(next); await setCalendarHidden(next); });
  const toggle = (k: CalendarGroup) => save(shown.includes(k) ? shown.filter((x) => x !== k) : [...shown, k]);
  return (
    <div role="group" aria-label="Tampilkan di Agenda" className="flex flex-wrap items-center gap-2">
      <SlidersHorizontal size={16} strokeWidth={1.8} className="shrink-0 text-muted" aria-hidden="true" />
      {CALENDAR_GROUPS.map((g) => {
        const on = !shown.includes(g.key);
        return (
          <button key={g.key} type="button" aria-pressed={on} onClick={() => toggle(g.key)}
            className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3.5 text-[13px] ${on ? 'border-line bg-surface font-semibold text-fg' : 'border-dashed border-line bg-transparent text-muted line-through'}`}>
            <span className={`h-2.5 w-2.5 rounded-full ${on ? DOT[g.key] : 'bg-line'}`} aria-hidden="true" />
            {g.label}
          </button>
        );
      })}
      {shown.length > 0 && (
        <button type="button" onClick={() => save([])} className="inline-flex min-h-11 shrink-0 items-center px-2 text-[13px] font-semibold text-accent-strong">
          Tampilkan semua
        </button>
      )}
    </div>
  );
}
