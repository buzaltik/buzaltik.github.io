-- Create a pending access request for each new signup and let the owner see
-- requests in Realtime. Run after 20261217_manual_approval_realtime.sql.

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

-- Recreate the owner list RPC with qualified role references. In a RETURNS TABLE
-- function, the output column `role` is also a PL/pgSQL variable.
create or replace function public.list_registered_map_users()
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
  if not public.is_map_owner() then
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
