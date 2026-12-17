-- Statistik penggunaan aplikasi untuk laporan bulanan monitoring TI (tab
-- "Statistik Penggunaan" di admin-users.html). Terpisah dari analitik pencarian:
-- `user_events` mencatat SETIAP search() (termasuk klik filter otomatis dan ganti
-- halaman), jadi angka mentahnya perlu didefinisikan ulang untuk laporan.
--
-- Definisi (disepakati 2026-12-17; berlaku untuk seluruh pelaporan):
--   Pengguna    = akun login unik dengan minimal 1 event pada periode (admin ikut;
--                 bila p_fitur dipilih: akun yang memakai fitur itu).
--   Pemanfaatan = jumlah event search + export_excel + article_expand.
--                 login dan session_resume TIDAK dihitung; kunjungan Beranda tidak
--                 dicatat dan tidak dihitung.
--   p_mode: cara menghitung event search
--     'all' (resmi) = setiap event search dihitung;
--     '5m' / '30m'  = hanya search pertama atau yang berjeda > 5 / 30 menit dari
--                     search sebelumnya oleh akun yang sama (pembanding).
--   p_fitur: 'all' | 'search' | 'export' | 'artikel'
--   p_role : 'all' | 'admin' | 'nonadmin'
--   p_group: 'day' | 'week' (Senin) | 'month' | 'total'
-- Tanggal memakai zona Asia/Jakarta. p_from/p_to inklusif. 'trend' = per bulan untuk
-- tahun dari p_to (tidak terpengaruh p_from/p_group).
drop function if exists admin_usage_stats(date, date, text);

