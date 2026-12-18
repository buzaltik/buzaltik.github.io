-- AfterDark Snake: public leaderboard, private per-user score inserts.
create table if not exists public.snake_scores (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  score integer not null check (score between 1 and 100000),
  created_at timestamptz not null default now()
);
create index if not exists snake_scores_user_score_idx on public.snake_scores(user_id, score desc);
create index if not exists snake_scores_created_at_idx on public.snake_scores(created_at desc);

alter table public.snake_scores enable row level security;
drop policy if exists "Players can submit their own snake scores" on public.snake_scores;
create policy "Players can submit their own snake scores"
  on public.snake_scores for insert to authenticated
  with check (user_id = (select auth.uid()) and score between 1 and 100000);
drop policy if exists "Players can read their own snake scores" on public.snake_scores;
create policy "Players can read their own snake scores"
  on public.snake_scores for select to authenticated
  using (user_id = (select auth.uid()));
grant insert, select on public.snake_scores to authenticated;
grant usage, select on sequence public.snake_scores_id_seq to authenticated;

create or replace function public.get_snake_leaderboard()
returns table (rank bigint, nickname text, best_score integer, games_played bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with best as (
    select s.user_id, max(s.score)::integer as best_score, count(*)::bigint as games_played
    from public.snake_scores s
    group by s.user_id
  )
  select row_number() over (order by b.best_score desc, b.games_played asc, p.nickname asc) as rank,
         p.nickname::text, b.best_score, b.games_played
  from best b
  join public.map_profiles p on p.user_id = b.user_id
  order by b.best_score desc, b.games_played asc, p.nickname asc
  limit 20;
$$;
revoke all on function public.get_snake_leaderboard() from public;
grant execute on function public.get_snake_leaderboard() to anon, authenticated;

notify pgrst, 'reload schema';
