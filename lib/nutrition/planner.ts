// Mesin rencana makan tanpa Gemini, Tahap D (D-79). KONSEP-MAKAN 4.6.
// Versi kecil "diet problem" (Stigler, 1945): pilih kombinasi menu yang dekat dengan target gizi, tidak melewati
// batas, dan murah. Kandidat hanya dari data pengguna sendiri, jadi tidak ada angka gizi atau harga karangan.
// Pencarian: greedy per slot, lalu perbaikan lokal (tukar satu slot) sampai skor tidak membaik.
import { DAILY_LIMITS, type DailyTargets } from './akg';
import { NUTRIENTS, type MealType, type Nutrients } from './meals';

export type PlanItemSnap = Nutrients & { name: string; grams: number; food_id: string | null; estimate: boolean };
export type Candidate = {
  key: string; label: string; place: string | null; items: PlanItemSnap[];
  /** median harga yang pernah dibayar, null = belum diketahui (tidak dikarang) */
  price: number | null; account_id: string | null;
  kind: 'main' | 'snack'; totals: Nutrients; times: number; lastDate: string | null;
};
export type Slot = { time: string; meal_type: MealType; kind: 'main' | 'snack' };
export type PlannedSlot = Slot & { candidate: Candidate | null };
export type DayPlan = {
  date: string; slots: PlannedSlot[]; totals: Nutrients; price: number; unknownPrices: number; score: number; notes: string[];
};
export type PlanInput = {
  date: string; slots: Slot[]; candidates: Candidate[]; targets: DailyTargets | null;
  budget: number | null; avoid: string[];
  /** tanggal terakhir tiap kandidat dimakan atau direncanakan, untuk variasi */
  recent?: Map<string, string>;
  /** total gizi kemarin, untuk kalimat penjelasan */
  yesterday?: Partial<Record<keyof Nutrients, number>> | null;
};

const MAIN_KCAL = 350;
const round1 = (n: number) => Math.round(n * 10) / 10;
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const toHhmm = (m: number) => `${String(Math.floor((((m % 1440) + 1440) % 1440) / 60)).padStart(2, '0')}:${String((((m % 1440) + 1440) % 1440) % 60).padStart(2, '0')}`;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export function sumNutrients(list: Nutrients[]): Nutrients {
  const out = { energy_kcal: 0 } as Nutrients;
  for (const k of NUTRIENTS) {
    if (k === 'energy_kcal') continue;
    out[k] = list.some((x) => x[k] == null) ? null : 0;
  }
  for (const x of list) {
    out.energy_kcal += x.energy_kcal;
    for (const k of NUTRIENTS) if (k !== 'energy_kcal' && out[k] != null) out[k] = (out[k] as number) + (x[k] as number);
  }
  out.energy_kcal = round1(out.energy_kcal);
  for (const k of NUTRIENTS) if (k !== 'energy_kcal') out[k] = out[k] == null ? null : round1(out[k] as number);
  return out;
}

/**
 * Slot makan dari jendela makan. Puasa aktif: makan di awal jendela, camilan di tengah, makan 30 menit sebelum tutup
 * (jendela di bawah 6 jam hanya dua kali makan). Tanpa puasa: sarapan, siang, camilan, malam.
 */
