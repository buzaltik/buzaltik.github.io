-- Keep proposal approvals in the same optimistic-concurrency sequence as editor saves.
-- Also retain accepted contributors in the leaderboard if they predate public profiles.

create or replace function public.review_map_proposal(
  p_proposal_id uuid,
  p_status text,
  p_map_payload jsonb default null,
  p_review_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  proposal_kind text;
  proposal_status text;
  proposal_point_id text;
  proposal_category text;
  proposal_x double precision;
  proposal_y double precision;
  current_payload jsonb;
  proposed_point jsonb;
  change_entry jsonb;
  changed_points jsonb;
  changed_log jsonb;
  point_match_count integer;
begin
  if not public.is_map_owner() then
    raise exception 'Только владелец карты может рассматривать предложения';
  end if;
  if p_status not in ('approved', 'rejected') then
    raise exception 'Недопустимое решение по предложению';
  end if;

  select p.kind, p.status, p.point_id, p.category, p.x, p.y
    into proposal_kind, proposal_status, proposal_point_id, proposal_category, proposal_x, proposal_y
  from public.map_proposals p
  where p.id = p_proposal_id
  for update;

  if proposal_status is null then
    raise exception 'Предложение не найдено';
  end if;
  if proposal_status <> 'pending' then
    raise exception 'Это предложение уже рассмотрено';
  end if;

  if p_status = 'approved' and proposal_kind in ('add', 'edit') then
    if jsonb_typeof(p_map_payload) is distinct from 'object'
       or jsonb_typeof(p_map_payload->'point') is distinct from 'object'
       or jsonb_typeof(p_map_payload->'change') is distinct from 'object' then
      raise exception 'Не переданы данные метки и запись журнала';
    end if;
    proposed_point := p_map_payload->'point';
    change_entry := p_map_payload->'change';
    if proposed_point->>'category' is distinct from proposal_category
       or nullif(trim(proposed_point->>'name'), '') is null
       or length(coalesce(proposed_point->>'desc', '')) > 6000 then
      raise exception 'Данные метки не совпадают с предложением';
    end if;
    if proposal_kind = 'add' then
      if proposed_point->>'x' is null or proposed_point->>'y' is null
         or (proposed_point->>'x')::double precision is distinct from proposal_x
         or (proposed_point->>'y')::double precision is distinct from proposal_y
         or nullif(trim(proposed_point->>'id'), '') is null then
        raise exception 'Новая метка не совпадает с указанным местом';
      end if;
    elsif proposed_point->>'id' is distinct from proposal_point_id
       or proposed_point->>'x' is null or proposed_point->>'y' is null
       or (proposed_point->>'x')::double precision is distinct from proposal_x
       or (proposed_point->>'y')::double precision is distinct from proposal_y then
      raise exception 'Изменяется другая метка или её положение не совпадает с предложением';
    end if;

    select s.payload into current_payload
    from public.map_state s
    where s.id = 'main'
    for update;
    if current_payload is null then
      raise exception 'Общая карта не найдена в map_state';
    end if;
    if jsonb_typeof(current_payload->'points') is distinct from 'array' then
      raise exception 'Список точек общей карты повреждён';
    end if;

    if proposal_kind = 'add' then
      if exists (
        select 1 from jsonb_array_elements(current_payload->'points') point
        where point->>'id' = proposed_point->>'id'
      ) then
        raise exception 'Такая метка уже существует';
      end if;
      changed_points := current_payload->'points' || jsonb_build_array(proposed_point);
    else
      select count(*)::integer,
             coalesce(jsonb_agg(
               case when entry.value->>'id' = proposal_point_id then proposed_point else entry.value end
               order by entry.ordinality
             ), '[]'::jsonb)
        into point_match_count, changed_points
      from jsonb_array_elements(current_payload->'points') with ordinality as entry(value, ordinality);
      if point_match_count = 0 then
        raise exception 'Этой метки больше нет на карте';
      end if;
    end if;

    current_payload := jsonb_set(current_payload, '{points}', changed_points, true);
    if jsonb_typeof(current_payload->'categoryOrder') = 'array'
       and not (current_payload->'categoryOrder' @> jsonb_build_array(proposal_category)) then
      current_payload := jsonb_set(
        current_payload,
        '{categoryOrder}',
        (current_payload->'categoryOrder') || jsonb_build_array(proposal_category),
        true
      );
    end if;
    if jsonb_typeof(current_payload->'changeLog') is distinct from 'array' then
      current_payload := jsonb_set(current_payload, '{changeLog}', '[]'::jsonb, true);
    end if;
    select coalesce(jsonb_agg(entry.value order by entry.ordinality), '[]'::jsonb)
      into changed_log
    from jsonb_array_elements(jsonb_build_array(change_entry) || current_payload->'changeLog')
      with ordinality as entry(value, ordinality)
    where entry.ordinality <= 100;
    current_payload := jsonb_set(current_payload, '{changeLog}', changed_log, true);

    update public.map_state
      set payload = current_payload,
          revision = revision + 1,
          updated_at = now(),
          updated_by = auth.uid()
    where id = 'main';
  elsif p_status = 'approved' and proposal_kind = 'category_loot' then
    if proposal_category is null
       or jsonb_typeof(p_map_payload->'loot_items') is distinct from 'array'
       or p_map_payload->>'category' is distinct from proposal_category then
      raise exception 'Не передан корректный список добычи для категории';
    end if;
    select s.payload into current_payload from public.map_state s where s.id = 'main' for update;
    if current_payload is null then raise exception 'Общая карта не найдена в map_state'; end if;
    current_payload := jsonb_set(
      current_payload, '{categoryMeta}',
      jsonb_set(
        coalesce(current_payload->'categoryMeta', '{}'::jsonb),
        array[proposal_category],
        jsonb_set(
          coalesce(current_payload->'categoryMeta'->proposal_category, '{}'::jsonb),
          '{loot}', p_map_payload->'loot_items', true
        ), true
      ), true
    );
    update public.map_state set payload = current_payload, revision = revision + 1, updated_at = now(), updated_by = auth.uid() where id = 'main';
  elsif p_map_payload is not null then
    raise exception 'Изменение карты не требуется для этого решения';
  end if;

  update public.map_proposals
    set status = p_status,
        reviewed_at = now(),
        reviewed_by = auth.uid(),
        review_note = nullif(left(trim(coalesce(p_review_note, '')), 1000), '')
  where id = p_proposal_id;
end;
$$;

revoke all on function public.review_map_proposal(uuid, text, jsonb, text) from public;
grant execute on function public.review_map_proposal(uuid, text, jsonb, text) to authenticated;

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
      coalesce(profile.nickname, 'Игрок-' || left(accepted.user_id::text, 6)) as nickname,
      accepted.accepted_count,
      row_number() over (
        order by accepted.accepted_count desc,
          lower(coalesce(profile.nickname, 'Игрок-' || left(accepted.user_id::text, 6))),
          accepted.user_id
      ) as rank
    from accepted
    left join public.map_profiles profile on profile.user_id = accepted.user_id
  )
  select ranked.nickname, ranked.accepted_count, ranked.rank, (ranked.user_id = auth.uid()) as is_self
  from ranked
  order by ranked.rank
  limit 100;
$$;

revoke all on function public.get_contributor_leaderboard() from public;
grant execute on function public.get_contributor_leaderboard() to anon, authenticated;

notify pgrst, 'reload schema';
