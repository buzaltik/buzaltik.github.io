-- Allow editors to view registered accounts and set a user's public nickname.
create or replace function public.list_registered_map_users()
returns table (
  email text,
  role text,
  created_at timestamptz,
  email_confirmed_at timestamptz,
  access_status text,
  nickname text
)
language sql
stable
security definer
set search_path to ''
as $function$
  select
    u.email::text,
    coalesce(e.role, 'viewer')::text,
    u.created_at,
    u.email_confirmed_at,
    case when e.role = 'owner' then 'approved' else coalesce(a.status, 'pending') end::text,
    p.nickname::text
  from auth.users u
  left join public.map_editors e on e.user_id = u.id
  left join public.map_access_requests a on a.user_id = u.id
  left join public.map_profiles p on p.user_id = u.id
  where exists (
    select 1 from public.map_editors me
    where me.user_id = auth.uid() and me.role in ('owner', 'editor')
  )
  order by u.created_at desc;
$function$;

revoke all on function public.list_registered_map_users() from public, anon;
grant execute on function public.list_registered_map_users() to authenticated;

create or replace function public.set_registered_map_user_nickname(p_email text, p_nickname text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  target_user_id uuid;
  clean_nickname text := btrim(coalesce(p_nickname, ''));
begin
  if not exists (
    select 1 from public.map_editors me
    where me.user_id = auth.uid() and me.role in ('owner', 'editor')
  ) then
    raise exception 'Недостаточно прав для изменения никнейма';
  end if;

  if clean_nickname !~ '^[[:alnum:]_А-Яа-яЁё-]{3,20}$' then
    raise exception 'Никнейм должен содержать 3–20 букв, цифр, дефисов или подчёркиваний';
  end if;

  select u.id into target_user_id
  from auth.users u
  where lower(u.email) = lower(btrim(p_email))
    and not exists (
      select 1 from public.map_editors owner_role
      where owner_role.user_id = u.id and owner_role.role = 'owner'
    )
  limit 1;

  if target_user_id is null then
    raise exception 'Пользователь не найден или недоступен для изменения';
  end if;

  insert into public.map_profiles (user_id, nickname)
  values (target_user_id, clean_nickname)
  on conflict (user_id) do update set nickname = excluded.nickname;
end;
$function$;

revoke all on function public.set_registered_map_user_nickname(text, text) from public, anon;
grant execute on function public.set_registered_map_user_nickname(text, text) to authenticated;
