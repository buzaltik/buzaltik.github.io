-- Manual approval, protected map access, and journal realtime. Run after setup.sql.

create table if not exists public.map_access_requests (
  user_id uuid primary key references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete set null
);

create index if not exists map_access_requests_status_idx
  on public.map_access_requests (status, requested_at desc);

alter table public.map_access_requests enable row level security;
revoke all on public.map_access_requests from anon, authenticated;
grant select on public.map_access_requests to authenticated;

drop policy if exists "Users can read own map approval" on public.map_access_requests;
create policy "Users can read own map approval"
  on public.map_access_requests for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.is_map_user_approved()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.map_editors e
    where e.user_id = auth.uid() and e.role = 'owner'
  ) or exists (
    select 1 from public.map_access_requests a
    where a.user_id = auth.uid() and a.status = 'approved'
  );
$$;

create or replace function public.get_map_access_status()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (
      select 1 from public.map_editors e
      where e.user_id = auth.uid() and e.role = 'owner'
    ) then 'approved'
    else coalesce((
      select a.status from public.map_access_requests a
      where a.user_id = auth.uid()
    ), 'pending')
  end;
$$;

create or replace function public.is_map_editor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_map_user_approved() and exists (
    select 1 from public.map_editors e
    where e.user_id = auth.uid() and e.role in ('owner', 'editor')
  );
$$;

create or replace function public.set_map_user_access_status(p_email text, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_user_id uuid;
  target_email_confirmed boolean;
begin
  if not exists (
    select 1 from public.map_editors e
    where e.user_id = auth.uid() and e.role = 'owner'
  ) then
    raise exception 'Только владелец карты может подтверждать регистрации';
  end if;
  if p_status not in ('approved', 'denied') then
    raise exception 'Недопустимый статус доступа';
  end if;

  select u.id, (u.email_confirmed_at is not null)
    into target_user_id, target_email_confirmed
  from auth.users u
  where lower(u.email) = lower(trim(p_email));

  if target_user_id is null then
    raise exception 'Аккаунт с такой почтой не найден';
  end if;
  if exists (
    select 1 from public.map_editors
    where user_id = target_user_id and role = 'owner'
  ) then
    raise exception 'Нельзя менять доступ владельца карты';
  end if;
  if p_status = 'approved' and not target_email_confirmed then
    raise exception 'Сначала пользователь должен подтвердить почту';
  end if;

  if p_status = 'denied' then
    delete from public.map_editors
    where user_id = target_user_id and role = 'editor';
  end if;

  insert into public.map_access_requests (user_id, status, reviewed_at, reviewed_by)
  values (target_user_id, p_status, now(), auth.uid())
  on conflict (user_id) do update
    set status = excluded.status,
        reviewed_at = excluded.reviewed_at,
        reviewed_by = excluded.reviewed_by;
end;
$$;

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
    select 1 from public.map_editors
    where user_id = auth.uid() and role = 'owner'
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
  if not exists (
    select 1 from public.map_access_requests
    where user_id = target_user_id and status = 'approved'
  ) then
    raise exception 'Сначала владелец должен подтвердить доступ к карте';
  end if;

  insert into public.map_editors (user_id, role)
  values (target_user_id, 'editor')
  on conflict (user_id) do update set role = 'editor';
exception
  when unique_violation then
    raise exception 'Доступ редактора уже выдан другому аккаунту. Сначала отзовите его.';
end;
$$;

create or replace function public.revoke_map_editor(p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_user_id uuid;
begin
  if not exists (
    select 1 from public.map_editors
    where user_id = auth.uid() and role = 'owner'
  ) then
    raise exception 'Только владелец карты может отзывать доступ';
  end if;

  select u.id into target_user_id
  from auth.users u
  where lower(u.email) = lower(trim(p_email));

  if target_user_id is null then
    raise exception 'Аккаунт с такой почтой не найден';
  end if;

  delete from public.map_editors
  where user_id = target_user_id and role = 'editor';

  -- Notify the editor's live session to refresh its role while keeping map viewing approved.
  update public.map_access_requests
  set reviewed_at = now(), reviewed_by = auth.uid()
  where user_id = target_user_id and status = 'approved';
end;
$$;

drop function if exists public.list_registered_map_users();
create function public.list_registered_map_users()
returns table (
  email text,
  role text,
  created_at timestamptz,
  email_confirmed_at timestamptz,
  access_status text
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
  select u.email::text,
         coalesce(e.role, 'viewer')::text,
         u.created_at,
         u.email_confirmed_at,
         case when e.role = 'owner' then 'approved' else coalesce(a.status, 'pending') end::text
  from auth.users u
  left join public.map_editors e on e.user_id = u.id
  left join public.map_access_requests a on a.user_id = u.id
  order by u.created_at desc;
end;
$$;

-- Existing editor accounts were already trusted by the owner before this approval flow.
insert into public.map_access_requests (user_id, status, reviewed_at)
select e.user_id, 'approved', now()
from public.map_editors e
where e.role = 'editor'
on conflict (user_id) do nothing;

revoke all on function public.is_map_user_approved() from public;
revoke all on function public.get_map_access_status() from public;
revoke all on function public.is_map_editor() from public;
revoke all on function public.set_map_user_access_status(text, text) from public;
revoke all on function public.grant_map_editor(text) from public;
revoke all on function public.revoke_map_editor(text) from public;
revoke all on function public.list_registered_map_users() from public;
grant execute on function public.is_map_user_approved() to authenticated;
grant execute on function public.get_map_access_status() to authenticated;
grant execute on function public.is_map_editor() to authenticated;
grant execute on function public.set_map_user_access_status(text, text) to authenticated;
grant execute on function public.grant_map_editor(text) to authenticated;
grant execute on function public.revoke_map_editor(text) to authenticated;
grant execute on function public.list_registered_map_users() to authenticated;

drop policy if exists "Anyone can read the map" on public.map_state;
drop policy if exists "Approved users can read the map" on public.map_state;
create policy "Approved users can read the map"
  on public.map_state for select to authenticated
  using (public.is_map_user_approved());
revoke select on public.map_state from anon;
grant select on public.map_state to authenticated;

-- Realtime updates the shared map journal and prompts users to refresh access/role state.
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    execute 'create publication supabase_realtime';
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'map_state'
  ) then
    execute 'alter publication supabase_realtime add table public.map_state';
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'map_access_requests'
  ) then
    execute 'alter publication supabase_realtime add table public.map_access_requests';
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'map_editors'
  ) then
    execute 'alter publication supabase_realtime add table public.map_editors';
  end if;
