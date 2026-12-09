-- D-81: gabung kategori (fitur lama, AUDIT 7 no. 22).
-- Semua transaksi dan tagihan kategori asal pindah ke kategori tujuan dalam satu transaksi database.
-- Nama kategori asal disimpan sebagai subkategori, jadi rinciannya tidak hilang.
-- Kategori asal dihapus, kecuali kategori bawaan yang cukup disembunyikan (slug-nya dipakai kode lain).
-- security invoker: RLS tetap berlaku, pengguna hanya bisa menggabung kategorinya sendiri.

create or replace function public.merge_categories(p_source uuid, p_target uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  s public.categories;
  t public.categories;
  n_tx int;
  n_bill int;
  n_mem int;
begin
  select * into s from public.categories where id = p_source;
  select * into t from public.categories where id = p_target;
  if s.id is null or t.id is null then
    raise exception 'Kategori tidak ditemukan.' using errcode = 'P0002';
  end if;
  if s.id = t.id then
    raise exception 'Pilih dua kategori yang berbeda.' using errcode = '22023';
  end if;
  if s.kind <> t.kind then
    raise exception 'Kategori pengeluaran dan pemasukan tidak bisa digabung.' using errcode = '22023';
  end if;

  update public.transactions
     set category_id = t.id, subcategory = coalesce(nullif(subcategory, ''), s.name), updated_at = now()
   where category_id = s.id;
  get diagnostics n_tx = row_count;

  update public.bills set category_id = t.id, updated_at = now() where category_id = s.id;
  get diagnostics n_bill = row_count;

  -- memori Ra "merchant X masuk kategori Y" ikut diarahkan ke kategori tujuan
  update public.agent_memory
     set value = jsonb_set(value, '{category_id}', to_jsonb(t.id::text)), updated_at = now()
   where value ->> 'category_id' = s.id::text;
  get diagnostics n_mem = row_count;

  update public.categories set
    keywords = array(select distinct k from unnest(t.keywords || s.keywords) k where k <> '' order by k),
    subcategories = array(select distinct k from unnest(t.subcategories || s.subcategories || array[s.name]) k where k <> '' order by k),
    monthly_budget = case when t.monthly_budget is null and s.monthly_budget is null then null
                          else coalesce(t.monthly_budget, 0) + coalesce(s.monthly_budget, 0) end,
    updated_at = now()
  where id = t.id;

  if s.is_default then
    update public.categories set is_hidden = true, monthly_budget = null, keywords = '{}', updated_at = now() where id = s.id;
  else
    delete from public.categories where id = s.id;
  end if;

  return jsonb_build_object('transactions', n_tx, 'bills', n_bill, 'memories', n_mem, 'source_hidden', s.is_default);
end;
$$;

revoke execute on function public.merge_categories(uuid, uuid) from anon, public;
grant execute on function public.merge_categories(uuid, uuid) to authenticated;
