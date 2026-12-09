'use client';
import { Check } from 'lucide-react';
import Link from 'next/link';
import { useOptimistic, useTransition } from 'react';
import type { ReactNode } from 'react';
import { toggleThesisItem } from '@/app/(dashboard)/riset/skripsi/actions';

/** Baris centang untuk tahapan peta jalan dan bagian pelengkap (D-83). Pola sama dengan TaskRow. */
export function CheckItem({ kind, id, title, done, href, detail, right }: {
  kind: 'milestone' | 'extra'; id: string; title: string; done: boolean; href: string; detail?: string; right?: ReactNode;
}) {
  const [on, setOn] = useOptimistic(done);
  const [pending, start] = useTransition();
  return (
    <div className="flex min-h-[56px] items-center gap-3 px-4 py-2">
      <button type="button" role="checkbox" aria-checked={on} disabled={pending} aria-label={on ? `Tandai "${title}" belum selesai` : `Tandai "${title}" selesai`}
        onClick={() => start(async () => { setOn(!on); await toggleThesisItem(kind, id, !on); })}
        className="-m-2 inline-flex h-11 w-11 shrink-0 items-center justify-center">
        <span className={`inline-flex h-7 w-7 items-center justify-center rounded-full border-2 ${on ? 'border-accent bg-accent-fill text-on-accent' : 'border-line'}`}>
          {on && <Check size={16} strokeWidth={2.5} aria-hidden="true" />}
        </span>
      </button>
      <Link href={href} className="min-w-0 flex-1 py-1 hover:text-accent">
        <span className={`block text-[14px] font-semibold ${on ? 'text-muted line-through' : ''}`}>{title}</span>
        {detail && <span className="block text-[12px] text-muted">{detail}</span>}
      </Link>
      {right}
    </div>
  );
}
