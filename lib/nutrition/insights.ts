// Wawasan biaya gizi, Tahap C (D-78). Fungsi murni dari catatan makan dan pengeluaran Makan & minum.
// Semua angka dihitung dari data pengguna sendiri. Tidak ada angka rujukan luar di sini.
import type { MealLog } from './store';

export type FoodSpendTx = { id: string; occurred_at: string; amount: number; merchant: string | null };

export type MerchantProtein = { merchant: string; meals: number; spend: number; protein_g: number; rpPer10gProtein: number };

export type Insights = {
  days: number;
  /** total pengeluaran kategori Makan & minum dalam periode */
  spend: number;
  spendPerDay: number;
  /** rata-rata harga per kali makan yang tertaut transaksi */
  bought: { meals: number; avgPrice: number | null; avgKcal: number | null; avgProtein: number | null };
  homemade: { meals: number; avgKcal: number | null; avgProtein: number | null };
  /** tempat beli dengan protein termurah, minimal 2 kali makan dengan protein diketahui */
  proteinValue: MerchantProtein[];
  drinks: { spend: number; sugar_g: number; count: number };
  /** bagian pengeluaran makan yang sudah dicatat isinya (0 sampai 1) */
  coverage: number;
};

const sumBy = <T>(list: T[], f: (x: T) => number) => list.reduce((n, x) => n + f(x), 0);
const avg = (n: number, d: number) => (d > 0 ? n / d : null);

/**
 * Satu transaksi bisa dipakai beberapa catatan makan, jadi harganya dibagi rata ke catatan-catatan itu
 * supaya tidak terhitung ganda.
 */
export function insights(meals: MealLog[], txs: FoodSpendTx[], days: number): Insights {
  const perTx = new Map<string, number>();
  for (const m of meals) if (m.transaction_id) perTx.set(m.transaction_id, (perTx.get(m.transaction_id) ?? 0) + 1);
  const price = (m: MealLog) => (m.transaction_id && m.tx ? m.tx.amount / (perTx.get(m.transaction_id) ?? 1) : 0);
  const kcal = (m: MealLog) => sumBy(m.items, (i) => i.energy_kcal);
  const protein = (m: MealLog) => (m.items.some((i) => i.protein_g == null) ? null : sumBy(m.items, (i) => i.protein_g ?? 0));

  const bought = meals.filter((m) => m.transaction_id && m.tx);
  const home = meals.filter((m) => !m.transaction_id);
  const withProtein = (list: MealLog[]) => list.map(protein).filter((p): p is number => p != null);

  const byMerchant = new Map<string, { meals: number; spend: number; protein: number }>();
  for (const m of bought) {
    const p = protein(m);
    const name = m.tx?.merchant?.trim() || m.note?.trim();
    if (p == null || p <= 0 || !name) continue;
    const key = name.toLowerCase();
    const cur = byMerchant.get(key) ?? { meals: 0, spend: 0, protein: 0 };
    byMerchant.set(key, { meals: cur.meals + 1, spend: cur.spend + price(m), protein: cur.protein + p });
  }
  const label = new Map(bought.map((m) => [(m.tx?.merchant?.trim() || m.note?.trim() || '').toLowerCase(), m.tx?.merchant?.trim() || m.note?.trim() || '']));
  const proteinValue = [...byMerchant.entries()]
    .filter(([, v]) => v.meals >= 2)
    .map(([k, v]) => ({ merchant: label.get(k) ?? k, meals: v.meals, spend: Math.round(v.spend), protein_g: Math.round(v.protein), rpPer10gProtein: Math.round((v.spend / v.protein) * 10) }))
    .sort((a, b) => a.rpPer10gProtein - b.rpPer10gProtein);

  const drinks = meals.filter((m) => m.meal_type === 'drink');
  const spend = sumBy(txs, (t) => t.amount);
  const linkedSpend = sumBy(txs.filter((t) => perTx.has(t.id)), (t) => t.amount);
  const bp = withProtein(bought), hp = withProtein(home);

  return {
    days, spend, spendPerDay: Math.round(spend / Math.max(1, days)),
    bought: {
      meals: bought.length, avgPrice: bought.length ? Math.round(sumBy(bought, price) / bought.length) : null,
      avgKcal: avg(sumBy(bought, kcal), bought.length), avgProtein: avg(sumBy(bp, (x) => x), bp.length),
    },
    homemade: { meals: home.length, avgKcal: avg(sumBy(home, kcal), home.length), avgProtein: avg(sumBy(hp, (x) => x), hp.length) },
    proteinValue,
    drinks: {
      count: drinks.length, spend: Math.round(sumBy(drinks, price)),
      sugar_g: Math.round(sumBy(drinks, (m) => sumBy(m.items, (i) => i.sugar_g ?? 0))),
    },
    coverage: spend > 0 ? linkedSpend / spend : 0,
  };
}
