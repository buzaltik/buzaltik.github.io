-- Optimistic concurrency control for the shared map.
-- Run once in Supabase SQL Editor.
alter table public.map_state
  add column if not exists revision bigint not null default 1;

create or replace function public.save_map_state_versioned(
  p_payload jsonb,
  p_expected_revision bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_revision bigint;
  next_revision bigint;
begin
  if auth.uid() is null or not public.is_map_editor() then
    raise exception 'Недостаточно прав для сохранения карты'
      using errcode = '42501';
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Некорректные данные карты'
      using errcode = '22023';
  end if;

  select s.revision into current_revision
    from public.map_state s where s.id = 'main' for update;

  if not found then
    if coalesce(p_expected_revision, 0) <> 0 then
      return jsonb_build_object('ok', false, 'conflict', true, 'revision', 0);
    end if;
    insert into public.map_state (id, payload, revision, updated_at, updated_by)
    values ('main', p_payload, 1, now(), auth.uid())
    on conflict (id) do nothing
    returning revision into next_revision;
    if next_revision is null then
      select s.revision into current_revision from public.map_state s where s.id = 'main';
      return jsonb_build_object('ok', false, 'conflict', true, 'revision', current_revision);
    end if;
    return jsonb_build_object('ok', true, 'revision', next_revision);
  end if;

  if current_revision <> coalesce(p_expected_revision, -1) then
    return jsonb_build_object('ok', false, 'conflict', true, 'revision', current_revision);
  end if;

  update public.map_state
     set payload = p_payload, revision = current_revision + 1,
         updated_at = now(), updated_by = auth.uid()
   where id = 'main'
   returning revision into next_revision;

  return jsonb_build_object('ok', true, 'revision', next_revision);
end;
$$;

revoke all on function public.save_map_state_versioned(jsonb, bigint) from public, anon;
grant execute on function public.save_map_state_versioned(jsonb, bigint) to authenticated;
revoke insert, update on public.map_state from authenticated;
