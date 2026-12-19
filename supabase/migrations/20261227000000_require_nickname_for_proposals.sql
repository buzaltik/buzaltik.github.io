-- Proposal authors must have a saved public nickname.
-- The trigger is a database-level backstop; the client also checks before upload.
create or replace function public.require_map_proposal_nickname()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.map_profiles profile
    where profile.user_id = new.user_id
      and nullif(btrim(profile.nickname), '') is not null
  ) then
    raise exception 'Сначала укажите и сохраните никнейм в профиле'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.require_map_proposal_nickname() from public;

drop trigger if exists map_proposals_require_nickname on public.map_proposals;
create trigger map_proposals_require_nickname
before insert or update of user_id on public.map_proposals
for each row execute function public.require_map_proposal_nickname();

-- Only real saved profile nicknames are eligible for the public leaderboard.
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
      accepted.user_id,
      profile.nickname,
      accepted.accepted_count,
      row_number() over (
        order by accepted.accepted_count desc, lower(profile.nickname), accepted.user_id
      ) as rank
    from accepted
    inner join public.map_profiles profile on profile.user_id = accepted.user_id
    where nullif(btrim(profile.nickname), '') is not null
  )
  select ranked.nickname, ranked.accepted_count, ranked.rank, (ranked.user_id = auth.uid()) as is_self
  from ranked
  order by ranked.rank
  limit 100;
$$;

revoke all on function public.get_contributor_leaderboard() from public;
grant execute on function public.get_contributor_leaderboard() to anon, authenticated;

notify pgrst, 'reload schema';