end $$;

notify pgrst, 'reload schema';

-- Registration requests, owner notifications, and the unambiguous owner user-list RPC.

alter table public.map_access_requests
  add column if not exists user_email text;

create or replace function public.is_map_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.map_editors e
    where e.user_id = auth.uid() and e.role = 'owner'
  );
$$;

revoke all on function public.is_map_owner() from public;
grant execute on function public.is_map_owner() to authenticated;

-- Use a SQL-language function here so output columns cannot shadow SQL names
-- as PL/pgSQL variables when the function is called through PostgREST.
drop function if exists public.list_registered_map_users();
create function public.list_registered_map_users()
returns table (
  email text,
  role text,
  created_at timestamptz,
  email_confirmed_at timestamptz,
  access_status text
)
language sql
stable
security definer
set search_path = ''
as $$
  select u.email::text,
         coalesce(e.role, 'viewer')::text,
         u.created_at,
         u.email_confirmed_at,
         case when e.role = 'owner' then 'approved' else coalesce(a.status, 'pending') end::text
  from auth.users u
  left join public.map_editors e on e.user_id = u.id
  left join public.map_access_requests a on a.user_id = u.id
  where public.is_map_owner()
  order by u.created_at desc;
$$;

revoke all on function public.list_registered_map_users() from public;
grant execute on function public.list_registered_map_users() to authenticated;

drop policy if exists "Owners can read all map approvals" on public.map_access_requests;
create policy "Owners can read all map approvals"
  on public.map_access_requests for select to authenticated
  using (public.is_map_owner());

create or replace function public.capture_map_registration_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.map_access_requests (user_id, status, user_email, requested_at)
  values (new.id, 'pending', new.email, coalesce(new.created_at, now()))
  on conflict (user_id) do update
    set user_email = excluded.user_email;
  return new;
end;
$$;

revoke all on function public.capture_map_registration_request() from public, anon, authenticated;

drop trigger if exists capture_map_registration_request on auth.users;
create trigger capture_map_registration_request
  after insert on auth.users
  for each row execute function public.capture_map_registration_request();

-- Bring accounts created before this migration into the review list without
-- changing an approval/rejection that an owner has already recorded.
insert into public.map_access_requests (user_id, status, user_email, requested_at)
select u.id, 'pending', u.email, coalesce(u.created_at, now())
from auth.users u
where not exists (
  select 1 from public.map_editors e where e.user_id = u.id and e.role = 'owner'
)
on conflict (user_id) do nothing;

create or replace function public.count_pending_map_access_requests()
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_map_owner() then
    raise exception 'Только владелец карты может смотреть новые регистрации';
  end if;

  return (
    select count(*)::integer
    from public.map_access_requests a
    where a.status = 'pending'
      and not exists (
        select 1 from public.map_editors e
        where e.user_id = a.user_id and e.role = 'owner'
      )
  );
end;
$$;

revoke all on function public.count_pending_map_access_requests() from public;
grant execute on function public.count_pending_map_access_requests() to authenticated;

notify pgrst, 'reload schema';
