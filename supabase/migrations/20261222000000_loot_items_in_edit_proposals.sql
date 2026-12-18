alter table public.map_proposals
  add column if not exists loot_items jsonb;

alter table public.map_proposals
  add constraint map_proposals_loot_items_array
  check (loot_items is null or jsonb_typeof(loot_items) = 'array');

-- Column-level INSERT grants from the original proposals migration must
-- explicitly include the new column; table-level RLS alone is not enough.
grant insert (loot_items) on public.map_proposals to authenticated;

notify pgrst, 'reload schema';
