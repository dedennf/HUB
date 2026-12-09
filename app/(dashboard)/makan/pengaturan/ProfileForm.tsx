'use client';
import { useActionState, useState } from 'react';
import { eatEndFor, type FastingProtocol } from '@/lib/nutrition/fasting';
import { saveNutritionProfile, type SaveState } from '../actions';

export type ProfileValues = {
  sex: string; birth_date: string; height_cm: string; weight_kg: string; goal: 'maintain' | 'lose_slow'; target_water_ml: string;
  fasting_enabled: boolean; fasting_protocol: FastingProtocol; eat_start: string; eat_end: string; acked: boolean;
  remind_window_open: boolean; remind_window_close: boolean; remind_water: boolean; water_interval_min: number; water_start: string; water_end: string;
  daily_food_budget: string; avoid: string; remind_meals: boolean;
};

function Toggle({ name, label, detail, defaultChecked }: { name: string; label: string; detail?: string; defaultChecked: boolean }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 py-2">
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold">{label}</span>
        {detail && <span className="block text-[12px] text-muted">{detail}</span>}
      </span>
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="h-5 w-5 shrink-0 accent-[var(--color-accent)]" />
    </label>
  );
}

export function ProfileForm({ v, waterHint }: { v: ProfileValues; waterHint: number | null }) {
  const [state, action, pending] = useActionState<SaveState, FormData>(saveNutritionProfile, { ok: false });
  const [protocol, setProtocol] = useState<FastingProtocol>(v.fasting_protocol);
  const [start, setStart] = useState(v.eat_start);
  const [enabled, setEnabled] = useState(v.fasting_enabled);
  const end = protocol === 'custom' ? undefined : /^\d{2}:\d{2}$/.test(start) ? eatEndFor(protocol, start) : '';

  return (
    <form action={action} className="flex flex-col gap-5">
      <fieldset className="card flex flex-col gap-3 p-4">
        <legend className="sr-only">Profil</legend>
        <h2 className="h-section">Profil</h2>
        <div className="grid grid-cols-2 gap-3">
          <label><span className="label">Jenis kelamin</span>
            <select name="sex" defaultValue={v.sex} className="input"><option value="">Pilih</option><option value="male">Laki-laki</option><option value="female">Perempuan</option></select>
          </label>
          <label><span className="label">Tanggal lahir</span><input type="date" name="birth_date" defaultValue={v.birth_date} className="input" /></label>
          <label><span className="label">Tinggi (cm)</span><input name="height_cm" inputMode="decimal" defaultValue={v.height_cm} className="input" /></label>
          <label><span className="label">Berat (kg)</span><input name="weight_kg" inputMode="decimal" defaultValue={v.weight_kg} className="input" /></label>
        </div>
        <fieldset className="flex flex-col gap-1">
          <legend className="label">Tujuan</legend>
          <label className="flex min-h-11 items-start gap-3 py-1.5"><input type="radio" name="goal" value="maintain" defaultChecked={v.goal === 'maintain'} className="mt-1 h-5 w-5 accent-[var(--color-accent)]" />
            <span><span className="block text-[14px] font-semibold">Pertahankan</span><span className="block text-[12px] text-muted">Target energi dan protein sesuai AKG 2019.</span></span></label>
          <label className="flex min-h-11 items-start gap-3 py-1.5"><input type="radio" name="goal" value="lose_slow" defaultChecked={v.goal === 'lose_slow'} className="mt-1 h-5 w-5 accent-[var(--color-accent)]" />
            <span><span className="block text-[14px] font-semibold">Turun pelan</span><span className="block text-[12px] text-muted">Energi dikurangi paling banyak 500 kkal, protein 1,2 sampai 1,6 g per kg berat badan. Dipakai di ringkasan gizi harian.</span></span></label>
        </fieldset>
        <label><span className="label">Target air sendiri (mL, kosongkan untuk AKG)</span>
          <input name="target_water_ml" inputMode="numeric" defaultValue={v.target_water_ml} placeholder={waterHint ? String(waterHint) : 'mis. 2500'} className="input" /></label>
      </fieldset>

      <fieldset className="card flex flex-col gap-3 p-4">
        <legend className="sr-only">Jadwal puasa</legend>
        <h2 className="h-section">Jadwal puasa</h2>
        <label className="flex min-h-11 cursor-pointer items-center gap-3">
          <span className="flex-1 text-[14px] font-semibold">Aktifkan puasa terjadwal</span>
          <input type="checkbox" name="fasting_enabled" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="h-5 w-5 accent-[var(--color-accent)]" />
        </label>
        <div className="grid grid-cols-3 gap-3">
          <label><span className="label">Pola</span>
            <select name="fasting_protocol" value={protocol} onChange={(e) => setProtocol(e.target.value as FastingProtocol)} className="input">
              <option value="16_8">16:8</option><option value="14_10">14:10</option><option value="18_6">18:6</option><option value="custom">Sendiri</option>
            </select>
          </label>
          <label><span className="label">Mulai makan</span><input type="time" name="eat_start" value={start} onChange={(e) => setStart(e.target.value)} required className="input" /></label>
          <label><span className="label">Selesai makan</span>
            {protocol === 'custom'
              ? <input type="time" name="eat_end" defaultValue={v.eat_end} required className="input" />
              : <input type="time" value={end} readOnly aria-readonly="true" className="input bg-bg text-muted" />}
          </label>
        </div>
        {enabled && !v.acked && (
          <div className="rounded-xl bg-warn-bg p-3 text-[13px] leading-snug text-warn-fg">
            <p>Kompas bukan alat medis. Konsultasikan dulu ke tenaga kesehatan bila kamu hamil atau menyusui, berumur di bawah 18 tahun, punya diabetes atau minum obat penurun gula darah, atau punya riwayat gangguan makan.</p>
            <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-3 font-semibold">
              <input type="checkbox" name="safety_ack" className="h-5 w-5 shrink-0 accent-[var(--color-accent)]" />
              Saya sudah membaca dan memutuskan sendiri.
            </label>
          </div>
        )}
      </fieldset>

      <fieldset className="card flex flex-col gap-3 p-4">
        <legend className="sr-only">Rencana makan</legend>
        <h2 className="h-section">Rencana makan</h2>
        <label><span className="label">Anggaran makan per hari (Rp, boleh kosong)</span>
          <input name="daily_food_budget" inputMode="numeric" defaultValue={v.daily_food_budget} placeholder="mis. 45000" className="input" /></label>
        <label><span className="label">Pantangan, pisahkan dengan koma</span>
          <input name="avoid" defaultValue={v.avoid} placeholder="mis. udang, gorengan" maxLength={300} className="input" /></label>
        <p className="text-[12px] text-muted">Rencana disusun Kompas dari menu yang pernah kamu catat dan katalog, tanpa Gemini. Menu yang mengandung kata pantangan tidak dipilih.</p>
      </fieldset>

      <fieldset className="card flex flex-col p-4">
        <legend className="sr-only">Pengingat</legend>
        <h2 className="h-section mb-1">Pengingat</h2>
        <div className="rows">
          <Toggle name="remind_window_open" label="Jendela makan dibuka" detail="Di jam mulai makan, dengan tombol Akhiri puasa" defaultChecked={v.remind_window_open} />
          <Toggle name="remind_window_close" label="Satu jam sebelum jendela tutup" defaultChecked={v.remind_window_close} />
          <Toggle name="remind_water" label="Pengingat minum" detail="Juga saat puasa. Dilewati kalau baru minum dalam 60 menit." defaultChecked={v.remind_water} />
          <Toggle name="remind_meals" label="Waktu makan dari rencana" detail="Di jam tiap menu, lalu 45 menit sesudahnya bila belum dicatat" defaultChecked={v.remind_meals} />
        </div>
        <div className="mt-2 grid grid-cols-3 gap-3">
          <label><span className="label">Setiap</span>
            <select name="water_interval_min" defaultValue={String(v.water_interval_min)} className="input"><option value="60">1 jam</option><option value="120">2 jam</option><option value="180">3 jam</option></select>
          </label>
          <label><span className="label">Dari</span><input type="time" name="water_start" defaultValue={v.water_start} required className="input" /></label>
          <label><span className="label">Sampai</span><input type="time" name="water_end" defaultValue={v.water_end} required className="input" /></label>
        </div>
        <p className="mt-3 text-[12px] text-muted">Selama jam tenang (Saya, Notifikasi), pengingat minum dilewati. Tombol di notifikasi muncul di Android dan laptop. Di iPhone, ketuk notifikasi untuk membuka Kompas.</p>
      </fieldset>

      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={pending}>{pending ? 'Menyimpan...' : 'Simpan'}</button>
        {state.message && <span role="status" className={`text-[13px] ${state.ok ? 'text-positive' : 'text-negative'}`}>{state.message}</span>}
      </div>
    </form>
  );
}
