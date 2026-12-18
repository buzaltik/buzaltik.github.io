BEGIN;
SELECT revision FROM public.map_state WHERE id = 'main' FOR UPDATE;
SELECT pg_sleep(2);
UPDATE public.map_state
   SET payload = jsonb_set(payload, '{points,0,name}', to_jsonb('Editor A'::text), true),
       revision = revision + 1
 WHERE id = 'main';
COMMIT;
