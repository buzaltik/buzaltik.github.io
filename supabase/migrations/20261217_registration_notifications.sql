-- Manual approval, protected map access, and journal realtime. Run after setup.sql.

create table if not exists public.map_access_requests (
  user_id uuid primary key references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete set null
);

create index if not exists map_access_requests_status_idx
  on public.map_access_requests (status, requested_at desc);

alter table public.map_access_requests enable row level security;
revoke all on public.map_access_requests from anon, authenticated;
grant select on public.map_access_requests to authenticated;

drop policy if exists "Users can read own map approval" on public.map_access_requests;
create policy "Users can read own map approval"
  on public.map_access_requests for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.is_map_user_approved()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.map_editors e
    where e.user_id = auth.uid() and e.role = 'owner'
  ) or exists (
    select 1 from public.map_access_requests a
    where a.user_id = auth.uid() and a.status = 'approved'
  );
$$;

create or replace function public.get_map_access_status()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (
      select 1 from public.map_editors e
      where e.user_id = auth.uid() and e.role = 'owner'
    ) then 'approved'
    else coalesce((
      select a.status from public.map_access_requests a
      where a.user_id = auth.uid()
    ), 'pending')
  end;
$$;

create or replace function public.is_map_editor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_map_user_approved() and exists (
    select 1 from public.map_editors e
    where e.user_id = auth.uid() and e.role in ('owner', 'editor')
  );
$$;

create or replace function public.set_map_user_access_status(p_email text, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_user_id uuid;
  target_email_confirmed boolean;
begin
  if not exists (
    select 1 from public.map_editors e
    where e.user_id = auth.uid() and e.role = 'owner'
  ) then
    raise exception 'Только владелец карты может подтверждать регистрации';
  end if;
  if p_status not in ('approved', 'denied') then
    raise exception 'Недопустимый статус доступа';
  end if;

  select u.id, (u.email_confirmed_at is not null)
    into target_user_id, target_email_confirmed
  from auth.users u
  where lower(u.email) = lower(trim(p_email));

  if target_user_id is null then
    raise exception 'Аккаунт с такой почтой не найден';
  end if;
  if exists (
    select 1 from public.map_editors
    where user_id = target_user_id and role = 'owner'
  ) then
    raise exception 'Нельзя менять доступ владельца карты';
  end if;
  if p_status = 'approved' and not target_email_confirmed then
    raise exception 'Сначала пользователь должен подтвердить почту';
  end if;

  if p_status = 'denied' then
    delete from public.map_editors
    where user_id = target_user_id and role = 'editor';
  end if;

  insert into public.map_access_requests (user_id, status, reviewed_at, reviewed_by)
  values (target_user_id, p_status, now(), auth.uid())
  on conflict (user_id) do update
    set status = excluded.status,
        reviewed_at = excluded.reviewed_at,
        reviewed_by = excluded.reviewed_by;
end;
$$;

create or replace function public.grant_map_editor(p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_user_id uuid;
begin
  if not exists (
    select 1 from public.map_editors
    where user_id = auth.uid() and role = 'owner'
  ) then
    raise exception 'Только владелец карты может выдавать доступ';
  end if;

  perform pg_advisory_xact_lock(87120416);

  select u.id into target_user_id
  from auth.users u
  where lower(u.email) = lower(trim(p_email))
    and u.email_confirmed_at is not null;

  if target_user_id is null then
    raise exception 'Сначала пользователь должен зарегистрироваться и подтвердить почту';
  end if;
  if exists (
    select 1 from public.map_editors
    where user_id = target_user_id and role = 'owner'
  ) then
    raise exception 'Этот аккаунт уже является владельцем карты';
  end if;
  if not exists (
    select 1 from public.map_access_requests
    where user_id = target_user_id and status = 'approved'
  ) then
    raise exception 'Сначала владелец должен подтвердить доступ к карте';
  end if;

  insert into public.map_editors (user_id, role)
  values (target_user_id, 'editor')
  on conflict (user_id) do update set role = 'editor';
exception
  when unique_violation then
    raise exception 'Доступ редактора уже выдан другому аккаунту. Сначала отзовите его.';
end;
$$;

create or replace function public.revoke_map_editor(p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_user_id uuid;
begin
  if not exists (
    select 1 from public.map_editors
    where user_id = auth.uid() and role = 'owner'
  ) then
    raise exception 'Только владелец карты может отзывать доступ';
  end if;

  select u.id into target_user_id
  from auth.users u
  where lower(u.email) = lower(trim(p_email));

  if target_user_id is null then
    raise exception 'Аккаунт с такой почтой не найден';
  end if;

  delete from public.map_editors
  where user_id = target_user_id and role = 'editor';

  -- Notify the editor's live session to refresh its role while keeping map viewing approved.
  update public.map_access_requests
  set reviewed_at = now(), reviewed_by = auth.uid()
  where user_id = target_user_id and status = 'approved';
end;
$$;

drop function if exists public.list_registered_map_users();
create function public.list_registered_map_users()
returns table (
  email text,
  role text,
  created_at timestamptz,
  email_confirmed_at timestamptz,
  access_status text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.map_editors e
    where e.user_id = auth.uid() and e.role = 'owner'
  ) then
    raise exception 'Только владелец карты может смотреть список пользователей';
  end if;

  return query
  select u.email::text,
         coalesce(e.role, 'viewer')::text,
         u.created_at,
         u.email_confirmed_at,
         case when e.role = 'owner' then 'approved' else coalesce(a.status, 'pending') end::text
  from auth.users u
  left join public.map_editors e on e.user_id = u.id
  left join public.map_access_requests a on a.user_id = u.id
  order by u.created_at desc;
end;
$$;

-- Existing editor accounts were already trusted by the owner before this approval flow.
insert into public.map_access_requests (user_id, status, reviewed_at)
select e.user_id, 'approved', now()
from public.map_editors e
where e.role = 'editor'
on conflict (user_id) do nothing;

revoke all on function public.is_map_user_approved() from public;
revoke all on function public.get_map_access_status() from public;
revoke all on function public.is_map_editor() from public;
revoke all on function public.set_map_user_access_status(text, text) from public;
revoke all on function public.grant_map_editor(text) from public;
revoke all on function public.revoke_map_editor(text) from public;
revoke all on function public.list_registered_map_users() from public;
grant execute on function public.is_map_user_approved() to authenticated;
grant execute on function public.get_map_access_status() to authenticated;
grant execute on function public.is_map_editor() to authenticated;
grant execute on function public.set_map_user_access_status(text, text) to authenticated;
grant execute on function public.grant_map_editor(text) to authenticated;
grant execute on function public.revoke_map_editor(text) to authenticated;
grant execute on function public.list_registered_map_users() to authenticated;

drop policy if exists "Anyone can read the map" on public.map_state;
drop policy if exists "Approved users can read the map" on public.map_state;
create policy "Approved users can read the map"
  on public.map_state for select to authenticated
  using (public.is_map_user_approved());
revoke select on public.map_state from anon;
grant select on public.map_state to authenticated;

-- Realtime updates the shared map journal and prompts users to refresh access/role state.
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    execute 'create publication supabase_realtime';
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'map_state'
  ) then
    execute 'alter publication supabase_realtime add table public.map_state';
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'map_access_requests'
  ) then
    execute 'alter publication supabase_realtime add table public.map_access_requests';
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'map_editors'
  ) then
    execute 'alter publication supabase_realtime add table public.map_editors';
  end if;
