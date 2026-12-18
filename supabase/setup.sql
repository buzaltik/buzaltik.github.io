-- Путевой Атлас: роли редакторов, общая карта и изображения.
-- Выполнить целиком в Supabase Dashboard -> SQL Editor после создания проекта.

create table if not exists public.map_editors (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'editor')),
  created_at timestamptz not null default now()
);

create unique index if not exists map_editors_one_owner
  on public.map_editors (role) where role = 'owner';
create unique index if not exists map_editors_one_editor
  on public.map_editors (role) where role = 'editor';

create table if not exists public.map_state (
  id text primary key default 'main' check (id = 'main'),
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

alter table public.map_editors enable row level security;
alter table public.map_state enable row level security;

create or replace function public.is_map_editor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.map_editors e
    where e.user_id = auth.uid()
      and e.role in ('owner', 'editor')
  );
$$;

revoke all on function public.is_map_editor() from public;
grant execute on function public.is_map_editor() to authenticated;

drop policy if exists "Editors can read their own role" on public.map_editors;
create policy "Editors can read their own role"
  on public.map_editors for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Anyone can read the map" on public.map_state;
create policy "Anyone can read the map"
  on public.map_state for select to anon, authenticated
  using (true);

drop policy if exists "Editors can create the map state" on public.map_state;
create policy "Editors can create the map state"
  on public.map_state for insert to authenticated
  with check (public.is_map_editor() and id = 'main');

drop policy if exists "Editors can update the map state" on public.map_state;
create policy "Editors can update the map state"
  on public.map_state for update to authenticated
  using (public.is_map_editor())
  with check (public.is_map_editor() and id = 'main');

grant usage on schema public to anon, authenticated;
grant select on public.map_state to anon, authenticated;
alter table public.map_state add column if not exists revision bigint not null default 1;

create or replace function public.save_map_state_versioned(
  p_payload jsonb,
  p_expected_revision bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $
declare
  current_revision bigint;
  next_revision bigint;
begin
  if auth.uid() is null or not public.is_map_editor() then
    raise exception 'Недостаточно прав для сохранения карты'
      using errcode = '42501';
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Некорректные данные карты'
      using errcode = '22023';
  end if;

  select s.revision into current_revision
    from public.map_state s where s.id = 'main' for update;

  if not found then
    if coalesce(p_expected_revision, 0) <> 0 then
      return jsonb_build_object('ok', false, 'conflict', true, 'revision', 0);
    end if;
    insert into public.map_state (id, payload, revision, updated_at, updated_by)
    values ('main', p_payload, 1, now(), auth.uid())
    on conflict (id) do nothing
    returning revision into next_revision;
    if next_revision is null then
      select s.revision into current_revision from public.map_state s where s.id = 'main';
      return jsonb_build_object('ok', false, 'conflict', true, 'revision', current_revision);
    end if;
    return jsonb_build_object('ok', true, 'revision', next_revision);
  end if;

  if current_revision <> coalesce(p_expected_revision, -1) then
    return jsonb_build_object('ok', false, 'conflict', true, 'revision', current_revision);
  end if;

  update public.map_state
     set payload = p_payload, revision = current_revision + 1,
         updated_at = now(), updated_by = auth.uid()
   where id = 'main'
   returning revision into next_revision;

  return jsonb_build_object('ok', true, 'revision', next_revision);
end;
$;


revoke insert, update on public.map_state from authenticated;
grant select on public.map_editors to authenticated;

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
    select 1 from public.map_editors e
    where e.user_id = auth.uid() and e.role = 'owner'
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
begin
  if not exists (
    select 1 from public.map_editors
    where user_id = auth.uid() and role = 'owner'
  ) then
    raise exception 'Только владелец карты может отзывать доступ';
  end if;

  delete from public.map_editors e
  using auth.users u
  where e.user_id = u.id
    and e.role = 'editor'
    and lower(u.email) = lower(trim(p_email));
end;
$$;

create or replace function public.list_map_editors()
returns table (email text, role text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.map_editors e
    where e.user_id = auth.uid() and e.role = 'owner'
  ) then
    raise exception 'Только владелец карты может смотреть список редакторов';
  end if;

  return query
  select u.email::text, e.role
  from public.map_editors e
  join auth.users u on u.id = e.user_id
  order by case e.role when 'owner' then 0 else 1 end;
end;
$$;

create or replace function public.list_registered_map_users()
returns table (
  email text,
  role text,
  created_at timestamptz,
  email_confirmed_at timestamptz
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
  select u.email::text, coalesce(e.role, 'viewer')::text, u.created_at, u.email_confirmed_at
  from auth.users u
  left join public.map_editors e on e.user_id = u.id
  order by u.created_at desc;
end;
$$;

revoke all on function public.grant_map_editor(text) from public;
revoke all on function public.revoke_map_editor(text) from public;
revoke all on function public.list_map_editors() from public;
revoke all on function public.list_registered_map_users() from public;
grant execute on function public.grant_map_editor(text) to authenticated;
grant execute on function public.revoke_map_editor(text) to authenticated;
grant execute on function public.list_map_editors() to authenticated;
grant execute on function public.list_registered_map_users() to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'map-assets',
  'map-assets',
  true,
  15728640,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']
)
on conflict (id) do update
set public = true,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Map images are publicly readable" on storage.objects;
create policy "Map images are publicly readable"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'map-assets');

