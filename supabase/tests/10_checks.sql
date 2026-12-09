-- Uji migrasi: RLS, saldo otomatis, bootstrap, impor. Gagal = exception.
\set ON_ERROR_STOP on
insert into auth.users values ('11111111-1111-1111-1111-111111111111', 'a@example.com'),
                              ('22222222-2222-2222-2222-222222222222', 'b@example.com');

-- Semua tabel public wajib RLS aktif.
do $$ begin
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity) then
    raise exception 'Ada tabel tanpa RLS';
  end if;
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
select public.bootstrap_user();
select public.bootstrap_user();  -- idempoten
do $$ begin
  if (select count(*) from public.categories) <> 21 then raise exception 'kategori bawaan harus 21'; end if;
  if (select count(*) from public.settings) <> 10 then raise exception 'settings default harus 10'; end if;
end $$;

insert into public.accounts (id, name, type, opening_balance, balance)
values ('aaaaaaaa-0000-0000-0000-000000000001', 'BCA', 'bank', 1000000, 999),
       ('aaaaaaaa-0000-0000-0000-000000000002', 'Dana', 'ewallet', 0, 0);
-- balance dari klien diabaikan, diisi opening_balance
do $$ begin
  if (select balance from public.accounts where name = 'BCA') <> 1000000 then raise exception 'balance awal salah'; end if;
end $$;

