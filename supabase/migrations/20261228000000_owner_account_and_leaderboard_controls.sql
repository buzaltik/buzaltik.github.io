-- Owner controls for contributor ranking, manual email confirmation metadata,
-- and the registered-user list's stable identifiers.
create table if not exists public.map_leaderboard_exclusions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);

alter table public.map_leaderboard_exclusions enable row level security;
revoke all on public.map_leaderboard_exclusions from anon, authenticated;

drop function if exists public.get_contributor_leaderboard();
create function public.get_contributor_leaderboard()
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
  eligible as (
    select accepted.user_id, profile.nickname, accepted.accepted_count
    from accepted
    inner join public.map_profiles profile on profile.user_id = accepted.user_id
    where nullif(btrim(profile.nickname), '') is not null
      and not exists (
        select 1 from public.map_leaderboard_exclusions excluded
        where excluded.user_id = accepted.user_id
      )
  ),
  ranked as (
    select eligible.*,
      row_number() over (
        order by eligible.accepted_count desc, lower(eligible.nickname), eligible.user_id
      ) as rank
    from eligible
  )
  select ranked.nickname, ranked.accepted_count, ranked.rank,
         (ranked.user_id = auth.uid()) as is_self
  from ranked
  order by ranked.rank
  limit 100;
$$;

create or replace function public.get_contributor_leaderboard_admin()
returns table (
  user_id uuid,
  nickname text,
  accepted_count bigint,
  is_hidden boolean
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
    raise exception 'Только владелец карты может управлять рейтингом';
  end if;

  return query
  select profile.user_id,
         profile.nickname::text,
         count(proposal.id)::bigint as accepted_count,
         (excluded.user_id is not null) as is_hidden
  from public.map_profiles profile
  join public.map_proposals proposal
    on proposal.user_id = profile.user_id
   and proposal.status = 'approved'
   and proposal.kind in ('add', 'edit')
  left join public.map_leaderboard_exclusions excluded
    on excluded.user_id = profile.user_id
  where nullif(btrim(profile.nickname), '') is not null
  group by profile.user_id, profile.nickname, excluded.user_id
  order by count(proposal.id) desc, lower(profile.nickname), profile.user_id;
end;
$$;

create or replace function public.set_contributor_leaderboard_hidden(
  p_user_id uuid,
  p_hidden boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.map_editors e
    where e.user_id = auth.uid() and e.role = 'owner'
  ) then
    raise exception 'Только владелец карты может управлять рейтингом';
  end if;

  if p_user_id is null or not exists (
    select 1 from public.map_profiles profile
    where profile.user_id = p_user_id
      and nullif(btrim(profile.nickname), '') is not null
  ) then
    raise exception 'Участник рейтинга не найден';
  end if;

  if exists (
    select 1 from public.map_editors e
    where e.user_id = p_user_id and e.role = 'owner'
  ) then
    raise exception 'Нельзя скрыть владельца карты из рейтинга';
  end if;

  if coalesce(p_hidden, false) then
    insert into public.map_leaderboard_exclusions (user_id, created_by)
    values (p_user_id, auth.uid())
    on conflict (user_id) do nothing;
  else
    delete from public.map_leaderboard_exclusions
    where user_id = p_user_id;
  end if;
end;
$$;

drop function if exists public.list_registered_map_users();
create function public.list_registered_map_users()
returns table (
  user_id uuid,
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
set search_path = ''
as $$
  select
    u.id,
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
$$;

revoke all on function public.get_contributor_leaderboard() from public;
revoke all on function public.get_contributor_leaderboard_admin() from public, anon;
revoke all on function public.set_contributor_leaderboard_hidden(uuid, boolean) from public, anon;
revoke all on function public.list_registered_map_users() from public, anon;
grant execute on function public.get_contributor_leaderboard() to anon, authenticated;
grant execute on function public.get_contributor_leaderboard_admin() to authenticated;
grant execute on function public.set_contributor_leaderboard_hidden(uuid, boolean) to authenticated;
grant execute on function public.list_registered_map_users() to authenticated;

notify pgrst, 'reload schema';
