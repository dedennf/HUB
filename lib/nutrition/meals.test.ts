import { describe, expect, it } from 'vitest';
import { akgTargets } from './akg';
import { dayBars, goalTargets, itemLine, mealTypeFor, per100From, scaleNutrients, sumItems, type MealItem } from './meals';

const AKG_19_29_MALE_FOR_TEST = akgTargets('male', '2004-01-01', '2026-12-07')!;

const item = (o: Partial<MealItem>): MealItem => ({
  name: 'x', grams: 100, estimate: false, energy_kcal: 100, protein_g: 1, fat_g: 1, carb_g: 1, fiber_g: 0, sugar_g: 0, sodium_mg: 0, ...o,
});

describe('hitungan gizi (D-77)', () => {
  it('per 100 g dikali porsi, null tetap null', () => {
    const per100 = { energy_kcal: 130, protein_g: 2.5, fat_g: null, carb_g: 28, fiber_g: 0.4, sugar_g: null, sodium_mg: 1 };
    expect(scaleNutrients(per100, 150)).toEqual({ energy_kcal: 195, protein_g: 3.8, fat_g: null, carb_g: 42, fiber_g: 0.6, sugar_g: null, sodium_mg: 1.5 });
  });

  it('angka label per takaran saji menjadi per 100 g', () => {
    // label: 1 botol 350 mL, 140 kkal, gula 30 g
    const per100 = per100From({ energy_kcal: 140, protein_g: 0, fat_g: 0, carb_g: 35, fiber_g: null, sugar_g: 30, sodium_mg: 35 }, 350);
    expect(per100.energy_kcal).toBe(40);
    expect(per100.sugar_g).toBe(8.6);
    expect(scaleNutrients(per100, 350).energy_kcal).toBe(140);
  });

  it('total hari: null dihitung sebagai tidak diketahui, bukan nol, dan bagian perkiraan terhitung', () => {
    const t = sumItems([item({ energy_kcal: 300, sugar_g: null }), item({ energy_kcal: 100, sugar_g: 22, estimate: true })]);
    expect(t.total.energy_kcal).toBe(400);
    expect(t.total.sugar_g).toBe(22);
    expect(t.partial).toEqual(['sugar_g']);
    expect(t.estimateShare).toBe(0.25);
  });

  it('jenis makan dari jam', () => {
    expect(mealTypeFor('07:30')).toBe('breakfast');
    expect(mealTypeFor('12:40')).toBe('lunch');
    expect(mealTypeFor('15:30')).toBe('snack');
    expect(mealTypeFor('19:10')).toBe('dinner');
    expect(mealTypeFor('23:00')).toBe('snack');
  });

  it('mode turun pelan: energi minus 500, protein 1,2 g/kg bila lebih tinggi dari AKG', () => {
    const akg = AKG_19_29_MALE_FOR_TEST;
    expect(goalTargets(akg, 'maintain', 70)).toBe(akg);
    expect(goalTargets(akg, 'lose_slow', 70)).toMatchObject({ energy_kcal: 2150, protein_g: 84 });
    expect(goalTargets(akg, 'lose_slow', 50)).toMatchObject({ protein_g: 65 });
    expect(goalTargets(akg, 'lose_slow', null)).toMatchObject({ protein_g: 65 });
  });

  it('batang: batas gula/natrium/lemak terpisah dan menandai lewat batas', () => {
    const t = sumItems([item({ energy_kcal: 900, sugar_g: 62, sodium_mg: 1200, fat_g: 30 })]);
    const bars = dayBars(t, AKG_19_29_MALE_FOR_TEST);
    expect(bars.filter((b) => b.kind === 'target').map((b) => b.key)).toEqual(['energy_kcal', 'protein_g', 'carb_g', 'fiber_g']);
    const sugar = bars.find((b) => b.key === 'sugar_g')!;
    expect(sugar).toMatchObject({ kind: 'limit', target: 50, over: true });
    expect(bars.find((b) => b.key === 'sodium_mg')!.over).toBe(false);
    expect(dayBars(t, null).every((b) => b.kind === 'limit')).toBe(true);
  });

  it('baris item ringkas menandai perkiraan', () => {
    expect(itemLine({ name: 'Es teh manis', grams: 250, energy_kcal: 90, estimate: true })).toBe('Es teh manis 250 g · ±90 kkal');
  });
});
