-- Operation-based map synchronization.
-- Apply once after 20261218_map_state_revision.sql.

create table if not exists public.map_applied_operations (
  operation_id uuid primary key,
  applied_by uuid not null default auth.uid(),
  applied_at timestamptz not null default now()
);

alter table public.map_applied_operations enable row level security;
revoke all on public.map_applied_operations from public, anon, authenticated;

create or replace function public.apply_map_operations(p_operations jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  op jsonb;
  op_id uuid;
  op_type text;
  point_id text;
  field_name text;
  current_payload jsonb;
  current_points jsonb;
  point_value jsonb;
  current_value jsonb;
  next_points jsonb;
  applied_count integer := 0;
  current_revision bigint;
  next_revision bigint;
begin
  if auth.uid() is null or not public.is_map_editor() then
    raise exception 'Недостаточно прав для изменения карты' using errcode = '42501';
  end if;
  if jsonb_typeof(p_operations) <> 'array' or jsonb_array_length(p_operations) = 0
     or jsonb_array_length(p_operations) > 200 then
    raise exception 'Некорректная очередь операций' using errcode = '22023';
  end if;

  select s.payload, s.revision into current_payload, current_revision
  from public.map_state s where s.id = 'main' for update;
  if not found then raise exception 'Общая карта не найдена'; end if;

  for op in select value from jsonb_array_elements(p_operations)
  loop
    op_id := (op->>'operation_id')::uuid;
    if exists (select 1 from public.map_applied_operations a where a.operation_id = op_id) then
      continue;
    end if;

    op_type := op->>'type';
    if op_type = 'point_add' then
      point_value := op->'point';
      point_id := point_value->>'id';
      if point_id is null then raise exception 'У точки отсутствует ID'; end if;
      current_points := coalesce(current_payload->'points', '[]'::jsonb);
      select p into current_value from jsonb_array_elements(current_points) p where p->>'id' = point_id;
      if current_value is null then
        current_payload := jsonb_set(current_payload, '{points}', current_points || jsonb_build_array(point_value), true);
      elsif current_value is distinct from point_value then
        raise exception 'MAP_POINT_ADD_CONFLICT:%', point_id using errcode = '40001';
      end if;

    elsif op_type = 'point_patch' then
      point_id := op->>'point_id';
      if point_id is null or jsonb_typeof(op->'changes') <> 'object' then
        raise exception 'Некорректное изменение точки';
      end if;
      current_points := coalesce(current_payload->'points', '[]'::jsonb);
      select p into point_value from jsonb_array_elements(current_points) p where p->>'id' = point_id;
      if point_value is null then raise exception 'Точка % больше не существует', point_id; end if;

      for field_name in select jsonb_object_keys(op->'changes')
      loop
        if field_name not in ('name','desc','category','descriptionImage','markerIcon','loot','x','y') then
          raise exception 'Недопустимое поле точки: %', field_name;
        end if;
        current_value := point_value->field_name;
        if (point_value ? field_name) is distinct from (coalesce(op->'base_present', '[]'::jsonb) ? field_name)
           or ((point_value ? field_name) and current_value is distinct from (op->'base')->field_name
               and current_value is distinct from (op->'changes')->field_name
               and not (coalesce(op->'remove', '[]'::jsonb) ? field_name)) then
          raise exception 'MAP_FIELD_CONFLICT:%:%', point_id, field_name using errcode = '40001';
        end if;
        if coalesce(op->'remove', '[]'::jsonb) ? field_name then
          point_value := point_value - field_name;
        else
          point_value := jsonb_set(point_value, array[field_name], (op->'changes')->field_name, true);
        end if;
      end loop;

      select coalesce(jsonb_agg(case when p->>'id' = point_id then point_value else p end order by ord), '[]'::jsonb)
      into next_points
      from jsonb_array_elements(current_points) with ordinality as x(p, ord);
      current_payload := jsonb_set(current_payload, '{points}', next_points, true);

    elsif op_type = 'point_delete' then
      point_id := op->>'point_id';
      current_points := coalesce(current_payload->'points', '[]'::jsonb);
      select p into point_value from jsonb_array_elements(current_points) p where p->>'id' = point_id;
      if point_value is not null then
        if jsonb_typeof(op->'base_point') <> 'object' or point_value is distinct from op->'base_point' then
          raise exception 'MAP_DELETE_CONFLICT:%', point_id using errcode = '40001';
        end if;
        select coalesce(jsonb_agg(p order by ord), '[]'::jsonb) into next_points
        from jsonb_array_elements(current_points) with ordinality as x(p, ord)
        where p->>'id' <> point_id;
        current_payload := jsonb_set(current_payload, '{points}', next_points, true);
      end if;

    elsif op_type = 'payload_patch' then
      if jsonb_typeof(op->'changes') <> 'object' then raise exception 'Некорректное изменение настроек'; end if;
      for field_name in select jsonb_object_keys(op->'changes')
      loop
        if field_name not in ('categoryOrder','categoryMeta','lootCatalog','categoryFolders','categoryFolderAssignments','mapBackground','changeLog') then
          raise exception 'Недопустимый раздел карты: %', field_name;
        end if;
        current_value := current_payload->field_name;
        if current_value is distinct from (op->'base')->field_name
           and current_value is distinct from (op->'changes')->field_name then
          raise exception 'MAP_SECTION_CONFLICT:%', field_name using errcode = '40001';
        end if;
        current_payload := jsonb_set(current_payload, array[field_name], (op->'changes')->field_name, true);
      end loop;
    else
      raise exception 'Неизвестный тип операции';
    end if;

    insert into public.map_applied_operations(operation_id) values (op_id)
    on conflict do nothing;
    applied_count := applied_count + 1;
  end loop;

  if applied_count > 0 then
    update public.map_state set payload = current_payload, revision = current_revision + 1,
      updated_at = now(), updated_by = auth.uid()
    where id = 'main' returning revision into next_revision;
  else
    next_revision := current_revision;
  end if;

  return jsonb_build_object('ok', true, 'applied', applied_count, 'revision', next_revision);
end;
$$;

revoke all on function public.apply_map_operations(jsonb) from public, anon;
grant execute on function public.apply_map_operations(jsonb) to authenticated;
