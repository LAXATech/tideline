import { createClient } from '@supabase/supabase-js';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();

function normalizeSupabaseUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    const localDevelopmentHost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(import.meta.env.DEV && localDevelopmentHost && url.protocol === 'http:')) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

const supabaseUrl = normalizeSupabaseUrl(rawUrl);

function getConfigError(): string | null {
  if (!rawUrl || !rawAnonKey) {
    return 'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your hosting environment, then redeploy.';
  }

  if (!supabaseUrl) {
    return 'VITE_SUPABASE_URL is not a valid URL. Use the Project URL from Supabase → Project Settings → API.';
  }

  if (supabaseUrl.includes('your-project-ref')) {
    return 'VITE_SUPABASE_URL is still the example placeholder. Replace it with your real Supabase Project URL.';
  }

  if (/your-supabase|your-anon|placeholder/i.test(rawAnonKey)) {
    return 'VITE_SUPABASE_ANON_KEY is still the example placeholder. Replace it with your real publishable/anon key.';
  }

  if (typeof window !== 'undefined' && supabaseUrl === window.location.origin) {
    return 'VITE_SUPABASE_URL points at this app instead of Supabase. Use your Supabase Project URL.';
  }

  return null;
}

export const supabaseConfigError = getConfigError();

// Create the client even when configuration is missing so the module graph can
// load; the root component shows supabaseConfigError instead of the app.
export const supabase = createClient(
  supabaseUrl ?? 'https://placeholder.supabase.co',
  rawAnonKey || 'placeholder-anon-key',
  {
    auth: {
      storageKey: 'tideline-auth-session',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);

const AVATAR_PALETTE = ['#176A6E', '#C65830', '#3A6C56', '#2B547E', '#8B5E3C'];

export function getAvatarColor(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i += 1) {
    hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}
