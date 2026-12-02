// ============================================================
// expertRaja — configuration
// ------------------------------------------------------------
// Fill in your Supabase project's values at deploy time:
//   Supabase Dashboard → your project → Settings → API
//     SUPABASE_URL      = "Project URL"      (https://xxxx.supabase.co)
//     SUPABASE_ANON_KEY = "anon public" key  (long eyJ... string)
//
// The anon key is safe to ship in client code: your data is
// protected by the Row Level Security policies in schema.sql.
//
// While these placeholders are unchanged, the site runs in
// DEMO MODE: it renders fully, and accounts / expert profiles /
// enquiries are stored only in the visitor's own browser
// (localStorage). No data leaves the browser in demo mode.
// ============================================================
window.EXPERTRAJA_CONFIG = {
  SUPABASE_URL: "https://hiundolcwjugulirwigz.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhpdW5kb2xjd2p1Z3VsaXJ3aWd6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYxMjIyOTIsImV4cCI6MjExMTY5ODI5Mn0.FVyh4QI3CFax3Vs3nqb1MGECTs-eEq7qgQL5_qXg6pM",
  // Public Google OAuth client ID (safe to ship — it appears in every
  // Google sign-in URL). Used for the direct Google button so Google's
  // account screen shows "expertRaja", not the Supabase project URL.
  GOOGLE_CLIENT_ID: "615368754411-eh3u3rnbq1o06ptltb0f165lqq5fecl1.apps.googleusercontent.com"
};
