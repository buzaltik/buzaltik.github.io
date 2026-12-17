-- Публичный просмотр карты без аккаунта.
-- Изменять общую карту по-прежнему могут только пользователи с ролью редактора.

drop policy if exists "Approved users can read the map" on public.map_state;
drop policy if exists "Anyone can read the map" on public.map_state;

create policy "Public can view the map"
  on public.map_state for select to anon, authenticated
  using (id = 'main');

grant select on public.map_state to anon, authenticated;

notify pgrst, 'reload schema';
