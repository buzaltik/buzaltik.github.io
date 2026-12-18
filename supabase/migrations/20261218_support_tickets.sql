-- User-submitted issue reports for Путевой Атлас.
create table if not exists public.map_support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 4 and 120),
  body text not null check (char_length(body) between 10 and 4000),
  status text not null default 'new' check (status in ('new','in_progress','resolved')),
  admin_reply text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.map_support_tickets enable row level security;
drop policy if exists "Users create own support tickets" on public.map_support_tickets;
create policy "Users create own support tickets" on public.map_support_tickets
for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Owners read support tickets" on public.map_support_tickets;
create policy "Owners read support tickets" on public.map_support_tickets
for select to authenticated using (
  exists (select 1 from public.map_editors e where e.user_id = auth.uid() and e.role = 'owner')
);
drop policy if exists "Owners update support tickets" on public.map_support_tickets;
create policy "Owners update support tickets" on public.map_support_tickets
for update to authenticated using (
  exists (select 1 from public.map_editors e where e.user_id = auth.uid() and e.role = 'owner')
) with check (
  exists (select 1 from public.map_editors e where e.user_id = auth.uid() and e.role = 'owner')
);
grant insert on public.map_support_tickets to authenticated;
grant select, update on public.map_support_tickets to authenticated;
