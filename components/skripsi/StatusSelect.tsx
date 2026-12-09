'use client';
import { useOptimistic, useTransition } from 'react';
import { setThesisStatus } from '@/app/(dashboard)/riset/skripsi/actions';
import { STATUS_LABEL, type ThesisStatus } from '@/lib/thesis/board';

const DOT: Record<ThesisStatus, string> = {
  not_started: 'bg-track', drafting: 'bg-info-fg', review: 'bg-info-fg', revising: 'bg-warn-fg', approved: 'bg-positive',
};

/** Pilihan status bab atau subbab yang langsung tersimpan (D-83). Titik warna selalu didampingi teks status. */
export function StatusSelect({ kind, id, status, label }: { kind: 'chapter' | 'section'; id: string; status: ThesisStatus; label: string }) {
  const [value, setValue] = useOptimistic(status);
  const [pending, start] = useTransition();
  return (
    <label className="relative inline-flex min-h-11 shrink-0 items-center gap-1.5">
      <span className={`h-2 w-2 rounded-full ${DOT[value]}`} aria-hidden="true" />
      <span className="sr-only">Status {label}</span>
      <select value={value} disabled={pending}
        onChange={(e) => { const v = e.target.value as ThesisStatus; start(async () => { setValue(v); await setThesisStatus(kind, id, v); }); }}
        className="cursor-pointer appearance-none rounded-lg bg-transparent py-1 pr-1 text-[12px] font-semibold text-muted hover:text-fg focus:text-fg">
        {(Object.keys(STATUS_LABEL) as ThesisStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
      </select>
    </label>
  );
}
