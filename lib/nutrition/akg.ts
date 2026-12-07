// Angka Kecukupan Gizi (AKG) 2019, Permenkes No. 28 Tahun 2019, tabel kelompok dewasa 19 sampai 29 tahun.
// Sengaja hanya kelompok yang angkanya sudah diperiksa (docs/KONSEP-MAKAN.md Bagian 3). Kelompok umur lain
// belum diisi supaya tidak ada angka karangan: pengguna mengisi target sendiri lewat profil makan.

export type Sex = 'male' | 'female';
export type DailyTargets = {
  energy_kcal: number; protein_g: number; fat_g: number; carb_g: number; fiber_g: number; water_ml: number;
};

export const AKG_SOURCE = 'AKG 2019 (Permenkes 28/2019)';

const AKG_19_29: Record<Sex, DailyTargets> = {
  male: { energy_kcal: 2650, protein_g: 65, fat_g: 75, carb_g: 430, fiber_g: 37, water_ml: 2500 },
  female: { energy_kcal: 2250, protein_g: 60, fat_g: 65, carb_g: 360, fiber_g: 32, water_ml: 2350 },
};

/** Batas harian gula, natrium, lemak per orang (Permenkes 30/2013 jo. 63/2015). */
export const DAILY_LIMITS = { sugar_g: 50, sodium_mg: 2000, fat_g: 67 } as const;

/** Umur penuh pada tanggal `today` (YYYY-MM-DD). */
export function ageOn(birthDate: string, today: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

/** Target AKG untuk jenis kelamin dan umur, atau null bila kelompok umurnya belum tersedia. */
export function akgTargets(sex: Sex | null | undefined, birthDate: string | null | undefined, today: string): DailyTargets | null {
  if (!sex || !birthDate) return null;
  const age = ageOn(birthDate, today);
  return age >= 19 && age <= 29 ? AKG_19_29[sex] : null;
}

/** Target air: angka sendiri bila diisi, lalu AKG, lalu null. */
export function waterTarget(p: { target_water_ml?: number | null; sex?: Sex | null; birth_date?: string | null } | null, today: string): number | null {
  if (!p) return null;
  return p.target_water_ml ?? akgTargets(p.sex, p.birth_date, today)?.water_ml ?? null;
}
