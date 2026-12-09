import { describe, expect, it } from 'vitest';
import { akgTargets } from './akg';
import { buildCandidates, mealReminderDue, planDay, slotsFor, swapSlot, type MealSource, type PlanItemSnap } from './planner';

const T = akgTargets('male', '2004-01-01', '2026-12-09')!; // 2650 kkal, protein 65 g
const fi = (name: string, kcal: number, o: Partial<PlanItemSnap> = {}): PlanItemSnap => ({
  name, grams: 100, food_id: null, estimate: true, energy_kcal: kcal, protein_g: 20, fat_g: 15, carb_g: 100, fiber_g: 3, sugar_g: 5, sodium_mg: 400, ...o,
});
const meal = (date: string, items: PlanItemSnap[], place: string | null, price: number | null): MealSource => ({ date, items, place, price, account_id: price ? 'acc1' : null });

const history: MealSource[] = [
  meal('2026-12-01', [fi('Nasi', 350), fi('Ayam bakar', 300, { protein_g: 30 })], 'Warteg A', 18000),
  meal('2026-12-02', [fi('Nasi', 350), fi('Ayam bakar', 300, { protein_g: 30 })], 'Warteg A', 20000),
  meal('2026-12-02', [fi('Nasi', 350), fi('Pecel lele', 450, { protein_g: 28 })], 'Lele B', 17000),
  meal('2026-12-03', [fi('Mie ayam', 600, { protein_g: 18, sodium_mg: 1900 })], 'Mie C', 15000),
  meal('2026-12-03', [fi('Pisang', 180, { protein_g: 2, sugar_g: 25, fat_g: 0 })], null, null),
  meal('2026-12-04', [fi('Es kopi susu', 250, { protein_g: 4, sugar_g: 45 })], 'Kopi D', 22000),
  meal('2026-12-04', [fi('Gado-gado', 550, { protein_g: 22 })], 'Gado E', 16000),
];

describe('slot makan dari jendela', () => {
  it('16:8 12.00 sampai 20.00: makan, camilan, makan', () => {
    expect(slotsFor({ fasting_enabled: true, eat_start: '12:00:00', eat_end: '20:00:00' }).map((s) => `${s.time} ${s.meal_type} ${s.kind}`))
      .toEqual(['12:00 lunch main', '16:00 snack snack', '19:30 dinner main']);
  });
  it('jendela pendek dua kali makan, tanpa puasa empat slot', () => {
    expect(slotsFor({ fasting_enabled: true, eat_start: '13:00', eat_end: '18:00' })).toHaveLength(2);
    expect(slotsFor(null).map((s) => s.meal_type)).toEqual(['breakfast', 'lunch', 'snack', 'dinner']);
  });
});

describe('kandidat (D-79)', () => {
  it('catatan dengan isi sama digabung, harga median, tempat terbanyak, katalog tidak dobel', () => {
    const c = buildCandidates(history, [{ id: 'f1', name: 'Pisang', brand: null, serving_g: 100, estimate: false, energy_kcal: 89, protein_g: 1.1, fat_g: 0.3, carb_g: 23, fiber_g: 2.6, sugar_g: 12, sodium_mg: 1 },
      { id: 'f2', name: 'Susu UHT', brand: 'Merek A', serving_g: 200, estimate: false, energy_kcal: 65, protein_g: 3, fat_g: 3.5, carb_g: 5, fiber_g: null, sugar_g: 5, sodium_mg: 50 }]);
    const ayam = c.find((x) => x.key === 'ayam bakar + nasi')!;
    expect(ayam).toMatchObject({ times: 2, price: 19000, place: 'Warteg A', kind: 'main', lastDate: '2026-12-02', account_id: 'acc1' });
    expect(c.filter((x) => x.key === 'pisang')).toHaveLength(1);
    expect(c.find((x) => x.key === 'susu uht')).toMatchObject({ price: null, kind: 'snack', label: 'Susu UHT (Merek A)', totals: { energy_kcal: 130, fiber_g: null } });
  });
});

