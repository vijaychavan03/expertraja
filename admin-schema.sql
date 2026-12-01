-- ============================================================
-- expertRaja — ADMIN patch (run once in Supabase SQL Editor)
-- ------------------------------------------------------------
-- 1) Adds a moderation status to expert profiles.
--    New profiles start as 'pending' and stay hidden from the
--    public until the admin approves them.
-- 2) Gives the admin account (vijaychavan03@gmail.com) full
--    control over all profiles and enquiries at the DATABASE
--    level — not just in the admin app's screens.
-- ============================================================

-- 1) Status column
alter table public.expert_profiles
  add column if not exists status text not null default 'pending'
  check (status in ('pending', 'approved', 'rejected', 'disabled', 'blocked'));

create index if not exists expert_profiles_status_idx
  on public.expert_profiles (status);

-- 2) Public can read only APPROVED profiles; owners can always
--    read their own; the admin can read everything.
drop policy if exists "Expert profiles are publicly readable" on public.expert_profiles;
drop policy if exists "Approved profiles are publicly readable" on public.expert_profiles;
create policy "Approved profiles are publicly readable"
  on public.expert_profiles for select
  using (
    status = 'approved'
    or auth.uid() = user_id
    or (auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com'
  );

-- 3) Admin full control over profiles
drop policy if exists "Admin can add profiles" on public.expert_profiles;
create policy "Admin can add profiles"
  on public.expert_profiles for insert
  with check ((auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com');

drop policy if exists "Admin can update any profile" on public.expert_profiles;
create policy "Admin can update any profile"
  on public.expert_profiles for update
  using ((auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com')
  with check ((auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com');

drop policy if exists "Admin can delete any profile" on public.expert_profiles;
create policy "Admin can delete any profile"
  on public.expert_profiles for delete
  using ((auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com');

-- 4) Admin full control over enquiries
grant delete on public.enquiries to authenticated;

drop policy if exists "Admin can read all enquiries" on public.enquiries;
create policy "Admin can read all enquiries"
  on public.enquiries for select
  using ((auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com');

drop policy if exists "Admin can update any enquiry" on public.enquiries;
create policy "Admin can update any enquiry"
  on public.enquiries for update
  using ((auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com')
  with check ((auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com');

drop policy if exists "Admin can delete any enquiry" on public.enquiries;
create policy "Admin can delete any enquiry"
  on public.enquiries for delete
  using ((auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com');
