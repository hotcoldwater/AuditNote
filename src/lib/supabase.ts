import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? '';
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  : null;

/**
 * Returns the current session's access token, or null for guests/demo mode.
 * AI grading endpoints require it; guests fall back to rule-based grading.
 */
export async function getAccessToken() {
  if (!supabase) {
    return null;
  }
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user.is_anonymous === false ? data.session.access_token : null;
  } catch {
    return null;
  }
}

export const supabaseDisabledMessage =
  'Supabase 환경변수가 없어 샘플/로컬 모드로 동작합니다. 실제 인증과 DB 저장은 비활성화됩니다.';