describe('planDay (D-79)', () => {
  const candidates = buildCandidates(history, []);
  const slots = slotsFor({ fasting_enabled: true, eat_start: '12:00', eat_end: '20:00' });

  it('memenuhi slot sesuai jenis, tanpa menu kembar, tanpa melewati batas gula', () => {
    const p = planDay({ date: '2026-12-09', slots, candidates, targets: T, budget: 60000, avoid: [] });
    const keys = p.slots.map((s) => s.candidate?.key);
    expect(new Set(keys).size).toBe(3);
    expect(p.slots[0].candidate!.kind).toBe('main');
    expect(p.slots[1].candidate!.kind).toBe('snack');
    expect(p.totals.sugar_g!).toBeLessThanOrEqual(50);
    expect(p.price).toBeLessThanOrEqual(60000);
  });

  it('pasti sama untuk masukan sama, dan pantangan dihormati', () => {
    const a = planDay({ date: '2026-12-09', slots, candidates, targets: T, budget: null, avoid: ['ayam'] });
    const b = planDay({ date: '2026-12-09', slots, candidates, targets: T, budget: null, avoid: ['ayam'] });
    expect(a.slots.map((s) => s.candidate?.key)).toEqual(b.slots.map((s) => s.candidate?.key));
    expect(a.slots.some((s) => /ayam/i.test(s.candidate?.label ?? ''))).toBe(false);
  });

  it('penjelasan: kurang energi, harga belum diketahui, data sedikit', () => {
    const p = planDay({ date: '2026-12-09', slots, candidates, targets: T, budget: null, avoid: [] });
    expect(p.notes.some((n) => n.startsWith('Kurang ±'))).toBe(true);
    expect(p.notes.some((n) => n.includes('Pilihan menu masih sedikit'))).toBe(true);
  });

  it('tanpa kandidat: slot kosong dan ajakan mencatat', () => {
    const p = planDay({ date: '2026-12-09', slots, candidates: [], targets: T, budget: null, avoid: [] });
    expect(p.slots.every((s) => s.candidate === null)).toBe(true);
    expect(p.notes[0]).toContain('Belum ada menu yang dikenal');
  });

  it('tukar satu slot memberi menu lain dan menghormati yang ditolak', () => {
    const input = { date: '2026-12-09', slots, candidates, targets: T, budget: null, avoid: [] };
    const p = planDay(input);
    const cur = p.slots.map((s) => s.candidate);
    const q = swapSlot(input, cur, 0);
    expect(q.slots[0].candidate!.key).not.toBe(cur[0]!.key);
    expect(q.slots[1].candidate!.key).toBe(cur[1]!.key);
    const r = swapSlot(input, q.slots.map((s) => s.candidate), 0, [cur[0]!.key]);
    expect(r.slots[0].candidate!.key).not.toBe(cur[0]!.key);
  });

  it('menu yang baru dimakan kemarin dihindari bila ada pilihan setara', () => {
    const twin = buildCandidates([
      meal('2026-12-08', [fi('Menu X', 900)], 'A', 20000), meal('2026-12-01', [fi('Menu Y', 900)], 'B', 20000),
    ], []);
    const p = planDay({ date: '2026-12-09', slots: [{ time: '12:00', meal_type: 'lunch', kind: 'main' }], candidates: twin, targets: T, budget: null, avoid: [] });
    expect(p.slots[0].candidate!.key).toBe('menu y');
  });
});

describe('pengingat makan (D-79)', () => {
  it('jam menu sampai 15 menit, lalu 45 sampai 60 menit sesudahnya', () => {
    expect(mealReminderDue('12:00', '11:59')).toBeNull();
    expect(mealReminderDue('12:00', '12:00')).toBe('time');
    expect(mealReminderDue('12:00', '12:14')).toBe('time');
    expect(mealReminderDue('12:00', '12:30')).toBeNull();
    expect(mealReminderDue('12:00', '12:45')).toBe('late');
    expect(mealReminderDue('12:00', '13:00')).toBeNull();
  });
});