drop policy if exists "Map editors can upload images" on storage.objects;
create policy "Map editors can upload images"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'map-assets' and public.is_map_editor());

drop policy if exists "Map editors can replace images" on storage.objects;
create policy "Map editors can replace images"
  on storage.objects for update to authenticated
  using (bucket_id = 'map-assets' and public.is_map_editor())
  with check (bucket_id = 'map-assets' and public.is_map_editor());

drop policy if exists "Map editors can delete images" on storage.objects;
create policy "Map editors can delete images"
  on storage.objects for delete to authenticated
  using (bucket_id = 'map-assets' and public.is_map_editor());

-- Однократная выдача роли владельца:
-- 1) Сначала создайте аккаунт владельца через форму регистрации карты.
-- 2) Замените email ниже на тот же адрес и выполните отдельно в SQL Editor:
-- do $$
-- declare owner_user_id uuid;
-- begin
--   select id into owner_user_id from auth.users
--   where lower(email) = lower('ВАШ_EMAIL')
--     and email_confirmed_at is not null
--   limit 1;
--   if owner_user_id is null then
--     raise exception 'Сначала зарегистрируйтесь и подтвердите эту почту на сайте';
--   end if;
--   insert into public.map_editors (user_id, role)
--   values (owner_user_id, 'owner')
--   on conflict (user_id) do update set role = 'owner';
-- end $$;

notify pgrst, 'reload schema';

-- Отдельное хранилище зон: просмотр открыт всем, изменение доступно только владельцу карты.
create table if not exists public.map_zones (
  id text primary key default 'main' check (id = 'main'),
  payload jsonb not null default '{"categories":[{"id":"resource-zones","name":"Зоны сбора","color":"#d69a36"}],"zones":[]}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
alter table public.map_zones enable row level security;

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

drop policy if exists "Anyone can read map zones" on public.map_zones;
create policy "Anyone can read map zones" on public.map_zones
  for select to anon, authenticated using (true);
drop policy if exists "Owner can insert map zones" on public.map_zones;
create policy "Owner can insert map zones" on public.map_zones
  for insert to authenticated with check (public.is_map_owner() and id = 'main');
drop policy if exists "Owner can update map zones" on public.map_zones;
create policy "Owner can update map zones" on public.map_zones
  for update to authenticated using (public.is_map_owner())
  with check (public.is_map_owner() and id = 'main');

grant select on public.map_zones to anon, authenticated;
grant insert, update on public.map_zones to authenticated;