export function slotsFor(p: { fasting_enabled: boolean; eat_start: string; eat_end: string } | null): Slot[] {
  if (!p?.fasting_enabled) {
    return [
      { time: '07:00', meal_type: 'breakfast', kind: 'main' }, { time: '12:30', meal_type: 'lunch', kind: 'main' },
      { time: '16:00', meal_type: 'snack', kind: 'snack' }, { time: '19:00', meal_type: 'dinner', kind: 'main' },
    ];
  }
  const start = toMin(p.eat_start);
  let len = toMin(p.eat_end) - start;
  if (len <= 0) len += 1440;
  const typeAt = (m: number): MealType => {
    const h = Math.floor((((m % 1440) + 1440) % 1440) / 60);
    return h < 10 && h >= 4 ? 'breakfast' : h < 15 && h >= 10 ? 'lunch' : 'dinner';
  };
  const first: Slot = { time: toHhmm(start), meal_type: typeAt(start), kind: 'main' };
  const last: Slot = { time: toHhmm(start + len - 30), meal_type: typeAt(start + len - 30), kind: 'main' };
  if (len < 6 * 60) return [first, last];
  return [first, { time: toHhmm(start + Math.round(len / 2 / 30) * 30), meal_type: 'snack', kind: 'snack' }, last];
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
};
const signature = (names: string[]) => names.map((n) => n.trim().toLowerCase()).sort().join(' + ');

export type MealSource = {
  date: string; items: PlanItemSnap[]; place: string | null; price: number | null; account_id: string | null;
};
export type FoodSource = Nutrients & { id: string; name: string; brand: string | null; serving_g: number; estimate: boolean };

/** Kandidat menu: satu catatan makan = satu kandidat (digabung bila isinya sama), ditambah item katalog. */
export function buildCandidates(meals: MealSource[], foods: FoodSource[]): Candidate[] {
  const byKey = new Map<string, { latest: MealSource; prices: number[]; places: Map<string, number>; times: number; accounts: Map<string, number> }>();
  for (const m of [...meals].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!m.items.length) continue;
    const key = signature(m.items.map((i) => i.name));
    const cur = byKey.get(key) ?? { latest: m, prices: [] as number[], places: new Map<string, number>(), times: 0, accounts: new Map<string, number>() };
    cur.latest = m; cur.times++;
    if (m.price != null) cur.prices.push(m.price);
    if (m.place) cur.places.set(m.place, (cur.places.get(m.place) ?? 0) + 1);
    if (m.account_id) cur.accounts.set(m.account_id, (cur.accounts.get(m.account_id) ?? 0) + 1);
    byKey.set(key, cur);
  }
  const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
  const out: Candidate[] = [];
  for (const [key, v] of byKey) {
    const totals = sumNutrients(v.latest.items);
    out.push({
      key, label: v.latest.items.map((i) => i.name).join(', '), place: top(v.places), items: v.latest.items,
      price: median(v.prices), account_id: top(v.accounts), kind: totals.energy_kcal >= MAIN_KCAL ? 'main' : 'snack',
      totals, times: v.times, lastDate: v.latest.date,
    });
  }
  for (const f of foods) {
    const key = signature([f.name]);
    if (byKey.has(key)) continue;
    const g = f.serving_g, k = g / 100;
    const item: PlanItemSnap = { name: f.name, grams: g, food_id: f.id, estimate: f.estimate, energy_kcal: round1(f.energy_kcal * k) } as PlanItemSnap;
    for (const n of NUTRIENTS) if (n !== 'energy_kcal') item[n] = f[n] == null ? null : round1((f[n] as number) * k);
    out.push({
      key, label: f.brand ? `${f.name} (${f.brand})` : f.name, place: null, items: [item], price: null, account_id: null,
      kind: item.energy_kcal >= MAIN_KCAL ? 'main' : 'snack', totals: sumNutrients([item]), times: 0, lastDate: null,
    });
  }
  return out.sort((a, b) => a.key.localeCompare(b.key));
}

const violatesAvoid = (c: Candidate, avoid: string[]) => {
  const text = `${c.label} ${c.items.map((i) => i.name).join(' ')}`.toLowerCase();
  return avoid.some((w) => w.trim().length >= 2 && text.includes(w.trim().toLowerCase()));
};

