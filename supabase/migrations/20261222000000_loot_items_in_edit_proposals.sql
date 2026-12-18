alter table public.map_proposals
  add column if not exists loot_items jsonb;

alter table public.map_proposals
  add constraint map_proposals_loot_items_array
  check (loot_items is null or jsonb_typeof(loot_items) = 'array');

notify pgrst, 'reload schema';
