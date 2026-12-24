grant select on table public.user_profiles to authenticated;

create policy "user_profiles_read_own_active_profile"
on public.user_profiles
for select
to authenticated
using (user_id = (select auth.uid()) and is_active = true);
