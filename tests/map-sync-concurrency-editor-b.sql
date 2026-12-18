SELECT public.apply_map_operations('[
  {
    "operation_id":"60000000-0000-4000-8000-000000000001",
    "type":"point_patch",
    "point_id":"p1",
    "base":{"name":"Base"},
    "base_present":["name"],
    "changes":{"name":"Editor B"},
    "remove":[]
  }
]'::jsonb);
