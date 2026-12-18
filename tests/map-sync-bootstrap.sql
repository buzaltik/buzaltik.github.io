DO $$
BEGIN
  CREATE ROLE anon NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  CREATE ROLE authenticated NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION public.is_map_editor()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce(current_setting('app.is_map_editor', true), 'false') = 'true'
$$;

CREATE TABLE public.map_state (
  id text PRIMARY KEY,
  payload jsonb NOT NULL,
  revision bigint NOT NULL DEFAULT 1,
  updated_at timestamptz,
  updated_by uuid
);

INSERT INTO public.map_state (id, payload, revision, updated_at)
VALUES (
  'main',
  '{
    "format":"putevoy-atlas-state-v1",
    "points":[{"id":"p1","name":"Base","desc":"Initial","category":"medical","x":10,"y":20,"loot":["A"]}],
    "categoryOrder":["medical","food"],
    "categoryMeta":{"medical":{"title":"Medical","description":"Old"}},
    "lootCatalog":["A"],
    "categoryFolders":[{"id":"f1","name":"One"},{"id":"f2","name":"Two"}],
    "categoryFolderAssignments":{},
    "mapBackground":null,
    "changeLog":[{"id":"old","label":"old","at":"2026-01-01T00:00:00Z"}]
  }'::jsonb,
  1,
  now()
);
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false);
SELECT set_config('app.is_map_editor', 'true', false);
