// Hitungan gizi catatan makan, Tahap B (D-77). Fungsi murni: dipakai halaman, server action, dan tools Ra.
import { DAILY_LIMITS, type DailyTargets } from './akg';

export const NUTRIENTS = ['energy_kcal', 'protein_g', 'fat_g', 'carb_g', 'fiber_g', 'sugar_g', 'sodium_mg'] as const;
export type Nutrient = (typeof NUTRIENTS)[number];
/** null = tidak diketahui (label tidak mencantumkan, atau Ra tidak yakin). Bukan nol. */
export type Nutrients = { energy_kcal: number } & { [K in Exclude<Nutrient, 'energy_kcal'>]: number | null };

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'drink';
export const MEAL_LABEL: Record<MealType, string> = { breakfast: 'Sarapan', lunch: 'Makan siang', dinner: 'Makan malam', snack: 'Camilan', drink: 'Minuman' };

export type MealItem = Nutrients & { name: string; grams: number; estimate: boolean };

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Angka per 100 g dikali berat porsi. */
export function scaleNutrients(per100: Nutrients, grams: number): Nutrients {
  const f = grams / 100;
  const out = { energy_kcal: round1(per100.energy_kcal * f) } as Nutrients;
  for (const k of NUTRIENTS) if (k !== 'energy_kcal') out[k] = per100[k] == null ? null : round1(per100[k]! * f);
  return out;
}

/** Kebalikan scaleNutrients: angka satu sajian (mis. dari label) menjadi per 100 g untuk katalog. */
export function per100From(perServing: Nutrients, servingG: number): Nutrients {
  return scaleNutrients(perServing, 10_000 / servingG);
}

/** Jenis makan bawaan dari jam (WIB), dipakai bila pengguna tidak menyebutnya. */
export function mealTypeFor(hhmm: string): MealType {
  const h = Number(hhmm.slice(0, 2));
  if (h >= 4 && h < 10) return 'breakfast';
  if (h >= 10 && h < 15) return 'lunch';
  if (h >= 17 && h < 22) return 'dinner';
  return 'snack';
}

export type DayTotals = {
  total: { [K in Nutrient]: number };
  /** Zat gizi yang di sebagian item tidak diketahui: totalnya batas bawah. */
  partial: Nutrient[];
  /** Bagian energi yang berasal dari perkiraan Ra (0 sampai 1). */
  estimateShare: number;
  items: number;
};

export function sumItems(items: MealItem[]): DayTotals {
  const total = Object.fromEntries(NUTRIENTS.map((k) => [k, 0])) as DayTotals['total'];
  const partial = new Set<Nutrient>();
  let est = 0;
  for (const it of items) {
    for (const k of NUTRIENTS) {
      const v = it[k];
      if (v == null) partial.add(k);
      else total[k] += v;
    }
    if (it.estimate) est += it.energy_kcal;
  }
  for (const k of NUTRIENTS) total[k] = round1(total[k]);
  return { total, partial: NUTRIENTS.filter((k) => partial.has(k)), estimateShare: total.energy_kcal > 0 ? est / total.energy_kcal : 0, items: items.length };
}

/** Target harian sesuai mode profil (KONSEP-MAKAN 4.8). Turun pelan: energi dikurangi 500 kkal, protein 1,2 g/kg bila lebih tinggi. */
export function goalTargets(akg: DailyTargets, goal: 'maintain' | 'lose_slow', weightKg: number | null): DailyTargets {
  if (goal !== 'lose_slow') return akg;
  return { ...akg, energy_kcal: akg.energy_kcal - 500, protein_g: weightKg ? Math.max(akg.protein_g, Math.round(weightKg * 1.2)) : akg.protein_g };
}

export type Bar = { key: Nutrient; label: string; unit: string; value: number; target: number; partial: boolean; kind: 'target' | 'limit'; over: boolean };

const LABELS: Record<Nutrient, [string, string]> = {
  energy_kcal: ['Energi', 'kkal'], protein_g: ['Protein', 'g'], carb_g: ['Karbohidrat', 'g'], fiber_g: ['Serat', 'g'],
  fat_g: ['Lemak', 'g'], sugar_g: ['Gula', 'g'], sodium_mg: ['Natrium', 'mg'],
};

/**
 * Batang ringkasan: target yang ingin dicapai (energi, protein, karbohidrat, serat) dan batas yang tidak
 * boleh dilewati (gula, natrium, lemak). Lemak memakai batas Permenkes 30/2013, bukan target AKG.
 */
export function dayBars(t: DayTotals, targets: DailyTargets | null): Bar[] {
  const bars: Bar[] = [];
  const mk = (key: Nutrient, target: number, kind: Bar['kind']): Bar => ({
    key, label: LABELS[key][0], unit: LABELS[key][1], value: t.total[key], target, partial: t.partial.includes(key), kind,
    over: kind === 'limit' ? t.total[key] > target : false,
  });
  if (targets) {
    bars.push(mk('energy_kcal', targets.energy_kcal, 'target'), mk('protein_g', targets.protein_g, 'target'),
      mk('carb_g', targets.carb_g, 'target'), mk('fiber_g', targets.fiber_g, 'target'));
  }
  bars.push(mk('sugar_g', DAILY_LIMITS.sugar_g, 'limit'), mk('sodium_mg', DAILY_LIMITS.sodium_mg, 'limit'), mk('fat_g', DAILY_LIMITS.fat_g, 'limit'));
  return bars;
}

export const fmtNum = (n: number) => Math.round(n).toLocaleString('id-ID');

/** Ringkas satu item untuk kartu atau daftar: "Nasi uduk 250 g · ±420 kkal". */
export const itemLine = (it: { name: string; grams: number; energy_kcal: number; estimate: boolean }) =>
  `${it.name} ${fmtNum(it.grams)} g · ${it.estimate ? '±' : ''}${fmtNum(it.energy_kcal)} kkal`;
