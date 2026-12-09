'use client';
import type { ReactNode } from 'react';
import { useRa } from '@/components/providers/RaProvider';

/** Buka Ra dengan kalimat contoh di kolom input (SPEC 8.4). Pengguna masih bisa mengubahnya sebelum mengirim. */
/** `selectAll`: contoh untuk ditimpa (teks terpilih). Tanpa itu, kursor di akhir untuk dilanjutkan. */
export function AskRaButton({ text, children, className = 'btn btn-primary', selectAll = false }: { text: string; children: ReactNode; className?: string; selectAll?: boolean }) {
  const { openRa, inputRef } = useRa();
  return (
    <button type="button" className={className} onClick={() => {
      openRa();
      // sheet HP baru terpasang setelah dibuka: tunggu satu frame sebelum mengisi
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const el = inputRef.current ?? document.querySelector<HTMLInputElement>('dialog[open] input[name="ra-text"]');
        if (!el) return;
        el.value = text;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.focus();
        if (selectAll) el.select();
        else el.setSelectionRange(el.value.length, el.value.length);
      }));
    }}>{children}</button>
  );
}
