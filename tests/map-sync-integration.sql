DO $$
DECLARE
  result jsonb;
  state jsonb;
  current_point jsonb;
  current_revision bigint;
BEGIN
  result := public.apply_map_operations('[
    {"operation_id":"10000000-0000-4000-8000-000000000001","type":"point_patch","point_id":"p1","base":{"name":"Base"},"base_present":["name"],"changes":{"name":"Local"},"remove":[]}
  ]'::jsonb);
  IF result->>'ok' <> 'true' OR (result->>'applied')::integer <> 1 THEN
    RAISE EXCEPTION 'point patch was not applied: %', result;
  END IF;

  SELECT payload, revision INTO state, current_revision FROM public.map_state WHERE id='main';
  IF state#>>'{points,0,name}' <> 'Local' THEN RAISE EXCEPTION 'point name patch failed'; END IF;

  result := public.apply_map_operations('[
    {"operation_id":"10000000-0000-4000-8000-000000000001","type":"point_patch","point_id":"p1","base":{"name":"Base"},"base_present":["name"],"changes":{"name":"Local"},"remove":[]}
  ]'::jsonb);
  IF (result->>'applied')::integer <> 0 OR (result->>'revision')::bigint <> current_revision THEN
    RAISE EXCEPTION 'operation idempotency failed: %', result;
  END IF;

  PERFORM public.apply_map_operations('[
    {"operation_id":"10000000-0000-4000-8000-000000000002","type":"point_patch","point_id":"p1","base":{"desc":"Initial"},"base_present":["desc"],"changes":{"desc":"Remote description"},"remove":[]}
  ]'::jsonb);
  SELECT payload INTO state FROM public.map_state WHERE id='main';
  IF state#>>'{points,0,name}' <> 'Local' OR state#>>'{points,0,desc}' <> 'Remote description' THEN
    RAISE EXCEPTION 'disjoint point field changes did not merge';
  END IF;
END $$;

DO $$
DECLARE
  state jsonb;
  current_revision bigint;
