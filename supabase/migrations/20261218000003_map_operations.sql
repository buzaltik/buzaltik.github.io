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
  category_id text;
  folder_id text;
  action_name text;
  entry_value jsonb;
  current_entry jsonb;
  current_meta jsonb;
  current_assignments jsonb;
  current_folders jsonb;
  current_order jsonb;
  current_order_ids text[];
  base_order_ids text[];
  desired_order_ids text[];
  position_index integer;
  desired_present boolean;
  base_present boolean;
begin
  if auth.uid() is null or not public.is_map_editor() then
    raise exception 'Недостаточно прав для изменения карты' using errcode = '42501';
  end if;
  if p_operations is null or jsonb_typeof(p_operations) <> 'array' then
    raise exception 'Очередь операций должна быть массивом' using errcode = '22023';
  end if;
  if jsonb_array_length(p_operations) = 0 or jsonb_array_length(p_operations) > 200 then
    raise exception 'Некорректное количество операций' using errcode = '22023';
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
      select x.value into current_value from jsonb_array_elements(current_points) as x(value) where x.value->>'id' = point_id;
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
      select x.value into point_value from jsonb_array_elements(current_points) as x(value) where x.value->>'id' = point_id;
      if point_value is null then
        raise exception 'MAP_POINT_MISSING_CONFLICT:%', point_id using errcode = '40001';
      end if;

      for field_name in select jsonb_object_keys(op->'changes')
      loop
        if field_name not in ('name','desc','category','descriptionImage','markerIcon','loot','x','y') then
          raise exception 'Недопустимое поле точки: %', field_name;
        end if;
        current_value := point_value->field_name;
        desired_present := not (coalesce(op->'remove', '[]'::jsonb) ? field_name);
        base_present := coalesce(op->'base_present', '[]'::jsonb) ? field_name;
        if (point_value ? field_name) = desired_present
           and (not desired_present or current_value is not distinct from (op->'changes')->field_name) then
          continue;
        end if;
        if (point_value ? field_name) is distinct from base_present
           or (base_present and current_value is distinct from (op->'base')->field_name) then
          raise exception 'MAP_FIELD_CONFLICT:%:%', point_id, field_name using errcode = '40001';
        end if;
        if not desired_present then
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
      select x.value into point_value from jsonb_array_elements(current_points) as x(value) where x.value->>'id' = point_id;
      if point_value is not null then
        if jsonb_typeof(op->'base_point') <> 'object' or point_value is distinct from op->'base_point' then
          raise exception 'MAP_DELETE_CONFLICT:%', point_id using errcode = '40001';
        end if;
        select coalesce(jsonb_agg(p order by ord), '[]'::jsonb) into next_points
        from jsonb_array_elements(current_points) with ordinality as x(p, ord)
        where p->>'id' <> point_id;
        current_payload := jsonb_set(current_payload, '{points}', next_points, true);
      end if;

    elsif op_type = 'category_meta_patch' then
      category_id := op->>'category_id';
      if category_id is null or jsonb_typeof(op->'changes') <> 'object' then
        raise exception 'Некорректное изменение метаданных категории';
      end if;
      current_meta := coalesce(current_payload->'categoryMeta', '{}'::jsonb);
      current_entry := current_meta->category_id;
      for field_name in select jsonb_object_keys(op->'changes')
      loop
        current_value := current_entry->field_name;
        desired_present := not (coalesce(op->'remove', '[]'::jsonb) ? field_name);
        base_present := coalesce(op->'base_present', '[]'::jsonb) ? field_name;
        if (coalesce(current_entry, '{}'::jsonb) ? field_name) = desired_present
           and (not desired_present or current_value is not distinct from (op->'changes')->field_name) then
          continue;
        end if;
        if (coalesce(current_entry, '{}'::jsonb) ? field_name) is distinct from base_present
           or (base_present and current_value is distinct from (op->'base_values')->field_name) then
          raise exception 'MAP_CATEGORY_FIELD_CONFLICT:%:%', category_id, field_name using errcode = '40001';
        end if;
        if not desired_present then current_entry := coalesce(current_entry, '{}'::jsonb) - field_name;
        else current_entry := jsonb_set(coalesce(current_entry, '{}'::jsonb), array[field_name], (op->'changes')->field_name, true);
        end if;
      end loop;
      current_meta := jsonb_set(current_meta, array[category_id], coalesce(current_entry, '{}'::jsonb), true);
      current_payload := jsonb_set(current_payload, '{categoryMeta}', current_meta, true);

    elsif op_type = 'category_meta_delete' then
      category_id := op->>'category_id';
      current_meta := coalesce(current_payload->'categoryMeta', '{}'::jsonb);
      current_entry := current_meta->category_id;
      if current_entry is not null then
        if current_entry is distinct from op->'base_value' then
          raise exception 'MAP_CATEGORY_DELETE_CONFLICT:%', category_id using errcode = '40001';
        end if;
        current_meta := current_meta - category_id;
        current_payload := jsonb_set(current_payload, '{categoryMeta}', current_meta, true);
      end if;

    elsif op_type = 'folder_assignment' then
      category_id := op->>'category_id';
      current_assignments := coalesce(current_payload->'categoryFolderAssignments', '{}'::jsonb);
      current_value := current_assignments->category_id;
      base_present := coalesce((op->>'base_present')::boolean, false);
      action_name := op->>'action';
      if action_name not in ('set', 'remove') then raise exception 'Неизвестное действие назначения папки'; end if;
      desired_present := action_name = 'set';
      if (current_assignments ? category_id) = desired_present
         and (not desired_present or current_value is not distinct from op->'folder_id') then
        null;
      else
        if (current_assignments ? category_id) is distinct from base_present
           or (base_present and current_value is distinct from op->'base_value') then
          raise exception 'MAP_FOLDER_ASSIGNMENT_CONFLICT:%', category_id using errcode = '40001';
        end if;
        if desired_present then
          folder_id := op->>'folder_id';
          if folder_id is null or not exists (
            select 1 from jsonb_array_elements(coalesce(current_payload->'categoryFolders', '[]'::jsonb)) as x(item)
            where x.item->>'id' = folder_id
          ) then
            raise exception 'MAP_FOLDER_ASSIGNMENT_CONFLICT:%', category_id using errcode = '40001';
          end if;
          current_assignments := jsonb_set(current_assignments, array[category_id], op->'folder_id', true);
        else
          current_assignments := current_assignments - category_id;
        end if;
        current_payload := jsonb_set(current_payload, '{categoryFolderAssignments}', current_assignments, true);
      end if;

    elsif op_type = 'category_folder_upsert' then
      entry_value := op->'folder';
      folder_id := entry_value->>'id';
      if folder_id is null or jsonb_typeof(entry_value) <> 'object' then raise exception 'Некорректная папка'; end if;
      current_folders := coalesce(current_payload->'categoryFolders', '[]'::jsonb);
      select x.value into current_entry from jsonb_array_elements(current_folders) as x(value) where x.value->>'id' = folder_id;
      base_present := coalesce((op->>'base_exists')::boolean, false);
      if current_entry is not null and current_entry = entry_value then
        null;
      elsif base_present then
        if current_entry is distinct from op->'base_folder' then
          raise exception 'MAP_FOLDER_CONFLICT:%', folder_id using errcode = '40001';
        end if;
        select coalesce(jsonb_agg(case when p->>'id' = folder_id then entry_value else p end order by ord), '[]'::jsonb)
          into current_folders
          from jsonb_array_elements(current_folders) with ordinality as x(p, ord);
        current_payload := jsonb_set(current_payload, '{categoryFolders}', current_folders, true);
      else
        if current_entry is not null then raise exception 'MAP_FOLDER_ADD_CONFLICT:%', folder_id using errcode = '40001'; end if;
        position_index := greatest(0, least(coalesce((op->>'position')::integer, jsonb_array_length(current_folders)), jsonb_array_length(current_folders)));
        if position_index >= jsonb_array_length(current_folders) then
          current_folders := current_folders || jsonb_build_array(entry_value);
        else
          current_folders := jsonb_insert(current_folders, array[position_index::text], entry_value, false);
        end if;
        current_payload := jsonb_set(current_payload, '{categoryFolders}', current_folders, true);
      end if;

    elsif op_type = 'category_folder_delete' then
      folder_id := op->>'folder_id';
      current_folders := coalesce(current_payload->'categoryFolders', '[]'::jsonb);
      select x.value into current_entry from jsonb_array_elements(current_folders) as x(value) where x.value->>'id' = folder_id;
      if current_entry is not null then
        if current_entry is distinct from op->'base_folder' then
          raise exception 'MAP_FOLDER_DELETE_CONFLICT:%', folder_id using errcode = '40001';
        end if;
        select coalesce(jsonb_agg(p order by ord), '[]'::jsonb) into current_folders
          from jsonb_array_elements(current_folders) with ordinality as x(p, ord)
          where p->>'id' <> folder_id;
        current_payload := jsonb_set(current_payload, '{categoryFolders}', current_folders, true);
        current_assignments := coalesce(current_payload->'categoryFolderAssignments', '{}'::jsonb);
        for category_id in
          select key from jsonb_each_text(current_assignments) where value = folder_id
        loop
          current_assignments := current_assignments - category_id;
        end loop;
        current_payload := jsonb_set(current_payload, '{categoryFolderAssignments}', current_assignments, true);
      end if;

    elsif op_type = 'category_folder_reorder' then
      current_folders := coalesce(current_payload->'categoryFolders', '[]'::jsonb);
      select coalesce(array_agg(x.item->>'id' order by x.ord), '{}'::text[])
        into current_order_ids
        from jsonb_array_elements(current_folders) with ordinality as x(item, ord)
       where x.item->>'id' = any(array(select jsonb_array_elements_text(op->'base_order')));
      select coalesce(array_agg(value order by ord), '{}'::text[]) into base_order_ids
        from jsonb_array_elements_text(op->'base_order') with ordinality as x(value, ord);
      select coalesce(array_agg(value order by ord), '{}'::text[]) into desired_order_ids
        from jsonb_array_elements_text(op->'order') with ordinality as x(value, ord);
      if current_order_ids = desired_order_ids then
        null;
      elsif current_order_ids is distinct from base_order_ids then
        raise exception 'MAP_FOLDER_ORDER_CONFLICT' using errcode = '40001';
      else
        select coalesce(jsonb_agg(value order by rank), '[]'::jsonb) into current_folders
          from (
            select x.folder as value, array_position(desired_order_ids, x.folder->>'id') as rank
              from jsonb_array_elements(current_folders) as x(folder)
             where x.folder->>'id' = any(desired_order_ids)
            union all
            select x.folder as value, 1000000 + x.ord::integer as rank
              from jsonb_array_elements(current_folders) with ordinality as x(folder, ord)
             where not (x.folder->>'id' = any(desired_order_ids))
          ) ordered;
        current_payload := jsonb_set(current_payload, '{categoryFolders}', current_folders, true);
      end if;

    elsif op_type = 'loot_catalog_item' then
      entry_value := op->'label';
      if jsonb_typeof(entry_value) <> 'string' or length(btrim(entry_value #>> '{}')) = 0 then raise exception 'Некорректный ресурс каталога'; end if;
      current_order := coalesce(current_payload->'lootCatalog', '[]'::jsonb);
      if op->>'action' = 'add' then
        if not (current_order @> jsonb_build_array(entry_value)) then current_order := current_order || jsonb_build_array(entry_value); end if;
      elsif op->>'action' = 'remove' then
        select coalesce(jsonb_agg(value order by ord), '[]'::jsonb) into current_order
          from jsonb_array_elements(current_order) with ordinality as x(value, ord)
         where value <> entry_value;
      else
        raise exception 'Неизвестное действие каталога';
      end if;
      current_payload := jsonb_set(current_payload, '{lootCatalog}', current_order, true);

    elsif op_type = 'category_order_item' then
      category_id := op->>'category_id';
      current_order := coalesce(current_payload->'categoryOrder', '[]'::jsonb);
      if op->>'action' = 'remove' then
        select coalesce(jsonb_agg(value order by ord), '[]'::jsonb) into current_order
          from jsonb_array_elements(current_order) with ordinality as x(value, ord)
         where value #>> '{}' <> category_id;
      elsif op->>'action' = 'add' then
        if not (current_order @> jsonb_build_array(to_jsonb(category_id))) then
          position_index := greatest(0, least(coalesce((op->>'position')::integer, jsonb_array_length(current_order)), jsonb_array_length(current_order)));
          if position_index >= jsonb_array_length(current_order) then current_order := current_order || jsonb_build_array(to_jsonb(category_id));
          else current_order := jsonb_insert(current_order, array[position_index::text], to_jsonb(category_id), false);
          end if;
        end if;
      else raise exception 'Неизвестное действие порядка категорий'; end if;
      current_payload := jsonb_set(current_payload, '{categoryOrder}', current_order, true);

    elsif op_type = 'category_order_reorder' then
      current_order := coalesce(current_payload->'categoryOrder', '[]'::jsonb);
      select coalesce(array_agg(x.item #>> '{}' order by x.ord), '{}'::text[]) into current_order_ids
        from jsonb_array_elements(current_order) with ordinality as x(item, ord)
       where x.item #>> '{}' = any(array(select jsonb_array_elements_text(op->'base_order')));
      select coalesce(array_agg(value order by ord), '{}'::text[]) into base_order_ids
        from jsonb_array_elements_text(op->'base_order') with ordinality as x(value, ord);
      select coalesce(array_agg(value order by ord), '{}'::text[]) into desired_order_ids
        from jsonb_array_elements_text(op->'order') with ordinality as x(value, ord);
      if current_order_ids = desired_order_ids then
        null;
      elsif current_order_ids is distinct from base_order_ids then
        raise exception 'MAP_CATEGORY_ORDER_CONFLICT' using errcode = '40001';
      else
        select coalesce(jsonb_agg(to_jsonb(value) order by rank), '[]'::jsonb) into current_order
          from (
            select x.item #>> '{}' as value, array_position(desired_order_ids, x.item #>> '{}') as rank
              from jsonb_array_elements(current_order) as x(item)
             where x.item #>> '{}' = any(desired_order_ids)
            union all
            select x.item #>> '{}' as value, 1000000 + x.ord::integer as rank
              from jsonb_array_elements(current_order) with ordinality as x(item, ord)
             where not (x.item #>> '{}' = any(desired_order_ids))
          ) ordered;
        current_payload := jsonb_set(current_payload, '{categoryOrder}', current_order, true);
      end if;

    elsif op_type = 'change_log_add' then
      entry_value := op->'entry';
      if jsonb_typeof(entry_value) <> 'object' or nullif(entry_value->>'id', '') is null then raise exception 'Некорректная запись журнала'; end if;
      current_order := coalesce(current_payload->'changeLog', '[]'::jsonb);
      if not exists (select 1 from jsonb_array_elements(current_order) as x(item) where x.item->>'id' = entry_value->>'id') then
        current_order := jsonb_build_array(entry_value) || current_order;
        select coalesce(jsonb_agg(value order by ord), '[]'::jsonb) into current_order
          from jsonb_array_elements(current_order) with ordinality as x(value, ord) where ord <= 100;
      end if;
      current_payload := jsonb_set(current_payload, '{changeLog}', current_order, true);

    elsif op_type = 'payload_patch' then
      if jsonb_typeof(op->'changes') <> 'object' then raise exception 'Некорректное изменение настроек'; end if;
      for field_name in select jsonb_object_keys(op->'changes')
      loop
        if field_name <> 'mapBackground' then
          raise exception 'Недопустимый раздел карты: %', field_name;
        end if;
        current_value := current_payload->field_name;
        desired_present := not (coalesce(op->'remove', '[]'::jsonb) ? field_name);
        base_present := coalesce(op->'base_present', '[]'::jsonb) ? field_name;
        if (current_payload ? field_name) = desired_present
           and (not desired_present or current_value is not distinct from (op->'changes')->field_name) then
          continue;
        end if;
        if (current_payload ? field_name) is distinct from base_present
           or (base_present and current_value is distinct from (op->'base')->field_name) then
          raise exception 'MAP_SECTION_CONFLICT:%', field_name using errcode = '40001';
        end if;
        if not desired_present then
          current_payload := current_payload - field_name;
        else
          current_payload := jsonb_set(current_payload, array[field_name], (op->'changes')->field_name, true);
        end if;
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
