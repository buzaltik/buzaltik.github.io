-- Return proposed loot_items from the owner inbox RPC so edit proposals
-- can be reviewed and approved as one complete change.
drop function if exists public.list_map_proposals(boolean);

create function public.list_map_proposals(p_pending_only boolean default false)
returns table (
  id uuid,
  user_id uuid,
  user_email text,
  kind text,
  point_id text,
  x double precision,
  y double precision,
  category text,
  name text,
  description text,
  loot_items jsonb,
  attachment_path text,
  status text,
  created_at timestamptz,
  reviewed_at timestamptz,
  review_note text
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id,
         p.user_id,
         u.email::text,
         p.kind,
         p.point_id,
         p.x,
         p.y,
         p.category,
         p.name,
         p.description,
         p.loot_items,
         p.attachment_path,
         p.status,
         p.created_at,
         p.reviewed_at,
         p.review_note
  from public.map_proposals p
  join auth.users u on u.id = p.user_id
  where (
    public.is_map_owner()
    or (p.user_id = auth.uid() and public.is_map_user_approved())
  )
    and (not p_pending_only or p.status = 'pending')
  order by (p.status = 'pending') desc, p.created_at desc
  limit 100;
$$;

revoke all on function public.list_map_proposals(boolean) from public;
grant execute on function public.list_map_proposals(boolean) to authenticated;

notify pgrst, 'reload schema';
