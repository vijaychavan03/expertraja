-- ============================================================
-- expertRaja — 2026-12-02 update pack (run ONCE in Supabase
-- Dashboard → SQL Editor → New query → paste all → Run)
-- ------------------------------------------------------------
-- 1) PHOTOS: photo_url + banner_url on expert profiles, plus
--    the public "expert-photos" storage bucket. Rules: anyone
--    can VIEW; a logged-in expert can upload / change / delete
--    ONLY inside their own folder (folder name = user id).
-- 2) REVIEWS: real customer reviews. Anyone can SEND one; it
--    stays 'pending' (invisible) until the admin approves it.
--    Approved reviews are public. The profile's owner can read
--    reviews about their own profiles; the admin reads all.
-- 3) BANNERS / ADS: site_banners table + "site-assets" bucket.
--    Only the admin (vijaychavan03@gmail.com) can add / edit /
--    delete banners; the public sees only active ones.
-- ============================================================

-- ---------- 1) PHOTOS ----------
alter table public.expert_profiles add column if not exists photo_url text;
alter table public.expert_profiles add column if not exists banner_url text;

insert into storage.buckets (id, name, public)
values ('expert-photos', 'expert-photos', true)
on conflict (id) do nothing;

drop policy if exists "Expert photos are publicly readable" on storage.objects;
create policy "Expert photos are publicly readable"
  on storage.objects for select
  using (bucket_id = 'expert-photos');

drop policy if exists "Experts can upload their own photos" on storage.objects;
create policy "Experts can upload their own photos"
  on storage.objects for insert
  with check (bucket_id = 'expert-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Experts can update their own photos" on storage.objects;
create policy "Experts can update their own photos"
  on storage.objects for update
  using (bucket_id = 'expert-photos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'expert-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Experts can delete their own photos" on storage.objects;
create policy "Experts can delete their own photos"
  on storage.objects for delete
  using (bucket_id = 'expert-photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- 2) REVIEWS ----------
create table if not exists public.reviews (
  id                uuid primary key default gen_random_uuid(),
  expert_profile_id uuid not null references public.expert_profiles (id) on delete cascade,
  expert_user_id    uuid not null,           -- owner of the profile (for owner read access)
  customer_name     text not null,
  customer_phone    text,
  rating            integer not null check (rating between 1 and 5),
  comment           text,
  status            text not null default 'pending'
                    check (status in ('pending', 'approved', 'rejected')),
  created_at        timestamptz not null default now()
);

create index if not exists reviews_profile_idx on public.reviews (expert_profile_id, status);
create index if not exists reviews_status_idx on public.reviews (status, created_at desc);

grant select on public.reviews to anon, authenticated;
grant insert on public.reviews to anon, authenticated;
grant update, delete on public.reviews to authenticated;

alter table public.reviews enable row level security;

drop policy if exists "Anyone can send a review" on public.reviews;
create policy "Anyone can send a review"
  on public.reviews for insert
  with check (status = 'pending');

drop policy if exists "Approved reviews are public" on public.reviews;
create policy "Approved reviews are public"
  on public.reviews for select
  using (
    status = 'approved'
    or auth.uid() = expert_user_id
    or (auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com'
  );

drop policy if exists "Admin can update reviews" on public.reviews;
create policy "Admin can update reviews"
  on public.reviews for update
  using ((auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com')
  with check ((auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com');

drop policy if exists "Admin can delete reviews" on public.reviews;
create policy "Admin can delete reviews"
  on public.reviews for delete
  using ((auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com');

-- ---------- 3) BANNERS / ADS ----------
create table if not exists public.site_banners (
  id         uuid primary key default gen_random_uuid(),
  slot       text not null check (slot in ('top', 'ad1', 'ad2', 'ad3')),
  title      text,
  image_url  text not null,
  link_url   text,
  is_active  boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists site_banners_slot_idx
  on public.site_banners (slot, is_active, sort_order);

grant select on public.site_banners to anon, authenticated;
grant insert, update, delete on public.site_banners to authenticated;

alter table public.site_banners enable row level security;

drop policy if exists "Active banners are public" on public.site_banners;
create policy "Active banners are public"
  on public.site_banners for select
  using (is_active or (auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com');

drop policy if exists "Admin can add banners" on public.site_banners;
create policy "Admin can add banners"
  on public.site_banners for insert
  with check ((auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com');

drop policy if exists "Admin can update banners" on public.site_banners;
create policy "Admin can update banners"
  on public.site_banners for update
  using ((auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com')
  with check ((auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com');

drop policy if exists "Admin can delete banners" on public.site_banners;
create policy "Admin can delete banners"
  on public.site_banners for delete
  using ((auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com');

insert into storage.buckets (id, name, public)
values ('site-assets', 'site-assets', true)
on conflict (id) do nothing;

drop policy if exists "Site assets are publicly readable" on storage.objects;
create policy "Site assets are publicly readable"
  on storage.objects for select
  using (bucket_id = 'site-assets');

drop policy if exists "Admin can upload site assets" on storage.objects;
create policy "Admin can upload site assets"
  on storage.objects for insert
  with check (bucket_id = 'site-assets' and (auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com');

drop policy if exists "Admin can update site assets" on storage.objects;
create policy "Admin can update site assets"
  on storage.objects for update
  using (bucket_id = 'site-assets' and (auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com')
  with check (bucket_id = 'site-assets' and (auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com');

drop policy if exists "Admin can delete site assets" on storage.objects;
create policy "Admin can delete site assets"
  on storage.objects for delete
  using (bucket_id = 'site-assets' and (auth.jwt() ->> 'email') = 'vijaychavan03@gmail.com');
