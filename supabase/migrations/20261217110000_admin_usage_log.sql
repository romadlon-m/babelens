-- Log aktivitas detail untuk tab "Statistik Penggunaan" (admin-users.html):
-- daftar event mentah dari user_events (waktu, siapa, jenis, payload) dengan filter
-- dan paginasi di server. Admin-only (SECURITY DEFINER, pola sama dengan
-- admin_usage_stats). Menampilkan SEMUA event mentah, tidak mengikuti cara hitung
-- pencarian (jeda 5/30 menit) -- itu hanya berlaku di angka ringkasan.
--   p_jenis: 'all' | 'search' | 'export' | 'artikel' | 'login'  (login = login + session_resume)
--   p_user_id: null = semua pengguna
--   p_q: teks bebas; cocok ke nama, NIP, kata kunci pencarian, atau URL artikel
--   p_role: 'all' | 'admin' | 'nonadmin'
--   p_page (mulai 1), p_page_size (maks 500). Urutan: terbaru dulu.
create or replace function admin_usage_log(
  p_from date,
  p_to date,
  p_jenis text default 'all',
  p_user_id uuid default null,
  p_q text default null,
  p_role text default 'all',
  p_page int default 1,
  p_page_size int default 50
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_is_admin boolean;
  v_size int := least(greatest(coalesce(p_page_size, 50), 1), 500);
  v_page int := greatest(coalesce(p_page, 1), 1);
  v_q text := nullif(btrim(coalesce(p_q, '')), '');
  v_result jsonb;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select is_admin into v_is_admin from profiles where id = v_uid;
  if not coalesce(v_is_admin, false) then raise exception 'forbidden: admin only'; end if;
  if p_jenis not in ('all', 'search', 'export', 'artikel', 'login') then raise exception 'invalid p_jenis'; end if;
  if p_role not in ('all', 'admin', 'nonadmin') then raise exception 'invalid p_role'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'invalid date range'; end if;
  if v_q is not null then v_q := replace(replace(v_q, '%', ''), '_', ''); end if;

  with f as (
    select e.id, e.created_at, e.user_id, e.event_type, e.payload, pr.nama, pr.nip_lama, coalesce(pr.is_admin, false) as is_admin
    from user_events e
    join profiles pr on pr.id = e.user_id
    where e.created_at >= (p_from::timestamp at time zone 'Asia/Jakarta')
      and e.created_at <  ((p_to + 1)::timestamp at time zone 'Asia/Jakarta')
      and (p_user_id is null or e.user_id = p_user_id)
      and (p_role = 'all'
           or (p_role = 'admin' and coalesce(pr.is_admin, false))
           or (p_role = 'nonadmin' and not coalesce(pr.is_admin, false)))
      and (p_jenis = 'all'
           or (p_jenis = 'search' and e.event_type = 'search')
           or (p_jenis = 'export' and e.event_type = 'export_excel')
           or (p_jenis = 'artikel' and e.event_type = 'article_expand')
           or (p_jenis = 'login' and e.event_type in ('login', 'session_resume')))
      and (v_q is null
           or pr.nama ilike '%' || v_q || '%'
           or coalesce(pr.nip_lama::text, '') ilike '%' || v_q || '%'
           or coalesce(e.payload->>'keyword', '') ilike '%' || v_q || '%'
           or coalesce(e.payload->>'url', '') ilike '%' || v_q || '%')
  ),
  page_rows as (
    select * from f order by created_at desc, id desc
    limit v_size offset (v_page - 1) * v_size
  )
  select jsonb_build_object(
    'total', (select count(*) from f),
    'page', v_page,
    'page_size', v_size,
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'created_at', r.created_at, 'user_id', r.user_id, 'nama', r.nama,
        'nip', r.nip_lama, 'is_admin', r.is_admin, 'event_type', r.event_type, 'payload', r.payload
      ) order by r.created_at desc, r.id desc)
      from page_rows r
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function admin_usage_log(date, date, text, uuid, text, text, int, int) from public;
grant execute on function admin_usage_log(date, date, text, uuid, text, text, int, int) to authenticated;