BEGIN
  SELECT payload, revision INTO state, current_revision FROM public.map_state WHERE id='main';
  BEGIN
    PERFORM public.apply_map_operations('[
      {"operation_id":"10000000-0000-4000-8000-000000000003","type":"point_patch","point_id":"p1","base":{"name":"Base"},"base_present":["name"],"changes":{"name":"Competing"},"remove":[]}
    ]'::jsonb);
    RAISE EXCEPTION 'expected same-field conflict was not raised';
  EXCEPTION WHEN SQLSTATE '40001' THEN
    NULL;
  END;
  IF (SELECT revision FROM public.map_state WHERE id='main') <> current_revision THEN
    RAISE EXCEPTION 'failed batch changed map revision';
  END IF;
  IF (SELECT payload#>>'{points,0,name}' FROM public.map_state WHERE id='main') <> 'Local' THEN
    RAISE EXCEPTION 'failed batch overwrote point data';
  END IF;
END $$;

DO $$
DECLARE
  result jsonb;
  state jsonb;
BEGIN
  result := public.apply_map_operations('[
    {"operation_id":"20000000-0000-4000-8000-000000000001","type":"category_meta_patch","category_id":"medical","base_exists":true,"base_value":{"title":"Medical","description":"Old"},"base_values":{"title":"Medical"},"base_present":["title"],"changes":{"title":"Clinics"},"remove":[]},
    {"operation_id":"20000000-0000-4000-8000-000000000002","type":"category_meta_patch","category_id":"medical","base_exists":true,"base_value":{"title":"Medical","description":"Old"},"base_values":{"description":"Old"},"base_present":["description"],"changes":{"description":"Updated separately"},"remove":[]},
    {"operation_id":"20000000-0000-4000-8000-000000000003","type":"folder_assignment","category_id":"medical","base_present":false,"base_value":null,"action":"set","folder_id":"f1"},
    {"operation_id":"20000000-0000-4000-8000-000000000004","type":"loot_catalog_item","action":"add","label":"B"},
    {"operation_id":"20000000-0000-4000-8000-000000000005","type":"loot_catalog_item","action":"add","label":"C"}
  ]'::jsonb);
  IF (result->>'applied')::integer <> 5 THEN RAISE EXCEPTION 'granular category operations were not all applied: %', result; END IF;
  SELECT payload INTO state FROM public.map_state WHERE id='main';
  IF state#>>'{categoryMeta,medical,title}' <> 'Clinics'
     OR state#>>'{categoryMeta,medical,description}' <> 'Updated separately'
     OR state#>>'{categoryFolderAssignments,deleted-category}' <> 'f1'
     OR NOT (state->'lootCatalog' @> '["B","C"]'::jsonb) THEN
    RAISE EXCEPTION 'granular category or catalog operation result is incorrect: %', state;
  END IF;
END $$;

DO $$
DECLARE
  result jsonb;
  state jsonb;
BEGIN
  result := public.apply_map_operations('[
    {"operation_id":"30000000-0000-4000-8000-000000000001","type":"category_folder_upsert","folder":{"id":"fr","name":"Remote"},"base_exists":false,"position":2},
    {"operation_id":"30000000-0000-4000-8000-000000000002","type":"category_folder_upsert","folder":{"id":"fl","name":"Local"},"base_exists":false,"position":1},
    {"operation_id":"30000000-0000-4000-8000-000000000003","type":"category_folder_reorder","base_order":["f1","fl","f2"],"order":["f2","fl","f1"]},
    {"operation_id":"30000000-0000-4000-8000-000000000004","type":"category_order_item","action":"add","category_id":"remote-category","position":2},
    {"operation_id":"30000000-0000-4000-8000-000000000005","type":"category_order_item","action":"add","category_id":"local-category","position":1},
    {"operation_id":"30000000-0000-4000-8000-000000000006","type":"category_order_reorder","base_order":["medical","local-category","food"],"order":["food","local-category","medical"]},
    {"operation_id":"30000000-0000-4000-8000-000000000007","type":"change_log_add","entry":{"id":"log-older","label":"older","at":"2026-12-18T10:00:00Z"}},
    {"operation_id":"30000000-0000-4000-8000-000000000008","type":"change_log_add","entry":{"id":"log-newer","label":"newer","at":"2026-12-18T11:00:00Z"}},
    {"operation_id":"30000000-0000-4000-8000-000000000009","type":"category_folder_upsert","folder":{"id":"f-assigned","name":"Assigned"},"base_exists":false,"position":4},
    {"operation_id":"30000000-0000-4000-8000-000000000010","type":"folder_assignment","category_id":"new-category","base_present":false,"base_value":null,"action":"set","folder_id":"f-assigned"}

  ]'::jsonb);
  IF (result->>'applied')::integer <> 10 THEN RAISE EXCEPTION 'folder/order/log operations not all applied: %', result; END IF;
  SELECT payload INTO state FROM public.map_state WHERE id='main';
  IF (SELECT array_agg(value->>'id' ORDER BY ord) FROM jsonb_array_elements(state->'categoryFolders') WITH ORDINALITY AS x(value,ord))
      <> ARRAY['f2','fl','f1','fr','f-assigned'] THEN
    RAISE EXCEPTION 'folder order did not retain remote folder: %', state->'categoryFolders';
  END IF;
  IF (SELECT array_agg(value#>>'{}' ORDER BY ord) FROM jsonb_array_elements(state->'categoryOrder') WITH ORDINALITY AS x(value,ord))
      <> ARRAY['food','local-category','medical','remote-category'] THEN
    RAISE EXCEPTION 'category order did not retain remote category: %', state->'categoryOrder';
  END IF;
  IF state#>>'{changeLog,0,id}' <> 'log-newer' OR state#>>'{changeLog,1,id}' <> 'log-older' THEN
    RAISE EXCEPTION 'change log order is incorrect: %', state->'changeLog';
  END IF;
END $$;

DO $$
DECLARE
  current_point jsonb;
  result jsonb;
BEGIN
  SELECT value INTO current_point
    FROM public.map_state, jsonb_array_elements(payload->'points') AS x(value)
   WHERE id='main' AND value->>'id'='p1';
  BEGIN
    PERFORM public.apply_map_operations(jsonb_build_array(jsonb_build_object(
      'operation_id','40000000-0000-4000-8000-000000000001',
      'type','point_delete',
      'point_id','p1',
      'base_point',jsonb_build_object('id','p1','name','Base','desc','Initial','category','medical','x',10,'y',20,'loot',jsonb_build_array('A'))
    )));
    RAISE EXCEPTION 'expected stale point delete conflict was not raised';
  EXCEPTION WHEN SQLSTATE '40001' THEN
    NULL;
  END;
  result := public.apply_map_operations(jsonb_build_array(jsonb_build_object(
    'operation_id','40000000-0000-4000-8000-000000000002',
    'type','point_delete',
    'point_id','p1',
    'base_point',current_point
  )));
  IF (result->>'applied')::integer <> 1 THEN RAISE EXCEPTION 'valid point deletion failed: %', result; END IF;
  IF EXISTS (SELECT 1 FROM public.map_state, jsonb_array_elements(payload->'points') AS x(value) WHERE id='main' AND value->>'id'='p1') THEN
    RAISE EXCEPTION 'point was not deleted';
  END IF;
  BEGIN
    PERFORM public.apply_map_operations(jsonb_build_array(jsonb_build_object(
      'operation_id','50000000-0000-4000-8000-000000000001',
      'type','point_patch',
      'point_id','p1',
      'base_point',jsonb_build_object('id','p1','name','My local point edit'),
      'base',jsonb_build_object('name','My local point edit'),
      'base_present',jsonb_build_array('name'),
      'changes',jsonb_build_object('name','Edit after remote delete'),
      'remove','[]'::jsonb
    )));
    RAISE EXCEPTION 'expected point missing conflict was not raised';
  EXCEPTION WHEN SQLSTATE '40001' THEN
    NULL;
  END;
END $$;

DO $$
DECLARE
  result jsonb;
  state jsonb;
BEGIN
  UPDATE public.map_state SET payload = payload - 'mapBackground' WHERE id='main';
  result := public.apply_map_operations('[
    {"operation_id":"70000000-0000-4000-8000-000000000001","type":"payload_patch","base":{},"base_present":[],"remove":[],"changes":{"mapBackground":null}}
  ]'::jsonb);
  SELECT payload INTO state FROM public.map_state WHERE id='main';
  IF NOT (state ? 'mapBackground') OR state->'mapBackground' <> 'null'::jsonb THEN
    RAISE EXCEPTION 'missing mapBackground was not created as explicit null: %', state;
  END IF;

  result := public.apply_map_operations('[
    {"operation_id":"70000000-0000-4000-8000-000000000002","type":"payload_patch","base":{"mapBackground":null},"base_present":["mapBackground"],"remove":[],"changes":{"mapBackground":"mapBackground"}}
  ]'::jsonb);
  SELECT payload INTO state FROM public.map_state WHERE id='main';
  IF state->>'mapBackground' <> 'mapBackground' THEN
    RAISE EXCEPTION 'mapBackground patch from explicit null failed: %', state;
  END IF;
END $$;

DO $$
DECLARE
  result jsonb;
  state jsonb;
  folder_value jsonb := jsonb_build_object('id','f-del','name','Delete');
BEGIN
  UPDATE public.map_state
     SET payload = jsonb_set(
       jsonb_set(payload, '{categoryFolders}', coalesce(payload->'categoryFolders','[]'::jsonb) || jsonb_build_array(folder_value), true),
       '{categoryFolderAssignments}',
       coalesce(payload->'categoryFolderAssignments','{}'::jsonb) || jsonb_build_object('remote-category','f-del'),
       true
     )
   WHERE id='main';
  result := public.apply_map_operations(jsonb_build_array(jsonb_build_object(
    'operation_id','80000000-0000-4000-8000-000000000001',
    'type','category_folder_delete',
    'folder_id','f-del',
    'base_folder',folder_value
  )));
  SELECT payload INTO state FROM public.map_state WHERE id='main';
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(state->'categoryFolders') AS x(value) WHERE x.value->>'id'='f-del') THEN
    RAISE EXCEPTION 'deleted folder remains in folder list';
  END IF;
  IF state#>>'{categoryFolderAssignments,remote-category}' IS NOT NULL THEN
    RAISE EXCEPTION 'assignment to deleted folder remains';
  END IF;
END $$;

DO $$
DECLARE
  result jsonb;
BEGIN
  BEGIN
    PERFORM public.apply_map_operations(jsonb_build_array(jsonb_build_object(
      'operation_id','90000000-0000-4000-8000-000000000001',
      'type','folder_assignment',
      'category_id','medical',
      'base_present',false,
      'base_value',null,
      'action','set',
      'folder_id','deleted-folder'
    )));
    RAISE EXCEPTION 'expected deleted-folder assignment conflict was not raised';
  EXCEPTION WHEN SQLSTATE '40001' THEN
    NULL;
  END;
  IF (SELECT payload#>>'{categoryFolderAssignments,deleted-category}' FROM public.map_state WHERE id='main') IS NOT NULL THEN
    RAISE EXCEPTION 'invalid folder assignment was persisted';
  END IF;
END $$;

SELECT 'map sync PostgreSQL integration tests passed' AS result;
