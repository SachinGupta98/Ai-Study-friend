/**
 * supabase.ts — Supabase JS client (Auth only)
 *
 * We use Supabase exclusively for authentication:
 *   - Email + Password sign-up / sign-in
 *   - Google OAuth
 *   - Password reset emails (built-in)
 *   - Session management (auto token refresh)
 *
 * All data (study plans, chat, stats) still goes through our FastAPI backend.
 * The Supabase JWT is forwarded as a Bearer token so FastAPI can verify it.
 */

import { createClient } from '@supabase/supabase-js';

const {url:supabaseUrl,key:supabaseAnonKey} = window.vidyaConfig;
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  global: {fetch: (input,init) => fetch(input, {...init, signal:init?.signal || AbortSignal.timeout(20000)})},
  auth: {
    persistSession: true,      // Keep user logged in across refreshes
    autoRefreshToken: true,    // Auto-renew JWT before it expires
    detectSessionInUrl: true,  // Needed for OAuth + magic link callbacks
  },
});