create or replace function admin_usage_stats(
  p_from date,
  p_to date,
  p_group text default 'month',
  p_mode text default 'all',
  p_fitur text default 'all',
  p_role text default 'all'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_is_admin boolean;
  v_gap interval;
  v_base_from date := least(p_from, date_trunc('year', p_to::timestamp)::date);
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  select is_admin into v_is_admin from profiles where id = v_uid;
  if not coalesce(v_is_admin, false) then
    raise exception 'forbidden: admin only';
  end if;
  if p_group not in ('day', 'week', 'month', 'total') then raise exception 'invalid p_group'; end if;
  if p_mode not in ('all', '5m', '30m') then raise exception 'invalid p_mode'; end if;
  if p_fitur not in ('all', 'search', 'export', 'artikel') then raise exception 'invalid p_fitur'; end if;
  if p_role not in ('all', 'admin', 'nonadmin') then raise exception 'invalid p_role'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'invalid date range'; end if;

  v_gap := case p_mode when '5m' then interval '5 minutes' when '30m' then interval '30 minutes' else null end;

  with base as (
    select e.user_id, e.event_type, e.created_at,
           (e.created_at at time zone 'Asia/Jakarta')::date as d
    from user_events e
    join profiles pr on pr.id = e.user_id
    where e.user_id is not null
      and e.created_at >= (v_base_from::timestamp at time zone 'Asia/Jakarta')
      and e.created_at <  ((p_to + 1)::timestamp at time zone 'Asia/Jakarta')
      and (p_role = 'all'
           or (p_role = 'admin' and coalesce(pr.is_admin, false))
           or (p_role = 'nonadmin' and not coalesce(pr.is_admin, false)))
  ),
  s as (
    select user_id, created_at, d,
      lag(created_at) over (partition by user_id order by created_at) as prev
    from base where event_type = 'search'
  ),
  smoment as (
    select user_id, created_at, d from s
    where v_gap is null or prev is null or created_at - prev > v_gap
  ),
  usage_all as (
    select user_id, created_at, d, 'search'::text as kind from smoment
    union all
    select user_id, created_at, d, case event_type when 'export_excel' then 'export' else 'artikel' end
    from base where event_type in ('export_excel', 'article_expand')
  ),
  usage_ev as (
    select * from usage_all where p_fitur = 'all' or kind = p_fitur
  ),
  -- Aktivitas untuk menghitung "pengguna": semua event bila fitur = all
  -- (termasuk login/session_resume), selain itu hanya pemakaian fitur terpilih.
  act as (
    select user_id, d from base where p_fitur = 'all'
    union all
    select user_id, d from usage_ev where p_fitur <> 'all'
  ),
  act_r as (select * from act where d between p_from and p_to),
  usage_r as (select * from usage_ev where d between p_from and p_to),
  bucket as (
    select p_group as g
  ),
  act_b as (
    select user_id,
      case p_group when 'day' then to_char(d, 'YYYY-MM-DD')
        when 'week' then to_char(date_trunc('week', d::timestamp)::date, 'YYYY-MM-DD')
        when 'month' then to_char(d, 'YYYY-MM') else 'total' end as period
    from act_r
  ),
  usage_b as (
    select kind,
      case p_group when 'day' then to_char(d, 'YYYY-MM-DD')
        when 'week' then to_char(date_trunc('week', d::timestamp)::date, 'YYYY-MM-DD')
        when 'month' then to_char(d, 'YYYY-MM') else 'total' end as period
    from usage_r
  ),
  periods as (
    select a.period, a.pengguna,
      coalesce(u.pemanfaatan, 0) as pemanfaatan,
      coalesce(u.pencarian, 0) as pencarian,
      coalesce(u.unduh, 0) as unduh,
      coalesce(u.artikel, 0) as artikel
    from (select period, count(distinct user_id) as pengguna from act_b group by period) a
    left join (
      select period, count(*) as pemanfaatan,
        count(*) filter (where kind = 'search') as pencarian,
        count(*) filter (where kind = 'export') as unduh,
        count(*) filter (where kind = 'artikel') as artikel
      from usage_b group by period
    ) u using (period)
  ),
  per_user as (
    select a.user_id, a.last_at,
      coalesce(u.pencarian, 0) as pencarian, coalesce(u.unduh, 0) as unduh,
      coalesce(u.artikel, 0) as artikel, coalesce(u.pemanfaatan, 0) as pemanfaatan
    from (
      select user_id, max(created_at) as last_at from base
      where d between p_from and p_to
        and (p_fitur = 'all' or user_id in (select user_id from usage_r))
      group by user_id
    ) a
    left join (
      select user_id, count(*) as pemanfaatan,
        count(*) filter (where kind = 'search') as pencarian,
        count(*) filter (where kind = 'export') as unduh,
        count(*) filter (where kind = 'artikel') as artikel
      from usage_r group by user_id
    ) u using (user_id)
  ),
  trend as (
    select m.bulan, coalesce(a.pengguna, 0) as pengguna, coalesce(u.pemanfaatan, 0) as pemanfaatan
    from (select to_char(gs, 'YYYY-MM') as bulan
          from generate_series(date_trunc('year', p_to::timestamp), date_trunc('month', p_to::timestamp), interval '1 month') gs) m
    left join (select to_char(d, 'YYYY-MM') as bulan, count(distinct user_id) as pengguna
               from act where extract(year from d) = extract(year from p_to) group by 1) a using (bulan)
    left join (select to_char(d, 'YYYY-MM') as bulan, count(*) as pemanfaatan
               from usage_ev where extract(year from d) = extract(year from p_to) group by 1) u using (bulan)
  )
  select jsonb_build_object(
    'summary', jsonb_build_object(
      'pengguna', (select count(distinct user_id) from act_r),
      'pemanfaatan', (select count(*) from usage_r),
      'pencarian', (select count(*) from usage_r where kind = 'search'),
      'unduh', (select count(*) from usage_r where kind = 'export'),
      'artikel', (select count(*) from usage_r where kind = 'artikel')
    ),
    'periods', coalesce((select jsonb_agg(to_jsonb(p) order by p.period) from periods p), '[]'::jsonb),
    'users', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', pu.user_id, 'nama', pr.nama, 'nip', pr.nip_lama,
        'is_admin', coalesce(pr.is_admin, false),
        'pencarian', pu.pencarian, 'unduh', pu.unduh, 'artikel', pu.artikel,
        'pemanfaatan', pu.pemanfaatan, 'last_at', pu.last_at
      ) order by pu.pemanfaatan desc, pr.nama)
      from per_user pu left join profiles pr on pr.id = pu.user_id
    ), '[]'::jsonb),
    'trend', coalesce((select jsonb_agg(to_jsonb(t) order by t.bulan) from trend t), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function admin_usage_stats(date, date, text, text, text, text) from public;
grant execute on function admin_usage_stats(date, date, text, text, text, text) to authenticated;
