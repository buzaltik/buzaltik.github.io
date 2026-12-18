-- Upgrade the existing Путевой Атлас Supabase schema.
-- Run once in Supabase Dashboard -> SQL Editor after setup.sql.

create or replace function public.grant_map_editor(p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_user_id uuid;
begin
  if not exists (
    select 1 from public.map_editors e
    where e.user_id = auth.uid() and e.role = 'owner'
  ) then
    raise exception 'Только владелец карты может выдавать доступ';
  end if;

  perform pg_advisory_xact_lock(87120416);

  select u.id into target_user_id
  from auth.users u
  where lower(u.email) = lower(trim(p_email))
    and u.email_confirmed_at is not null;

  if target_user_id is null then
    raise exception 'Сначала пользователь должен зарегистрироваться и подтвердить почту';
  end if;
  if exists (
    select 1 from public.map_editors
    where user_id = target_user_id and role = 'owner'
  ) then
    raise exception 'Этот аккаунт уже является владельцем карты';
  end if;

  insert into public.map_editors (user_id, role)
  values (target_user_id, 'editor')
  on conflict (user_id) do update set role = 'editor';
exception
  when unique_violation then
    raise exception 'Доступ редактора уже выдан другому аккаунту. Сначала отзовите его.';
end;
$$;

create or replace function public.list_registered_map_users()
returns table (
  email text,
  role text,
  created_at timestamptz,
  email_confirmed_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.map_editors e
    where e.user_id = auth.uid() and e.role = 'owner'
  ) then
    raise exception 'Только владелец карты может смотреть список пользователей';
  end if;

  return query
  select u.email::text, coalesce(e.role, 'viewer')::text, u.created_at, u.email_confirmed_at
  from auth.users u
  left join public.map_editors e on e.user_id = u.id
  order by u.created_at desc;
end;
$$;

revoke all on function public.grant_map_editor(text) from public;
revoke all on function public.list_registered_map_users() from public;
grant execute on function public.grant_map_editor(text) to authenticated;
grant execute on function public.list_registered_map_users() to authenticated;

notify pgrst, 'reload schema';
