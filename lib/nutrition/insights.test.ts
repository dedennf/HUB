import { describe, expect, it } from 'vitest';
import { insights } from './insights';
import type { MealLog } from './store';

let n = 0;
const meal = (o: Partial<MealLog> & { kcal?: number; protein?: number | null; sugar?: number | null }): MealLog => ({
  id: `m${++n}`, eaten_at: '2026-12-05T05:00:00Z', meal_type: 'lunch', source: 'agent', note: null, transaction_id: null, tx: null,
  items: [{ id: `i${n}`, food_id: null, name: 'x', grams: 100, estimate: true, energy_kcal: o.kcal ?? 500, protein_g: o.protein === undefined ? 20 : o.protein, fat_g: null, carb_g: null, fiber_g: null, sugar_g: o.sugar ?? null, sodium_mg: null }],
  ...o,
});

describe('wawasan biaya gizi (D-78)', () => {
  it('harga satu transaksi dibagi ke semua catatan yang menunjuknya, tidak terhitung ganda', () => {
    const tx = { amount: 30000, merchant: 'Warteg A', account_id: null };
    const w = insights([meal({ transaction_id: 't1', tx }), meal({ transaction_id: 't1', tx, meal_type: 'snack' })], [{ id: 't1', occurred_at: '', amount: 30000, merchant: 'Warteg A' }], 30);
    expect(w.bought.avgPrice).toBe(15000);
    expect(w.spend).toBe(30000);
    expect(w.spendPerDay).toBe(1000);
    expect(w.coverage).toBe(1);
  });

  it('protein termurah per tempat: minimal dua kali, diurutkan dari paling hemat, protein tak diketahui dilewati', () => {
    const a = { amount: 15000, merchant: 'Warteg A', account_id: null }, b = { amount: 25000, merchant: 'Ayam B', account_id: null };
    const w = insights([
      meal({ transaction_id: 'a1', tx: a, protein: 20 }), meal({ transaction_id: 'a2', tx: a, protein: 20 }),
      meal({ transaction_id: 'b1', tx: b, protein: 40 }), meal({ transaction_id: 'b2', tx: b, protein: 40 }),
      meal({ transaction_id: 'b3', tx: b, protein: null }),
      meal({ transaction_id: 'c1', tx: { amount: 5000, merchant: 'Sekali', account_id: null }, protein: 30 }),
    ], [], 30);
    expect(w.proteinValue.map((m) => [m.merchant, m.meals, m.rpPer10gProtein])).toEqual([['Ayam B', 2, 6250], ['Warteg A', 2, 7500]]);
  });

  it('beli dan tanpa transaksi dipisah, minuman menjumlah biaya dan gula, cakupan pencatatan', () => {
    const w = insights([
      meal({ kcal: 600, protein: 30 }),
      meal({ meal_type: 'drink', transaction_id: 'd1', tx: { amount: 18000, merchant: 'Kopi', account_id: null }, kcal: 200, sugar: 25 }),
    ], [{ id: 'd1', occurred_at: '', amount: 18000, merchant: 'Kopi' }, { id: 'x', occurred_at: '', amount: 22000, merchant: null }], 30);
    expect(w.homemade).toMatchObject({ meals: 1, avgKcal: 600, avgProtein: 30 });
    expect(w.bought).toMatchObject({ meals: 1, avgPrice: 18000 });
    expect(w.drinks).toEqual({ count: 1, spend: 18000, sugar_g: 25 });
    expect(w.coverage).toBe(0.45);
  });
});
