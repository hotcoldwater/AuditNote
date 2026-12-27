import { getAccessToken, isSupabaseConfigured, supabase } from './supabase';

type Endpoint = 'grade' | 'grade-exam' | 'grade-exam-summary';
type Outcome<T> = { ok: true; data: T } | { ok: false; reason: string; notice?: string };

async function failure(response: Response) {
  const body = await response.json().catch(() => null);
  const code = typeof body?.code === 'string' ? body.code : `HTTP_${response.status}`;
  const showMessage = ['AUTH_REQUIRED', 'AUTH_INVALID', 'QUOTA_EXCEEDED', 'INVALID_IMAGES', 'BODY_TOO_LARGE'].includes(code);
  return {
    ok: false as const,
    reason: code.toLowerCase(),
    notice: showMessage && typeof body.error === 'string' ? body.error : undefined,
  };
}

export async function requestGrading<T>(endpoint: Endpoint, body: object): Promise<Outcome<T>> {
  try {
    const token = await getAccessToken();
    if (!token) return { ok: false, reason: 'guest_mode' };

    if (isSupabaseConfigured && supabase) {
      const { data, error, response } = await supabase.functions.invoke<T>(endpoint, { body });
      if (!error) return data == null ? { ok: false, reason: 'invalid_ai_payload' } : { ok: true, data };
      // Only retry when we know Edge could not have consumed quota.
      // Timeouts, permission errors and exhausted quotas must not trigger a second request.
      if (!response) return { ok: false, reason: 'edge_unavailable' };
      const result = await failure(response);
      if (response.status !== 404 && !(response.status === 503 && result.reason === 'server_misconfigured')) {
        return result;
      }
    }

    const response = await fetch(`/api/${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) return await failure(response);
    return { ok: true, data: await response.json() as T };
  } catch {
    return { ok: false, reason: 'api_unavailable' };
  }
}

export function requirePhotoResult(
  input: { userAnswer: string; answerImages?: unknown[] },
  method?: string,
  score?: number,
  notice?: string,
) {
  if (input.userAnswer.trim() || !input.answerImages?.length) return;
  // Rules cannot score handwriting. Let the player keep the draft and offer a retry.
  if (method !== 'ai' || !Number.isFinite(score) || Number(score) < 0 || Number(score) > 100) {
    throw new Error(notice || '사진을 채점하지 못했습니다. 첨부한 사진을 확인하고 다시 시도하거나 답안을 입력해 주세요.');
  }
}