/** Skor susunan (makin kecil makin baik). `share` = bagian target yang seharusnya sudah terpenuhi oleh slot terisi. */
function score(chosen: Candidate[], input: PlanInput, share = 1): number {
  const t = sumNutrients(chosen.map((c) => c.totals));
  let s = 0;
  if (input.targets) {
    const T = input.targets.energy_kcal * share;
    s += (Math.abs(t.energy_kcal - T) / T) * 100;
    if (t.energy_kcal < 0.9 * T) s += ((0.9 * T - t.energy_kcal) / T) * 100; // lantai energi (KONSEP 4.8)
    const P = input.targets.protein_g * share;
    if (t.protein_g != null && t.protein_g < P) s += ((P - t.protein_g) / P) * 60;
  }
  for (const k of ['sugar_g', 'sodium_mg', 'fat_g'] as const) {
    const lim = DAILY_LIMITS[k] * share, v = t[k];
    if (v != null && v > lim) s += 50 + ((v - lim) / lim) * 200;
  }
  const price = chosen.reduce((n, c) => n + (c.price ?? 0), 0);
  if (input.budget && price > input.budget * share) s += 30 + ((price - input.budget * share) / (input.budget * share)) * 100;
  for (const c of chosen) {
    if (c.price == null) s += 3;
    const last = input.recent?.get(c.key) ?? c.lastDate;
    if (last) {
      const d = daysBetween(last, input.date);
      if (d >= 0 && d <= 2) s += 15 - d * 5;
    }
  }
  const keys = chosen.map((c) => c.key);
  if (new Set(keys).size !== keys.length) s += 1000;
  return s;
}

const SHARE: Record<Slot['kind'], number> = { main: 2, snack: 1 };

/** Susun rencana satu hari. Hasilnya pasti sama untuk masukan yang sama (urutan kandidat diurutkan kunci). */
export function planDay(input: PlanInput): DayPlan {
  const pool = input.candidates.filter((c) => !violatesAvoid(c, input.avoid));
  const weights = input.slots.map((s) => SHARE[s.kind]);
  const wsum = weights.reduce((a, b) => a + b, 0) || 1;
  const forSlot = (s: Slot) => {
    const same = pool.filter((c) => c.kind === s.kind);
    return same.length ? same : pool;
  };

  // greedy: isi slot satu per satu, target dibagi sebanding bobot slot yang sudah terisi
  const chosen: (Candidate | null)[] = input.slots.map(() => null);
  let filledShare = 0;
  input.slots.forEach((s, i) => {
    filledShare += weights[i] / wsum;
    let best: Candidate | null = null, bestScore = Infinity;
    for (const c of forSlot(s)) {
      const trial = [...chosen.filter((x): x is Candidate => !!x), c];
      const sc = score(trial, input, filledShare);
      if (sc < bestScore) { best = c; bestScore = sc; }
    }
    chosen[i] = best;
  });

  // perbaikan lokal: tukar satu slot bila skor total turun
  const full = () => chosen.filter((x): x is Candidate => !!x);
  let current = score(full(), input);
  for (let iter = 0; iter < 20; iter++) {
    let improved = false;
    input.slots.forEach((s, i) => {
      for (const c of forSlot(s)) {
        if (c === chosen[i]) continue;
        const prev = chosen[i];
        chosen[i] = c;
        const sc = score(full(), input);
        if (sc < current - 1e-9) { current = sc; improved = true; } else chosen[i] = prev;
      }
    });
    if (!improved) break;
  }
  return finish(input, chosen);
}

/** Tukar satu slot dengan kandidat terbaik berikutnya (tidak sama dengan yang sekarang atau yang sudah ditolak). */
export function swapSlot(input: PlanInput, current: (Candidate | null)[], index: number, exclude: string[] = []): DayPlan {
  const pool = input.candidates.filter((c) => !violatesAvoid(c, input.avoid) && !exclude.includes(c.key) && c.key !== current[index]?.key);
  const s = input.slots[index];
  const options = pool.filter((c) => c.kind === s.kind).length ? pool.filter((c) => c.kind === s.kind) : pool;
  let best: Candidate | null = current[index], bestScore = Infinity;
  for (const c of options) {
    const trial = current.map((x, i) => (i === index ? c : x)).filter((x): x is Candidate => !!x);
    const sc = score(trial, input);
    if (sc < bestScore) { best = c; bestScore = sc; }
  }
  return finish(input, current.map((x, i) => (i === index ? best : x)));
}

