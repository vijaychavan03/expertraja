# expertRaja — Production Website

**expertRaja.com** — an all-India services marketplace.
Tagline: *koi bhi service - find karo, call karo, book karo*

Plain HTML/CSS/JS — **no build step**. Vercel can host this folder as-is.
Data and accounts run on **Supabase** (free plan). Nothing paid, no SMS/WhatsApp OTP.

## What's inside

| File | Purpose |
|---|---|
| `index.html` | The whole site — sliding teal banner on top (no header), location + search, categories, experts, account area, modals, install prompt |
| `styles.css` | Teal + Coral theme (#0E6B7A / #FF6B57) on a mint-white background |
| `app.js` | All logic — browsing, filtering, auth, expert profiles, enquiries/leads, install prompt |
| `config.js` | **The only file you must edit** — your Supabase URL + anon key |
| `data/services.js` | Full category tree — **24 categories, 336 services** |
| `data/locations.js` | 36 states/UTs and their major cities for the State → City picker |
| `manifest.json` + `sw.js` + `icons/` | PWA — "Install expertRaja App" prompt appears 60 seconds after page open |
| `schema.sql` | Supabase tables (`expert_profiles`, `enquiries`) + Row Level Security |

## Features

- **Customers:** pick State → City, browse 24 categories → sub-services, search, then
  **Call (tel:)** or **WhatsApp (wa.me)** the expert directly, or send an enquiry.
- **Experts:** sign up free and create **multiple profiles** (one per service) with
  photo-style avatar, area, price note, experience and about. Enquiries arrive as
  **Leads** in *My Account* — call/WhatsApp the customer back, mark contacted, close.
- **Accounts:** Supabase Auth — email + password and **Continue with Google**.
  Users stay logged in; logout in the finder bar / My Account.
- **Owner ads:** labelled **Ad Space** slots are placed across the page — replace
  those divs with your own ad banners whenever you like.
- **No admin panel, admin link or admin email anywhere in this site** (by design —
  the owner's admin stays a separate private app).

## Demo mode

Until you paste real keys into `config.js`, the site runs in **demo mode**:
everything renders, and accounts/profiles/enquiries are stored only in the
visitor's own browser (localStorage), with a small notice at the top of the page.
A few sample experts are seeded in demo mode only, so you can see the site working.
Once real keys are added, demo data disappears and everything uses Supabase.

## Deploy — step by step

### 1. Supabase (database + login) — free

1. Go to [supabase.com](https://supabase.com) → your project **expertraja**.
2. **SQL Editor → New query** → paste all of `schema.sql` → **Run**.
3. **Authentication → Providers → Google** → enable it and add your Google
   OAuth client ID/secret (Google Cloud Console → APIs & Services → Credentials →
   OAuth client ID for Web). Add this redirect URL there:
   `https://<your-project-ref>.supabase.co/auth/v1/callback`
   Also add `https://expertraja.com` under **Authentication → URL Configuration**
   (Site URL + redirect URLs) once the domain is connected.
4. **Settings → API** → copy the **Project URL** and the **anon public** key into
   `config.js` (`SUPABASE_URL`, `SUPABASE_ANON_KEY`). The anon key is designed to
   be public — your data is protected by the RLS policies in `schema.sql`.

### 2. Vercel (hosting) — free

Option A (GitHub): push this folder to a GitHub repo → Vercel → **Add New Project** →
import the repo → Framework Preset: **Other** → Deploy.

Option B (drag & drop / CLI): `npm i -g vercel` → run `vercel` in this folder → follow
the prompts (static site, no build command, output directory = this folder).

Either way you get a `*.vercel.app` URL first — open it and test signup, profile
creation, enquiry and leads before touching DNS.

### 3. Point expertraja.com (DNS in Hostinger)

In Hostinger → Domains → **expertraja.com** → DNS / Nameservers → DNS records:

- **A record:** host `@` → `76.76.21.21` (Vercel) — delete the old parking A record.
- **CNAME record:** host `www` → `cname.vercel-dns.com`.
- In Vercel → your project → **Settings → Domains** → add `expertraja.com` and
  `www.expertraja.com`. Vercel issues the SSL certificate automatically.

DNS can take a few hours to spread; after that, **https://expertraja.com** is live
and the **Continue with Google** button works on the real domain.

## Notes

- Phone numbers are normalised for India (10-digit numbers get +91 automatically).
- Ratings shown on cards are display values derived from the profile — connect a
  reviews table later if you want real customer reviews.
- To change the ad slots, search `index.html` for `ad-slot`.
