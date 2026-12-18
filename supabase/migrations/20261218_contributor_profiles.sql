-- Public contributor leaderboard and unique user nicknames.
-- Apply after 20261218_map_proposals.sql in Supabase SQL Editor.

create table if not exists public.map_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  nickname text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint map_profiles_nickname_length check (char_length(nickname) between 3 and 20),
  constraint map_profiles_nickname_trim check (nickname = btrim(nickname)),
  constraint map_profiles_nickname_chars check (nickname !~ '[[:space:]<>]')
);

create unique index if not exists map_profiles_nickname_unique
  on public.map_profiles (lower(nickname));

alter table public.map_profiles enable row level security;
revoke all on public.map_profiles from anon, authenticated;
grant select, insert, update on public.map_profiles to authenticated;

drop policy if exists "Users can read their own profile" on public.map_profiles;
create policy "Users can read their own profile"
  on public.map_profiles for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Users can create their own profile" on public.map_profiles;
create policy "Users can create their own profile"
  on public.map_profiles for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "Users can update their own profile" on public.map_profiles;
create policy "Users can update their own profile"
  on public.map_profiles for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create or replace function public.get_contributor_leaderboard()
returns table (
  nickname text,
  accepted_count bigint,
  rank bigint,
  is_self boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with accepted as (
    select p.user_id, count(*)::bigint as accepted_count
    from public.map_proposals p
    where p.status = 'approved'
      and p.kind in ('add', 'edit')
    group by p.user_id
  ),
  ranked as (
    select
      profile.user_id,
      profile.nickname,
      accepted.accepted_count,
      row_number() over (
        order by accepted.accepted_count desc, lower(profile.nickname), profile.user_id
      ) as rank
    from accepted
    join public.map_profiles profile on profile.user_id = accepted.user_id
  )
  select ranked.nickname, ranked.accepted_count, ranked.rank, (ranked.user_id = auth.uid()) as is_self
  from ranked
  order by ranked.rank
  limit 100;
$$;

revoke all on function public.get_contributor_leaderboard() from public;
grant execute on function public.get_contributor_leaderboard() to anon, authenticated;