function finish(input: PlanInput, chosen: (Candidate | null)[]): DayPlan {
  const picked = chosen.filter((x): x is Candidate => !!x);
  const totals = sumNutrients(picked.map((c) => c.totals));
  const price = picked.reduce((n, c) => n + (c.price ?? 0), 0);
  const unknownPrices = picked.filter((c) => c.price == null).length;
  return {
    date: input.date, slots: input.slots.map((s, i) => ({ ...s, candidate: chosen[i] })), totals, price, unknownPrices,
    score: Math.round(score(picked, input) * 10) / 10, notes: explain(input, totals, price, unknownPrices, picked.length),
  };
}

const f0 = (n: number) => Math.round(n).toLocaleString('id-ID');

/** Kalimat penjelasan dari templat berdasarkan alasan skor, bukan dari model. */
export function explain(input: PlanInput, t: Nutrients, price: number, unknownPrices: number, filled: number): string[] {
  const notes: string[] = [];
  if (!input.candidates.length) return ['Belum ada menu yang dikenal. Catat makan beberapa hari atau isi katalog, lalu susun ulang.'];
  if (filled < input.slots.length) notes.push('Sebagian slot kosong karena pilihan menu belum cukup.');
  if (input.targets) {
    const gap = input.targets.energy_kcal - t.energy_kcal;
    if (gap > input.targets.energy_kcal * 0.1) notes.push(`Kurang ±${f0(gap)} kkal dari target. Tambah porsi nasi atau camilan di slot sore.`);
    else if (-gap > input.targets.energy_kcal * 0.1) notes.push(`Lebih ±${f0(-gap)} kkal dari target. Kurangi porsi salah satu menu.`);
    if (t.protein_g != null && t.protein_g < input.targets.protein_g) notes.push(`Protein ${f0(t.protein_g)} g, di bawah target ${f0(input.targets.protein_g)} g.`);
  }
  const y = input.yesterday;
  for (const [k, label, unit] of [['sugar_g', 'Gula', 'g'], ['sodium_mg', 'Natrium', 'mg'], ['fat_g', 'Lemak', 'g']] as const) {
    const v = t[k], lim = DAILY_LIMITS[k];
    if (v != null && v > lim) notes.push(`${label} ±${f0(v)} ${unit} melewati batas ${f0(lim)} ${unit}.`);
    else if (y?.[k] != null && (y[k] as number) > lim && v != null) notes.push(`Kemarin ${label.toLowerCase()} lewat batas, rencana ini menjaganya di ±${f0(v)} ${unit}.`);
  }
  if (input.budget && price > input.budget) notes.push(`Perkiraan biaya Rp${f0(price)} melewati anggaran Rp${f0(input.budget)}.`);
  if (unknownPrices) notes.push(`${unknownPrices} menu belum punya data harga, jadi total biaya belum lengkap.`);
  if (input.candidates.length < input.slots.length * 3) notes.push('Pilihan menu masih sedikit, rencana bisa berulang. Pakai "Ide menu baru" untuk menambah variasi.');
  return notes;
}

/**
 * Pengingat makan (D-79). 'now' di [jam menu, +15 menit) memberi pengingat waktu makan, dan [+45, +60 menit)
 * memberi pengingat "belum dicatat". Jendela 15 menit memberi ruang bagi tick pg_cron 5 menit yang terlambat,
 * pengiriman ganda dicegah dedupe_key.
 */
export function mealReminderDue(slotTime: string, nowHhmm: string): 'time' | 'late' | null {
  const d = toMin(nowHhmm) - toMin(slotTime);
  if (d >= 0 && d < 15) return 'time';
  if (d >= 45 && d < 60) return 'late';
  return null;
}
