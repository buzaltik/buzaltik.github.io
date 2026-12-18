-- Global guest-entry switch and public nicknames in the owner-only account list.
create table if not exists public.map_site_settings (
  id text primary key default 'main' check (id = 'main'),
  guest_access_enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

alter table public.map_site_settings enable row level security;

insert into public.map_site_settings (id, guest_access_enabled)
values ('main', true)
on conflict (id) do nothing;

drop policy if exists "Public can read site settings" on public.map_site_settings;
create policy "Public can read site settings"
on public.map_site_settings for select
to anon, authenticated
using (true);

drop policy if exists "Only map owner can update site settings" on public.map_site_settings;
create policy "Only map owner can update site settings"
on public.map_site_settings for update
to authenticated
using (public.is_map_owner())
with check (public.is_map_owner());

grant select on public.map_site_settings to anon, authenticated;
grant update (guest_access_enabled, updated_at, updated_by) on public.map_site_settings to authenticated;

drop function if exists public.list_registered_map_users();

create function public.list_registered_map_users()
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
  where public.is_map_owner()
  order by u.created_at desc;
$function$;

revoke all on function public.list_registered_map_users() from public, anon;
grant execute on function public.list_registered_map_users() to authenticated;
