
-- Отдельное хранилище зон: просмотр открыт всем, изменение доступно только владельцу карты.
create table if not exists public.map_zones (
  id text primary key default 'main' check (id = 'main'),
  payload jsonb not null default '{"categories":[{"id":"resource-zones","name":"Зоны сбора","color":"#d69a36"}],"zones":[]}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
alter table public.map_zones enable row level security;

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

drop policy if exists "Anyone can read map zones" on public.map_zones;
create policy "Anyone can read map zones" on public.map_zones
  for select to anon, authenticated using (true);
drop policy if exists "Owner can insert map zones" on public.map_zones;
create policy "Owner can insert map zones" on public.map_zones
  for insert to authenticated with check (public.is_map_owner() and id = 'main');
drop policy if exists "Owner can update map zones" on public.map_zones;
create policy "Owner can update map zones" on public.map_zones
  for update to authenticated using (public.is_map_owner())
  with check (public.is_map_owner() and id = 'main');

grant select on public.map_zones to anon, authenticated;
grant insert, update on public.map_zones to authenticated;
