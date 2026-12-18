drop policy if exists "Only map owner can update site settings" on public.map_site_settings;
create policy "Only map editors can update site settings"
on public.map_site_settings for update
to authenticated
using (
  exists (
    select 1 from public.map_editors e
    where e.user_id = (select auth.uid())
      and e.role in ('owner', 'editor')
  )
)
with check (
  exists (
    select 1 from public.map_editors e
    where e.user_id = (select auth.uid())
      and e.role in ('owner', 'editor')
  )
);