insert into public.transactions (id, kind, amount, account_id, occurred_at)
values ('bbbbbbbb-0000-0000-0000-000000000001', 'expense', 30000, 'aaaaaaaa-0000-0000-0000-000000000001', now());
insert into public.transactions (kind, amount, account_id, to_account_id, occurred_at)
values ('transfer', 500000, 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', now());
update public.transactions set amount = 25000 where id = 'bbbbbbbb-0000-0000-0000-000000000001';
update public.accounts set balance = 1 where name = 'Dana';            -- harus diabaikan
update public.accounts set opening_balance = 1100000 where name = 'BCA';
do $$ begin
  if (select balance from public.accounts where name = 'BCA') <> 1100000 - 25000 - 500000 then raise exception 'saldo BCA salah'; end if;
  if (select balance from public.accounts where name = 'Dana') <> 500000 then raise exception 'saldo Dana salah'; end if;
  if exists (select 1 from public.check_account_balances() where stored <> computed) then raise exception 'saldo tidak konsisten'; end if;
end $$;
delete from public.transactions where id = 'bbbbbbbb-0000-0000-0000-000000000001';
do $$ begin
  if (select balance from public.accounts where name = 'BCA') <> 600000 then raise exception 'saldo setelah hapus salah'; end if;
end $$;

-- Transfer ke akun sendiri ditolak, nominal nol ditolak
do $$ begin
  begin
    insert into public.transactions (kind, amount, account_id, to_account_id, occurred_at)
    values ('transfer', 1, 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', now());
    raise exception 'transfer ke akun sama seharusnya ditolak';
  exception when check_violation then null; end;
  begin
    insert into public.transactions (kind, amount, account_id, occurred_at)
    values ('expense', 0, 'aaaaaaaa-0000-0000-0000-000000000001', now());
    raise exception 'nominal nol seharusnya ditolak';
  exception when check_violation then null; end;
end $$;

-- RPC impor bisa dipanggil pengguna yang login (butuh GRANT execute, lihat 0014)
do $$ begin
  perform public.import_legacy_backup('{"tables": {"holidays": [{"id": "cccccccc-0000-0000-0000-000000000001", "name": "Libur uji", "start_date": "2026-12-25", "end_date": null}]}, "log": {"file_sha256": "uji"}}'::jsonb);
  if (select count(*) from public.holidays) <> 1 then raise exception 'impor RPC gagal menyisipkan'; end if;
end $$;

-- Pengguna B tidak bisa melihat atau memakai akun A
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
do $$ begin
  if (select count(*) from public.accounts) <> 0 then raise exception 'RLS bocor: B melihat akun A'; end if;
  if (select count(*) from public.transactions) <> 0 then raise exception 'RLS bocor: B melihat transaksi A'; end if;
  begin
    insert into public.transactions (kind, amount, account_id, occurred_at)
    values ('income', 5, 'aaaaaaaa-0000-0000-0000-000000000001', now());
    raise exception 'B berhasil memakai akun A';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.accounts (user_id, name, type) values ('11111111-1111-1111-1111-111111111111', 'X', 'bank');
    raise exception 'B berhasil menulis atas nama A';
  exception when insufficient_privilege then null; end;
end $$;

-- Pemulihan cadangan Kompas (0022): hanya menambah yang hilang, saldo ikut benar, tanpa peristiwa otomasi.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
select public.bootstrap_user();
do $$
declare
  r jsonb;
  pay jsonb := jsonb_build_object('tables', jsonb_build_object(
    'accounts', jsonb_build_array(jsonb_build_object('id', 'cccccccc-0000-0000-0000-0000000000a1', 'name', 'Pulih', 'type', 'bank', 'opening_balance', 200000, 'balance', 5, 'created_at', '2026-01-01T00:00:00Z', 'kolom_lama_tidak_ada', 1)),
    'transactions', jsonb_build_array(jsonb_build_object('id', 'cccccccc-0000-0000-0000-0000000000b1', 'kind', 'expense', 'amount', 50000, 'account_id', 'cccccccc-0000-0000-0000-0000000000a1', 'occurred_at', '2026-01-02T00:00:00Z')),
    'settings', jsonb_build_array(jsonb_build_object('id', 'cccccccc-0000-0000-0000-0000000000c1', 'key', 'briefing_time', 'value', '"05:00"'::jsonb))
  ));
begin
  r := public.restore_kompas_backup(pay);
  if (r ->> 'accounts')::int <> 1 or (r ->> 'transactions')::int <> 1 then raise exception 'pemulihan pertama salah: %', r; end if;
  if (r ->> 'settings')::int <> 0 or (select value #>> '{}' from public.settings where key = 'briefing_time') <> '06:30' then raise exception 'pengaturan yang ada tidak boleh ditimpa'; end if;
  if (select balance from public.accounts where id = 'cccccccc-0000-0000-0000-0000000000a1') <> 150000 then raise exception 'saldo pulihan salah'; end if;
  if exists (select 1 from public.automation_events) then raise exception 'pemulihan memicu peristiwa otomasi'; end if;
  r := public.restore_kompas_backup(pay);
  if (r ->> 'accounts')::int <> 0 or (r ->> 'transactions')::int <> 0 then raise exception 'pemulihan ulang menggandakan: %', r; end if;
  if (select balance from public.accounts where id = 'cccccccc-0000-0000-0000-0000000000a1') <> 150000 then raise exception 'saldo berubah setelah pemulihan ulang'; end if;
  begin
    perform public.restore_kompas_backup('{"tables": {"agent_actions": [{}]}}'::jsonb);
    raise exception 'tabel di luar daftar bisa dipulihkan';
  exception when raise_exception then
    if sqlerrm not like 'Tabel % tidak boleh dipulihkan' then raise; end if;
  end;
end $$;

-- Makan & Puasa (0025): satu sesi puasa terbuka, urutan waktu, RLS antarpengguna, kategori notifikasi, pemulihan.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
do $$
declare r jsonb;
begin
  insert into public.nutrition_profiles (sex, birth_date, fasting_enabled) values ('male', '2004-05-10', true);
  insert into public.fasting_sessions (started_at, target_hours, started_by) values ('2026-12-06T13:00:00Z', 16, 'schedule');
  begin
    insert into public.fasting_sessions (started_at, target_hours) values ('2026-12-06T14:00:00Z', 16);
    raise exception 'dua sesi puasa terbuka seharusnya ditolak';
  exception when unique_violation then null; end;
  begin
    update public.fasting_sessions set ended_at = '2026-12-06T12:00:00Z', ended_by = 'manual' where ended_at is null;
    raise exception 'akhir puasa sebelum mulai seharusnya ditolak';
  exception when check_violation then null; end;
  update public.fasting_sessions set ended_at = '2026-12-07T05:00:00Z', ended_by = 'manual' where ended_at is null;
  insert into public.water_logs (ml) values (250);
  begin
    insert into public.water_logs (ml) values (0);
    raise exception 'air 0 mL seharusnya ditolak';
  exception when check_violation then null; end;
  insert into public.notifications (title, category, actions) values ('Waktunya minum', 'nutrition', '[{"action":"water_250","title":"+250 mL"}]');
  r := public.restore_kompas_backup(jsonb_build_object('tables', jsonb_build_object(
    'water_logs', jsonb_build_array(jsonb_build_object('id', 'cccccccc-0000-0000-0000-0000000000d1', 'ml', 500, 'drank_at', '2026-12-01T01:00:00Z')),
    'nutrition_profiles', jsonb_build_array(jsonb_build_object('id', 'cccccccc-0000-0000-0000-0000000000d2', 'sex', 'female')))));
  if (r ->> 'water_logs')::int <> 1 or (r ->> 'nutrition_profiles')::int <> 0 then raise exception 'pemulihan makan salah: %', r; end if;
  if (select sex from public.nutrition_profiles) <> 'male' then raise exception 'profil makan yang ada tertimpa'; end if;
end $$;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
do $$ begin
  if exists (select 1 from public.fasting_sessions) or exists (select 1 from public.water_logs) or exists (select 1 from public.nutrition_profiles) then
    raise exception 'RLS bocor: A melihat data makan B';
  end if;
end $$;

-- Catat makan (0026): item hanya ke catatan sendiri, null bukan nol, hapus catatan ikut menghapus item, katalog unik, RLS, pemulihan.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
do $$
declare f uuid; m uuid; r jsonb;
begin
  insert into public.foods (name, brand, serving_label, serving_g, energy_kcal, sugar_g, source) values ('Teh botol', 'Merek A', '1 botol', 350, 40, 8.6, 'label') returning id into f;
  begin
    insert into public.foods (name, brand, serving_g, energy_kcal) values ('teh BOTOL', 'merek a', 350, 40);
    raise exception 'katalog kembar seharusnya ditolak';
  exception when unique_violation then null; end;
  insert into public.meal_logs (eaten_at, meal_type, source) values ('2026-12-07T05:40:00Z', 'lunch', 'agent') returning id into m;
  insert into public.meal_log_items (meal_log_id, food_id, name, grams, energy_kcal, sugar_g) values (m, f, 'Teh botol', 350, 140, 30.1);
  insert into public.meal_log_items (meal_log_id, name, grams, energy_kcal, estimate) values (m, 'Nasi padang', 400, 720, true);
  if (select count(*) from public.meal_log_items where sugar_g is null) <> 1 then raise exception 'gula yang tidak diketahui harus null'; end if;
  begin
    insert into public.meal_log_items (meal_log_id, name, grams, energy_kcal) values (m, 'nol gram', 0, 10);
    raise exception 'porsi 0 g seharusnya ditolak';
  exception when check_violation then null; end;
  delete from public.foods where id = f;
  if (select count(*) from public.meal_log_items where meal_log_id = m and food_id is null) <> 2 then raise exception 'hapus katalog harus melepas food_id, bukan menghapus riwayat'; end if;
  r := public.restore_kompas_backup(jsonb_build_object('tables', jsonb_build_object(
    'meal_log_items', jsonb_build_array(jsonb_build_object('id', 'cccccccc-0000-0000-0000-0000000000e3', 'meal_log_id', 'cccccccc-0000-0000-0000-0000000000e2', 'name', 'Roti', 'grams', 60, 'energy_kcal', 160)),
    'meal_logs', jsonb_build_array(jsonb_build_object('id', 'cccccccc-0000-0000-0000-0000000000e2', 'eaten_at', '2026-12-01T00:30:00Z', 'meal_type', 'breakfast')),
    'foods', jsonb_build_array(jsonb_build_object('id', 'cccccccc-0000-0000-0000-0000000000e1', 'name', 'Roti tawar', 'serving_g', 60, 'energy_kcal', 266)))));
  if (r ->> 'foods')::int <> 1 or (r ->> 'meal_logs')::int <> 1 or (r ->> 'meal_log_items')::int <> 1 then raise exception 'pemulihan catatan makan salah: %', r; end if;
  delete from public.meal_logs where id = m;
  if exists (select 1 from public.meal_log_items where meal_log_id = m) then raise exception 'item harus ikut terhapus bersama catatan makan'; end if;
end $$;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
do $$ begin
  if exists (select 1 from public.foods) or exists (select 1 from public.meal_logs) or exists (select 1 from public.meal_log_items) then
    raise exception 'RLS bocor: A melihat catatan makan B';
  end if;
  begin
    insert into public.meal_log_items (meal_log_id, name, grams, energy_kcal) values ('cccccccc-0000-0000-0000-0000000000e2', 'susupan', 10, 10);
    raise exception 'A bisa menempelkan item ke catatan makan B';
  exception when raise_exception then
    if sqlerrm not like 'Catatan makan tidak ditemukan%' then raise; end if;
  end;
end $$;

-- Sambung uang (0027): catatan makan menunjuk pengeluaran milik sendiri, hapus transaksi tidak menghapus catatan makan.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
do $$
declare acc uuid; tx uuid; inc uuid; m uuid;
begin
  insert into public.accounts (name, type, opening_balance) values ('Dompet B', 'cash', 100000) returning id into acc;
  insert into public.transactions (kind, amount, account_id, occurred_at, merchant) values ('expense', 22000, acc, now(), 'Warteg') returning id into tx;
  insert into public.transactions (kind, amount, account_id, occurred_at) values ('income', 50000, acc, now()) returning id into inc;
  insert into public.meal_logs (meal_type, transaction_id) values ('lunch', tx) returning id into m;
  begin
    update public.meal_logs set transaction_id = inc where id = m;
    raise exception 'pemasukan seharusnya tidak bisa ditautkan ke catatan makan';
  exception when raise_exception then
    if sqlerrm not like 'Transaksi pengeluaran tidak ditemukan%' then raise; end if;
  end;
  begin
    update public.meal_logs set transaction_id = 'bbbbbbbb-0000-0000-0000-000000000001' where id = m;
    raise exception 'B bisa menautkan transaksi milik A';
  exception when raise_exception then
    if sqlerrm not like 'Transaksi pengeluaran tidak ditemukan%' then raise; end if;
  end;
  delete from public.transactions where id = tx;
  if (select transaction_id from public.meal_logs where id = m) is not null then raise exception 'tautan transaksi harus menjadi null'; end if;
  if (select balance from public.accounts where id = acc) <> 150000 then raise exception 'saldo B salah setelah hapus transaksi makan'; end if;
end $$;

-- Rencana makan (0028): satu rencana per tanggal, slot hanya ke rencana sendiri, hapus rencana ikut hapus slot, RLS, pemulihan.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
do $$
declare p uuid; r jsonb;
begin
  update public.nutrition_profiles set daily_food_budget = 45000, avoid = array['udang'], remind_meals = true;
  insert into public.meal_plans (plan_date, status, notes) values ('2026-12-10', 'accepted', array['Kurang ±200 kkal']) returning id into p;
  insert into public.meal_plan_items (meal_plan_id, slot_time, meal_type, label, candidate_key, items, energy_kcal, est_price)
    values (p, '12:00', 'lunch', 'Nasi, ayam bakar', 'ayam bakar + nasi', '[{"name":"Nasi","grams":150,"energy_kcal":200}]', 650, 18000);
  begin
    insert into public.meal_plans (plan_date) values ('2026-12-10');
    raise exception 'dua rencana di tanggal sama seharusnya ditolak';
  exception when unique_violation then null; end;
  begin
    insert into public.meal_plan_items (meal_plan_id, slot_time, meal_type, label, candidate_key, items, energy_kcal) values (p, '16:00', 'snack', 'x', 'x', '[]', 10);
    raise exception 'slot tanpa item seharusnya ditolak';
  exception when check_violation then null; end;
  r := public.restore_kompas_backup(jsonb_build_object('tables', jsonb_build_object(
    'meal_plan_items', jsonb_build_array(jsonb_build_object('id', 'cccccccc-0000-0000-0000-0000000000f2', 'meal_plan_id', 'cccccccc-0000-0000-0000-0000000000f1', 'slot_time', '19:30', 'meal_type', 'dinner', 'label', 'Pecel lele', 'candidate_key', 'pecel lele', 'items', '[{"name":"Pecel lele","grams":300,"energy_kcal":800}]'::jsonb, 'energy_kcal', 800)),
    'meal_plans', jsonb_build_array(jsonb_build_object('id', 'cccccccc-0000-0000-0000-0000000000f1', 'plan_date', '2026-12-01', 'status', 'accepted')))));
  if (r ->> 'meal_plans')::int <> 1 or (r ->> 'meal_plan_items')::int <> 1 then raise exception 'pemulihan rencana makan salah: %', r; end if;
  delete from public.meal_plans where id = p;
  if exists (select 1 from public.meal_plan_items where meal_plan_id = p) then raise exception 'slot harus ikut terhapus bersama rencana'; end if;
end $$;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
do $$ begin
  if exists (select 1 from public.meal_plans) or exists (select 1 from public.meal_plan_items) then raise exception 'RLS bocor: A melihat rencana makan B'; end if;
  begin
    insert into public.meal_plan_items (meal_plan_id, slot_time, meal_type, label, candidate_key, items, energy_kcal)
      values ('cccccccc-0000-0000-0000-0000000000f1', '12:00', 'lunch', 'susupan', 'susupan', '[{"name":"x","grams":1,"energy_kcal":1}]', 1);
    raise exception 'A bisa menempelkan slot ke rencana B';
  exception when raise_exception then
    if sqlerrm not like 'Rencana makan tidak ditemukan%' then raise; end if;
  end;
end $$;

-- Gabung kategori (0029): transaksi, tagihan, memori pindah, subkategori dan budget digabung, RLS berlaku.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
do $$
declare acc uuid; src uuid; dst uuid; dflt uuid; r jsonb; t public.categories;
begin
  insert into public.accounts (name, type, opening_balance) values ('Dompet gabung', 'cash', 50000) returning id into acc;
  insert into public.categories (name, kind, keywords, monthly_budget) values ('Jajan', 'expense', array['cilok'], 100000) returning id into src;
  insert into public.categories (name, kind, keywords, subcategories, monthly_budget) values ('Makanan', 'expense', array['nasi'], array['Warteg'], 500000) returning id into dst;
  insert into public.transactions (kind, amount, account_id, category_id, occurred_at) values ('expense', 5000, acc, src, now()), ('expense', 7000, acc, src, now());
  insert into public.transactions (kind, amount, account_id, category_id, subcategory, occurred_at) values ('expense', 3000, acc, src, 'Seblak', now());
  insert into public.bills (name, amount, category_id) values ('Langganan camilan', 20000, src);
  insert into public.agent_memory (kind, key, value) values ('merchant_rule', 'cilok mang ujang', jsonb_build_object('category_id', src::text));
  begin
    perform public.merge_categories(src, src);
    raise exception 'gabung ke diri sendiri seharusnya ditolak';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.merge_categories(src, (select id from public.categories where kind = 'income' limit 1));
    raise exception 'gabung beda jenis seharusnya ditolak';
  exception when invalid_parameter_value then null; when no_data_found then null; end;
  r := public.merge_categories(src, dst);
  if (r ->> 'transactions')::int <> 3 or (r ->> 'bills')::int <> 1 or (r ->> 'memories')::int <> 1 then raise exception 'hitungan gabung salah: %', r; end if;
  if exists (select 1 from public.categories where id = src) then raise exception 'kategori asal non-bawaan harus terhapus'; end if;
  if (select count(*) from public.transactions where category_id = dst) <> 3 then raise exception 'transaksi tidak pindah'; end if;
  if (select count(*) from public.transactions where category_id = dst and subcategory = 'Jajan') <> 2 then raise exception 'nama asal harus jadi subkategori'; end if;
  if not exists (select 1 from public.transactions where subcategory = 'Seblak') then raise exception 'subkategori lama harus tetap'; end if;
  select * into t from public.categories where id = dst;
  if t.monthly_budget <> 600000 or not ('cilok' = any(t.keywords)) or not ('Jajan' = any(t.subcategories)) then raise exception 'kategori tujuan salah: %', row_to_json(t); end if;
  if (select value ->> 'category_id' from public.agent_memory where key = 'cilok mang ujang') <> dst::text then raise exception 'memori Ra tidak pindah'; end if;
  if (select balance from public.accounts where id = acc) <> 35000 then raise exception 'saldo berubah karena gabung kategori'; end if;
  -- kategori bawaan hanya disembunyikan
  insert into public.categories (slug, name, kind, is_default) values ('t_bawaan', 'Bawaan uji', 'expense', true) returning id into dflt;
  r := public.merge_categories(dflt, dst);
  if not (r ->> 'source_hidden')::boolean or not (select is_hidden from public.categories where id = dflt) then raise exception 'kategori bawaan harus disembunyikan'; end if;
end $$;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
do $$ begin
  begin
    perform public.merge_categories((select id from public.categories limit 1), (select id from public.categories offset 1 limit 1));
  exception when no_data_found then null; when invalid_parameter_value then null; end;
  if exists (select 1 from public.categories where name = 'Makanan') then raise exception 'RLS bocor: A melihat kategori B'; end if;
end $$;

-- Ruang Skripsi (0030): induk harus milik sendiri, sentuhan bab, hapus bab ikut hapus subbab, RLS, pemulihan.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
do $$
declare p uuid; c uuid; c2 uuid; r jsonb; touched timestamptz;
begin
  insert into public.research_projects (title) values ('Skripsi B') returning id into p;
  insert into public.thesis_chapters (project_id, number, title) values (p, 1, 'Pendahuluan') returning id into c;
  if (select last_touched_at from public.thesis_chapters where id = c) is not null then raise exception 'bab baru belum boleh tersentuh'; end if;
  insert into public.thesis_sections (chapter_id, number, title, sort) values (c, '1.1', 'Latar Belakang', 0);
  touched := (select last_touched_at from public.thesis_chapters where id = c);
  if touched is null then raise exception 'menambah subbab harus menyentuh bab'; end if;
  update public.thesis_chapters set word_target = 3000 where id = c;
  update public.thesis_chapters set status = 'drafting' where id = c;
  if (select last_touched_at from public.thesis_chapters where id = c) is null then raise exception 'ubah status harus menyentuh bab'; end if;
  begin
    insert into public.thesis_chapters (project_id, number, title) values (p, 1, 'Dobel');
    raise exception 'nomor bab ganda seharusnya ditolak';
  exception when unique_violation then null; end;
  insert into public.thesis_milestones (project_id, kind, title, due_date) values (p, 'defense', 'Sidang TA', '2027-06-30');
  begin
    insert into public.thesis_milestones (project_id, kind, title) values (p, 'wisuda', 'x');
    raise exception 'jenis tahapan asing seharusnya ditolak';
  exception when check_violation then null; end;
  insert into public.thesis_extras (project_id, title) values (p, 'Kata pengantar');
  insert into public.thesis_chapters (project_id, number, title) values (p, 2, 'Kajian Pustaka') returning id into c2;
  insert into public.thesis_sections (chapter_id, title) values (c2, 'Teori A');
  delete from public.thesis_chapters where id = c2;
  if exists (select 1 from public.thesis_sections where chapter_id = c2) then raise exception 'subbab harus ikut terhapus bersama bab'; end if;
  r := public.restore_kompas_backup(jsonb_build_object('tables', jsonb_build_object(
    'thesis_sections', jsonb_build_array(jsonb_build_object('id', 'cccccccc-0000-0000-0000-0000000000a2', 'chapter_id', 'cccccccc-0000-0000-0000-0000000000a1', 'title', 'Saran', 'status', 'approved')),
    'thesis_chapters', jsonb_build_array(jsonb_build_object('id', 'cccccccc-0000-0000-0000-0000000000a1', 'project_id', p, 'number', 5, 'title', 'Kesimpulan dan Saran')))));
  if (r ->> 'thesis_chapters')::int <> 1 or (r ->> 'thesis_sections')::int <> 1 then raise exception 'pemulihan skripsi salah: %', r; end if;
end $$;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
do $$ begin
  if exists (select 1 from public.thesis_chapters) or exists (select 1 from public.thesis_milestones) then raise exception 'RLS bocor: A melihat skripsi B'; end if;
  begin
    insert into public.thesis_sections (chapter_id, title) values ('cccccccc-0000-0000-0000-0000000000a1', 'susupan');
    raise exception 'A bisa menempelkan subbab ke bab B';
  exception when raise_exception then
    if sqlerrm not like 'Bab tidak ditemukan%' then raise; end if;
  end;
  begin
    insert into public.thesis_milestones (project_id, kind, title) values ((select id from public.research_projects limit 1), 'other', 'x');
  exception when raise_exception then null; when not_null_violation then null; end;
end $$;

-- Sesi menulis (0031): satu sesi berjalan, kata masuk ke bab saat diakhiri (sekali), pemulihan tidak menghitung ulang, RLS.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
do $$
declare c uuid; w uuid; r jsonb; before int;
begin
  select id into c from public.thesis_chapters where number = 1 limit 1;
  before := (select word_count from public.thesis_chapters where id = c);
  insert into public.writing_sessions (chapter_id, planned_minutes) values (c, 25) returning id into w;
  begin
    insert into public.writing_sessions (chapter_id) values (c);
    raise exception 'dua sesi berjalan seharusnya ditolak';
  exception when unique_violation then null; end;
  update public.writing_sessions set ended_at = now(), words_added = 350 where id = w;
  if (select word_count from public.thesis_chapters where id = c) <> before + 350 then raise exception 'kata sesi tidak masuk ke bab'; end if;
  update public.writing_sessions set words_added = 500, note = 'ubah catatan' where id = w;
  if (select word_count from public.thesis_chapters where id = c) <> before + 350 then raise exception 'mengubah sesi selesai tidak boleh menambah kata lagi'; end if;
  begin
    update public.writing_sessions set ended_at = started_at - interval '1 minute' where id = w;
    raise exception 'selesai sebelum mulai seharusnya ditolak';
  exception when check_violation then null; end;
  r := public.restore_kompas_backup(jsonb_build_object('tables', jsonb_build_object('writing_sessions', jsonb_build_array(jsonb_build_object(
    'id', 'cccccccc-0000-0000-0000-0000000000b1', 'chapter_id', c, 'created_at', '2026-11-01T03:00:00Z', 'started_at', '2026-11-01T03:00:00Z', 'ended_at', '2026-11-01T03:30:00Z', 'words_added', 999)))));
  if (r ->> 'writing_sessions')::int <> 1 then raise exception 'pemulihan sesi menulis salah: %', r; end if;
  if (select word_count from public.thesis_chapters where id = c) <> before + 350 then raise exception 'sesi pulihan tidak boleh menambah kata bab'; end if;
end $$;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
do $$ begin
  if exists (select 1 from public.writing_sessions) then raise exception 'RLS bocor: A melihat sesi menulis B'; end if;
  begin
    insert into public.writing_sessions (chapter_id) values ('cccccccc-0000-0000-0000-0000000000a1');
    raise exception 'A bisa memakai bab B';
  exception when raise_exception then
    if sqlerrm not like 'Bab tidak ditemukan%' then raise; end if;
  end;
end $$;

-- Poin revisi bimbingan dan literatur per bab (0032)
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
do $$
declare sid uuid; c uuid;
begin
  select id into c from public.thesis_chapters limit 1;
  insert into public.supervisions (met_on, points) values ('2026-12-05', '1. a\n2. b') returning id into sid;
  if (select action_items from public.supervisions where id = sid) <> '[]'::jsonb then raise exception 'action_items bawaan harus array kosong'; end if;
  update public.supervisions set action_items = jsonb_build_array(jsonb_build_object('text', 'Perjelas rumusan', 'task_id', null, 'chapter_id', c)) where id = sid;
  begin
    update public.supervisions set action_items = '{"text":"bukan array"}' where id = sid;
    raise exception 'action_items bukan array seharusnya ditolak';
  exception when check_violation then null; end;
  insert into public.readings (title, linked_chapter_ids) values ('Jurnal SIG', array[c]);
  if not exists (select 1 from public.readings where c = any(linked_chapter_ids)) then raise exception 'tautan literatur ke bab tidak tersimpan'; end if;
end $$;

-- anon tidak punya akses
reset role;
set role anon;
do $$ begin
  begin
    perform 1 from public.accounts;
    raise exception 'anon bisa membaca accounts';
  exception when insufficient_privilege then null; end;
end $$;
do $$ begin
  begin
    perform public.merge_categories(gen_random_uuid(), gen_random_uuid());
    raise exception 'anon bisa menjalankan merge_categories';
  exception when insufficient_privilege then null; end;
end $$;
do $$ begin
  begin
    perform public.bootstrap_user();
    raise exception 'anon bisa menjalankan bootstrap_user';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'SEMUA UJI LOLOS' as hasil;