end $$;

notify pgrst, 'reload schema';

-- Registration requests, owner notifications, and the unambiguous owner user-list RPC.

alter table public.map_access_requests
  add column if not exists user_email text;

create or replace function public.is_map_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.map_editors e
    where e.user_id = auth.uid() and e.role = 'owner'
  );
$$;

revoke all on function public.is_map_owner() from public;
grant execute on function public.is_map_owner() to authenticated;

-- Use a SQL-language function here so output columns cannot shadow SQL names
-- as PL/pgSQL variables when the function is called through PostgREST.
drop function if exists public.list_registered_map_users();
create function public.list_registered_map_users()
returns table (
  email text,
  role text,
  created_at timestamptz,
  email_confirmed_at timestamptz,
  access_status text
)
language sql
stable
security definer
set search_path = ''
as $$
  select u.email::text,
         coalesce(e.role, 'viewer')::text,
         u.created_at,
         u.email_confirmed_at,
         case when e.role = 'owner' then 'approved' else coalesce(a.status, 'pending') end::text
  from auth.users u
  left join public.map_editors e on e.user_id = u.id
  left join public.map_access_requests a on a.user_id = u.id
  where public.is_map_owner()
  order by u.created_at desc;
$$;

revoke all on function public.list_registered_map_users() from public;
grant execute on function public.list_registered_map_users() to authenticated;

drop policy if exists "Owners can read all map approvals" on public.map_access_requests;
create policy "Owners can read all map approvals"
  on public.map_access_requests for select to authenticated
  using (public.is_map_owner());

create or replace function public.capture_map_registration_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.map_access_requests (user_id, status, user_email, requested_at)
  values (new.id, 'pending', new.email, coalesce(new.created_at, now()))
  on conflict (user_id) do update
    set user_email = excluded.user_email;
  return new;
end;
$$;

revoke all on function public.capture_map_registration_request() from public, anon, authenticated;

drop trigger if exists capture_map_registration_request on auth.users;
create trigger capture_map_registration_request
  after insert on auth.users
  for each row execute function public.capture_map_registration_request();

-- Bring accounts created before this migration into the review list without
-- changing an approval/rejection that an owner has already recorded.
insert into public.map_access_requests (user_id, status, user_email, requested_at)
select u.id, 'pending', u.email, coalesce(u.created_at, now())
from auth.users u
where not exists (
  select 1 from public.map_editors e where e.user_id = u.id and e.role = 'owner'
)
on conflict (user_id) do nothing;

create or replace function public.count_pending_map_access_requests()
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_map_owner() then
    raise exception 'Только владелец карты может смотреть новые регистрации';
  end if;

  return (
    select count(*)::integer
    from public.map_access_requests a
    where a.status = 'pending'
      and not exists (
        select 1 from public.map_editors e
        where e.user_id = a.user_id and e.role = 'owner'
      )
  );
end;
$$;

revoke all on function public.count_pending_map_access_requests() from public;
grant execute on function public.count_pending_map_access_requests() to authenticated;

notify pgrst, 'reload schema';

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
