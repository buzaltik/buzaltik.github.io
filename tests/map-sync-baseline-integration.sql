DO $$
DECLARE
  test_user_id uuid := '00000000-0000-4000-8000-000000000001';
  result jsonb;
  state jsonb;
  current_revision bigint;
BEGIN
  INSERT INTO auth.users (id, email, email_confirmed_at)
  VALUES (test_user_id, 'owner@example.test', now());

  PERFORM set_config('request.jwt.claim.sub', test_user_id::text, false);

  INSERT INTO public.map_editors (user_id, role)
  VALUES (test_user_id, 'owner');

  INSERT INTO public.map_state (id, payload)
  VALUES (
    'main',
    jsonb_build_object(
      'format', 'putevoy-atlas-state-v1',
      'points', jsonb_build_array(jsonb_build_object(
        'id', 'baseline-point',
        'name', 'Baseline name',
        'desc', 'Baseline description',
        'category', 'medical',
        'x', 10,
        'y', 20
      ))
    )
  );

  result := public.apply_map_operations(jsonb_build_array(jsonb_build_object(
    'operation_id', 'a1000000-0000-4000-8000-000000000001',
    'type', 'point_patch',
    'point_id', 'baseline-point',
    'base', jsonb_build_object('name', 'Baseline name'),
    'base_present', jsonb_build_array('name'),
    'changes', jsonb_build_object('name', 'Verified from baseline'),
    'remove', '[]'::jsonb
  )));

  IF result->>'ok' <> 'true' OR (result->>'applied')::integer <> 1 THEN
    RAISE EXCEPTION 'baseline migration chain did not apply operation: %', result;
  END IF;

  SELECT payload, revision INTO state, current_revision
  FROM public.map_state WHERE id = 'main';

  IF state#>>'{points,0,name}' <> 'Verified from baseline' THEN
    RAISE EXCEPTION 'baseline point patch did not persist';
  END IF;

  IF current_revision <> 2 THEN
    RAISE EXCEPTION 'expected baseline revision 2, got %', current_revision;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'map-assets' AND public) THEN
    RAISE EXCEPTION 'baseline Storage bucket was not created';
  END IF;
END $$;

SELECT 'initial schema + revision + operations migration chain passed' AS result;
