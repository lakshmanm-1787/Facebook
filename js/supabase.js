// 1. Open https://supabase.com and create a project.
// 2. Project Settings -> API -> copy Project URL and anon/publishable key.
// 3. Paste them below. NEVER put the service_role key in browser code.
const SUPABASE_URL = "https://nzmfpaufnbduthbzcijm.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_zn_tGJvkV70Eb9x-r1xk2w_fP0deSLx";

if (!window.supabase) {
  throw new Error("Supabase JS library did not load. Check your internet connection or script tag order in index.html.");
}

if (SUPABASE_URL.startsWith("YOUR_") || SUPABASE_ANON_KEY.startsWith("YOUR_")) {
  console.warn("Add your Supabase URL and anon/publishable key in js/supabase.js");
}

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  }
});