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
    perform public.bootstrap_user();
    raise exception 'anon bisa menjalankan bootstrap_user';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'SEMUA UJI LOLOS' as hasil;
