-- Dashboard performance (2026-12-07): dashboard_summary() used to aggregate the
-- whole `news` table (~40k rows) on every call -- 1.5-2.1s warm, and above the
-- `anon` role's 3s statement_timeout when cold, so logged-out visitors got an
-- HTTP 500 and a blank dashboard. Aggregation now runs over small daily rollups
-- (materialized views), refreshed every 5 minutes by pg_cron.
--
-- Grain: WIB calendar day. This is exactly equivalent to the old
-- `publication_datetime >= from 00:00 WIB and < (to+1) 00:00 WIB` predicate.
-- news.publication_datetime has no NULLs (checked 2026-12-07), so rows without a
-- date are simply left out of the rollups.

create extension if not exists pg_cron;

create materialized view if not exists public.dash_news_daily as
select
  (publication_datetime at time zone 'Asia/Jakarta')::date as day,
  coalesce(region_final, '')                               as region,
  coalesce(event_time, 'Tidak Disebutkan')                 as status,
  coalesce(lu_relevan, '')                                 as lu,
  coalesce(pengeluaran_relevan, '')                        as peng,
  count(*)::int                                            as n
from public.news
where publication_datetime is not null
group by 1, 2, 3, 4, 5;
create unique index if not exists dash_news_daily_uq on public.dash_news_daily (day, region, status, lu, peng);

-- is_pdrb coalesced to false so the unique index is usable.
create materialized view if not exists public.dash_news_daily_lapus as
select
  (publication_datetime at time zone 'Asia/Jakarta')::date as day,
  coalesce(region_final, '')                               as region,
  coalesce(lu_relevan = 'Ya' or pengeluaran_relevan = 'Ya', false) as is_pdrb,
  code,
  count(*)::int                                            as n
from public.news, unnest(kategori_lapus) as code
where publication_datetime is not null
group by 1, 2, 3, 4;
create unique index if not exists dash_news_daily_lapus_uq on public.dash_news_daily_lapus (day, region, is_pdrb, code);

create materialized view if not exists public.dash_news_daily_peng as
select
  (publication_datetime at time zone 'Asia/Jakarta')::date as day,
  coalesce(region_final, '')                               as region,
  coalesce(lu_relevan = 'Ya' or pengeluaran_relevan = 'Ya', false) as is_pdrb,
  code,
  count(*)::int                                            as n
from public.news, unnest(komponen_pengeluaran) as code
where publication_datetime is not null
group by 1, 2, 3, 4;
create unique index if not exists dash_news_daily_peng_uq on public.dash_news_daily_peng (day, region, is_pdrb, code);

-- Rollups are internal: only the SECURITY DEFINER RPC below reads them.
-- (Supabase default privileges would otherwise expose them through PostgREST.)
revoke all on public.dash_news_daily, public.dash_news_daily_lapus, public.dash_news_daily_peng
  from anon, authenticated;

create or replace function public.refresh_dashboard_rollup()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  refresh materialized view concurrently public.dash_news_daily;
  refresh materialized view concurrently public.dash_news_daily_lapus;
  refresh materialized view concurrently public.dash_news_daily_peng;
end;
$$;
revoke all on function public.refresh_dashboard_rollup() from public, anon, authenticated;

-- Same JSON shape as before. SECURITY DEFINER so anon/authenticated need no
-- grant on the rollups; search_path pinned.
create or replace function public.dashboard_summary(
  p_date_from date default null,
  p_date_to date default null,
  p_region text default null,
  p_pdrb_only boolean default false
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with base as (
    select day, region, status, lu, peng, n
    from dash_news_daily
    where (p_date_from is null or day >= p_date_from)
      and (p_date_to   is null or day <= p_date_to)
      and (p_region    is null or region = p_region)
      and (not p_pdrb_only or lu = 'Ya' or peng = 'Ya')
  ),
  totals as (
    select
      coalesce(sum(n), 0)::int as total,
      coalesce(sum(n) filter (where lu = 'Ya' or peng = 'Ya'), 0)::int as pdrb,
      coalesce(sum(n) filter (where lu = 'Ya'), 0)::int as lu_relevan_count,
      coalesce(sum(n) filter (where peng = 'Ya'), 0)::int as pengeluaran_relevan_count
    from base
  ),
  lapus_agg as (
    select code, sum(n)::int as n
    from dash_news_daily_lapus
    where (p_date_from is null or day >= p_date_from)
      and (p_date_to   is null or day <= p_date_to)
      and (p_region    is null or region = p_region)
      and (not p_pdrb_only or is_pdrb)
    group by code
  ),
  peng_agg as (
    select code, sum(n)::int as n
    from dash_news_daily_peng
    where (p_date_from is null or day >= p_date_from)
      and (p_date_to   is null or day <= p_date_to)
      and (p_region    is null or region = p_region)
      and (not p_pdrb_only or is_pdrb)
    group by code
  ),
  wilayah_agg as (
    select region, sum(n)::int as n from base where region <> '' group by region
  ),
  status_agg as (
    select status, sum(n)::int as n from base group by status
  ),
  monthly_agg as (
    select
      to_char(day, 'YYYY-MM') as ym,
      sum(n)::int as total,
      (sum(n) filter (where lu = 'Ya' or peng = 'Ya'))::int as relevant
    from base
    group by to_char(day, 'YYYY-MM')
  )
  select jsonb_build_object(
    'total', (select total from totals),
    'pdrb', (select pdrb from totals),
    'lu_relevan_count', (select lu_relevan_count from totals),
    'pengeluaran_relevan_count', (select pengeluaran_relevan_count from totals),
    'lapus', (select coalesce(jsonb_object_agg(code, n), '{}'::jsonb) from lapus_agg),
    'pengeluaran', (select coalesce(jsonb_object_agg(code, n), '{}'::jsonb) from peng_agg),
    'wilayah', (select coalesce(jsonb_object_agg(region, n), '{}'::jsonb) from wilayah_agg),
    'status', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from status_agg),
    'monthly', (select coalesce(jsonb_object_agg(ym, jsonb_build_object('total', total, 'relevant', coalesce(relevant, 0))), '{}'::jsonb) from monthly_agg)
  );
$$;
grant execute on function public.dashboard_summary(date, date, text, boolean) to anon, authenticated;

-- Refresh every 5 minutes (dashboard data is at most ~5 min behind `news`).
select cron.unschedule('refresh-dashboard-rollup')
where exists (select 1 from cron.job where jobname = 'refresh-dashboard-rollup');
select cron.schedule('refresh-dashboard-rollup', '*/5 * * * *', 'select public.refresh_dashboard_rollup()');
