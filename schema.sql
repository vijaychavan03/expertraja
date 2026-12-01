-- ============================================================
-- expertRaja — Supabase database schema
-- ------------------------------------------------------------
-- Run this once in: Supabase Dashboard → SQL Editor → New query
-- Creates the two tables the site needs, with Row Level
-- Security policies for a public marketplace:
--   * Expert profiles are publicly readable (anyone can browse).
--   * Experts can create / edit / delete only their OWN profiles.
--   * Anyone (even logged-out visitors) can send an enquiry.
--   * Only the expert who received an enquiry can read / update it.
-- ============================================================

create extension if not exists "pgcrypto";

-- ------------------------------------------------------------
-- Expert profiles — one user can have MANY profiles
-- (one per service they offer)
-- ------------------------------------------------------------
create table if not exists public.expert_profiles (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  name             text not null,
  service          text not null,            -- e.g. "Electrician"
  category         text not null,            -- e.g. "Home Services"
  state            text not null,
  city             text not null,
  area             text,
  phone            text not null,            -- used for Call (tel:) button
  whatsapp         text not null,            -- used for WhatsApp (wa.me) button
  price_note       text,                     -- e.g. "Visiting charge ₹199"
  experience_years integer default 0,
  about            text,
  created_at       timestamptz not null default now()
);

create index if not exists expert_profiles_location_idx
  on public.expert_profiles (state, city);
create index if not exists expert_profiles_service_idx
  on public.expert_profiles (category, service);
create index if not exists expert_profiles_user_idx
  on public.expert_profiles (user_id);

alter table public.expert_profiles enable row level security;

-- Anyone can browse expert profiles (public marketplace)
create policy "Expert profiles are publicly readable"
  on public.expert_profiles for select
  using (true);

-- Experts create profiles only for themselves
create policy "Experts can create their own profiles"
  on public.expert_profiles for insert
  with check (auth.uid() = user_id);

-- Experts edit only their own profiles
create policy "Experts can update their own profiles"
  on public.expert_profiles for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Experts delete only their own profiles
create policy "Experts can delete their own profiles"
  on public.expert_profiles for delete
  using (auth.uid() = user_id);

-- ------------------------------------------------------------
-- Enquiries — a customer's message to one expert profile.
-- They appear as "Leads" in that expert's account.
-- ------------------------------------------------------------
create table if not exists public.enquiries (
  id               uuid primary key default gen_random_uuid(),
  expert_profile_id uuid not null references public.expert_profiles (id) on delete cascade,
  expert_user_id   uuid not null,            -- owner of the profile (denormalised for RLS)
  customer_name    text not null,
  customer_phone   text not null,
  message          text,
  status           text not null default 'new'
                   check (status in ('new', 'contacted', 'closed')),
  created_at       timestamptz not null default now()
);

create index if not exists enquiries_expert_idx
  on public.enquiries (expert_user_id, created_at desc);

alter table public.enquiries enable row level security;

-- Any visitor can send an enquiry (even without an account)
create policy "Anyone can send an enquiry"
  on public.enquiries for insert
  with check (true);

-- Only the receiving expert can read their enquiries
create policy "Experts can read their own enquiries"
  on public.enquiries for select
  using (auth.uid() = expert_user_id);

-- Only the receiving expert can update them (mark contacted / close)
create policy "Experts can update their own enquiries"
  on public.enquiries for update
  using (auth.uid() = expert_user_id)
  with check (auth.uid() = expert_user_id);
