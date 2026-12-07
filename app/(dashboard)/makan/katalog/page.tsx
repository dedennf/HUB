import { Trash2 } from 'lucide-react';
import type { Metadata } from 'next';
import { Chip } from '@/components/ui/Chip';
import { EmptyState, PageHeader, Section } from '@/components/ui/Section';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/data';
import { fmtNum, scaleNutrients } from '@/lib/nutrition/meals';
import { listFoods, type Food } from '@/lib/nutrition/store';
import { deleteFoodAction, logFoodAction } from '../actions';
import { FoodForm } from './FoodForm';

export const metadata: Metadata = { title: 'Katalog makanan' };

const SOURCE: Record<Food['source'], { label: string; tone: 'ok' | 'info' | 'neutral' }> = {
  label: { label: 'label kemasan', tone: 'ok' }, tkpi: { label: 'TKPI', tone: 'ok' }, manual: { label: 'isian sendiri', tone: 'neutral' }, ai_estimate: { label: 'perkiraan Ra', tone: 'info' },
};

/** Katalog pribadi (D-77): makanan yang pernah disimpan, sekali ketuk untuk dicatat tanpa Gemini. */
export default async function KatalogPage() {
  await requireUser();
  const foods = await listFoods(await db());
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <PageHeader title="Katalog makanan" back={{ href: '/makan', label: 'Makan & puasa' }} />
      <Section title="Tersimpan">
        {foods.length ? (
          <ul className="card rows overflow-hidden">
            {foods.map((f) => {
              const s = scaleNutrients(f, f.serving_g);
              return (
                <li key={f.id} className="flex items-center gap-2 px-4 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-semibold">{f.name}{f.brand ? <span className="font-normal text-muted"> · {f.brand}</span> : null}</span>
                    <span className="block text-[12px] text-muted">
                      {f.serving_label ?? 'Sajian'} {fmtNum(f.serving_g)} g · {fmtNum(s.energy_kcal)} kkal
                      {s.protein_g != null ? ` · protein ${s.protein_g} g` : ''}{s.sugar_g != null ? ` · gula ${s.sugar_g} g` : ''}{s.sodium_mg != null ? ` · natrium ${fmtNum(s.sodium_mg)} mg` : ''}
                    </span>
                    <Chip tone={SOURCE[f.source].tone} className="mt-1">{SOURCE[f.source].label}</Chip>
                  </span>
                  <form action={logFoodAction}>
                    <input type="hidden" name="id" value={f.id} />
                    <button className="btn min-h-11 text-accent" aria-label={`Catat ${f.name} satu sajian sekarang`}>+ Catat</button>
                  </form>
                  <form action={deleteFoodAction}>
                    <input type="hidden" name="id" value={f.id} />
                    <button aria-label={`Hapus ${f.name} dari katalog`} className="inline-flex h-11 w-11 items-center justify-center text-muted hover:text-danger-fg">
                      <Trash2 size={18} strokeWidth={1.8} aria-hidden="true" />
                    </button>
                  </form>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="card"><EmptyState>Katalog masih kosong. Kirim foto label gizi ke Ra, atau isi formulir di bawah.</EmptyState></div>
        )}
      </Section>
      <Section title="Tambah manual">
        <FoodForm />
      </Section>
    </div>
  );
}
