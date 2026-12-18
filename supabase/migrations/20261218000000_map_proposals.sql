-- Run after setup.sql and the registration/access migration. Safe to rerun.

-- Community proposals: approved viewers can suggest map updates for owner review.
create table if not exists public.map_proposals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('add', 'edit', 'report')),
  point_id text,
  x double precision,
  y double precision,
  category text,
  name text,
  description text not null default '',
  attachment_path text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete set null,
  review_note text,
  constraint map_proposals_add_fields check (
    kind <> 'add' or (
      point_id is null and x is not null and x between 0 and 3734
      and y is not null and y between 0 and 5600 and category is not null
    )
  ),
  constraint map_proposals_point_fields check (
    kind not in ('edit', 'report') or point_id is not null
  ),
  constraint map_proposals_edit_fields check (
    kind <> 'edit' or (
      name is not null and category is not null
      and x is not null and x between 0 and 3734
      and y is not null and y between 0 and 5600
    )
  ),
  constraint map_proposals_report_description check (
    kind <> 'report' or length(trim(description)) > 0
  ),
  constraint map_proposals_text_lengths check (
    length(coalesce(name, '')) <= 160 and length(description) <= 6000
  ),
  constraint map_proposals_attachment_path check (
    attachment_path is null or attachment_path = user_id::text || '/' || id::text || '.' ||
      case when attachment_path like '%.png' then 'png'
           when attachment_path like '%.jpg' then 'jpg'
           when attachment_path like '%.webp' then 'webp'
           when attachment_path like '%.gif' then 'gif'
           when attachment_path like '%.avif' then 'avif'
           else '' end
  )
);

create index if not exists map_proposals_status_created_idx
  on public.map_proposals (status, created_at desc);
create index if not exists map_proposals_user_created_idx
  on public.map_proposals (user_id, created_at desc);

alter table public.map_proposals enable row level security;
revoke all on public.map_proposals from anon, authenticated;
grant select on public.map_proposals to authenticated;
grant insert (id, user_id, kind, point_id, x, y, category, name, description, attachment_path)
  on public.map_proposals to authenticated;

drop policy if exists "Approved viewers can submit map proposals" on public.map_proposals;
create policy "Approved viewers can submit map proposals"
  on public.map_proposals for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and status = 'pending'
    and public.is_map_user_approved()
    and not public.is_map_editor()
  );

drop policy if exists "Users and owner can read map proposals" on public.map_proposals;
create policy "Users and owner can read map proposals"
  on public.map_proposals for select to authenticated
  using (user_id = (select auth.uid()) or public.is_map_owner());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'map-proposal-attachments',
  'map-proposal-attachments',
  false,
  6291456,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Approved viewers can upload their proposal images" on storage.objects;
create policy "Approved viewers can upload their proposal images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'map-proposal-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.is_map_user_approved()
    and not public.is_map_editor()
  );

drop policy if exists "Proposal images are visible to their author and owner" on storage.objects;
create policy "Proposal images are visible to their author and owner"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'map-proposal-attachments'
    and (
      public.is_map_owner()
      or (
        public.is_map_user_approved()
        and (storage.foldername(name))[1] = (select auth.uid())::text
      )
    )
  );

drop policy if exists "Authors can remove orphaned proposal images" on storage.objects;
create policy "Authors can remove orphaned proposal images"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'map-proposal-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create or replace function public.list_map_proposals(p_pending_only boolean default false)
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

create or replace function public.count_pending_map_proposals()
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_map_owner() then
    raise exception 'Только владелец карты может смотреть предложения';
  end if;
  return (
    select count(*)::integer
    from public.map_proposals p
    where p.status = 'pending'
  );
end;
$$;

revoke all on function public.count_pending_map_proposals() from public;
grant execute on function public.count_pending_map_proposals() to authenticated;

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
          updated_at = now(),
          updated_by = auth.uid()
    where id = 'main';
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

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'map_proposals'
     ) then
    alter publication supabase_realtime add table public.map_proposals;
  end if;
end;
$$;

notify pgrst, 'reload schema';
