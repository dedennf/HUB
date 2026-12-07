'use client';
import { useActionState } from 'react';
import { saveFoodAction, type SaveState } from '../actions';

const FIELDS: [string, string][] = [
  ['energy_kcal', 'Energi (kkal) *'], ['protein_g', 'Protein (g)'], ['fat_g', 'Lemak total (g)'], ['carb_g', 'Karbohidrat (g)'],
  ['fiber_g', 'Serat (g)'], ['sugar_g', 'Gula (g)'], ['sodium_mg', 'Natrium (mg)'],
];

/** Tambah makanan ke katalog dengan tangan, mis. menyalin tabel Informasi Nilai Gizi. Angka per takaran saji. */
export function FoodForm() {
  const [state, action, pending] = useActionState<SaveState, FormData>(saveFoodAction, { ok: false });
  return (
    <form action={action} className="card flex flex-col gap-3 p-4">
      <div className="grid grid-cols-2 gap-3">
        <label className="col-span-2"><span className="label">Nama *</span><input name="name" required maxLength={120} placeholder="mis. Teh botol" className="input" /></label>
        <label><span className="label">Merek</span><input name="brand" maxLength={80} className="input" /></label>
        <label><span className="label">Takaran saji</span><input name="serving_label" maxLength={60} placeholder="1 botol" className="input" /></label>
        <label className="col-span-2"><span className="label">Berat satu takaran (g atau mL) *</span><input name="serving_g" inputMode="decimal" required className="input" /></label>
        {FIELDS.map(([k, l]) => (
          <label key={k}><span className="label">{l}</span><input name={k} inputMode="decimal" required={k === 'energy_kcal'} className="input" /></label>
        ))}
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-3">
        <input type="checkbox" name="source" value="label" className="h-5 w-5 accent-[var(--color-accent)]" />
        <span className="text-[14px]">Angka disalin dari label kemasan</span>
      </label>
      <p className="text-[12px] text-muted">Kosongkan kolom yang tidak tercantum, jangan diisi 0. Lebih cepat: foto labelnya dan kirim ke Ra.</p>
      {state.message && <p role="status" className={`text-[13px] ${state.ok ? 'text-ok-fg' : 'text-danger-fg'}`}>{state.message}</p>}
      <button disabled={pending} className="btn btn-primary">{pending ? 'Menyimpan…' : 'Simpan ke katalog'}</button>
    </form>
  );
}
