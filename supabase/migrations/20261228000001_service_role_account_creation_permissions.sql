-- The account-admin Edge Function uses the Supabase service role to create
-- confirmed test accounts. Explicitly grant only the server-side role the
-- profile/access table privileges it needs; client roles remain unchanged.
grant select, insert, update, delete on table public.map_profiles to service_role;
grant select, insert, update, delete on table public.map_access_requests to service_role;

notify pgrst, 'reload schema';
